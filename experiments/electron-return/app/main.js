// FlexTerm Electron spike main process — research-only harness.
//
// A minimal-but-faithful re-implementation of the Tauri backend contract that
// the CURRENT FlexTerm frontend expects (see src/platform/electronAPICompat.js
// and src-tauri/src/commands/*.rs). It exists to measure Electron with the
// current frontend, NOT to be a production main process.
//
// Deliberate scope: no config migration, no SessionReaper, simplified
// custom-shell normalisation, no OSC 7 parsing (cwd from /proc/<pid>/cwd on
// Linux). Where behaviour differs from Tauri it is recorded in the research
// notes as migration cost.
'use strict';

const {
  app, BrowserWindow, ipcMain, dialog, shell, clipboard, globalShortcut,
  Tray, Menu, nativeImage, screen, webContents,
} = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const pty = require('@lydell/node-pty');

// --- isolated config dir ----------------------------------------------------
// Never the live ~/.config/com.flexterm.app. Use --config-dir=<dir> or
// FLEXTERM_ELECTRON_CONFIG; default falls back to a temp dir.
const CONFIG_DIR = (() => {
  const fromArg = process.argv.find((a) => a.startsWith('--config-dir='));
  const dir =
    (fromArg && fromArg.slice('--config-dir='.length)) ||
    process.env.FLEXTERM_ELECTRON_CONFIG ||
    path.join(os.tmpdir(), 'flexterm-electron-spike');
  fs.mkdirSync(dir, { recursive: true });
  return path.resolve(dir);
})();
app.setPath('userData', CONFIG_DIR);
app.setPath('sessionData', path.join(CONFIG_DIR, 'chromium'));
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');

const LOG_FILE = path.join(CONFIG_DIR, 'app.log');
function log(...parts) {
  const line = `${new Date().toISOString()} ${parts.join(' ')}`;
  try { fs.appendFileSync(LOG_FILE, line + '\n'); } catch {}
  try { console.error(line); } catch {}
}

// --- config document ---------------------------------------------------------
const CONFIG_FILE = path.join(CONFIG_DIR, 'config.json');
let doc = {};
try {
  if (fs.existsSync(CONFIG_FILE)) {
    doc = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
    if (!doc || typeof doc !== 'object' || Array.isArray(doc)) doc = {};
  }
} catch (e) {
  log('config: unreadable, starting empty:', e.message);
  doc = {};
}
let writeChain = Promise.resolve();
function persistSync() {
  try {
    const tmp = CONFIG_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(doc, null, 2), 'utf8');
    fs.renameSync(tmp, CONFIG_FILE);
  } catch (e) { log('config: sync write failed:', e.message); }
}
function persist() {
  const snapshot = JSON.stringify(doc, null, 2);
  writeChain = writeChain.then(async () => {
    const tmp = CONFIG_FILE + '.tmp';
    await fs.promises.writeFile(tmp, snapshot, 'utf8');
    await fs.promises.rename(tmp, CONFIG_FILE);
  }).catch((e) => log('config: write failed:', e.message));
  return writeChain;
}

// --- settings -----------------------------------------------------------------
const DEFAULT_SHORTCUTS = {
  toggleTopBar: 'ctrl+t',
  focusNext: 'alt+arrowright',
  focusPrevious: 'alt+arrowleft',
  tabNext: 'ctrl+tab',
  tabPrevious: 'ctrl+shift+tab',
  splitTerminal: 'ctrl+shift+d',
  terminalSearch: 'ctrl+f',
  openSettings: 'ctrl+,',
  closeTab: 'ctrl+w',
  copySelection: 'ctrl+shift+c',
  paste: 'ctrl+v',
  openCommandPalette: 'ctrl+shift+p',
  quakeHeightUp: 'ctrl+alt+arrowdown',
  quakeHeightDown: 'ctrl+alt+arrowup',
};
const DEFAULT_SETTINGS = {
  schemaVersion: 1,
  theme: 'default',
  fontFamily: '"FiraCode Nerd Font",Consolas, "Courier New", monospace',
  fontSize: 14,
  cursorBlink: true,
  defaultShell: null,
  quakeShortcut: 'alt+`',
  quakeEdge: 'top',
  quakeHeightPercent: 50,
  editorMinimap: true,
  shortcuts: { ...DEFAULT_SHORTCUTS },
};
const SETTINGS_KEYS = new Set(Object.keys(DEFAULT_SETTINGS));
function getSettings() {
  const stored = doc.settings && typeof doc.settings === 'object' ? doc.settings : {};
  const merged = { ...DEFAULT_SETTINGS, ...stored };
  merged.shortcuts = { ...DEFAULT_SHORTCUTS, ...(stored.shortcuts || {}) };
  return merged;
}
function setSettings(s) {
  doc.settings = s;
  persist();
}

