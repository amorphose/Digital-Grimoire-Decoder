// Electron main process. A small launcher window opens first; once a .grim is chosen and
// passes its checks, it closes and the full-screen grimoire window opens. Both windows are
// served the built app over a private app:// scheme, and the open grimoire's pictures over
// grim://. No remote content is ever loaded.
const { app, BrowserWindow, protocol, ipcMain, Menu, dialog, nativeTheme, session } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const grim = require('./grim.cjs');
const guard = require('./guard.cjs');

// A packaged app takes no remote debugger: started with such a switch, it quits at once.
if (app.isPackaged && guard.DEBUG_SWITCHES.some((s) => app.commandLine.hasSwitch(s))) app.exit(1);

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
  { scheme: 'grim', privileges: { standard: true, secure: true } },
]);

const root = path.join(__dirname, '..', 'dist');
const FALLBACK_THEME = 'celestial';

let launcher = null;
let main = null;
let chosen = null; // { file, manifest } picked in the launcher, not yet opened
let grimoire = null; // the open grimoire
let theme = null;

// The last opened file and the sound levels are remembered in the app's own data folder, never in the repo.
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
function loadSettings() {
  try { return JSON.parse(fs.readFileSync(settingsFile(), 'utf8')); } catch { return {}; }
}
function saveSettings(settings) {
  try {
    fs.mkdirSync(path.dirname(settingsFile()), { recursive: true });
    fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 1));
  } catch (err) {
    console.warn('Could not save settings:', err.message);
  }
}

// The sound menu's levels: each a number from 0 to 1 (100% when missing or not one), and mute.
function cleanAudio(raw) {
  const o = raw && typeof raw === 'object' ? raw : {};
  const level = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1 ? v : 1);
  return { music: level(o.music), ambience: level(o.ambience), effects: level(o.effects), muted: o.muted === true };
}

function themes() {
  const dir = path.join(root, 'themes');
  const found = [];
  for (const id of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
    try {
      const def = JSON.parse(fs.readFileSync(path.join(dir, id, 'theme.json'), 'utf8'));
      if (def.id === id && typeof def.name === 'string') found.push({ id, name: def.name });
    } catch { /* not a theme */ }
  }
  return found;
}

/** What the launcher shows about a file: its name and title, or why it can't be opened. */
async function describe(file) {
  const name = path.basename(file);
  if (!fs.existsSync(file)) return { name, error: 'This file can no longer be found.' };
  try {
    const manifest = await grim.peek(file);
    chosen = { file, manifest };
    return { name, title: manifest.title, version: manifest.version ?? null, defaultTheme: manifest.defaultTheme };
  } catch (err) {
    return { name, error: err instanceof grim.GrimError ? err.message : 'This file could not be read.' };
  }
}

const secure = {
  preload: path.join(__dirname, 'preload.cjs'),
  contextIsolation: true,
  nodeIntegration: false,
  sandbox: true,
  webviewTag: false,
  // Developer tools only while developing (npm start); never in the packaged app.
  devTools: !app.isPackaged,
};

// Every page the app ever makes, in any window or frame, stays where it is (guard.cjs).
app.on('web-contents-created', (_e, contents) => guard.guardContents(contents));

function showWhenReady(win) {
  win.once('ready-to-show', () => win.show());
}

function createLauncher() {
  launcher = new BrowserWindow({
    width: 520,
    height: 600,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    frame: false,
    center: true,
    backgroundColor: '#0b0a14',
    show: false,
    title: 'Open Grimoire',
    webPreferences: secure,
  });
  showWhenReady(launcher);
  launcher.loadURL('app://grimoire/launcher.html');
  launcher.on('closed', () => { launcher = null; });
}

function createMain() {
  main = new BrowserWindow({
    fullscreen: true,
    frame: false,
    backgroundColor: '#000000',
    show: false,
    title: grimoire.manifest.title,
    autoHideMenuBar: true,
    webPreferences: { ...secure, autoplayPolicy: 'no-user-gesture-required' },
  });
  showWhenReady(main);
  main.loadURL('app://grimoire/index.html');
  main.on('closed', () => { main = null; });
}

