//! `read_text_file` / `write_text_file` (roadmap F9): plain text I/O for
//! file-backed editor tabs, plus `reveal_file_in_explorer` (F15: the
//! editor's "Open File location" menu item reveals the bound file in
//! Windows Explorer), `open_path_in_explorer` (terminal cwd: the context
//! menu's "Open current path in Explorer" and the status-bar folder icon
//! open the terminal's working directory in Explorer) and `get_file_mtime`
//! (F14: external-change detection — the renderer polls the bound file's
//! last-modified time to flag a tab whose file changed on disk after it
//! was opened).
//!
//! Why not `tauri-plugin-fs`: every command in this crate resolves to the
//! `{success, ...}` envelope and never rejects (plan §3.1) — plugin-fs
//! throws on I/O errors, which would break the renderer's un-caught call
//! convention — and its scope-based capability config would need a `**`
//! allow-rule to accept arbitrary user-picked paths, a broader grant than
//! these two narrow commands. `tauri-pilot ipc` drives both directly.
//!
//! Guards: empty/whitespace paths rejected, reads stat-checked (must be a
//! regular file, ≤ 20 MiB — Monaco is not a tool for 100 MB files), writes
//! create missing parent directories. UTF-8 only: `read_to_string` fails on
//! invalid UTF-8 (binary files), which surfaces as `{success:false}`.

use serde_json::Value;
use std::path::Path;

use super::{err, ok};

/// Read-side guard: refuse files larger than this (bytes).
const MAX_FILE_SIZE: u64 = 20 * 1024 * 1024;

#[tauri::command]
pub fn read_text_file(path: String) -> Value {
    let path = path.trim();
    if path.is_empty() {
        return err("empty path");
    }
    let p = Path::new(path);
    match std::fs::metadata(p) {
        Err(e) => return err(format!("cannot stat {path}: {e}")),
        Ok(m) if !m.is_file() => return err(format!("{path} is not a regular file")),
        Ok(m) if m.len() > MAX_FILE_SIZE => {
            return err(format!("{path} is larger than {MAX_FILE_SIZE} bytes"));
        }
        Ok(_) => {}
    }
    match std::fs::read_to_string(p) {
        Ok(content) => ok(&[("content", Value::String(content))]),
        Err(e) => err(format!("cannot read {path}: {e}")),
    }
}

#[tauri::command]
pub fn write_text_file(path: String, content: String) -> Value {
    let path = path.trim();
    if path.is_empty() {
        return err("empty path");
    }
    let p = Path::new(path);
    if let Some(parent) = p.parent() {
        if !parent.as_os_str().is_empty() && !parent.exists() {
            if let Err(e) = std::fs::create_dir_all(parent) {
                return err(format!("cannot create {}: {e}", parent.display()));
            }
        }
    }
    match std::fs::write(p, content) {
        Ok(()) => ok(&[]),
        Err(e) => err(format!("cannot write {path}: {e}")),
    }
}

/// F14: last-modified time of a file as milliseconds since the Unix epoch.
/// Guards mirror `read_text_file` (non-empty path, existing regular file) but
/// without the size cap — statting a huge file is harmless. Extracted from
/// `get_file_mtime` so the read + guards are unit-testable without Tauri.
fn file_mtime_ms(path: &str) -> Result<u64, String> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err("empty path".to_owned());
    }
    let p = Path::new(trimmed);
    let m = std::fs::metadata(p).map_err(|e| format!("cannot stat {trimmed}: {e}"))?;
    if !m.is_file() {
        return Err(format!("{trimmed} is not a regular file"));
    }
    let modified = m
        .modified()
        .map_err(|e| format!("cannot read mtime of {trimmed}: {e}"))?;
    let millis = modified
        .duration_since(std::time::UNIX_EPOCH)
        .map_err(|e| format!("mtime of {trimmed} is before the Unix epoch: {e}"))?
        .as_millis();
    Ok(millis as u64)
}

/// F14: external-change detection for file-backed editor tabs. The renderer
/// records this mtime when a tab opens (and re-records it after the app's own
/// Save writes the file), then polls: a differing mtime means the file changed
/// on disk since the buffer was loaded, so the tab gets a star and closing it
/// asks for confirmation. Usual `{success,...}` envelope; a missing/unreadable
/// file resolves to `{success:false}` (the renderer treats that as "unknown",
/// never as a change, so a transient stat error cannot raise a false flag).
#[tauri::command]
pub fn get_file_mtime(path: String) -> Value {
    match file_mtime_ms(&path) {
        Ok(ms) => ok(&[("mtimeMs", Value::Number(serde_json::Number::from(ms)))]),
        Err(e) => err(e),
    }
}

