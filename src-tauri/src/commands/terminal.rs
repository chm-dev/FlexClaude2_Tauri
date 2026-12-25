//! `create_terminal` / `write_terminal` / `resize_terminal` / `close_terminal`
//! — the four commands M1 needs (plan §3.1).
//!
//! The commands are **synchronous**, unlike the plan's §2.3 suggestion of
//! `#[tauri::command(async)]`. Reason: Electron's `create-terminal` handler
//! spawns inline and only then resolves (`main.js:218-255`), and
//! `TerminalComponent.jsx:172-185` attaches its input handler and fires the
//! first resize from that `.then()`. If the promise resolved before the PTY
//! existed, the initial `resize_terminal` would hit "Terminal not found" and
//! the terminal would be stuck at the 80×30 spawn size until the next resize
//! event. Opening a ConPTY is tens of milliseconds; the webview's JS thread is
//! unaffected either way.

use std::sync::{Arc, Mutex};

use serde_json::{json, Value};
use tauri::ipc::Channel;
use tauri::State;
use portable_pty::PtySize;

use super::{err, ok};
use crate::pty::manager::{Reserve, SinksHolder};
use crate::pty::session::{self, ExitEvent, Sinks};
use crate::shells;
use crate::state::AppState;

/// Matches `shellConfig.js:314-329` (`getSpawnOptions`).
const INITIAL_COLS: u16 = 80;
const INITIAL_ROWS: u16 = 30;

/// F1/F16/F24: is `p` a directory this shell can actually start in? A
/// Windows-local path must exist on disk; a leading `/` is a Linux path, which
/// only a `wsl` shell accepts (and only when it is safe to embed in the spawn
/// hook). Used to validate both the renderer's inherited `cwd` and the cwd
/// persisted at the last app exit.
///
/// Unix (issue #27): any absolute path that is an existing directory is
/// valid (the shell's working directory is passed to `cmd.cwd` directly).
#[cfg(windows)]
fn spawn_cwd_is_valid(shell: &shells::ShellDef, p: &str) -> bool {
    if p.starts_with('/') {
        shell.id == "wsl" && shells::wsl_cwd_is_safe(p)
    } else {
        std::path::Path::new(p).is_dir()
    }
}

#[cfg(not(windows))]
fn spawn_cwd_is_valid(_shell: &shells::ShellDef, p: &str) -> bool {
    let path = std::path::Path::new(p);
    path.is_absolute() && path.is_dir()
}

