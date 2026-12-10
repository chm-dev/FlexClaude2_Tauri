//! Window geometry: defaults, validation and scale-factor handling
//! (plan §2.5, R8). Port of `src/windowUtils.js`, made stricter.

use tauri::{Monitor, WebviewWindow};

use crate::config::{Bounds, Config};

/// Fallback for the pathological case where no monitor can be enumerated.
const FALLBACK: Bounds = Bounds {
    x: 0,
    y: 0,
    width: 1280,
    height: 720,
    scale_factor: 1.0,
};

/// Primary display full width × half height, at the display's origin
/// (`windowUtils.js:3-11`).
pub fn default_bounds(m: &Monitor) -> Bounds {
    let position = m.position();
    let size = m.size();
    Bounds {
        x: position.x,
        y: position.y,
        width: size.width,
        height: size.height / 2,
        scale_factor: m.scale_factor(),
    }
}

/// The monitor to base geometry on: the one under the window, else the primary.
fn target_monitor(window: &WebviewWindow) -> Option<Monitor> {
    window
        .current_monitor()
        .ok()
        .flatten()
        .or_else(|| window.primary_monitor().ok().flatten())
}

/// Saved bounds if they still make sense, rescaled to the current display and
/// rejected otherwise.
///
/// Stricter than `windowUtils.js:20-35`, which only tests the top-left point:
/// a rect whose *centre* is off-screen is unreachable by dragging, so it is
/// rejected here too (plan M3 criterion 3).
pub fn resolve(window: &WebviewWindow, saved: Option<Bounds>) -> Bounds {
    let monitors = window.available_monitors().unwrap_or_default();

    let Some(monitor) = target_monitor(window) else {
        return saved.unwrap_or(FALLBACK);
    };

    let Some(bounds) = saved else {
        return default_bounds(&monitor);
    };

    if bounds.width == 0 || bounds.height == 0 {
        return default_bounds(&monitor);
    }

    // Rescale if the display's scale factor changed since the last save — the
    // "window enormous after switching to 150 %" class of bug (plan §2.5).
    let ratio = if bounds.scale_factor > 0.0 {
        monitor.scale_factor() / bounds.scale_factor
    } else {
        1.0
    };
    let width = ((bounds.width as f64) * ratio).round().max(1.0) as u32;
    let height = ((bounds.height as f64) * ratio).round().max(1.0) as u32;

    let centre_x = bounds.x + (width / 2) as i32;
    let centre_y = bounds.y + (height / 2) as i32;
    let on_screen = monitors.is_empty()
        || monitors.iter().any(|m| {
            let p = m.position();
            let s = m.size();
            centre_x >= p.x
                && centre_x < p.x + s.width as i32
                && centre_y >= p.y
                && centre_y < p.y + s.height as i32
        });

    if !on_screen {
        return default_bounds(&monitor);
    }

    Bounds {
        x: bounds.x,
        y: bounds.y,
        width,
        height,
        scale_factor: monitor.scale_factor(),
    }
}

/// Persist the current geometry. Called from `Resized`/`Moved`; the config
/// writer debounces it to at most one disk write per 250 ms.
///
/// Skipped while maximized, matching `main.js:131-141`.
///
/// The position/size mix is deliberate, not an oversight: Tauri's
/// `set_position` forwards to tao's `set_outer_position` while `set_size`
/// forwards to `set_inner_size` (verified in `tauri-runtime-wry`). Saving
/// outer position + inner size is therefore exactly what `setup` needs to put
/// the window back where it was. For a frameless window the two are equal
/// anyway.
pub fn save(window: &WebviewWindow, config: &Config) {
    if window.is_maximized().unwrap_or(false) {
        return;
    }

    let (Ok(position), Ok(size)) = (window.outer_position(), window.inner_size()) else {
        return;
    };

    config.set_bounds(Bounds {
        x: position.x,
        y: position.y,
        width: size.width,
        height: size.height,
        scale_factor: window.scale_factor().unwrap_or(1.0),
    });
}

/// Convenience for `setup`: resolve from the saved document.
pub fn resolve_saved(window: &WebviewWindow, config: &Config) -> Bounds {
    resolve(window, config.get_bounds())
}