// --- shells -------------------------------------------------------------------
const RESERVED_SHELL_IDS = new Set(['bash', 'zsh', 'fish', 'sh']);
function isExecutableFile(p) {
  try {
    const st = fs.statSync(p);
    return st.isFile() && (st.mode & 0o111) !== 0;
  } catch { return false; }
}
function findInPath(name) {
  if (name.includes('/')) return isExecutableFile(name) ? name : null;
  for (const dir of (process.env.PATH || '').split(':')) {
    if (!dir) continue;
    const cand = path.join(dir, name);
    if (isExecutableFile(cand)) return cand;
  }
  return null;
}
function shellDef(id, name, executable, args = [], icon = id) {
  return { id, name, executable, args, cwd: '${HOMEPATH}', env: {}, icon };
}
// Unix mirror of src-tauri/src/shells.rs available(): $SHELL first, defaults
// in order, /etc/shells extras, dedupe by id, missing executables filtered.
function availableShells() {
  const out = [];
  const seen = new Set();
  const defaults = [
    shellDef('bash', 'Bash', 'bash'),
    shellDef('zsh', 'Zsh', 'zsh'),
    shellDef('fish', 'Fish', 'fish'),
    shellDef('sh', 'Sh', 'sh'),
  ];
  const push = (s) => {
    if (seen.has(s.id) || !findInPath(s.executable)) return;
    seen.add(s.id);
    out.push(s);
  };
  const envShell = process.env.SHELL;
  if (envShell && fs.existsSync(envShell) && isExecutableFile(envShell)) {
    const base = path.basename(envShell);
    if (base !== 'nologin' && base !== 'false') {
      const def = defaults.find((d) => d.id === base && findInPath(d.executable));
      if (def) push(def);
      else push(shellDef(base, base.charAt(0).toUpperCase() + base.slice(1), envShell));
    }
  }
  for (const d of defaults) push(d);
  try {
    for (const line of fs.readFileSync('/etc/shells', 'utf8').split('\n')) {
      const p = line.trim();
      if (!p || p.startsWith('#') || !p.startsWith('/')) continue;
      const base = path.basename(p);
      if (base === 'nologin' || base === 'false') continue;
      if (!fs.existsSync(p) || !isExecutableFile(p)) continue;
      push(shellDef(base, base.charAt(0).toUpperCase() + base.slice(1), p));
    }
  } catch {}
  return out;
}
function customShells() {
  return Array.isArray(doc.shells) ? doc.shells : [];
}
function availableWithCustom() {
  const out = availableShells();
  const seen = new Set(out.map((s) => s.id));
  for (const c of customShells()) {
    if (seen.has(c.id) || !findInPath(c.executable)) continue;
    seen.add(c.id);
    out.push(shellDef(c.id, c.name, c.executable, c.args || [], c.id));
  }
  return out;
}
function normalizeCustom(input) {
  if (!Array.isArray(input)) throw new Error('shells must be an array');
  const used = new Set([...RESERVED_SHELL_IDS, ...availableShells().map((s) => s.id)]);
  const out = [];
  let next = 1;
  for (const raw of input) {
    const name = String(raw?.name ?? '').trim();
    const executable = String(raw?.executable ?? '').trim();
    if (!name) throw new Error('shell name must not be empty');
    if (!executable) throw new Error('shell executable must not be empty');
    let id = String(raw?.id ?? '').trim();
    if (!id) {
      do { id = `custom-${next++}`; } while (used.has(id));
    } else if (RESERVED_SHELL_IDS.has(id)) {
      throw new Error(`'${id}' is a built-in shell id and cannot be reused`);
    } else if (used.has(id)) {
      throw new Error(`duplicate shell id '${id}'`);
    }
    used.add(id);
    const args = Array.isArray(raw?.args) ? raw.args.map(String) : [];
    out.push({ id, name, executable, args });
  }
  return out;
}
function resolveExecutable(exe) {
  if (exe.includes('/')) return exe;
  return findInPath(exe) || exe;
}

