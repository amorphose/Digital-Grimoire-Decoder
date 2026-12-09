// The running app's security boundary, tried from inside its own pages. Each test reaches for
// something a grimoire must never be able to do, by a route the app's other defences (its pages'
// content policy, the bridge offering only named calls) don't already close, so a test fails if
// the protection it names stops working. Needs Electron and a screen: `npm run test:electron`
// (on Linux without a display: `xvfb-run -a npm run test:electron`). Not part of `npm test`,
// not packaged, and not shipped in the app.
//
// It also checks that the app's own files (fonts, theme data, cursors, music) and a grimoire's
// pictures still load, from the built folder and from a packed app.asar, since the pages'
// session now refuses file:// and the app's files come through a session of their own.
//
// Not covered here: the fuses and the archive's fingerprint, which Electron checks only in a
// packaged Windows or macOS app, and an IPC message from a subframe, which can't be sent in the
// running app (subframes can't load, and the bridge is never given to one); test/guard.test.ts
// checks that rule on its own.
import { createServer, type Server } from 'node:http';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { _electron, type ElectronApplication, type Page } from 'playwright-core';
import { makeZip } from '../test/zip';
import { png } from '../test/pictures';
import { SAMPLE_DB, SAMPLE_DIR } from '../test/sample';

const ROOT = resolve(__dirname, '..');
const work = mkdtempSync(join(tmpdir(), 'decoder-security-'));

// A good .grim from the sample grimoire's database (its pictures left out: pages show emblems),
// and a bad one.
const db = readFileSync(SAMPLE_DB, 'utf8');
const version = JSON.parse(db).database_version;
const manifest = { schemaVersion: 1, title: 'Sample Grimoire', defaultTheme: 'celestial', database: { file: 'database.json', format: 'json', version } };
const GOOD = join(work, 'good.grim');
const BAD = join(work, 'bad.grim');
// Three pictures: a real one, one whose header claims 9000 x 9000, and a real one whose recorded
// checksum is wrong.
const PICTURE = readFileSync(join(SAMPLE_DIR, 'images', 'placeholder.png'));
writeFileSync(GOOD, makeZip([
  ['manifest.json', JSON.stringify(manifest)], ['database.json', db],
  ['images/good.png', PICTURE], ['images/huge.png', png(9000, 9000)], ['images/damaged.png', PICTURE, { crc: 1 }],
]));
writeFileSync(BAD, makeZip([['manifest.json', JSON.stringify(manifest)], ['database.json', db], ['x.png', 'x', { unixMode: 0o120777 }]]));

