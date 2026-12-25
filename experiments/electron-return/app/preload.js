'use strict';
// FlexTerm Electron spike preload. Exposes the minimal bridge the research
// shims need. sandbox: true, contextIsolation: true, nodeIntegration: false.
const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('__flextermElectron', {
  platform: process.platform,
  invoke: (cmd, args) => ipcRenderer.invoke('flexterm:invoke', cmd, args),
  // Channel-style streaming: main sends (channelId, payload) on one channel
  // and the renderer routes by id. One listener for the app's lifetime.
  onChannel: (cb) => {
    ipcRenderer.on('flexterm:channel', (_event, channelId, payload) => {
      try { cb(channelId, payload); } catch (e) { console.error('channel cb failed', e); }
    });
  },
  onEvent: (cb) => {
    ipcRenderer.on('flexterm:event', (_event, evt) => {
      try { cb(evt); } catch (e) { console.error('event cb failed', e); }
    });
  },
  // Electron >= 32 path resolution for dropped File objects (File.path removed).
  getPathForFile: (file) => {
    try { return webUtils.getPathForFile(file); } catch { return ''; }
  },
});