#[tauri::command]
pub fn create_terminal(
    state: State<'_, AppState>,
    terminal_id: String,
    shell_id: Option<String>,
    on_data: Channel<String>,
    on_exit: Channel<ExitEvent>,
    // Unix ms of the renderer's last scrollback capture (R12 handshake):
    // on reattach, everything the PTY produced *after* this timestamp is
    // replayed — output made while no page was listening (page reload).
    // `None` (fresh page state, no stored entry) replays nothing.
    since_ms: Option<u64>,
    // F1/F16: spawn directory inherited from another terminal (split / new
    // tab). `None` or a path that is not a directory → the shell default
    // (home). A WSL terminal reports a Linux path, inherited by a wsl split.
    // F24: for a tab restored from the saved layout this is the stale
    // creation-time value; the cwd persisted at the last app exit wins when
    // the backend has one for this id (see the spawn_cwd resolution below).
    cwd: Option<String>,
) -> Value {
    // The Channels live in a shared holder from the start, so a recreate that
    // lands while this spawn is still in flight can swap them in instead of
    // having them dropped (plan §3.3.1, HANDOFF "Known rough edges").
    let holder: SinksHolder = Arc::new(Mutex::new(Some(Sinks {
        data: on_data,
        exit: on_exit,
    })));

    let generation = state.terminals.next_generation();
    match state.terminals.reserve(&terminal_id, generation, Arc::clone(&holder)) {
        Reserve::Reserved => {}
        // Already exists: repoint it at the new Channels and do not spawn
        // again (`main.js:222-225`).
        Reserve::Ready(terminal) => {
            if let Some(sinks) = holder.lock().unwrap().take() {
                terminal.reattach(sinks, since_ms);
            }
            return ok(&[("existed", json!(true))]);
        }
        // A spawn for this id is in flight: hand it the new Channels so the
        // finished terminal streams to the remounted component.
        Reserve::Starting(in_flight) => {
            if let Some(sinks) = holder.lock().unwrap().take() {
                *in_flight.lock().unwrap() = Some(sinks);
            }
            return ok(&[("existed", json!(true))]);
        }
    }

    // F11: custom profiles resolve alongside the built-ins; a missing
    // executable falls through to the default shell, as before.
    let Some(shell) = shells::get(shell_id.as_deref(), &state.config.get_custom_shells()) else {
        state.terminals.close(&terminal_id);
        return err("No valid shell configuration found");
    };

    let initial = PtySize {
        rows: INITIAL_ROWS,
        cols: INITIAL_COLS,
        pixel_width: 0,
        pixel_height: 0,
    };

    // F1: only spawn in the inherited cwd when it is a real directory — a
    // stale path (folder deleted since the split was prepared) must not fail
    // the spawn; it falls back to the shell default. F16: a WSL terminal
    // reports a Linux cwd, which is not a Windows directory; for a wsl shell
    // it is passed through (and baked into the spawn hook as a `cd`) when it
    // is a safe absolute Linux path.
    //
    // F24 (restart retention): the cwd this terminal had at the last app exit
    // wins over the renderer's `cwd` argument. For a tab restored from the
    // saved layout that argument is the *creation-time* value (stale — the
    // user may have `cd`ed since), while the persisted entry is the live one
    // captured at exit. A split/new-tab carries a fresh id with no stored
    // entry, so its explicit `cwd` still applies; a stored path that no longer
    // exists falls through to the explicit one, then to the shell default.
    let spawn_cwd = state
        .config
        .get_terminal_cwd(&terminal_id)
        .filter(|p| spawn_cwd_is_valid(&shell, p))
        .or_else(|| cwd.filter(|p| spawn_cwd_is_valid(&shell, p)));

    match session::spawn(
        terminal_id.clone(),
        generation,
        &shell,
        spawn_cwd.as_deref(),
        holder,
        initial,
        state.terminals.clone(),
        state.job.as_ref(),
        state.log_dir.as_path(),
    ) {
        Ok(terminal) => {
            if let Some(orphan) = state.terminals.install(&terminal_id, generation, terminal) {
                // Closed or superseded while we were spawning.
                orphan.close();
            }
            ok(&[("existed", json!(false))])
        }
        Err(e) => {
            state.terminals.close(&terminal_id);
            err(format!("Failed to spawn terminal: {e}"))
        }
    }
}

#[tauri::command]
pub fn write_terminal(state: State<'_, AppState>, terminal_id: String, data: String) -> Value {
    match state.terminals.ready(&terminal_id) {
        Some(terminal) => {
            terminal.write(data.into_bytes());
            ok(&[])
        }
        None => err("Terminal not found"),
    }
}

#[tauri::command]
pub fn resize_terminal(
    state: State<'_, AppState>,
    terminal_id: String,
    cols: u16,
    rows: u16,
) -> Value {
    match state.terminals.ready(&terminal_id) {
        Some(terminal) => {
            terminal.resize(cols, rows);
            ok(&[])
        }
        None => err("Terminal not found"),
    }
}

#[tauri::command]
pub fn close_terminal(state: State<'_, AppState>, terminal_id: String) -> Value {
    if state.terminals.close(&terminal_id) {
        ok(&[])
    } else {
        err("Terminal not found")
    }
}

