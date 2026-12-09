// The only bridge between the pages and the system. The launcher can ask to choose and open
// a .grim; the grimoire window can get the open grimoire, quit, toggle full screen, and read and
// keep its sound levels.
// Neither page ever names a file path: the main process keeps those to itself.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('grimoire', {
  // launcher
  init: () => ipcRenderer.invoke('launcher:init'),
  choose: () => ipcRenderer.invoke('launcher:choose'),
  open: (theme) => ipcRenderer.invoke('launcher:open', { theme: String(theme) }),
  cancel: () => ipcRenderer.send('launcher:cancel'),
  // grimoire window
  get: () => ipcRenderer.invoke('grimoire:get'),
  quit: () => ipcRenderer.send('grimoire:quit'),
  toggleFullscreen: () => ipcRenderer.send('grimoire:toggle-fullscreen'),
  audioLevels: () => ipcRenderer.invoke('grimoire:audio-get'),
  saveAudioLevels: (levels) => ipcRenderer.send('grimoire:audio-set', levels),
  // Waits until they are written: used as the window closes, so nothing waiting is lost.
  saveAudioLevelsNow: (levels) => { ipcRenderer.sendSync('grimoire:audio-set-now', levels); },
});
