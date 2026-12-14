//! `read_text_file` / `write_text_file` (roadmap F9): plain text I/O for
//! file-backed editor tabs.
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
}