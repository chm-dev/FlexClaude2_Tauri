//! Shell commands: `get_available_shells`, plus the F11 custom-profile trio
//! (`get_custom_shells` / `save_shells`). Plan §7 F11 revives the dead
//! `shells` config key (plan §1.6/C9): user profiles `{id, name, executable,
//! args}` stored under the top-level `shells` key, listed alongside the
//! built-ins in every picker. Built-ins stay immutable.

use serde_json::Value;
use tauri::State;

use super::{err, ok};
use crate::shells::{self, CustomShell};
use crate::state::AppState;

/// `{success:true, shells:[ShellDef]}` — the built-ins (existence-filtered,
/// ordered) followed by the custom profiles whose executable exists, so the
/// TopBar shell buttons and the Settings default-shell dropdown pick both up
/// with no renderer change (plan §3.1 row 5 contract unchanged).
#[tauri::command]
pub fn get_available_shells(state: State<'_, AppState>) -> Value {
    let custom = state.config.get_custom_shells();
    let merged = shells::available_with_custom(&custom);
    let shells = serde_json::to_value(merged).unwrap_or_else(|_| Value::Array(vec![]));
    ok(&[("shells", shells)])
}

/// F11: the raw stored profiles (`{success:true, shells:[CustomShell]}`). The
/// Settings "Shells" editor needs the records as saved, not the merged picker
/// list — built-ins are not editable, so they never appear here.
#[tauri::command]
pub fn get_custom_shells(state: State<'_, AppState>) -> Value {
    let shells = state.config.get_custom_shells();
    ok(&[("shells", serde_json::to_value(shells).unwrap_or(Value::Null))])
}

/// F11: replace the whole custom profile list with `shells` (a JSON array of
/// `{id?, name, executable, args?}`). The backend trims, assigns missing
/// `custom-N` ids, and rejects empty names/executables and reserved or
/// duplicate ids — the renderer's echo is the normalised list, ids included.
/// An empty list removes the `shells` key. Never rejects.
#[tauri::command]
pub fn save_shells(state: State<'_, AppState>, shells: Value) -> Value {
    if !shells.is_array() {
        return err("shells must be an array");
    }
    let parsed: Vec<CustomShell> = match serde_json::from_value(shells) {
        Ok(profiles) => profiles,
        Err(e) => return err(format!("invalid shell profile: {e}")),
    };
    let normalised = match shells::normalize_custom(&parsed) {
        Ok(profiles) => profiles,
        Err(e) => return err(e),
    };

    state.config.set_custom_shells(&normalised);
    ok(&[("shells", serde_json::to_value(normalised).unwrap_or(Value::Null))])
}