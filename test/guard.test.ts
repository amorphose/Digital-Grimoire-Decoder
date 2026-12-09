// The main process's rules (electron/guard.cjs), checked without Electron: what app:// and
// grim:// may serve, which requests may leave a page, which messages are answered, and that
// the navigation and permission handlers refuse everything. test-electron/ checks the same
// rules inside the running app.
import { createRequire } from 'node:module';
import { EventEmitter } from 'node:events';
import { join, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const guard = createRequire(import.meta.url)('../electron/guard.cjs');
const root = join(sep, 'app', 'dist');

describe('app:// files', () => {
  it('serves files inside the app folder', () => {
    expect(guard.appFile(root, 'app://grimoire/index.html')).toBe(join(root, 'index.html'));
    expect(guard.appFile(root, 'app://grimoire/themes/celestial/theme.json')).toBe(join(root, 'themes', 'celestial', 'theme.json'));
    expect(guard.appFile(root, 'app://grimoire/a%20b.png')).toBe(join(root, 'a b.png'));
  });

  it('never leads out of it, however the way out is spelled', () => {
    // Each either names a file inside the folder (a URL's own dots are resolved within it) or nothing.
    for (const url of [
      'app://grimoire/%2e%2e/secret.txt', 'app://grimoire/..%2fsecret.txt', 'app://grimoire/..%2F..%2Fetc%2Fhosts',
      'app://grimoire/%2e%2e%5csecret.txt', 'app://grimoire/a/%2e%2e/%2e%2e/%2e%2e/secret.txt', 'app://grimoire/%2e%2e%2f%2e%2e%2fsecret.txt',
    ]) {
      const file = guard.appFile(root, url);
      expect(file === null || file.startsWith(root + sep), `${url} -> ${file}`).toBe(true);
    }
  });

  it('serves nothing for the folder itself, a broken escape or a nul', () => {
    for (const url of ['app://grimoire/', 'app://grimoire/index.html%00.png', 'app://grimoire/%E0%A4%A', 'app://grimoire/%', 'not a url']) {
      expect(guard.appFile(root, url), url).toBeNull();
    }
  });
});

describe('grim:// pictures', () => {
  it('names the bundle entry, by exact name', () => {
    expect(guard.grimName('grim://grimoire/alchemy/images/gold.png')).toBe('alchemy/images/gold.png');
    // A URL's own dots resolve within the bundle, and a name is then looked up exactly as it is
    // (hostile-grim.test.ts: no entry is reached by any other spelling).
    expect(guard.grimName('grim://grimoire/%2e%2e/alchemy/a.png')).toBe('alchemy/a.png');
    expect(guard.grimName('grim://grimoire/..%2f..%2fa.png')).toBe('../../a.png');
  });

  it('gives nothing for an empty, broken or nul-bearing name', () => {
    for (const url of ['grim://grimoire/', 'grim://grimoire/%E0%A4%A', 'grim://grimoire/a%00.png', '::']) expect(guard.grimName(url), url).toBeNull();
  });
});

describe('requests', () => {
  it('lets a page reach only the app, the open grimoire and its own data', () => {
    for (const url of ['app://grimoire/index.html', 'grim://grimoire/a.png', 'data:image/png;base64,AA', 'blob:app://grimoire/1234']) {
      expect(guard.allowedRequest(url), url).toBe(true);
    }
    for (const url of ['https://example.com/', 'http://127.0.0.1:8080/x', 'ws://example.com/', 'wss://example.com/', 'file:///etc/hosts',
      'ftp://example.com/', 'chrome-extension://x/y', 'javascript:alert(1)', 'devtools://devtools/bundled/inspector.html', 'nonsense']) {
      expect(guard.allowedRequest(url), url).toBe(false);
    }
  });

  it('lets the developer tools load their own pages only while developing', () => {
    expect(guard.allowedRequest('devtools://devtools/bundled/inspector.html', { devTools: true })).toBe(true);
    expect(guard.allowedRequest('https://example.com/', { devTools: true })).toBe(false);
  });
});

describe('messages', () => {
  const frame = (url: string) => ({ url });
  const window = (url: string) => {
    const mainFrame = frame(url);
    return { webContents: { mainFrame }, isDestroyed: () => false };
  };

  it('answers only the page meant to send it, from its own top frame', () => {
    const launcher = window('app://grimoire/launcher.html');
    const main = window('app://grimoire/index.html');
    const ok = guard.fromPage(main, 'index.html');
    expect(ok({ sender: main.webContents, senderFrame: main.webContents.mainFrame })).toBe(true);
    // Another window, a subframe, another page, no frame at all, or a closed window: refused.
    expect(ok({ sender: launcher.webContents, senderFrame: launcher.webContents.mainFrame })).toBe(false);
    expect(ok({ sender: main.webContents, senderFrame: frame('app://grimoire/index.html') })).toBe(false);
    const wandered = window('app://grimoire/launcher.html');
    expect(guard.fromPage(wandered, 'index.html')({ sender: wandered.webContents, senderFrame: wandered.webContents.mainFrame })).toBe(false);
    expect(ok({ sender: main.webContents, senderFrame: null })).toBe(false);
    expect(guard.fromPage(null, 'index.html')({ sender: main.webContents, senderFrame: main.webContents.mainFrame })).toBe(false);
    const closed = { ...main, isDestroyed: () => true };
    expect(guard.fromPage(closed, 'index.html')({ sender: main.webContents, senderFrame: main.webContents.mainFrame })).toBe(false);
  });
});

describe('the handlers it installs', () => {
  it('stops every navigation, redirect and webview, and denies every new window', () => {
    const contents = Object.assign(new EventEmitter(), { opener: null as null | (() => unknown), setWindowOpenHandler(f: () => unknown) { this.opener = f; } });
    guard.guardContents(contents);
    for (const event of ['will-navigate', 'will-frame-navigate', 'will-redirect', 'will-attach-webview']) {
      let prevented = false;
      contents.emit(event, { preventDefault: () => { prevented = true; } });
      expect(prevented, event).toBe(true);
    }
    expect(contents.opener!()).toEqual({ action: 'deny' });
  });

  it('denies every permission, asked or checked, and cancels requests outside the app', () => {
    const got: Record<string, (...a: any[]) => unknown> = {};
    const session = {
      setPermissionRequestHandler: (f: any) => { got.request = f; },
      setPermissionCheckHandler: (f: any) => { got.check = f; },
      setDevicePermissionHandler: (f: any) => { got.device = f; },
      webRequest: { onBeforeRequest: (f: any) => { got.before = f; } },
    };
    guard.lockSession(session);
    for (const permission of ['media', 'geolocation', 'notifications', 'clipboard-read', 'fullscreen', 'pointerLock', 'openExternal']) {
      let answer: unknown;
      got.request(null, permission, (a: unknown) => { answer = a; });
      expect(answer, permission).toBe(false);
      expect(got.check(null, permission), permission).toBe(false);
    }
    expect(got.device({ deviceType: 'usb' })).toBe(false);
    const decide = (url: string) => { let r: any; got.before({ url }, (x: unknown) => { r = x; }); return r.cancel; };
    expect(decide('app://grimoire/index.html')).toBe(false);
    expect(decide('https://example.com/')).toBe(true);
    expect(decide('file:///etc/hosts')).toBe(true);
    expect(decide('devtools://devtools/x')).toBe(true);
  });

  it('names every remote-debugging switch a packaged app refuses', () => {
    expect(guard.DEBUG_SWITCHES).toEqual(expect.arrayContaining(['remote-debugging-port', 'remote-debugging-pipe']));
  });
});
