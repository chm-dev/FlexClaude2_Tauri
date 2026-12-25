// Re-creates `window.electronAPI` on top of Tauri's invoke()/Channel, so the
// renderer keeps calling the Electron API names unchanged (porting plan §3.2).
import { invoke, Channel } from '@tauri-apps/api/core';

// `terminal-data` is keyed by terminal id: a chunk is delivered only to its
// owning terminal's listeners, instead of fanning out to every terminal and
// relying on each handler's `id !== terminalId` early-return (O(N) callbacks
// per chunk). `terminal-exit` keeps the broadcast set — exits are rare and
// the handler's id check is the routing there.
const terminalDataListeners = new Map(); // terminalId -> Set<cb>
const listeners = { 'terminal-exit': new Set() };
const live = new Map(); // terminalId -> { data, exit } to keep refs alive

// Terminal output arrives base64-encoded (see session.rs): Tauri's channel
// would deliver raw bytes as a JSON array of byte literals — parsed by V8
// one number at a time — which made output visibly laggy. `fromBase64` is
// native; the loop is a fallback for older runtimes.
const decodeBase64 =
  typeof Uint8Array.fromBase64 === 'function'
    ? (b64) => Uint8Array.fromBase64(b64)
    : (b64) => {
        const bin = atob(b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        return bytes;
      };

window.electronAPI = {
  // `sinceMs`: unix ms of this terminal's last persisted scrollback capture
  // (R12 handshake). When the PTY survives a page reload, the backend replays
  // everything produced after this timestamp so the gap in the DOM is filled.
  // `null` (no stored entry) replays nothing.
  // `cwd` (F1): spawn directory inherited from another terminal — passed by
  // App.jsx when splitting or adding a tab from an existing terminal. The
  // backend ignores it (spawns in home) when null or not a directory.
  createTerminal(terminalId, shellId, sinceMs = null, cwd = null) {
    const data = new Channel();
    data.onmessage = (b64) => {
      const bytes = decodeBase64(b64); // base64 string -> Uint8Array
      const cbs = terminalDataListeners.get(terminalId);
      if (cbs) for (const cb of cbs) cb(terminalId, bytes);
    };
    const exit = new Channel();
    // F5: the event fires only for unexpected exits — explicit closes set the
    // backend `closing` flag, which suppresses it (session.rs `emit_exit`).
    // `ExitEvent` carries the shell's exit code (camelCase, null when
    // unknown); pass it through so App can show it in the exit toast.
    exit.onmessage = (payload) => {
      live.delete(terminalId);
      for (const cb of listeners['terminal-exit']) cb(terminalId, payload?.exitCode ?? null);
    };
    live.set(terminalId, { data, exit });
    return invoke('create_terminal', { terminalId, shellId, onData: data, onExit: exit, sinceMs, cwd });
  },
  // F1: cwd a terminal has reported via OSC 7 (null when unknown), for a
  // split or new tab to inherit.
  getTerminalCwd: (terminalId) => invoke('get_terminal_cwd', { terminalId }),
  writeTerminal: (terminalId, data) => invoke('write_terminal', { terminalId, data }),
  // F3: OS-clipboard read/write through Rust — `navigator.clipboard.readText()`
  // hangs in this WebView2, and `writeText()`'s grant on a key gesture is not
  // assumed on WebKitGTK, so copy goes through the native command first and
  // only falls back to the web API when it reports failure (see
  // TerminalComponent's copySelection). Both resolve to `{success, ...}` and
  // never reject.
  readClipboardText: () => invoke('read_clipboard_text'),
  writeClipboardText: (text) => invoke('write_clipboard_text', { text }),
  resizeTerminal: (terminalId, cols, rows) => invoke('resize_terminal', { terminalId, cols, rows }),
  closeTerminal: (terminalId) => {
    // The exit channel never fires for an explicit close (plan §3.3), so the
    // Channel refs have to be dropped here or they leak one per closed tab.
    live.delete(terminalId);
    return invoke('close_terminal', { terminalId });
  },
  getAvailableShells: () => invoke('get_available_shells'),

  // P7 (plan §7): per-terminal scrollback files under the app config dir
  // (`commands/history.rs`) — replaced the localStorage store. `payload` is
  // the renderer's `{t, v, lines}` envelope, stored verbatim (backend stores
  // opaquely, like `save_layout`). `loadTerminalHistory` resolves to
  // `{success:true, exists:false}` with **no** `payload` key when nothing is
  // stored (the `load_layout` convention) and `{..., exists:true, payload}`
  // otherwise. `deleteTerminalHistory` is idempotent — the tab-close cleanup
  // calls it unconditionally.
  saveTerminalHistory: (terminalId, payload) =>
    invoke('save_terminal_history', { terminalId, payload }),
  loadTerminalHistory: (terminalId) => invoke('load_terminal_history', { terminalId }),
  deleteTerminalHistory: (terminalId) => invoke('delete_terminal_history', { terminalId }),

  // F11: custom shell profiles (plan §7 F11) — user-defined
  // `{id, name, executable, args}` records under config.json's revived
  // `shells` key. `getCustomShells` returns the raw records (the Settings
  // editor edits those; built-ins are never included); `saveShells` replaces
  // the whole list and resolves to the normalised records (missing ids are
  // assigned backend-side). `get_available_shells` above already lists the
  // profiles alongside the built-ins for the pickers.
  getCustomShells: () => invoke('get_custom_shells'),
  saveShells: (shells) => invoke('save_shells', { shells }),

  // F9: file-backed editor tabs (plan §7 F9). Plain path args, the usual
  // `{success,...}` envelope (commands/files.rs). `readTextFile` returns
  // `content` (UTF-8 only — binary files fail); `writeTextFile` creates
  // missing parent directories.
  readTextFile: (path) => invoke('read_text_file', { path }),
  writeTextFile: (path, content) => invoke('write_text_file', { path, content }),
  // F15: reveal a file-backed tab's file in Windows Explorer
  // (`explorer /select,<path>`); the editor's "Open File location" menu
  // item calls this. Usual `{success,...}` envelope — Explorer's own exit
  // code is never surfaced (it is non-zero even on success).
  revealFileInExplorer: (path) => invoke('reveal_file_in_explorer', { path }),
  // Open a *directory* in Windows Explorer (`explorer "<path>"`) — the
  // terminal context menu's "Open current path in Explorer" and the
  // status-bar folder icon. Same envelope / fire-and-forget semantics as
  // revealFileInExplorer; the backend rejects non-directories.
  openPathInExplorer: (path) => invoke('open_path_in_explorer', { path }),
  // F14: external-change detection for file-backed editor tabs. Resolves to
  // `{success:true, mtimeMs}` (last-modified time, ms since the Unix epoch)
  // or `{success:false, error}`. The editor records this when a tab opens and
  // re-records it after its own Save, then polls: a differing mtime means the
  // file changed on disk since the buffer was loaded (star + close alert).
  getFileMtime: (path) => invoke('get_file_mtime', { path }),
  // Keyed by terminal id (see `terminalDataListeners` above). Returns the
  // callback so the caller can pass it back to `removeListener` on unmount.
  onTerminalData(terminalId, cb) {
    let cbs = terminalDataListeners.get(terminalId);
    if (!cbs) terminalDataListeners.set(terminalId, (cbs = new Set()));
    cbs.add(cb);
    return cb;
  },
  onTerminalExit(cb) { listeners['terminal-exit'].add(cb); return cb; },
  // For `terminal-data`, pass the terminal id so only that terminal's bucket
  // is touched (empty buckets are pruned); without an id, scan every bucket
  // (cold path — unmount only). Other channels keep the Set semantics.
  removeListener(channel, listener, terminalId) {
    if (channel === 'terminal-data') {
      if (terminalId !== undefined) {
        const cbs = terminalDataListeners.get(terminalId);
        if (cbs) {
          cbs.delete(listener);
          if (cbs.size === 0) terminalDataListeners.delete(terminalId);
        }
      } else {
        for (const [id, cbs] of terminalDataListeners) {
          cbs.delete(listener);
          if (cbs.size === 0) terminalDataListeners.delete(id);
        }
      }
      return;
    }
    listeners[channel]?.delete(listener);
  },
  removeAllListeners(channel) {
    if (channel === 'terminal-data') { terminalDataListeners.clear(); return; }
    listeners[channel]?.clear();
  },
  windowControl: (action) => invoke('window_control', { action }),

  // Layout persistence (plan §3.1 rows 6-7). The layout is a JSON *object*:
  // `App.jsx` passes `model.toJson()` straight through and Rust stores it
  // verbatim under the Electron `layout` key, debouncing the disk write.
  // Commands never reject, so `App.jsx`'s un-caught `saveLayout` calls stay
  // safe. `loadLayout` resolves to `{success:true}` with **no** `layoutJson`
  // key when nothing is stored — that absence is what drives App's
  // default-layout fallback (App.jsx:93).
  saveLayout: (layoutJson) => invoke('save_layout', { layoutJson }),
  loadLayout: () => invoke('load_layout'),

  // Named layout presets (plan §7 F10). `presets` is a map of name → layout
  // object; `savePreset` overwrites a same-named preset (documented
  // decision). Applying is renderer-side: App.jsx feeds the preset's layout
  // through the same path as the startup `loadLayout`.
  listPresets: () => invoke('list_presets'),
  savePreset: (name, layoutJson) => invoke('save_preset', { name, layoutJson }),
  deletePreset: (name) => invoke('delete_preset', { name }),

  // Application preferences (plan §7 backlog, D23). All three resolve to
  // `{success:true, settings}` / `{success:true, shortcut}` or
  // `{success:false, error}` and never reject. `saveSettings` takes a partial
  // (camelCase) patch; `setQuakeShortcut` re-registers the global hotkey and
  // only persists once the new binding is live.
  getSettings: () => invoke('get_settings'),
  saveSettings: (patch) => invoke('save_settings', { patch }),
  setQuakeShortcut: (shortcut) => invoke('set_quake_shortcut', { shortcut }),
  // Post-M6: dynamic quake-window height. `delta` is in percentage points
  // (+5/-5 from the quakeHeightUp/Down shortcuts); the command clamps to
  // 10–100, persists through the debounced writer, live-resizes the window
  // when visible, and resolves to `{success:true, quakeHeightPercent}`.
  adjustQuakeHeight: (delta) => invoke('adjust_quake_height', { delta }),
};