// A local server standing in for the outside world: every request or connection it sees is one
// that got out.
let server: Server;
let origin = '';
const hits: string[] = [];
beforeAll(async () => {
  server = createServer((req, res) => { hits.push(req.url ?? ''); res.end('reached'); });
  server.on('upgrade', (req, socket) => { hits.push(`ws ${req.url}`); socket.destroy(); });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

async function launch(lastFile: string, appPath = ROOT): Promise<{ app: ElectronApplication; launcher: Page }> {
  const userData = mkdtempSync(join(work, 'user-'));
  writeFileSync(join(userData, 'settings.json'), JSON.stringify({ lastFile }));
  const args = [appPath, `--user-data-dir=${userData}`];
  if (process.platform === 'linux' && process.getuid?.() === 0) args.push('--no-sandbox'); // containers run as root
  const app = await _electron.launch({ executablePath: require('electron') as unknown as string, args });
  const launcher = await app.firstWindow();
  await launcher.waitForURL('app://grimoire/launcher.html');
  // The launcher page reads the last grimoire when it loads; until that answer is back, opening
  // says "Choose a .grim first." Asking the same here waits for it.
  await launcher.evaluate(() => (window as any).grimoire.init());
  return { app, launcher };
}

/** Loads pictures and the app's own files in a page; what loaded, and how big. */
async function assets(page: Page) {
  return page.evaluate(async () => {
    const picture = (src: string) => new Promise((r) => {
      const img = new Image();
      img.onload = () => r(`${img.naturalWidth}x${img.naturalHeight}`);
      img.onerror = () => r('refused');
      img.src = src;
    });
    const sound = (src: string) => new Promise((r) => {
      const a = new Audio();
      a.onloadedmetadata = () => r(a.duration > 0 ? 'playable' : 'empty');
      a.onerror = () => r('refused');
      a.src = src;
    });
    await document.fonts.ready;
    return {
      good: await picture('grim://grimoire/images/good.png'),
      huge: await picture('grim://grimoire/images/huge.png'),
      damaged: await picture('grim://grimoire/images/damaged.png'),
      missing: await picture('grim://grimoire/images/missing.png'),
      cursor: await picture('app://grimoire/themes/celestial/cursors/default.png'),
      theme: (await (await fetch('app://grimoire/themes/celestial/theme.json')).json()).id,
      music: await sound('app://grimoire/themes/celestial/music/celestial-ambient.ogg'),
      fonts: [...document.fonts].filter((f) => f.status === 'loaded').length > 0,
      outside: await fetch('app://grimoire/%2e%2e/package.json').then((r) => (r.ok ? 'served' : 'not served'), () => 'not served'),
    };
  });
}

const settle = (ms = 800) => new Promise((r) => setTimeout(r, ms));
const alive = async (app: ElectronApplication) => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length);

// On GitHub's Windows machines these take 5 to 9 seconds each, well past vitest's usual 5.
describe('the running app', { timeout: 30_000 }, () => {
  let app: ElectronApplication;
  let launcher: Page;
  let main: Page;

  beforeAll(async () => {
    ({ app, launcher } = await launch(GOOD));
  }, 60_000);
  afterAll(async () => { await app?.close(); });

  it('answers the launcher only on the launcher\'s own messages', async () => {
    // The bridge offers every call to both pages; the main process answers by page.
    expect(await launcher.evaluate(() => (window as any).grimoire.get())).toBeNull();
    expect(await launcher.evaluate(() => (window as any).grimoire.audioLevels())).toBeNull();
    await launcher.evaluate(() => (window as any).grimoire.toggleFullscreen());
    await launcher.evaluate(() => (window as any).grimoire.quit()); // the grimoire window's quit
    await settle();
    expect(await alive(app)).toBe(1);
  });

  it('opens the grimoire through the launcher', async () => {
    const opened = app.waitForEvent('window');
    expect(await launcher.evaluate(() => (window as any).grimoire.open('celestial'))).toEqual({ ok: true });
    main = await opened;
    await main.waitForURL('app://grimoire/index.html');
    expect(await main.evaluate(async () => (await (window as any).grimoire.get()).manifest.title)).toBe('Sample Grimoire');
    await settle(1500); // the launcher closes once the grimoire window shows
  }, 30_000);

  it('answers the grimoire window only on its own messages', async () => {
    expect(await main.evaluate(() => (window as any).grimoire.init())).toBeNull();
    expect(await main.evaluate(() => (window as any).grimoire.choose())).toBeNull();
    expect(await main.evaluate(() => (window as any).grimoire.open('celestial'))).toEqual({ error: 'Not allowed.' });
    await main.evaluate(() => (window as any).grimoire.cancel()); // the launcher's quit
    await settle();
    expect(await alive(app)).toBe(1);
  });

  it('keeps the page where it is: no navigation to the web, to files or to another app page', async () => {
    // Navigation isn't covered by the content policy, so only the navigation guard stops these.
    for (const url of [`${origin}/navigate`, 'file:///etc/hosts', 'app://grimoire/launcher.html', 'data:text/html,<p>away</p>']) {
      await main.evaluate((u) => { location.href = u; }, url);
      await settle(500);
      expect(main.url(), url).toBe('app://grimoire/index.html');
    }
    await main.evaluate(() => { const a = document.createElement('a'); a.href = 'app://grimoire/launcher.html'; document.body.append(a); a.click(); a.remove(); });
    await settle(500);
    expect(main.url()).toBe('app://grimoire/index.html');
  });

  it('lets no subframe load, even one the content policy would allow', async () => {
    // app:// is the page's own origin, which its policy allows in a frame.
    await main.evaluate(() => {
      const f = document.createElement('iframe');
      f.id = 'probe';
      f.src = 'app://grimoire/launcher.html';
      document.body.append(f);
    });
    await settle(1000);
    const frames = await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().flatMap((w) => w.webContents.mainFrame.frames.map((f) => f.url)));
    expect(frames.filter((u) => u.includes('launcher'))).toEqual([]);
    await main.evaluate(() => document.getElementById('probe')?.remove());
  });

  it('opens no new window and attaches no webview', async () => {
    const before = await app.evaluate(({ webContents }) => webContents.getAllWebContents().length);
    expect(await main.evaluate(() => window.open('app://grimoire/index.html') === null)).toBe(true);
    await main.evaluate(() => {
      const w = document.createElement('webview');
      w.setAttribute('src', 'app://grimoire/index.html');
      document.body.append(w);
    });
    await settle(1000);
    expect(await app.evaluate(({ webContents }) => webContents.getAllWebContents().length)).toBe(before);
    expect(await alive(app)).toBe(1);
  });

  it('denies every permission a page asks for or checks', async () => {
    // Electron grants most of these by default; nothing else in the app refuses them.
    const answers = await main.evaluate(async () => {
      const state = async (name: string) => { try { return (await navigator.permissions.query({ name: name as PermissionName })).state; } catch (e) { return `error ${(e as Error).name}`; } };
      const media = await navigator.mediaDevices.getUserMedia({ audio: true }).then(() => 'granted', (e) => e.name);
      const notify = await Notification.requestPermission();
      const where = await new Promise((r) => navigator.geolocation.getCurrentPosition(() => r('granted'), (e) => r(e.code), { timeout: 3000 }));
      const clip = await navigator.clipboard.readText().then(() => 'granted', (e) => e.name);
      return { media, notify, where, clip, camera: await state('camera'), microphone: await state('microphone'), geolocation: await state('geolocation'), notifications: await state('notifications') };
    });
    // A computer with no microphone answers NotFoundError before any permission is asked: either
    // way nothing is granted, and the permission states show the refusal itself.
    expect(['NotAllowedError', 'NotFoundError']).toContain(answers.media);
    expect({ ...answers, media: undefined }).toEqual({ media: undefined, notify: 'denied', where: 1, clip: 'NotAllowedError', camera: 'denied', microphone: 'denied', geolocation: 'denied', notifications: 'denied' });
  });

  it('lets no request leave a page that has no content policy at all', async () => {
    // A window of the app's own session with no policy: only the request filter stands between
    // it and the network.
    hits.length = 0;
    const result = await app.evaluate(async ({ BrowserWindow }, o) => {
      const w = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } });
      const html = `<img src="${o}/img"><script>
        fetch('${o}/fetch').then(() => document.title = 'fetched', () => document.title = 'blocked');
        try { new WebSocket('${o.replace('http', 'ws')}/ws'); } catch (e) {}
        new Image().src = '${o}/image';
      </script>`;
      await w.loadURL('data:text/html,' + encodeURIComponent(html));
      await new Promise((r) => setTimeout(r, 1500));
      const title = w.webContents.getTitle();
      w.destroy();
      return title;
    }, origin);
    expect(result).toBe('blocked');
    expect(hits).toEqual([]);
  }, 20_000);

  it('lets no request leave the grimoire window either', async () => {
    hits.length = 0;
    await main.evaluate((o) => {
      const img = document.createElement('img');
      img.src = `${o}/img`;
      document.body.append(img);
      fetch(`${o}/fetch`).catch(() => {});
      try { new WebSocket(`${o.replace('http', 'ws')}/ws`); } catch { /* refused */ }
      setTimeout(() => img.remove(), 500);
    }, origin);
    await settle(1500);
    expect(hits).toEqual([]);
  });

  it('still loads the app\'s own files and the grimoire\'s pictures, and leaves out the refused ones', async () => {
    const got = await assets(main);
    expect(got).toEqual({ good: expect.stringMatching(/^\d+x\d+$/), huge: 'refused', damaged: 'refused', missing: 'refused', cursor: expect.stringMatching(/^\d+x\d+$/), theme: 'celestial', music: 'playable', fonts: true, outside: 'not served' });
    expect(got.good).not.toBe('0x0');
  });

  it('still shows the grimoire after all of that', async () => {
    expect(main.url()).toBe('app://grimoire/index.html');
    expect(await main.evaluate(async () => (await (window as any).grimoire.get()).manifest.title)).toBe('Sample Grimoire');
  });
});