// --- terminals ----------------------------------------------------------------
/** @type {Map<string, {term: any, pid: number, closing: boolean, dataChannel?: string, exitChannel?: string}>} */
const terminals = new Map();
let mainWindow = null;

function channelSend(id, payload) {
  if (!id || !mainWindow || mainWindow.isDestroyed()) return;
  const wc = mainWindow.webContents;
  if (wc.isDestroyed()) return;
  try { wc.send('flexterm:channel', id, payload); } catch {}
}
function channelOf(v) {
  return v && typeof v === 'object' && typeof v.__flextermChannel === 'string'
    ? v.__flextermChannel
    : null;
}
function spawnTerminal(terminalId, shellId, args = {}) {
  if (terminals.has(terminalId)) return { success: true, existed: true };
  const custom = customShells().find((c) => c.id === shellId);
  let def;
  if (custom) {
    def = shellDef(custom.id, custom.name, custom.executable, custom.args || [], custom.id);
  } else {
    const all = availableShells();
    def = all.find((s) => s.id === shellId) || all[0];
  }
  if (!def) return { success: false, error: 'No valid shell configuration found' };
  const executable = resolveExecutable(def.executable);
  let cwd = args.cwd || doc.terminalCwds?.[terminalId] || process.env.HOME || os.homedir();
  try { if (!fs.statSync(cwd).isDirectory()) cwd = os.homedir(); } catch { cwd = os.homedir(); }
  const argsArr = Array.isArray(def.args) ? def.args : [];
  const env = {
    ...process.env,
    TERM: 'xterm-256color',
    COLORTERM: 'truecolor',
    SHELL: executable,
    ...(def.env || {}),
  };
  let term;
  try {
    term = pty.spawn(executable, argsArr, {
      name: 'xterm-256color',
      cols: 80,
      rows: 24,
      cwd,
      env,
    });
  } catch (e) {
    return { success: false, error: e.message };
  }
  const entry = {
    term,
    pid: term.pid,
    closing: false,
    dataChannel: channelOf(args.onData),
    exitChannel: channelOf(args.onExit),
  };
  terminals.set(terminalId, entry);
  log(`terminal: spawned ${terminalId} ${executable} pid=${term.pid} cwd=${cwd}`);
  term.onData((data) => {
    if (entry.closing) return;
    channelSend(entry.dataChannel, Buffer.from(data, 'utf8').toString('base64'));
  });
  term.onExit((e) => {
    terminals.delete(terminalId);
    log(`terminal: exit ${terminalId} code=${e?.exitCode} closing=${entry.closing}`);
    if (!entry.closing) {
      channelSend(entry.exitChannel, { exitCode: typeof e?.exitCode === 'number' ? e.exitCode : null });
    }
  });
  return { success: true, existed: false };
}
function terminalCwd(entry) {
  if (!entry) return null;
  try {
    const c = fs.readlinkSync(`/proc/${entry.pid}/cwd`);
    return c || null;
  } catch { return null; }
}
function killAllTerminals() {
  for (const [, entry] of terminals) {
    try { entry.term.kill(); } catch {}
  }
  terminals.clear();
}

// --- quake / window ------------------------------------------------------------
const WINDOW_LABEL = 'main';
let tray = null;
let registeredShortcut = null;
let animating = false;
let lastToggleAt = 0;