/// F15 guard: non-empty path that stats as an existing regular file.
/// Mirrors `read_text_file`'s guards minus the size cap — revealing a
/// large file in Explorer is harmless. Extracted from
/// `reveal_file_in_explorer` so the validation is unit-testable without
/// spawning Explorer (a real window would open under `cargo test`).
fn validate_reveal_path(path: &str) -> Result<std::path::PathBuf, String> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err("empty path".to_owned());
    }
    let p = std::path::Path::new(trimmed);
    match std::fs::metadata(p) {
        Err(e) => Err(format!("cannot stat {trimmed}: {e}")),
        Ok(m) if !m.is_file() => Err(format!("{trimmed} is not a regular file")),
        Ok(_) => Ok(p.to_path_buf()),
    }
}

/// F15: reveal a file in Windows Explorer (`explorer /select,<path>`),
/// backing the editor's "Open File location" menu item (file-backed tabs
/// only — the renderer hides the item for plain in-memory tabs).
///
/// Fire-and-forget: `explorer.exe` exits non-zero even on success, so the
/// exit status is never inspected; the only real failure is the shell
/// refusing to launch it (see `reveal_in_explorer`).
#[tauri::command]
pub fn reveal_file_in_explorer(path: String) -> Value {
    let p = match validate_reveal_path(&path) {
        Ok(p) => p,
        Err(e) => return err(e),
    };
    match reveal_in_explorer(&p) {
        Ok(()) => ok(&[]),
        Err(e) => err(e),
    }
}

/// Terminal cwd guard: non-empty path that stats as an existing directory.
/// Mirrors `validate_reveal_path` but for folders — a WSL terminal's Linux
/// cwd (`/home/…`) fails the `is_dir` stat on Windows, and the renderer
/// additionally filters non-Windows paths before calling (see
/// `src/platform/explorerPath.js`). Extracted from `open_path_in_explorer`
/// so the validation is unit-testable without spawning Explorer.
fn validate_explorer_dir_path(path: &str) -> Result<std::path::PathBuf, String> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err("empty path".to_owned());
    }
    let p = std::path::Path::new(trimmed);
    match std::fs::metadata(p) {
        Err(e) => Err(format!("cannot stat {trimmed}: {e}")),
        Ok(m) if !m.is_dir() => Err(format!("{trimmed} is not a directory")),
        Ok(_) => Ok(p.to_path_buf()),
    }
}

/// Open a directory in Windows Explorer (`explorer "<path>"`), backing the
/// terminal context menu's "Open current path in Explorer" and the
/// status-bar folder icon. Fire-and-forget like `reveal_file_in_explorer`:
/// `explorer.exe` exits non-zero even on success, so the exit status is
/// never inspected; the only real failure is the shell refusing to launch
/// it (see `shell_execute_explorer`).
#[tauri::command]
pub fn open_path_in_explorer(path: String) -> Value {
    let p = match validate_explorer_dir_path(&path) {
        Ok(p) => p,
        Err(e) => return err(e),
    };
    match open_dir_in_explorer(&p) {
        Ok(()) => ok(&[]),
        Err(e) => err(e),
    }
}

/// Explorer's command-line parser only recognises backslash paths: a
/// quoted forward-slash parameter (`"C:/Users/…"`) is silently ignored and
/// Explorer falls back to its default folder — verified live 2026-12-22
/// (the cwd sources both emit forward slashes: PEB normalisation and OSC
/// 7), and `ShellExecuteW` still returns success, so the fallback is
/// invisible to the caller. `Path` preserves the caller's separators, so
/// normalise before handing the path to Explorer.
/// Compiled on every platform: only the Windows launch path calls it, but the
/// pure normalization stays unit-testable everywhere (issue #25).
#[cfg(any(windows, test))]
fn explorer_param_path(path: &Path) -> String {
    path.display().to_string().replace('/', "\\")
}