// A message is answered only when it comes from the page that may send it (guard.cjs).
const fromLauncher = (e) => guard.fromPage(launcher, 'launcher.html')(e);
const fromMain = (e) => guard.fromPage(main, 'index.html')(e);

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  // Before any window: no permissions, and no request leaves the app (guard.cjs). The app uses
  // only this session.
  guard.lockSession(session.defaultSession, { devTools: !app.isPackaged });
  // The themes are painted for one look, so the pages always see a light scheme. A picture made
  // to switch for dark mode (a drawing in dark ink that turns pale) stays dark on the parchment.
  nativeTheme.themeSource = 'light';

  protocol.handle('app', (req) => {
    // Serve only files inside dist/: a request that resolves outside it is refused.
    const file = guard.appFile(root, req.url);
    if (!file) return new Response('Not found', { status: 404 });
    // Read through a session of its own that no page uses: the pages' session refuses file://.
    return session.fromPartition('app-files').fetch(pathToFileURL(file).toString());
  });

  // grim://grimoire/<path in the bundle>: pictures from the open grimoire, read from the ZIP.
  protocol.handle('grim', async (req) => {
    const name = guard.grimName(req.url);
    if (!grimoire || !name) return new Response('Not found', { status: 404 });
    try {
      const image = await grimoire.image(name);
      if (!image) return new Response('Not found', { status: 404 });
      // A picture is only ever a picture: nothing in it may run or load anything (an SVG's own
      // styles are allowed, since its drawing may need them), and its type is never guessed.
      return new Response(image.data, { headers: {
        'content-type': image.type,
        'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'",
        'x-content-type-options': 'nosniff',
      } });
    } catch {
      return new Response('Not found', { status: 404 });
    }
  });

  ipcMain.handle('launcher:init', async (e) => {
    if (!fromLauncher(e)) return null;
    const last = loadSettings().lastFile;
    return { themes: themes(), last: typeof last === 'string' ? await describe(last) : null };
  });

  ipcMain.handle('launcher:choose', async (e) => {
    if (!fromLauncher(e)) return null;
    const result = await dialog.showOpenDialog(launcher, {
      title: 'Choose a grimoire',
      filters: [{ name: 'Grimoire', extensions: ['grim'] }],
      properties: ['openFile'],
    });
    if (result.canceled || !result.filePaths.length) return null;
    chosen = null;
    return describe(result.filePaths[0]);
  });

  ipcMain.handle('launcher:open', async (e, choice) => {
    if (!fromLauncher(e)) return { error: 'Not allowed.' };
    if (!chosen) return { error: 'Choose a .grim first.' };
    const ids = themes().map((t) => t.id);
    const wanted = choice && typeof choice.theme === 'string' ? choice.theme : chosen.manifest.defaultTheme;
    theme = ids.includes(wanted) ? wanted : FALLBACK_THEME;
    try {
      grimoire = await grim.open(chosen.file);
    } catch (err) {
      return { error: err instanceof grim.GrimError ? err.message : 'This file could not be read.' };
    }
    saveSettings({ ...loadSettings(), lastFile: chosen.file });
    createMain();
    main.once('ready-to-show', () => launcher?.close());
    return { ok: true };
  });

  ipcMain.on('launcher:cancel', (e) => { if (fromLauncher(e)) app.quit(); });

  ipcMain.handle('grimoire:get', (e) => {
    if (!fromMain(e) || !grimoire) return null;
    return { manifest: grimoire.manifest, database: grimoire.database, theme };
  });

  ipcMain.handle('grimoire:audio-get', (e) => (fromMain(e) ? cleanAudio(loadSettings().audio) : null));
  // Kept with the app's other settings, which stay as they are.
  ipcMain.on('grimoire:audio-set', (e, levels) => { if (fromMain(e)) saveSettings({ ...loadSettings(), audio: cleanAudio(levels) }); });
  ipcMain.on('grimoire:audio-set-now', (e, levels) => {
    if (fromMain(e)) saveSettings({ ...loadSettings(), audio: cleanAudio(levels) });
    e.returnValue = true;
  });
  ipcMain.on('grimoire:quit', (e) => { if (fromMain(e)) app.quit(); });
  ipcMain.on('grimoire:toggle-fullscreen', (e) => { if (fromMain(e)) main.setFullScreen(!main.isFullScreen()); });

  createLauncher();
});

app.on('window-all-closed', () => app.quit());
app.on('will-quit', () => grimoire?.close());