function primaryDisplay() {
  return screen.getPrimaryDisplay();
}
function defaultBounds() {
  const d = primaryDisplay();
  const b = d.bounds;
  return { x: b.x, y: b.y, width: b.width, height: Math.floor(b.height / 2), scaleFactor: d.scaleFactor };
}
function quakeGeometry(win, settings) {
  const bounds = win.getBounds();
  const display = screen.getDisplayMatching(bounds);
  const m = display.bounds;
  const pct = Math.min(100, Math.max(10, Number(settings.quakeHeightPercent) || 50));
  let w = bounds.width;
  let h = Math.round((m.height * pct) / 100);
  let x, y;
  switch (settings.quakeEdge) {
    case 'bottom':
      x = m.x; w = m.width; y = m.y + m.height - h;
      break;
    case 'left':
      x = m.x; y = m.y + Math.round((m.height - h) / 2);
      break;
    case 'right':
      x = m.x + m.width - w; y = m.y + Math.round((m.height - h) / 2);
      break;
    case 'top':
    default:
      x = m.x; w = m.width; y = m.y;
      break;
  }
  return { x, y, width: w, height: h };
}
function saveBounds() {
  if (!mainWindow || mainWindow.isDestroyed() || animating) return;
  if (mainWindow.isMaximized()) return;
  const b = mainWindow.getBounds();
  const d = screen.getDisplayMatching(b);
  doc.bounds = { x: b.x, y: b.y, width: b.width, height: b.height, scaleFactor: d.scaleFactor };
  persist();
}
function resolveBounds() {
  const saved = doc.bounds;
  const monitors = screen.getAllDisplays().map((d) => d.bounds);
  if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y) &&
      Number.isFinite(saved.width) && Number.isFinite(saved.height) && saved.width > 0 && saved.height > 0) {
    const cx = saved.x + Math.floor(saved.width / 2);
    const cy = saved.y + Math.floor(saved.height / 2);
    const onScreen = monitors.length === 0 || monitors.some((m) =>
      cx >= m.x && cx < m.x + m.width && cy >= m.y && cy < m.y + m.height);
    if (onScreen) {
      const d = screen.getDisplayMatching({ x: saved.x, y: saved.y, width: saved.width, height: saved.height });
      const savedScale = Number(saved.scaleFactor) || 0;
      const ratio = savedScale > 0 ? d.scaleFactor / savedScale : 1;
      return {
        x: saved.x, y: saved.y,
        width: Math.max(1, Math.round(saved.width * ratio)),
        height: Math.max(1, Math.round(saved.height * ratio)),
      };
    }
  }
  return defaultBounds();
}

function showWindow({ toggle } = {}) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const now = Date.now();
  if (now - lastToggleAt < 250) return;
  lastToggleAt = now;
  const visible = mainWindow.isVisible();
  const focused = mainWindow.isFocused();
  if (visible && focused && toggle) {
    mainWindow.hide();
    persist();
    log('quake: hide');
    return;
  }
  if (visible && !focused && toggle) {
    mainWindow.focus();
    log('quake: focus');
    return;
  }
  // show
  const settings = getSettings();
  const geo = quakeGeometry(mainWindow, settings);
  mainWindow.setBounds(geo);
  mainWindow.show();
  mainWindow.focus();
  log(`quake: show ${JSON.stringify(geo)}`);
}

function toElectronAccelerator(accel) {
  const map = {
    ctrl: 'Control', control: 'Control', alt: 'Alt', shift: 'Shift',
    meta: 'Super', win: 'Super', super: 'Super', cmd: 'Super',
    arrowup: 'Up', arrowdown: 'Down', arrowleft: 'Left', arrowright: 'Right',
    grave: '`', backquote: '`', escape: 'Escape', esc: 'Escape', space: 'Space', tab: 'Tab', enter: 'Return',
    backspace: 'Backspace', delete: 'Delete', ',': ',', '.': '.', '`': '`',
  };
  return String(accel || '').split('+').map((p) => {
    const k = p.trim().toLowerCase();
    return map[k] || (k.length === 1 ? k.toUpperCase() : k.charAt(0).toUpperCase() + k.slice(1));
  }).join('+');
}

