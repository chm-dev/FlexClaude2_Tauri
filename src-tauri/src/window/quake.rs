//! Alt+` window toggle.
//!
//! Two user decisions from 2026-12-10 simplify this beyond the plan:
//!
//! * **No slide animation.** The Electron app's 9-frame / 150 ms quake
//!   (`src/toggleAnimation.js`) is not ported; toggling is a plain `hide()` /
//!   `show()`. That also removes the need for the animation guard the plan
//!   proposed in §2.4 — there is no frame loop to race.
//! * **Alt+Shift+` is not implemented.** The reset-to-default-bounds shortcut
//!   (`src/globalShortcuts.js:47-80`) is dropped for now.
//!
//! Semantics kept from the source (`globalShortcuts.js:17-36`): visible and
//! focused → hide; visible but not focused → focus; hidden → show.

use tauri::WebviewWindow;

use crate::config::Config;

pub fn toggle(window: &WebviewWindow, focused: bool, config: &Config) {
    if window.is_visible().unwrap_or(false) {
        if focused {
            let _ = window.hide();
            // The webview survives `hide()`, so the PTYs keep running; make
            // sure the geometry we are about to lose track of is on disk.
            config.flush();
        } else {
            let _ = window.set_focus();
        }
    } else {
        let _ = window.show();
        let _ = window.set_focus();
    }
}