// "Open current path in Explorer" (Windows) / "Open in File Manager"
// (everywhere else) — the terminal context menu item and the
// status-bar folder icon both open the focused terminal's working directory
// in the OS file manager via the Rust `open_path_in_explorer` command
// (commands/files.rs), which requires an existing *directory*.
//
// A cwd is not always openable that way: a shell that has reported nothing
// yet yields no cwd at all, and a terminal can report a path belonging to a
// different OS than the one running the app (a WSL terminal on Windows
// reports POSIX paths `/home/…`, `/mnt/c/…`). This module holds the pure
// gating decision both callers share, so the two entry points can never
// disagree about "whenever possible":
//   - Windows: only a Windows-local absolute path — drive-letter
//     (`C:\…`, `C:/…`) or UNC (`\\server\share\…`) — is openable. POSIX
//     paths stay hidden (WSL behaviour is unchanged).
//   - Non-Windows (Linux, macOS, …): only an absolute POSIX path (`/`,
//     `/home/…`, `/mnt/c/…`) is openable; drive-letter, UNC, relative and
//     relative-drive paths are rejected.
// The backend re-checks existence/is_dir, so this is a presentation gate,
// not the security boundary.

const DRIVE_PATH = /^[A-Za-z]:[\\/]/;
const UNC_PATH = /^\\\\[^\\]+\\[^\\]+/;
// Absolute POSIX path: a single leading slash, then anything (`/` itself,
// `/home/…`, `/mnt/c/…`). Two leading slashes are the forward-slash spelling
// of a UNC path (`//server/share`) and are rejected on every platform — the
// Windows gate only ever accepted the backslash form, and a Linux file
// manager has no business resolving a network-share spelling.
const POSIX_ABSOLUTE_PATH = /^\/(?!\/)/;

// Build-time platform from `vite.config.js` / `vitest.config.js`:
// `__APP_PLATFORM__` = `process.platform` of the machine running the build.
// This is the only reliable source inside the production webview (the
// WebKitGTK user agent is not a contract) and it is replaced with a string
// literal at transform time. Outside Vite the identifier is simply absent;
// the try/catch keeps a bare reference from throwing there (a `typeof` guard
// would be rewritten with the value itself in some define implementations).
const BUILD_PLATFORM = (() => {
  try {
    return __APP_PLATFORM__;
  } catch {
    return '';
  }
})();

// Best-effort runtime fallback when the build-time define is absent and there
// is no Node `process` (e.g. the module is loaded without the Vite define in
// some other webview). `navigator` is absent in Node, so this never throws.
const platformFromNavigator = () => {
  if (typeof navigator === 'undefined') return '';
  const signature = `${navigator.userAgent ?? ''} ${navigator.platform ?? ''}`;
  if (/win/i.test(signature)) return 'win32';
  if (/mac|iphone|ipad|ipod/i.test(signature)) return 'darwin';
  if (/linux|android|x11|cros/i.test(signature)) return 'linux';
  return '';
};

// Node/vitest fallback: `process.platform` is exact. Read through
// `globalThis` so a webview without a `process` global stays safe.
const platformFromProcess = () => {
  const proc = globalThis.process;
  return typeof proc?.platform === 'string' ? proc.platform : '';
};

// The platform the app is running on: `'win32'`, `'linux'`, `'darwin'`, …
// Define first (production build), then Node's `process.platform`, then the
// user agent. Never throws.
export function currentPlatform() {
  return BUILD_PLATFORM || platformFromProcess() || platformFromNavigator() || 'unknown';
}

// True when `cwd` names a directory the platform's file manager can open.
// `platform` defaults to the running platform; tests and other callers can
// pass an explicit `'win32'` / `'linux'` for deterministic cross-OS checks.
// Windows accepts drive-letter and UNC paths only; every non-Windows
// platform accepts absolute POSIX paths only. Non-strings, blanks, relative
// paths, relative-drive paths and paths of the other OS's shape are rejected.
export function isExplorerOpenablePath(cwd, platform = currentPlatform()) {
  if (typeof cwd !== 'string') return false;
  const trimmed = cwd.trim();
  if (!trimmed) return false;
  const target = typeof platform === 'string' ? platform.toLowerCase() : '';
  if (target === 'win32') {
    return DRIVE_PATH.test(trimmed) || UNC_PATH.test(trimmed);
  }
  return POSIX_ABSOLUTE_PATH.test(trimmed);
}

// Visible file-manager wording. Windows keeps the exact pre-#29 strings
// ("Explorer"); every non-Windows platform uses neutral "File Manager"
// wording so Linux/macOS UI never names a Windows-only application. Pure
// presentation only — gating (`isExplorerOpenablePath`), callbacks and the
// Rust command names are unchanged. `platform` defaults to the running
// platform; tests pass explicit values for deterministic cross-OS checks.
// Non-string / unknown platforms fall back to the non-Windows wording.
export function fileManagerName(platform = currentPlatform()) {
  const target = typeof platform === 'string' ? platform.toLowerCase() : '';
  return target === 'win32' ? 'Explorer' : 'File Manager';
}

// Label for the terminal context-menu item and the status-bar folder icon:
// "Open current path in Explorer" on Windows, "Open in File Manager"
// elsewhere (the non-Windows form drops "current path" — the wording from
// the #29 acceptance note).
export function openCurrentPathLabel(platform = currentPlatform()) {
  return platformIsWindows(platform)
    ? 'Open current path in Explorer'
    : 'Open in File Manager';
}

// Tooltip for the editor's reveal (F15) action:
// `Reveal <filePath> in Explorer` on Windows,
// `Reveal <filePath> in File Manager` elsewhere.
export function revealFileLabel(filePath, platform = currentPlatform()) {
  return `Reveal ${filePath} in ${fileManagerName(platform)}`;
}

function platformIsWindows(platform) {
  return typeof platform === 'string' && platform.toLowerCase() === 'win32';
}

// Directory containing `path` (`C:\dir\file.txt` → `C:\dir`, `/home/u/f` →
// `/home/u`), accepting either separator. Returns null when there is no
// parent to open: a bare file name, a drive-relative path (`C:file`), or a
// non-string. A file at a root yields the root itself (`C:\file` → `C:\`,
// `/file` → `/`). Used by the status bar for file-backed editor tabs, whose
// folder icon opens the containing directory (the terminal's icon opens
// its cwd directly).
export function parentDirectoryPath(path) {
  if (typeof path !== 'string' || path === '') return null;
  const idx = Math.max(path.lastIndexOf('\\'), path.lastIndexOf('/'));
  if (idx < 0) return null; // bare file name or drive-relative (`C:file`)
  if (idx === 0) return path[0]; // `/file` → `/`
  let parent = path.slice(0, idx);
  // Root case: `C:\file` / `C:/file` slice to `C:` — the drive root.
  if (/^[A-Za-z]:$/.test(parent)) return parent + '\\';
  return parent;
}
