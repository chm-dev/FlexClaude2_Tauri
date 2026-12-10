// Re-creates `window.electronAPI` on top of Tauri's invoke()/Channel, so the
// renderer keeps calling the Electron API names unchanged (porting plan §3.2).
import { invoke, Channel } from '@tauri-apps/api/core';

const listeners = { 'terminal-data': new Set(), 'terminal-exit': new Set() };
const live = new Map(); // terminalId -> { data, exit } to keep refs alive

window.electronAPI = {
  createTerminal(terminalId, shellId) {
    const data = new Channel();
    data.onmessage = (buf) => {
      const bytes = new Uint8Array(buf); // ArrayBuffer -> Uint8Array
      for (const cb of listeners['terminal-data']) cb(terminalId, bytes);
    };
    const exit = new Channel();
    exit.onmessage = () => {
      live.delete(terminalId);
      for (const cb of listeners['terminal-exit']) cb(terminalId);
    };
    live.set(terminalId, { data, exit });
    return invoke('create_terminal', { terminalId, shellId, onData: data, onExit: exit });
  },
  writeTerminal: (terminalId, data) => invoke('write_terminal', { terminalId, data }),
  resizeTerminal: (terminalId, cols, rows) => invoke('resize_terminal', { terminalId, cols, rows }),
  closeTerminal: (terminalId) => {
    // The exit channel never fires for an explicit close (plan §3.3), so the
    // Channel refs have to be dropped here or they leak one per closed tab.
    live.delete(terminalId);
    return invoke('close_terminal', { terminalId });
  },
  getAvailableShells: () => invoke('get_available_shells'),
  onTerminalData(cb) { listeners['terminal-data'].add(cb); return cb; },
  onTerminalExit(cb) { listeners['terminal-exit'].add(cb); return cb; },
  removeListener(channel, listener) { listeners[channel]?.delete(listener); },
  removeAllListeners(channel) { listeners[channel]?.clear(); },
  windowControl: (action) => invoke('window_control', { action }),

  // M2 — not ported yet. Resolving rather than invoking keeps `App.jsx`'s
  // un-caught `saveLayout` calls from turning into unhandled rejections, and
  // an empty `loadLayout` makes App fall through to its default layout.
  // Contract when M2 lands: `layoutJson` is a JSON *object*, and a missing
  // stored layout means the key is simply absent from the result.
  saveLayout: () => Promise.resolve({ success: true }),
  loadLayout: () => Promise.resolve({ success: true }),
};