/// Launches Explorer via `ShellExecuteW` so the parameters reach
/// CreateProcess verbatim: the classic `explorer /select,"C:\dir\file.txt"`
/// form with the path quoted (spaces survive). `std::process::Command::arg`
/// would re-quote the whole argument (`"/select,\"…\""`), which Explorer's
/// command-line parser does not reliably accept. The plain folder form
/// passes the quoted path as the sole parameter.
#[cfg(windows)]
fn shell_execute_explorer(parameters: &str) -> Result<(), String> {
    use windows::Win32::UI::Shell::ShellExecuteW;
    use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
    use windows::core::PCWSTR;

    let wide: Vec<u16> = parameters.encode_utf16().chain(std::iter::once(0)).collect();
    let verb: Vec<u16> = "open".encode_utf16().chain(std::iter::once(0)).collect();
    let file: Vec<u16> = "explorer.exe".encode_utf16().chain(std::iter::once(0)).collect();

    // SAFETY: standard ShellExecuteW usage — null parent window, "open"
    // verb on an executable, per the Win32 API rules (shell32 docs). The
    // wide buffers outlive the call.
    let result = unsafe {
        ShellExecuteW(
            None,
            PCWSTR(verb.as_ptr()),
            PCWSTR(file.as_ptr()),
            PCWSTR(wide.as_ptr()),
            PCWSTR::null(),
            SW_SHOWNORMAL,
        )
    };
    // ShellExecuteW returns HINSTANCE (an opaque handle): the Win32 contract
    // is "> 32 means success, <= 32 is an error code" (e.g.
    // SE_ERR_FILE_NOT_FOUND = 2), so compare the pointer as an isize.
    let code = result.0 as isize;
    if code > 32 {
        Ok(())
    } else {
        Err(format!("explorer refused the request (code {code})"))
    }
}

#[cfg(windows)]
fn reveal_in_explorer(path: &Path) -> Result<(), String> {
    shell_execute_explorer(&format!("/select,\"{}\"", explorer_param_path(path)))
}

#[cfg(windows)]
fn open_dir_in_explorer(path: &Path) -> Result<(), String> {
    shell_execute_explorer(&format!("\"{}\"", explorer_param_path(path)))
}

#[cfg(not(windows))]
fn reveal_in_explorer(_path: &Path) -> Result<(), String> {
    Err("revealing files in Explorer is only supported on Windows".to_owned())
}