describe('the app packed in app.asar, as it ships', () => {
  it('loads its own files and the grimoire\'s pictures from inside the archive', async () => {
    // Packed the way the packager packs it: package.json, dist/, electron/ and the runtime modules.
    const asar = createRequire(require.resolve('@electron/packager'))('@electron/asar');
    const stage = mkdtempSync(join(work, 'stage-'));
    const { cpSync } = await import('node:fs');
    for (const part of ['package.json', 'dist', 'electron', 'node_modules/yauzl', 'node_modules/pend']) cpSync(join(ROOT, part), join(stage, part), { recursive: true });
    const packed = join(work, 'app.asar');
    await asar.createPackage(stage, packed);
    const { app, launcher } = await launch(GOOD, packed);
    try {
      expect(await app.evaluate(({ app: a }) => a.getAppPath())).toBe(packed);
      const opened = app.waitForEvent('window');
      expect(await launcher.evaluate(() => (window as any).grimoire.open('celestial'))).toEqual({ ok: true });
      const main = await opened;
      await main.waitForURL('app://grimoire/index.html');
      const got = await assets(main);
      expect(got).toEqual({ good: expect.stringMatching(/^\d+x\d+$/), huge: 'refused', damaged: 'refused', missing: 'refused', cursor: expect.stringMatching(/^\d+x\d+$/), theme: 'celestial', music: 'playable', fonts: true, outside: 'not served' });
    } finally {
      await app.close();
    }
  }, 90_000);
});

describe('a refused grimoire', () => {
  it('leaves the launcher working: the next good file opens', async () => {
    const { app, launcher } = await launch(BAD);
    try {
      const init = await launcher.evaluate(() => (window as any).grimoire.init());
      expect(init.last.error).toBe('This .grim contains a link to another file, which a grimoire cannot hold.');
      expect(await launcher.evaluate(() => (window as any).grimoire.open('celestial'))).toEqual({ error: 'Choose a .grim first.' });
      // Choosing a file: the system's file dialog answers with the good one.
      await app.evaluate(({ dialog }, file) => { dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [file] })) as typeof dialog.showOpenDialog; }, GOOD);
      expect((await launcher.evaluate(() => (window as any).grimoire.choose())).title).toBe('Sample Grimoire');
      const opened = app.waitForEvent('window');
      expect(await launcher.evaluate(() => (window as any).grimoire.open('celestial'))).toEqual({ ok: true });
      const main = await opened;
      await main.waitForURL('app://grimoire/index.html');
      expect(await main.evaluate(async () => (await (window as any).grimoire.get()).manifest.title)).toBe('Sample Grimoire');
    } finally {
      await app.close();
    }
  }, 60_000);
});
