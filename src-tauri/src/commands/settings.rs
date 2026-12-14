//! Preferences commands (plan §7 backlog, decision D23): `get_settings`,
//! `save_settings`, `set_quake_shortcut`.
//!
//! All three follow the never-reject contract (plan §3.1): they resolve to
//! `{success:true, ...}` or `{success:false, error}`.

use serde_json::Value;
use tauri::{AppHandle, State};
use tauri_plugin_global_shortcut::GlobalShortcutExt;

use super::{err, ok};
use crate::state::AppState;
use crate::window;

/// The full settings document, serialised camelCase with defaults filled in
/// for anything missing.
#[tauri::command]
pub fn get_settings(state: State<'_, AppState>) -> Value {
    ok(&[(
        "settings",
        serde_json::to_value(state.config.get_settings()).unwrap_or(Value::Null),
    )])
}

/// Apply a partial settings object (camelCase keys) to the stored settings
/// and persist. Unknown keys are an error so UI typos surface instead of
/// vanishing; `quakeShortcut` must go through `set_quake_shortcut` (it needs
/// a live re-registration).
#[tauri::command]
pub fn save_settings(state: State<'_, AppState>, patch: Value) -> Value {
    let Value::Object(map) = &patch else {
        return err("patch must be a JSON object");
    };

    let mut settings = state.config.get_settings();
    if let Err(e) = settings.apply_patch(map) {
        return err(e);
    }

    // The shell id must exist among the detected shells or the custom
    // profiles (F11), otherwise every new terminal would silently fall back
    // to `cmd`.
    if let Some(shell) = settings.default_shell.as_deref() {
        let known = crate::shells::available().iter().any(|s| s.id == shell)
            || state.config.get_custom_shells().iter().any(|s| s.id == shell);
        if !known {
            return err(format!("unknown shell '{shell}'"));
        }
    }

    let settings = settings.normalize();
    let value = serde_json::to_value(&settings).unwrap_or(Value::Null);
    state.config.set_settings(&settings);

    ok(&[("settings", value)])
}

/// Rebind the quake toggle at runtime: validate the accelerator, unregister
/// the old one, register the new one, and only then persist — so
/// `config.json` never describes a shortcut the app is not listening for.
///
/// A registration failure (e.g. the combination is taken by another app) is
/// returned as `{success:false, error}`; the old binding stays live and the
/// settings UI keeps showing it.
#[tauri::command]
pub fn set_quake_shortcut(app: AppHandle, state: State<'_, AppState>, shortcut: String) -> Value {
    let shortcut = shortcut.trim().to_owned();

    // Validate before touching anything: an unparseable string must not
    // leave the current shortcut unregistered.
    if shortcut.parse::<tauri_plugin_global_shortcut::Shortcut>().is_err() {
        return err(format!("'{shortcut}' is not a valid shortcut"));
    }

    let old = state.registered_shortcut.lock().unwrap().clone();
    if old == shortcut {
        return ok(&[("shortcut", serde_json::json!(shortcut))]);
    }

    crate::log::line(
        &state.log_dir,
        &format!("quake: rebinding '{old}' -> '{shortcut}'"),
    );

    // Register the new binding *before* unregistering the old one: if the
    // new combination is taken by another app, the current toggle stays
    // live instead of being lost.
    if let Err(e) = window::quake::register(&app, &shortcut) {
        crate::log::line(
            &state.log_dir,
            &format!("quake: register '{shortcut}' failed: {e}"),
        );
        return err(format!("could not register '{shortcut}': {e}"));
    }

    if let Err(e) = app.global_shortcut().unregister(old.as_str()) {
        // Almost always means it was already gone; a lingering old binding
        // is a harmless duplicate until the next restart.
        crate::log::line(
            &state.log_dir,
            &format!("quake: unregister '{old}' failed: {e}"),
        );
    }

    *state.registered_shortcut.lock().unwrap() = shortcut.clone();

    let mut settings = state.config.get_settings();
    settings.quake_shortcut = shortcut.clone();
    state.config.set_settings(&settings);

    ok(&[("shortcut", serde_json::json!(shortcut))])
}