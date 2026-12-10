//! `get_available_shells` (plan §3.1 row 5).

use serde_json::Value;

use super::ok;
use crate::shells;

#[tauri::command]
pub fn get_available_shells() -> Value {
    // An ordered array, not a map: the renderer maps it in order and the
    // fallback shell depends on that order (AGENTS.md IPC contract).
    let shells = serde_json::to_value(shells::available()).unwrap_or_else(|_| Value::Array(vec![]));
    ok(&[("shells", shells)])
}