function registerQuakeShortcut(shortcut) {
  const accel = toElectronAccelerator(shortcut);
  let ok = false;
  try { ok = globalShortcut.register(accel, () => showWindow({ toggle: true })); } catch (e) {
    log(`quake: register threw ${e.message}`);
    return { ok: false, error: e.message };
  }
  log(`quake: register '${shortcut}' as '${accel}' -> ${ok}`);
  if (!ok) return { ok: false, error: 'registration failed (in use by another app?)' };
  return { ok: true, accel };
}

function buildTray() {
  try {
    const iconPath = path.join(__dirname, 'icon.png');
    const img = nativeImage.createFromPath(iconPath);
    tray = new Tray(img);
    tray.setToolTip('FlexTerm');
    const menu = Menu.buildFromTemplate([
      { label: 'Show / Hide Window', click: () => showWindow({ toggle: true }) },
      { label: 'Settings', click: () => mainWindow?.webContents.send('flexterm:event', { event: 'open-settings' }) },
      { label: 'Quit', click: () => { app.quit(); } },
    ]);
    tray.setContextMenu(menu);
    tray.on('click', () => showWindow({ toggle: true }));
    log('tray: created');
  } catch (e) {
    log(`tray: FAILED to create: ${e.message}`);
  }
}

async function createWindow(forceVisible = false) {
  const b = resolveBounds();
  const hidden = process.argv.includes('--hidden') && !forceVisible;
  log(`startup: args=${JSON.stringify(process.argv.slice(1))} hidden=${hidden} config=${CONFIG_DIR}`);
  mainWindow = new BrowserWindow({
    x: b.x,
    y: b.y,
    width: b.width,
    height: b.height,
    show: false,
    frame: false,
    transparent: false,
    backgroundColor: '#1a181a',
    skipTaskbar: true,
    resizable: false,
    maximizable: false,
    minimizable: true,
    fullscreenable: false,
    title: 'FlexTerm',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      // A quake terminal keeps producing output while hidden; measure like-for-like
      // with the Tauri build (which does not throttle rAF in a hidden/occluded window).
      backgroundThrottling: false,
    },
  });
  let boundsTimer = null;
  const saveBoundsSoon = () => {
    if (boundsTimer) return;
    boundsTimer = setTimeout(() => { boundsTimer = null; saveBounds(); }, 300);
  };
  mainWindow.on('move', saveBoundsSoon);
  mainWindow.on('resize', saveBoundsSoon);
  mainWindow.on('close', () => { saveBounds(); });
  mainWindow.on('closed', () => { mainWindow = null; });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith('file://')) event.preventDefault();
  });
  mainWindow.webContents.on('render-process-gone', (_e, details) => log('renderer gone:', JSON.stringify(details)));
  mainWindow.webContents.on('console-message', (_e, level, message) => {
    if (level >= 3) log('renderer console:', message);
  });
  const indexPath = path.join(__dirname, '..', 'build', 'index.html');
  await mainWindow.loadFile(indexPath);
  log(`window: loaded ${indexPath}`);
  if (!hidden) {
    mainWindow.show();
    mainWindow.focus();
    log('window: shown');
  } else {
    log('window: hidden start');
  }
  buildTray();
}

// --- IPC ----------------------------------------------------------------------
const OK = (extra = {}) => ({ success: true, ...extra });
const ERR = (error) => ({ success: false, error: String(error?.message || error) });

function getWindowOrNull() {
  return mainWindow && !mainWindow.isDestroyed() ? mainWindow : null;
}

