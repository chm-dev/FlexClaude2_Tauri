//! Preferences commands (plan §7 backlog, decision D23): `get_settings`,
//! `save_settings`, `set_quake_shortcut`, `adjust_quake_height`.
//!
//! All follow the never-reject contract (plan §3.1): they resolve to
//! `{success:true, ...}` or `{success:false, error}`.

use serde_json::Value;
use tauri::{AppHandle, Manager, PhysicalPosition, PhysicalSize, State, WebviewWindow};
use tauri_plugin_global_shortcut::GlobalShortcutExt;

use super::{err, ok};
use crate::settings::{Settings, MAX_QUAKE_HEIGHT_PERCENT, MIN_QUAKE_HEIGHT_PERCENT};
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

/// Pure clamp arithmetic for `adjust_quake_height`: `current + delta`,
/// clamped to `[MIN_QUAKE_HEIGHT_PERCENT, MAX_QUAKE_HEIGHT_PERCENT]`. i64
/// math so even an out-of-range `delta` (the command clamps instead of
/// erroring, per the guard) cannot overflow the u32 percent.
pub fn clamp_height(current: u32, delta: i32) -> u32 {
    let new = i64::from(current) + i64::from(delta);
    new.clamp(MIN_QUAKE_HEIGHT_PERCENT as i64, MAX_QUAKE_HEIGHT_PERCENT as i64) as u32
}

/// Post-M6: resize the quake console vertically by `delta` percentage points
/// (the renderer's `quakeHeightUp`/`quakeHeightDown` shortcuts send +5/-5;
/// holding the key repeats keydown, so this is called in a burst).
///
/// The new percent is clamped to the documented bounds, persisted through
/// the same debounced writer as every other setting (a key-repeat storm
/// coalesces to at most one write per interval, so it cannot hammer the
/// disk), and applied live when the main window is visible and not
/// maximized — unanimated, anchored to the configured `quakeEdge`, so the
/// height change reads as an instantaneous resize. A hidden window keeps
/// the old geometry; the next slide reads the settings fresh and lands at
/// the new percent.
#[tauri::command]
pub fn adjust_quake_height(app: AppHandle, state: State<'_, AppState>, delta: i32) -> Value {
    let mut settings = state.config.get_settings();
    let new_pct = clamp_height(settings.quake_height_percent, delta);
    settings.quake_height_percent = new_pct;
    state.config.set_settings(&settings);

    if let Some(window) = app.get_webview_window(crate::WINDOW_LABEL) {
        if window.is_visible().unwrap_or(false) && !window.is_maximized().unwrap_or(false) {
            resize_quake_window(&window, &settings);
        }
    }

    ok(&[("quakeHeightPercent", serde_json::json!(new_pct))])
}

/// Live (unanimated) resize of the visible quake window: recompute the
/// quake geometry for the new percent and set size-then-position so the
/// window stays anchored to its configured edge. The window is frameless,
/// so outer == inner. Failures (no position/size/monitor) are silently
/// skipped — the setting is still persisted and the next slide applies it.
fn resize_quake_window(window: &WebviewWindow, settings: &Settings) {
    let Ok(pos) = window.outer_position() else {
        return;
    };
    let Ok(size) = window.outer_size() else {
        return;
    };
    let Some(monitor) = window::quake::monitor_rect(window) else {
        return;
    };
    let geo = window::quake::quake_geometry(
        monitor,
        (pos.x, pos.y, size.width, size.height),
        &settings.quake_edge,
        settings.quake_height_percent,
    );
    let _ = window.set_size(PhysicalSize::new(geo.target.2, geo.target.3));
    let _ = window.set_position(PhysicalPosition::new(geo.target.0, geo.target.1));
}

#[cfg(test)]
mod tests {
    use super::clamp_height;
    use crate::settings::{MAX_QUAKE_HEIGHT_PERCENT, MIN_QUAKE_HEIGHT_PERCENT};

    #[test]
    fn clamp_height_steps_and_clamps_at_both_bounds() {
        // Normal steps.
        assert_eq!(clamp_height(50, 5), 55);
        assert_eq!(clamp_height(50, -5), 45);

        // Bounds: clamp to MIN/MAX rather than running past them.
        assert_eq!(clamp_height(12, -5), MIN_QUAKE_HEIGHT_PERCENT);
        assert_eq!(clamp_height(98, 5), MAX_QUAKE_HEIGHT_PERCENT);

        // Repeats at the limits (key-repeat hammering) stay put.
        assert_eq!(
            clamp_height(MIN_QUAKE_HEIGHT_PERCENT, -5),
            MIN_QUAKE_HEIGHT_PERCENT
        );
        assert_eq!(clamp_height(MIN_QUAKE_HEIGHT_PERCENT, -1000), MIN_QUAKE_HEIGHT_PERCENT);
        assert_eq!(clamp_height(MAX_QUAKE_HEIGHT_PERCENT, 5), MAX_QUAKE_HEIGHT_PERCENT);
        assert_eq!(clamp_height(MAX_QUAKE_HEIGHT_PERCENT, 1000), MAX_QUAKE_HEIGHT_PERCENT);

        // Negative/positive overflow: i64 arithmetic absorbs the full i32
        // delta range without wrapping, and the guard clamps instead of
        // erroring (|delta| > 50 is not special-cased).
        assert_eq!(clamp_height(50, i32::MAX), MAX_QUAKE_HEIGHT_PERCENT);
        assert_eq!(clamp_height(50, i32::MIN), MIN_QUAKE_HEIGHT_PERCENT);
        assert_eq!(clamp_height(10, i32::MAX), MAX_QUAKE_HEIGHT_PERCENT);
        assert_eq!(clamp_height(100, i32::MIN), MIN_QUAKE_HEIGHT_PERCENT);
    }
}