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

    let Some(shell) = shells::get(shell_id.as_deref()) else {
        state.terminals.close(&terminal_id);
        return err("No valid shell configuration found");
    };

    let initial = PtySize {
        rows: INITIAL_ROWS,
        cols: INITIAL_COLS,
        pixel_width: 0,
        pixel_height: 0,
    };

    match session::spawn(
        terminal_id.clone(),
        generation,
        &shell,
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