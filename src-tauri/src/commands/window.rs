//! `window_control` (plan §3.1 row 8), port of `main.js:328-357`.
//!
//! An unknown action must resolve to `{success:false, error:"Unknown action"}`
//! rather than reject — M2 criterion 6.

use serde_json::Value;
use tauri::{AppHandle, Manager};

use super::{err, ok};

const WINDOW_LABEL: &str = "main";

#[tauri::command]
pub fn window_control(app: AppHandle, action: String) -> Value {
    let Some(window) = app.get_webview_window(WINDOW_LABEL) else {
        return err("Main window not available");
    };

    match action.as_str() {
        "minimize" => {
            let _ = window.minimize();
        }
        "maximize" => {
            if window.is_maximized().unwrap_or(false) {
                let _ = window.unmaximize();
            } else {
                let _ = window.maximize();
            }
        }
        "close" => {
            // Goes through CloseRequested, so the run loop tears the PTYs down.
            let _ = window.close();
        }
        _ => return err("Unknown action"),
    }

    ok(&[])
}