// Dragging a text file from Explorer onto the layout opens it in an editor
// tab (new feature — the Electron original has no file-drop handling).
//
// Path source: WebView2/Chromium does NOT populate `text/uri-list` for OS file
// drops (confirmed live — every drop arrived with an empty payload), and a
// dropped `File` carries no `path` (`File.path` was Electron-only). The native
// Tauri drag-drop handler would supply real paths, but it replaces WebView2's
// internal IDropTarget and kills the HTML5 drag-and-drop the layout runs on
// (AGENTS.md; `disable_drag_drop_handler` in lib.rs) — so it stays off.
// `text/uri-list` is therefore only a best-effort first source; when it is
// empty (the normal case) the file's bytes are read straight from
// `dataTransfer.files[0]` and the tab opens in memory (no path binding — Save
// falls into the Save As flow).
//
// This module holds the pure parsing / gating / decoding logic; App.jsx wires
// it to the drag events and the IPC read.

// Editor drops are capped at 10 MiB. The backend `read_text_file` cap is
// 20 MiB; the drag path enforces the stricter 10 MiB up front (from
// `dataTransfer.files[0].size`) so an oversized file is never read into
// memory. MiB (1024-based) matches the backend's `MAX_FILE_SIZE` unit.
export const MAX_DROP_FILE_SIZE = 10 * 1024 * 1024;

// Parse a `text/uri-list` payload (one URI per line, per the spec) into the
// local path of the first file. Returns null when there is no file URI.
//
// Handles the two Windows forms Explorer produces:
//   file:///C:/dir/file.txt        → C:/dir/file.txt   (drive letter)
//   file://server/share/file.txt  → \\server/share/file.txt (UNC)
// Percent-encoding is decoded (spaces arrive as %20, `#` as %23); a malformed
// encoding falls back to the raw path rather than dropping the drop. Comment
// (`#…`) and non-`file:` lines are skipped, so a mixed payload still works.
export function parseFileDropPath(uriList) {
  if (!uriList || typeof uriList !== 'string') return null;
  for (const rawLine of uriList.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    if (!/^file:/i.test(line)) continue;
    let path;
    try {
      const url = new URL(line);
      if (url.host) {
        // UNC: file://server/share/dir/file.txt → \\server\share\dir\file.txt
        path = `\\\\${url.host}${url.pathname}`;
      } else {
        // file:///C:/dir/file.txt → pathname "/C:/dir/file.txt"; the leading
        // slash before the drive letter is a URI artifact, not part of the
        // path, so drop it. Rust accepts forward slashes on Windows.
        path = url.pathname;
        if (/^\/[A-Za-z]:/.test(path)) path = path.slice(1);
      }
      try {
        path = decodeURIComponent(path);
      } catch {
        // Malformed percent-encoding — keep the raw path.
      }
    } catch {
      // Not a parseable URL — strip the scheme manually as a last resort.
      path = line.replace(/^file:\/\/\/?/i, '');
      try {
        path = decodeURIComponent(path);
      } catch {
        // keep raw
      }
    }
    if (path) return path;
  }
  return null;
}

// True when a dragged file exceeds the editor drop size cap. A missing or
// non-numeric size (FileList unavailable) is not "oversized" — the read path
// still has the backend's 20 MiB guard as a backstop.
export function isOversizedDrop(size) {
  return typeof size === 'number' && Number.isFinite(size) && size > MAX_DROP_FILE_SIZE;
}

// Map a `read_text_file` failure to a user-facing reason. Invalid UTF-8 is the
// app's definition of "binary" (the same check the F9 open-file path relies
// on — `read_to_string` rejects it); anything else is surfaced as-is.
export function classifyReadError(error) {
  const message = String(error ?? '');
  if (/utf-?8/i.test(message)) {
    return 'The file is not a valid text file (binary content).';
  }
  return message || 'The file could not be read.';
}

// File name from a path — the last segment, either separator (Windows paths
// may arrive with forward slashes from the URI parse).
export function fileBaseName(path) {
  if (!path) return '';
  const parts = String(path).split(/[\\/]/);
  return parts[parts.length - 1] || String(path);
}

// Decode dropped-file bytes as UTF-8 text. Returns null when the bytes are not
// valid UTF-8 — the app's definition of "binary" (the same check the backend
// `read_text_file` / F9 open path relies on: `read_to_string` rejects invalid
// UTF-8).
//
// This is the fallback path source's text gate. `File.text()` cannot be used
// for it: it decodes UTF-8 with replacement characters (U+FFFD) for invalid
// bytes instead of failing, so a binary file would silently "succeed". The
// bytes are therefore read as an ArrayBuffer and decoded here with
// `fatal: true`, which throws on invalid UTF-8 exactly like the backend.
//
// `bytes` is an ArrayBuffer (from `File.arrayBuffer()`) or any ArrayBufferView.
export function decodeDroppedText(bytes) {
  if (bytes == null) return null;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}