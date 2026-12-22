// "Open current path in Explorer" — the terminal context menu item and the
// status-bar folder icon both open the focused terminal's working directory
// in Windows Explorer via the Rust `open_path_in_explorer` command
// (commands/files.rs), which requires an existing *directory*.
//
// A cwd is not always openable that way: WSL terminals report a Linux path
// (`/home/…`, `/mnt/c/…`) and a shell that has reported nothing yet yields
// no cwd at all. This module holds the pure gating decision both callers
// share, so the two entry points can never disagree about "whenever
// possible": only a Windows-local absolute path — drive-letter
// (`C:\…`, `C:/…`) or UNC (`\\server\share\…`) — is openable. The backend
// re-checks existence/is_dir, so this is a presentation gate, not the
// security boundary.

const DRIVE_PATH = /^[A-Za-z]:[\\/]/;
const UNC_PATH = /^\\\\[^\\]+\\[^\\]+/;

// True when `cwd` names a Windows-local directory Explorer can open.
// Non-strings, blanks, relative paths, POSIX roots and Linux paths are
// all rejected.
export function isExplorerOpenablePath(cwd) {
  if (typeof cwd !== 'string') return false;
  const trimmed = cwd.trim();
  if (!trimmed) return false;
  return DRIVE_PATH.test(trimmed) || UNC_PATH.test(trimmed);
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
