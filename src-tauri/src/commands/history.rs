//! P7 (plan §7): the scrollback file-store commands the renderer replaced
//! localStorage with. One JSON file per terminal under
//! `<app config dir>/terminal-history/` (`history.rs`), keyed by terminal id.
//!
//! The payload is opaque — the renderer's `{t, v, lines}` envelope, stored
//! verbatim (the `layout` command's precedent), so envelope versions and
//! legacy v1/v2 shapes round-trip untouched. All three resolve to the
//! envelope and never reject (plan §3.1); `load_terminal_history` omits the
//! `payload` key when nothing is stored — the `load_layout` convention.

use serde_json::{json, Value};
use tauri::State;

use super::{err, ok};
use crate::{history, state::AppState};

/// `saveTerminalHistory(terminalId, payload)` — stores the renderer's
/// history envelope verbatim; atomic write, hard per-file size cap in
/// `history.rs`. Overwrites any previous file for the same terminal.
#[tauri::command]
pub fn save_terminal_history(
    state: State<'_, AppState>,
    terminal_id: String,
    payload: Value,
) -> Value {
    match history::save_history(&state.log_dir, &terminal_id, &payload) {
        Ok(()) => ok(&[]),
        Err(e) => err(e),
    }
}

/// `loadTerminalHistory(terminalId)` — `{success:true, exists:true, payload}`
/// when a file is stored, `{success:true, exists:false}` (no `payload` key)
/// when nothing is. A corrupt file degrades to `exists:false`.
#[tauri::command]
pub fn load_terminal_history(state: State<'_, AppState>, terminal_id: String) -> Value {
    match history::load_history(&state.log_dir, &terminal_id) {
        Ok(Some(payload)) => ok(&[("exists", json!(true)), ("payload", payload)]),
        Ok(None) => ok(&[("exists", json!(false))]),
        Err(e) => err(e),
    }
}

/// `deleteTerminalHistory(terminalId)` — idempotent removal, used by the
/// tab-close cleanup path (a grace-period delete after unmount, so HMR
/// remounts can cancel it).
#[tauri::command]
pub fn delete_terminal_history(state: State<'_, AppState>, terminal_id: String) -> Value {
    match history::delete_history(&state.log_dir, &terminal_id) {
        Ok(()) => ok(&[]),
        Err(e) => err(e),
    }
}