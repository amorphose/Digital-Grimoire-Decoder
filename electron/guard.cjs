// The rules that keep the pages inside the app: which files the app:// and grim:// schemes may
// serve, which messages the main process answers and from where, where pages may go, what
// they may ask for, and which requests they may make. Electron calls these; the plain rules
// are kept apart from it so the tests can check them without Electron.
const path = require('node:path');

/** The file inside `root` an app:// URL names, or null when it names none or leads outside. */
function appFile(root, url) {
  let pathname;
  try { pathname = decodeURIComponent(new URL(url).pathname); } catch { return null; }
  if (pathname.includes('\0')) return null;
  const file = path.join(root, pathname);
  const rel = path.relative(root, file);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return null;
  return file;
}

/** The bundle entry a grim:// URL names, or null. Entries are looked up by exact name only. */
function grimName(url) {
  try {
    const name = decodeURIComponent(new URL(url).pathname).replace(/^\/+/, '');
    return name && !name.includes('\0') ? name : null;
  } catch {
    return null;
  }
}

// The only schemes a page's requests may use: the app's own files, the open grimoire's
// pictures, and data the page made itself. Nothing reaches the network.
const ALLOWED = new Set(['app:', 'grim:', 'data:', 'blob:']);
function allowedRequest(url, { devTools = false } = {}) {
  try {
    const { protocol } = new URL(url);
    // While developing, the developer tools load their own pages too.
    return ALLOWED.has(protocol) || (devTools && protocol === 'devtools:');
  } catch {
    return false;
  }
}

/**
 * Whether an IPC message comes from `page` (launcher.html or index.html) in `win`: sent by
 * that window, from its top frame, with that page loaded there.
 */
function fromPage(win, page) {
  return (e) => Boolean(
    win && !win.isDestroyed?.() && e.sender === win.webContents
    && e.senderFrame && e.senderFrame === e.sender.mainFrame
    && e.senderFrame.url === `app://grimoire/${page}`,
  );
}

/** Keeps a page where it is: no navigation in any frame, no redirects, no windows, no webviews. */
function guardContents(contents) {
  contents.on('will-navigate', (e) => e.preventDefault());
  contents.on('will-frame-navigate', (e) => e.preventDefault());
  contents.on('will-redirect', (e) => e.preventDefault());
  contents.on('will-attach-webview', (e) => e.preventDefault());
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
}

/** Refuses every permission a page could ask for, and every request outside the app. */
function lockSession(session, { devTools = false } = {}) {
  session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  session.setPermissionCheckHandler(() => false);
  session.setDevicePermissionHandler(() => false);
  session.webRequest.onBeforeRequest((details, callback) => callback({ cancel: !allowedRequest(details.url, { devTools }) }));
}

// Switches that would open the app to a debugger from outside. A packaged app refuses them.
const DEBUG_SWITCHES = ['remote-debugging-port', 'remote-debugging-pipe', 'remote-debugging-address', 'remote-allow-origins'];

module.exports = { appFile, grimName, allowedRequest, fromPage, guardContents, lockSession, DEBUG_SWITCHES };