#[cfg(not(windows))]
fn open_dir_in_explorer(_path: &Path) -> Result<(), String> {
    Err("opening folders in Explorer is only supported on Windows".to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_trip_and_guards() {
        let dir = std::env::temp_dir().join(format!("f9-files-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("sample.txt");

        // Write into a not-yet-existing subdirectory (parent creation guard).
        let nested = dir.join("sub").join("deep").join("sample.txt");
        let res = write_text_file(nested.to_string_lossy().into_owned(), "hello".into());
        assert_eq!(res["success"], true, "{res}");

        let res = read_text_file(nested.to_string_lossy().into_owned());
        assert_eq!(res["success"], true, "{res}");
        assert_eq!(res["content"], "hello");

        // Overwrite truncates.
        write_text_file(path.to_string_lossy().into_owned(), "old content".into());
        write_text_file(path.to_string_lossy().into_owned(), "new".into());
        let res = read_text_file(path.to_string_lossy().into_owned());
        assert_eq!(res["content"], "new");

        // Guards: empty path, missing file, directory.
        assert_eq!(read_text_file("  ".to_string())["success"], false);
        assert_eq!(write_text_file(String::new(), "x".into())["success"], false);
        let missing = dir.join("nope.txt");
        assert_eq!(read_text_file(missing.to_string_lossy().into_owned())["success"], false);
        assert_eq!(read_text_file(dir.to_string_lossy().into_owned())["success"], false);

        std::fs::remove_dir_all(&dir).ok();
    }

    /// F15: the path guard only. The spawn itself is deliberately not
    /// tested — `cargo test` must not open real Explorer windows, and
    /// explorer.exe exits non-zero even on success, so there is no
    /// reliable exit status to assert on anyway.
    #[test]
    fn reveal_path_guard() {
        let dir = std::env::temp_dir().join(format!("f15-reveal-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("sample.txt");
        std::fs::write(&file, "x").unwrap();

        // Existing regular file passes.
        assert!(validate_reveal_path(&file.to_string_lossy()).is_ok());
        // Guards: empty/whitespace, missing file, directory.
        assert!(validate_reveal_path("").is_err());
        assert!(validate_reveal_path("   ").is_err());
        let missing = dir.join("nope.txt");
        assert!(validate_reveal_path(&missing.to_string_lossy()).is_err());
        assert!(validate_reveal_path(&dir.to_string_lossy()).is_err());

        std::fs::remove_dir_all(&dir).ok();
    }

    /// `open_path_in_explorer`: the directory guard only. The launch itself
    /// is deliberately not tested — `cargo test` must not open real
    /// Explorer windows, and explorer.exe exits non-zero even on success,
    /// so there is no reliable exit status to assert on anyway.
    #[test]
    fn explorer_dir_path_guard() {
        let dir = std::env::temp_dir().join(format!("f17-explorer-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("sample.txt");
        std::fs::write(&file, "x").unwrap();

        // Existing directory passes.
        assert!(validate_explorer_dir_path(&dir.to_string_lossy()).is_ok());
        // Guards: empty/whitespace, missing path, regular file, and a
        // Linux-style WSL cwd (not a Windows directory).
        assert!(validate_explorer_dir_path("").is_err());
        assert!(validate_explorer_dir_path("   ").is_err());
        let missing = dir.join("nope");
        assert!(validate_explorer_dir_path(&missing.to_string_lossy()).is_err());
        assert!(validate_explorer_dir_path(&file.to_string_lossy()).is_err());
        assert!(validate_explorer_dir_path("/home/user").is_err());

        std::fs::remove_dir_all(&dir).ok();
    }

    /// Explorer parameter form: forward slashes (what the cwd sources
    /// emit) become backslashes, backslashes pass through untouched, and
    /// a forward-slash UNC becomes a real UNC. No spawn — the launch
    /// behaviour itself was verified live against ShellExecuteW.
    #[test]
    fn explorer_param_path_normalises_separators() {
        assert_eq!(
            explorer_param_path(Path::new("C:/Users/chm2/explorer-probe")),
            r"C:\Users\chm2\explorer-probe"
        );
        assert_eq!(
            explorer_param_path(Path::new(r"C:\Users\chm2\explorer-probe")),
            r"C:\Users\chm2\explorer-probe"
        );
        assert_eq!(
            explorer_param_path(Path::new("//server/share/dir")),
            r"\\server\share\dir"
        );
        // Mixed separators, as a hand-joined path might produce.
        assert_eq!(
            explorer_param_path(Path::new("C:/Users\\chm2")),
            r"C:\Users\chm2"
        );
    }

    /// F14: the mtime read + guards. The change *comparison* itself is pure
    /// renderer logic (`src/platform/fileChangeDetection.js`, unit-tested
    /// there); here we only verify the command returns a plausible mtime, that
    /// it tracks a real mtime change, and that the guards hold.
    #[test]
    fn file_mtime_guard_and_change() {
        let dir = std::env::temp_dir().join(format!("f14-mtime-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("sample.txt");
        std::fs::write(&file, "x").unwrap();

        // Existing regular file → success with a positive mtime.
        let res = get_file_mtime(file.to_string_lossy().into_owned());
        assert_eq!(res["success"], true, "{res}");
        let ms = res["mtimeMs"].as_u64().expect("mtimeMs is a number");
        assert!(ms > 0, "mtime should be positive, got {ms}");

        // Setting a known mtime must be reflected — proves we read the real
        // mtime, not a constant. `set_modified` touches only the modified time
        // (created/access are left untouched).
        let known = std::time::SystemTime::UNIX_EPOCH + std::time::Duration::from_secs(1_000);
        // `set_modified` needs write access (Win32 SetFileTime requires
        // FILE_WRITE_ATTRIBUTES), so open the handle for writing, not reading.
        let f = std::fs::OpenOptions::new().write(true).open(&file).unwrap();
        f.set_modified(known).unwrap();
        let res2 = get_file_mtime(file.to_string_lossy().into_owned());
        assert_eq!(res2["success"], true, "{res2}");
        assert_eq!(res2["mtimeMs"].as_u64(), Some(1_000_000));

        // Guards: empty/whitespace, missing file, directory.
        assert_eq!(get_file_mtime(String::new())["success"], false);
        assert_eq!(get_file_mtime("  ".to_string())["success"], false);
        let missing = dir.join("nope.txt");
        assert_eq!(get_file_mtime(missing.to_string_lossy().into_owned())["success"], false);
        assert_eq!(get_file_mtime(dir.to_string_lossy().into_owned())["success"], false);

        std::fs::remove_dir_all(&dir).ok();
    }
}
