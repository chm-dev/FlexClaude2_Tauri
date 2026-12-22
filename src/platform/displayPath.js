// Display form of a terminal's cwd, for the status bar only.
//
// The backend reports cwds with forward slashes in every case (OSC 7 and
// the PEB fallback both normalise to `C:/…`), which reads wrong on a
// Windows desktop — and would need a Linux port to decide by host instead.
// So this is a *shape* decision, not a platform decision: only a path
// that is unambiguously Windows-local (drive-letter `C:…` or UNC
// `\\server\share\…` / `//server/share\…`) is re-rendered with backslash
// separators. POSIX paths (`/home/…`, `/mnt/c/…`, a bare `/`) and
// relative paths pass through untouched, so a future Linux port shows
// its native separators with no change here.
//
// Display only: the raw `pwd` state is still what the Explorer opener and
// cwd inheritance consume (the Rust `open_path_in_explorer` normalises
// separators itself, and the spawn-cwd filter accepts both forms).
const WINDOWS_PATH = /^(?:[A-Za-z]:|\\\\|\/\/)/;

export function formatDisplayPath(cwd) {
  if (typeof cwd !== 'string' || cwd === '') return '';
  return WINDOWS_PATH.test(cwd) ? cwd.replace(/\//g, '\\') : cwd;
}
