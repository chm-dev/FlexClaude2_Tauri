//! `save_layout` / `load_layout` (plan §3.1 rows 6-7), ports of
//! `main.js:301-325`.
//!
//! The layout is an opaque JSON **object**, stored verbatim under the
//! `layout` key of `config.json` — the same key name the Electron file uses
//! (M2 criterion 3). The Rust side never models the FlexLayout tree, so
//! unknown keys and array order survive the round-trip (plan §2.5).
//!
//! Both commands resolve to the envelope and never reject: `App.jsx` calls
//! `saveLayout` without a `.catch` in four places.

use serde_json::Value;
use tauri::State;

use super::ok;
use crate::state::AppState;

/// `saveLayout(layoutJson)` — stores the tree verbatim; the disk write is
/// debounced by `config.rs` (M2 criterion 7).
#[tauri::command]
pub fn save_layout(state: State<'_, AppState>, layout_json: Value) -> Value {
    state.config.set_layout(layout_json);
    ok(&[])
}

/// `loadLayout()` — the stored layout as a JSON object, or `{success:true}`
/// with **no** `layoutJson` key when nothing is stored. That absence is
/// load-bearing: `App.jsx:93` (`result.success && result.layoutJson`) falls
/// through to the default layout (M2 criterion 5).
#[tauri::command]
pub fn load_layout(state: State<'_, AppState>) -> Value {
    match state.config.get_layout() {
        Some(layout) => ok(&[("layoutJson", layout)]),
        None => ok(&[]),
    }
}