const handlers = {
  create_terminal: async (_e, a) => spawnTerminal(a.terminalId, a.shellId, a),
  write_terminal: async (_e, a) => {
    const t = terminals.get(a.terminalId);
    if (!t) return ERR('Terminal not found');
    t.term.write(String(a.data ?? ''));
    return OK();
  },
  resize_terminal: async (_e, a) => {
    const t = terminals.get(a.terminalId);
    if (!t) return ERR('Terminal not found');
    try { t.term.resize(a.cols | 0, a.rows | 0); } catch (e) { return ERR(e); }
    return OK();
  },
  close_terminal: async (_e, a) => {
    const t = terminals.get(a.terminalId);
    if (!t) return ERR('Terminal not found');
    t.closing = true;
    try { t.term.kill(); } catch {}
    terminals.delete(a.terminalId);
    return OK();
  },
  get_terminal_cwd: async (_e, a) => {
    const t = terminals.get(a.terminalId);
    if (!t) return ERR('Terminal not found');
    return OK({ cwd: terminalCwd(t) });
  },
  get_available_shells: async () => OK({ shells: availableWithCustom() }),
  get_custom_shells: async () => OK({ shells: customShells() }),
  save_shells: async (_e, a) => {
    try {
      const normalised = normalizeCustom(a.shells);
      if (normalised.length) doc.shells = normalised; else delete doc.shells;
      persist();
      return OK({ shells: normalised });
    } catch (e) { return ERR(e); }
  },
  // Electron 45: clipboard.readText/writeText are Promise-based (per the
  // shipped electron.d.ts); await them so the IPC result is a string, not a Promise
  // (returning the Promise itself fails structured clone: 'An object could not be cloned').
  read_clipboard_text: async () => OK({ text: await clipboard.readText() }),
  write_clipboard_text: async (_e, a) => { await clipboard.writeText(String(a.text ?? '')); return OK(); },
  read_text_file: async (_e, a) => {
    const p = String(a.path ?? '').trim();
    if (!p) return ERR('empty path');
    try {
      const st = fs.statSync(p);
      if (!st.isFile()) return ERR(`${p} is not a regular file`);
      if (st.size > 20 * 1024 * 1024) return ERR('file too large');
      return OK({ content: fs.readFileSync(p, 'utf8') });
    } catch (e) { return ERR(`cannot read ${p}: ${e.message}`); }
  },
  write_text_file: async (_e, a) => {
    const p = String(a.path ?? '').trim();
    if (!p) return ERR('empty path');
    try {
      const dir = path.dirname(p);
      if (dir && !fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(p, String(a.content ?? ''), 'utf8');
      return OK();
    } catch (e) { return ERR(e); }
  },
  get_file_mtime: async (_e, a) => {
    try { return OK({ mtimeMs: Math.round(fs.statSync(a.path).mtimeMs) }); } catch (e) { return ERR(e); }
  },
  reveal_file_in_explorer: async (_e, a) => {
    const p = String(a.path ?? '').trim();
    if (!p || !fs.existsSync(p)) return ERR('no such file');
    shell.showItemInFolder(p);
    return OK();
  },
  open_path_in_explorer: async (_e, a) => {
    const p = String(a.path ?? '').trim();
    if (!p) return ERR('empty path');
    try { if (!fs.statSync(p).isDirectory()) return ERR(`${p} is not a directory`); } catch (e) { return ERR(e); }
    const err = await shell.openPath(p);
    return err ? ERR(err) : OK();
  },
  save_terminal_history: async (_e, a) => {
    try {
      const dir = path.join(CONFIG_DIR, 'terminal-history');
      fs.mkdirSync(dir, { recursive: true });
      const safe = encodeURIComponent(String(a.terminalId));
      fs.writeFileSync(path.join(dir, `${safe}.json`), JSON.stringify(a.payload), 'utf8');
      return OK();
    } catch (e) { return ERR(e); }
  },
  load_terminal_history: async (_e, a) => {
    try {
      const f = path.join(CONFIG_DIR, 'terminal-history', `${encodeURIComponent(String(a.terminalId))}.json`);
      if (!fs.existsSync(f)) return OK({ exists: false });
      const payload = JSON.parse(fs.readFileSync(f, 'utf8'));
      return OK({ exists: true, payload });
    } catch { return OK({ exists: false }); }
  },
  delete_terminal_history: async (_e, a) => {
    try {
      const f = path.join(CONFIG_DIR, 'terminal-history', `${encodeURIComponent(String(a.terminalId))}.json`);
      fs.rmSync(f, { force: true });
      return OK();
    } catch (e) { return ERR(e); }
  },
  save_layout: async (_e, a) => { doc.layout = a.layoutJson; persist(); return OK(); },
  load_layout: async () => (doc.layout === undefined ? OK() : OK({ layoutJson: doc.layout })),
  list_presets: async () => OK({ presets: (doc.presets && typeof doc.presets === 'object') ? doc.presets : {} }),
  save_preset: async (_e, a) => {
    const name = String(a.name ?? '').trim();
    if (!name) return ERR('preset name must not be empty');
    if (!a.layoutJson || typeof a.layoutJson !== 'object' || Array.isArray(a.layoutJson)) {
      return ERR('layoutJson must be a JSON object');
    }
    doc.presets = { ...(doc.presets || {}), [name]: a.layoutJson };
    persist();
    return OK();
  },
  delete_preset: async (_e, a) => {
    const name = String(a.name ?? '').trim();
    if (!name) return ERR('preset name must not be empty');
    if (doc.presets) { delete doc.presets[name]; persist(); }
    return OK();
  },
  get_settings: async () => OK({ settings: getSettings() }),
  save_settings: async (_e, a) => {
    const patch = a.patch;
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return ERR('patch must be a JSON object');
    for (const key of Object.keys(patch)) {
      if (!SETTINGS_KEYS.has(key)) return ERR(`unknown setting '${key}'`);
      if (key === 'quakeShortcut') return ERR('quakeShortcut must go through set_quake_shortcut');
    }
    const next = getSettings();
    for (const [k, v] of Object.entries(patch)) {
      if (k === 'shortcuts' && v && typeof v === 'object') next.shortcuts = { ...next.shortcuts, ...v };
      else next[k] = v;
    }
    if (next.defaultShell) {
      const known = availableWithCustom().some((s) => s.id === next.defaultShell);
      if (!known) return ERR(`unknown shell '${next.defaultShell}'`);
    }
    next.quakeHeightPercent = Math.min(100, Math.max(10, Number(next.quakeHeightPercent) || 50));
    setSettings(next);
    return OK({ settings: next });
  },
  set_quake_shortcut: async (_e, a) => {
    const shortcut = String(a.shortcut ?? '').trim();
    if (!shortcut) return ERR("'' is not a valid shortcut");
    if (shortcut === registeredShortcut) return OK({ shortcut });
    const old = registeredShortcut;
    const res = registerQuakeShortcut(shortcut);
    if (!res.ok) return ERR(`could not register '${shortcut}': ${res.error}`);
    if (old) { try { globalShortcut.unregister(toElectronAccelerator(old)); } catch {} }
    registeredShortcut = shortcut;
    const s = getSettings(); s.quakeShortcut = shortcut; setSettings(s);
    return OK({ shortcut });
  },
  adjust_quake_height: async (_e, a) => {
    const s = getSettings();
    const next = Math.min(100, Math.max(10, Number(s.quakeHeightPercent) + Number(a.delta || 0)));
    s.quakeHeightPercent = next;
    setSettings(s);
    const w = getWindowOrNull();
    if (w && w.isVisible() && !w.isMaximized()) {
      w.setBounds(quakeGeometry(w, s));
    }
    return OK({ quakeHeightPercent: next });
  },
  window_control: async (_e, a) => {
    const w = getWindowOrNull();
    if (!w) return ERR('Main window not available');
    switch (a.action) {
      case 'minimize': w.minimize(); break;
      case 'maximize': if (w.isMaximized()) w.unmaximize(); else w.maximize(); break;
      case 'close': w.close(); break;
      default: return ERR('Unknown action');
    }
    return OK();
  },
  'dialog:open': async (_e, a) => {
    const w = getWindowOrNull();
    const res = await dialog.showOpenDialog(w, {
      title: a.title || 'Open file',
      properties: a.multiple ? ['openFile', 'multiSelections'] : ['openFile'],
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    return a.multiple ? res.filePaths : res.filePaths[0];
  },
  'dialog:save': async (_e, a) => {
    const w = getWindowOrNull();
    const res = await dialog.showSaveDialog(w, {
      title: a.title || 'Save file',
      defaultPath: a.defaultPath || undefined,
    });
    return res.canceled || !res.filePath ? null : res.filePath;
  },
  'dialog:confirm': async (_e, a) => {
    const w = getWindowOrNull();
    const res = await dialog.showMessageBox(w, {
      type: a.kind === 'warning' ? 'warning' : 'question',
      buttons: [a.okLabel || 'OK', a.cancelLabel || 'Cancel'],
      defaultId: 0,
      cancelId: 1,
      title: a.title || 'Confirm',
      message: String(a.message ?? ''),
      noLink: true,
    });
    return res.response === 0;
  },
  'opener:openUrl': async (_e, a) => {
    const url = String(a.url ?? '');
    if (!/^(https?|mailto):/i.test(url)) return ERR('unsupported URL scheme');
    await shell.openExternal(url);
    return OK();
  },
};

ipcMain.handle('flexterm:invoke', async (event, cmd, args) => {
  const h = handlers[cmd];
  if (!h) {
    log(`ipc: unknown command ${cmd}`);
    return ERR(`unknown command ${cmd}`);
  }
  try {
    return await h(event, args || {});
  } catch (e) {
    log(`ipc: ${cmd} failed: ${e?.stack || e}`);
    return ERR(e);
  }
});

// --- app lifecycle ------------------------------------------------------------
// Single instance: --toggle in the second argv toggles; otherwise restore.
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    log(`single-instance: second launch argv=${JSON.stringify(argv)}`);
    if (argv.includes('--toggle')) showWindow({ toggle: true });
    else {
      const w = getWindowOrNull();
      if (w) {
        if (w.isMinimized()) w.restore();
        w.show();
        w.focus();
        if (typeof w.moveTop === 'function') w.moveTop();
      }
    }
  });

  app.whenReady().then(async () => {
    // Quake shortcut registration before the window is built (Tauri parity).
    const settings = getSettings();
    const shortcut = settings.quakeShortcut;
    let forceVisible = false;
    const noQuake = process.argv.includes('--no-quake');
    const res = noQuake ? { ok: false, error: 'disabled by --no-quake (measurement run)' } : registerQuakeShortcut(shortcut);
    if (noQuake) log('quake: registration skipped (--no-quake)');
    if (res.ok) {
      registeredShortcut = shortcut;
    } else {
      log(`WARN: could not register ${shortcut}: ${res.error}`);
      if (process.platform === 'win32') {
        dialog.showErrorBox('FlexTerm', `FlexTerm could not start.\n\n${res.error}\n\n${shortcut} may be in use by another app.`);
        app.exit(1);
        return;
      }
      forceVisible = true;
    }
    if (process.platform === 'linux') {
      // Electron does not need the Wayland refusal; record what we run on.
      log(`session: XDG_SESSION_TYPE=${process.env.XDG_SESSION_TYPE || ''} WAYLAND_DISPLAY=${process.env.WAYLAND_DISPLAY || ''}`);
    }
    await createWindow(forceVisible);
    if (process.platform === 'darwin') {
      app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
    }
  });

  app.on('before-quit', () => {
    // Restart retention (F24): snapshot live terminal cwds before teardown.
    const cwds = {};
    for (const [id, t] of terminals) {
      const c = terminalCwd(t);
      if (c) cwds[id] = c;
    }
    if (Object.keys(cwds).length) { doc.terminalCwds = cwds; }
    persistSync();
    killAllTerminals();
    try { globalShortcut.unregisterAll(); } catch {}
  });
  app.on('window-all-closed', (e) => {
    // Tauri's window close exits the app (single-window quake).
    if (process.platform !== 'darwin') app.quit();
  });
}

process.on('uncaughtException', (e) => log('uncaughtException:', e?.stack || e));
process.on('unhandledRejection', (e) => log('unhandledRejection:', e?.stack || e));
