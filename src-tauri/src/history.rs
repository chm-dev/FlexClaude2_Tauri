//! P7 (plan §7): per-terminal scrollback files, replacing the renderer's
//! localStorage store (~5 MB origin quota, synchronous writes, oldest-first
//! eviction). One JSON file per terminal under
//! `<app config dir>/terminal-history/<terminalId>.json` — the same directory
//! that holds `config.json` and `app.log`.
//!
//! The payload is the renderer's history envelope `{t, v, lines}` stored
//! verbatim (the `layout` command's opacity precedent): the Rust side never
//! models scrollback content, so envelope versions and legacy shapes
//! (v1/v2 entries migrated from localStorage) round-trip untouched. Two
//! safety nets stay on this side: a hard per-file size cap, and id
//! sanitisation so a terminal id can never escape the history directory.
//!
//! Writes are atomic (temp file + rename, the `config.rs` pattern); reads
//! degrade to "nothing stored" on any missing/corrupt file.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

use serde_json::Value;

/// Subdirectory of the app config dir holding one file per terminal.
pub const HISTORY_DIR: &str = "terminal-history";

/// Hard cap on one history file's serialised size. The renderer caps its
/// capture at 128 KiB of text (`SCROLLBACK_MAX_TEXT` in
/// `TerminalComponent.jsx`), so this is a safety net against a buggy or
/// abusive payload, not the effective limit.
pub const MAX_HISTORY_BYTES: usize = 1024 * 1024;

/// Counter for unique temp-file names: two overlapping saves of the same
/// terminal (possible — the renderer's flush is fire-and-forget) must not
/// write through one shared temp file.
static TMP_SEQ: AtomicU64 = AtomicU64::new(0);

/// Terminal ids become file names. Everything outside `[A-Za-z0-9._-]`
/// becomes `_`, which removes every path separator, drive letter and colon —
/// the joined path therefore always stays inside the history directory (the
/// `.json` suffix also means the final component can never be exactly `..`).
pub fn sanitize_terminal_id(id: &str) -> String {
    id.chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '.' || c == '_' || c == '-' {
                c
            } else {
                '_'
            }
        })
        .collect()
}

pub fn history_dir(config_dir: &Path) -> PathBuf {
    config_dir.join(HISTORY_DIR)
}

fn history_path(config_dir: &Path, terminal_id: &str) -> PathBuf {
    history_dir(config_dir).join(format!("{}.json", sanitize_terminal_id(terminal_id)))
}

/// Store one terminal's history payload, atomically. Errors (serialisation,
/// over the size cap, I/O) come back as `Err` for the command envelope; a
/// failed save leaves the previous file intact — the temp+rename means the
/// target is only ever replaced by a complete, under-cap document.
pub fn save_history(
    config_dir: &Path,
    terminal_id: &str,
    payload: &Value,
) -> Result<(), String> {
    let bytes = serde_json::to_vec(payload).map_err(|e| format!("history serialise: {e}"))?;
    if bytes.len() > MAX_HISTORY_BYTES {
        return Err(format!(
            "history payload exceeds the {MAX_HISTORY_BYTES} byte cap ({} bytes)",
            bytes.len()
        ));
    }
    let dir = history_dir(config_dir);
    fs::create_dir_all(&dir).map_err(|e| format!("history dir: {e}"))?;
    let path = history_path(config_dir, terminal_id);
    let tmp = dir.join(format!(
        "{}.{}.tmp",
        sanitize_terminal_id(terminal_id),
        TMP_SEQ.fetch_add(1, Ordering::Relaxed)
    ));
    fs::write(&tmp, &bytes).map_err(|e| format!("history write: {e}"))?;
    // MoveFileExW with replace-existing semantics (see config.rs): a rename
    // over the previous file succeeds.
    fs::rename(&tmp, &path).map_err(|e| {
        let _ = fs::remove_file(&tmp);
        format!("history rename: {e}")
    })
}

/// The stored payload, or `None` when nothing is stored. A missing file, a
/// read error and a corrupt (non-JSON) file all degrade to `None` — the app
/// posture everywhere: scrollback loss is acceptable, a crash is not.
pub fn load_history(config_dir: &Path, terminal_id: &str) -> Result<Option<Value>, String> {
    let path = history_path(config_dir, terminal_id);
    let bytes = match fs::read(&path) {
        Ok(b) => b,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(format!("history read: {e}")),
    };
    match serde_json::from_slice::<Value>(&bytes) {
        Ok(value) => Ok(Some(value)),
        Err(_) => Ok(None), // corrupt file: nothing to restore
    }
}

