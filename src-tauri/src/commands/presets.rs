//! Named layout presets (plan §7 F10): thin store/read commands over the
//! `presets` key of `config.json` — a map of preset name → layout JSON
//! object. The Rust side never interprets the tree; applying a preset is
//! renderer-side, feeding the preset's layout through the same path as
//! `load_layout` at startup.
//!
//! Duplicate names overwrite (map semantics — the F10 decision). Every
//! command resolves to the envelope and never rejects (plan §3.1).

use serde_json::Value;
use tauri::State;

use super::{err, ok};
use crate::state::AppState;

/// `listPresets()` — `{success:true, presets: {name: layoutJson}}`; the map
/// is empty when nothing is stored (same absence-handling as `load_layout`,
/// but here an empty object rather than a missing key, since the renderer
/// only iterates it).
#[tauri::command]
pub fn list_presets(state: State<'_, AppState>) -> Value {
    ok(&[("presets", Value::Object(state.config.get_presets()))])
}

/// `savePreset(name, layoutJson)` — stores one preset under `name`,
/// overwriting any preset of the same name. `layoutJson` must be a JSON
/// object (the IPC contract: layout is an object, never a string).
#[tauri::command]
pub fn save_preset(state: State<'_, AppState>, name: String, layout_json: Value) -> Value {
    let name = name.trim();
    if name.is_empty() {
        return err("preset name must not be empty");
    }
    if !layout_json.is_object() {
        return err("layoutJson must be a JSON object");
    }
    state.config.set_preset(name, layout_json);
    ok(&[])
}

/// `deletePreset(name)` — removes one preset. Idempotent: a missing name
/// still resolves `{success:true}` (nothing left to delete).
#[tauri::command]
pub fn delete_preset(state: State<'_, AppState>, name: String) -> Value {
    let name = name.trim();
    if name.is_empty() {
        return err("preset name must not be empty");
    }
    state.config.delete_preset(name);
    ok(&[])
}