/// F1/F16/F27: the working directory of a terminal, for a split or new tab to
/// inherit. Windows: pwsh/wps report via the prompt wrapper, wsl via a bash
/// `PROMPT_COMMAND` hook (OSC 7); cmd and `bash.exe` custom shells are read
/// live from the child process's PEB instead — cmd's prompt template is dead
/// under Clink and custom shells get no hook. Unix (#27): every shell is read
/// live from `/proc/<pid>/cwd` (no prompt hooks). `{success:true,
/// cwd:null}` when no cwd can be read yet (e.g. a Windows non-bash custom
/// shell, or a dead process) — the renderer then passes no cwd and the new
/// terminal spawns in home. A WSL terminal reports a Linux path, which a wsl
/// split inherits via `cd`.
#[tauri::command]
pub fn get_terminal_cwd(state: State<'_, AppState>, terminal_id: String) -> Value {
    match state.terminals.ready(&terminal_id) {
        Some(terminal) => ok(&[(
            "cwd",
            match terminal.cwd() {
                Some(c) => json!(c),
                None => Value::Null,
            },
        )]),
        None => err("Terminal not found"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn shell(id: &str) -> shells::ShellDef {
        shells::ShellDef {
            id: id.to_owned(),
            name: id.to_owned(),
            executable: id.to_owned(),
            args: Vec::new(),
            cwd: "${HOMEPATH}".to_owned(),
            env: Default::default(),
            icon: id.to_owned(),
        }
    }

    fn temp_dir(tag: &str) -> PathBuf {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!(
            "fct-cwd-gate-{tag}-{}-{nanos}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn spawn_cwd_accepts_an_existing_absolute_directory() {
        let dir = temp_dir("ok");
        let p = dir.to_string_lossy().into_owned();
        #[cfg(windows)]
        let s = shell("cmd");
        #[cfg(not(windows))]
        let s = shell("bash");
        assert!(spawn_cwd_is_valid(&s, &p), "{p} should be a valid spawn cwd");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn spawn_cwd_rejects_nonexistent_relative_and_non_directory_paths() {
        let dir = temp_dir("bad");
        let p = dir.to_string_lossy().into_owned();
        #[cfg(windows)]
        let s = shell("cmd");
        #[cfg(not(windows))]
        let s = shell("bash");
        let missing = dir.join("missing").to_string_lossy().into_owned();
        assert!(!spawn_cwd_is_valid(&s, &missing), "nonexistent must be rejected");
        assert!(!spawn_cwd_is_valid(&s, "relative/path"), "relative must be rejected");
        assert!(!spawn_cwd_is_valid(&s, ""), "empty must be rejected");

        let file = dir.join("not-a-dir.txt");
        std::fs::write(&file, b"x").unwrap();
        let file = file.to_string_lossy().into_owned();
        assert!(!spawn_cwd_is_valid(&s, &file), "a file must be rejected");
        let _ = std::fs::remove_dir_all(&p);
    }

    /// Windows keeps the F16 WSL exception: a leading `/` is a Linux path,
    /// accepted only by `wsl` and only when safe to embed in the spawn hook.
    #[cfg(windows)]
    #[test]
    fn spawn_cwd_windows_accepts_a_safe_linux_path_only_for_wsl() {
        let wsl = shell("wsl");
        let cmd = shell("cmd");
        assert!(spawn_cwd_is_valid(&wsl, "/home/user"));
        assert!(!spawn_cwd_is_valid(&cmd, "/home/user"));
        assert!(!spawn_cwd_is_valid(&wsl, "/home/x'; rm -rf /"));

        let dir = temp_dir("win");
        let p = dir.to_string_lossy().into_owned();
        assert!(spawn_cwd_is_valid(&cmd, &p));
        assert!(spawn_cwd_is_valid(&wsl, &p));
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Unix (issue #27): an absolute existing directory is valid for any
    /// shell — including paths that are not under the old Windows drive
    /// model (e.g. `/home`, `/tmp`).
    #[cfg(not(windows))]
    #[test]
    fn spawn_cwd_unix_accepts_an_absolute_directory_for_any_shell() {
        let dir = temp_dir("linux");
        let p = dir.to_string_lossy().into_owned();
        for id in ["bash", "zsh", "fish", "sh", "wsl", "custom-1"] {
            assert!(spawn_cwd_is_valid(&shell(id), &p), "{id} should accept {p}");
        }
        // The filesystem root is a valid absolute directory too.
        assert!(spawn_cwd_is_valid(&shell("bash"), "/"));
        assert!(!spawn_cwd_is_valid(&shell("bash"), "/definitely/not/a/dir"));
        assert!(!spawn_cwd_is_valid(&shell("bash"), "relative"));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