/// Remove one terminal's history file. Idempotent: a missing file is `Ok`,
/// so the tab-close cleanup path never needs to check first.
pub fn delete_history(config_dir: &Path, terminal_id: &str) -> Result<(), String> {
    match fs::remove_file(history_path(config_dir, terminal_id)) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(format!("history delete: {e}")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn temp_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "fct-history-{tag}-{}-{}",
            std::process::id(),
            TMP_SEQ.fetch_add(1, Ordering::Relaxed)
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    /// Write → read round-trips the payload verbatim (the backend stores the
    /// envelope opaquely, so `t`/`v`/legacy shapes survive untouched).
    #[test]
    fn history_round_trips_verbatim() {
        let dir = temp_dir("roundtrip");
        let payload = json!({ "t": 1734200000000u64, "v": 3, "lines": ["C:\\>dir", "hello"] });
        save_history(&dir, "terminal-1", &payload).unwrap();

        let loaded = load_history(&dir, "terminal-1").unwrap();
        assert_eq!(loaded, Some(payload));

        fs::remove_dir_all(&dir).ok();
    }

    /// A second save replaces the first — overwrite semantics, no stale file
    /// and no temp file left behind.
    #[test]
    fn save_overwrites_the_previous_payload() {
        let dir = temp_dir("overwrite");
        save_history(&dir, "terminal-2", &json!({ "v": 3, "lines": ["first"] })).unwrap();
        let second = json!({ "t": 2u64, "v": 3, "lines": ["second", "second"] });
        save_history(&dir, "terminal-2", &second).unwrap();

        assert_eq!(load_history(&dir, "terminal-2").unwrap(), Some(second));
        let leftovers: Vec<_> = fs::read_dir(history_dir(&dir))
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
            .filter(|n| n.ends_with(".tmp"))
            .collect();
        assert!(leftovers.is_empty(), "temp file left behind: {leftovers:?}");

        fs::remove_dir_all(&dir).ok();
    }

    /// The size cap is the storage safety net: an over-cap payload is
    /// rejected and the previous file survives; a realistic capture (the
    /// renderer's 128 KiB cap) passes.
    #[test]
    fn save_rejects_over_cap_payloads() {
        let dir = temp_dir("cap");
        let good = json!({ "t": 1u64, "v": 3, "lines": ["ok".repeat(64 * 1024)] }); // ~128 KiB
        save_history(&dir, "terminal-3", &good).unwrap();

        let too_big = json!({ "t": 2u64, "v": 3, "lines": ["x".repeat(MAX_HISTORY_BYTES + 1)] });
        let err = save_history(&dir, "terminal-3", &too_big).unwrap_err();
        assert!(err.contains("cap"), "unexpected error: {err}");

        // The rejected save did not disturb the stored one.
        assert_eq!(load_history(&dir, "terminal-3").unwrap(), Some(good));

        fs::remove_dir_all(&dir).ok();
    }

    /// Missing file → `None`; a corrupt (non-JSON) file degrades to `None`
    /// instead of failing the command.
    #[test]
    fn load_degrades_to_none_when_missing_or_corrupt() {
        let dir = temp_dir("degrade");
        assert_eq!(load_history(&dir, "terminal-9").unwrap(), None);

        let path = history_path(&dir, "terminal-9");
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(&path, b"{ not json").unwrap();
        assert_eq!(load_history(&dir, "terminal-9").unwrap(), None);

        fs::remove_dir_all(&dir).ok();
    }

    /// Delete is idempotent: removing a missing file is not an error (the
    /// tab-close cleanup fires for every unmounted terminal).
    #[test]
    fn delete_is_idempotent() {
        let dir = temp_dir("delete");
        delete_history(&dir, "terminal-4").unwrap(); // missing: still Ok

        save_history(&dir, "terminal-4", &json!({ "v": 3, "lines": ["x"] })).unwrap();
        delete_history(&dir, "terminal-4").unwrap();
        assert_eq!(load_history(&dir, "terminal-4").unwrap(), None);
        delete_history(&dir, "terminal-4").unwrap(); // already gone: still Ok

        fs::remove_dir_all(&dir).ok();
    }

    /// Id sanitisation keeps the file inside the history directory: a
    /// traversal-shaped id loses its separators and can never resolve
    /// outside `terminal-history/`.
    #[test]
    fn sanitize_terminal_id_cannot_escape_the_directory() {
        let dir = temp_dir("sanitize");
        let path = history_path(&dir, "..\\..\\evil");
        assert!(path.starts_with(history_dir(&dir)), "escaped: {path:?}");
        let name = path.file_name().unwrap().to_string_lossy().into_owned();
        assert!(!name.contains('/') && !name.contains('\\') && !name.contains(':'));

        let path2 = history_path(&dir, "../../etc/passwd");
        assert!(path2.starts_with(history_dir(&dir)), "escaped: {path2:?}");

        // Empty id still yields a (degenerate but harmless) file name. The
        // `.json` suffix means even the all-dots id can never become a
        // bare `..` component: `..` + `.json` is `...json`.
        assert_eq!(sanitize_terminal_id(""), "");
        let path3 = history_path(&dir, "..");
        assert!(path3.starts_with(history_dir(&dir)), "escaped: {path3:?}");
        assert_eq!(path3.file_name().unwrap(), "...json");

        fs::remove_dir_all(&dir).ok();
    }
}