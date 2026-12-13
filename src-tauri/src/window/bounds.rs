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

/// Rescales a saved physical size for a changed display scale factor — the
/// "window enormous after switching to 150 %" class of bug (plan §2.5).
///
/// `saved_scale <= 0` can only come from an explicitly corrupt `"scaleFactor"`
/// (a *missing* one fails `Bounds` deserialization outright and lands on the
/// default bounds). Corrupt scale means "unknown": the size is kept as-is
/// rather than rescaled by a guess. This matches the pre-refactor behaviour.
///
/// Pure: unit-tested below. Position is deliberately *not* rescaled — see
/// the note on `resolve`.
fn rescaled_size(width: u32, height: u32, saved_scale: f64, current_scale: f64) -> (u32, u32) {
    let ratio = if saved_scale > 0.0 {
        current_scale / saved_scale
    } else {
        1.0
    };
    (
        ((width as f64) * ratio).round().max(1.0) as u32,
        ((height as f64) * ratio).round().max(1.0) as u32,
    )
}

/// True when the *centre* of the rect `(x, y, width, height)` falls inside any
/// of the given monitor rects `(x, y, width, height)`.
///
/// Stricter than `windowUtils.js:20-35`, which only tests the top-left point:
/// a rect whose centre is off-screen is unreachable by dragging, so it is
/// rejected here too (plan M3 criterion 3). An empty monitor list (nothing
/// enumerable — a transient failure, not a real "no screen") is never
/// rejected; keeping the saved rect beats throwing it away.
///
/// Pure: unit-tested below.
fn centre_on_screen(
    x: i32,
    y: i32,
    width: u32,
    height: u32,
    monitors: &[(i32, i32, i32, i32)],
) -> bool {
    monitors.is_empty()
        || monitors.iter().any(|&(mx, my, mw, mh)| {
            let centre_x = x + (width / 2) as i32;
            let centre_y = y + (height / 2) as i32;
            centre_x >= mx
                && centre_x < mx + mw
                && centre_y >= my
                && centre_y < my + mh
        })
}

/// Saved bounds if they still make sense, rescaled to the current display and
/// rejected otherwise.
///
/// Note on position (A4, recorded 2026-12-13): `x`/`y` are *not* rescaled
/// when the scale factor changes. Only the size is. Rationale: on a scale
/// change the saved physical position still points at the same region of the
/// desktop, and rescaling it would move the window relative to the monitors —
/// which matters on multi-monitor setups where the physical layout, not the
/// scale, decides where the window belongs. If the stale position lands the
/// window somewhere unusable, the centre test below rejects it and the
/// primary-monitor default is used instead.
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

    let (width, height) =
        rescaled_size(bounds.width, bounds.height, bounds.scale_factor, monitor.scale_factor());

    let rects: Vec<(i32, i32, i32, i32)> = monitors
        .iter()
        .map(|m| {
            let p = m.position();
            let s = m.size();
            (p.x, p.y, s.width as i32, s.height as i32)
        })
        .collect();

    if !centre_on_screen(bounds.x, bounds.y, width, height, &rects) {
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
/// Skipped while minimized: a minimized window reports a placeholder rect
/// (small off-screen size, `-32000` position), which would otherwise be saved
/// verbatim and restore as a stuck window (HANDOFF "Known rough edges").
///
/// The position/size mix is deliberate, not an oversight: Tauri's
/// `set_position` forwards to tao's `set_outer_position` while `set_size`
/// forwards to `set_inner_size` (verified in `tauri-runtime-wry`). Saving
/// outer position + inner size is therefore exactly what `setup` needs to put
/// the window back where it was. For a frameless window the two are equal
/// anyway.
pub fn save(window: &WebviewWindow, config: &Config) {
    if window.is_maximized().unwrap_or(false) || window.is_minimized().unwrap_or(false) {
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

#[cfg(test)]
mod tests {
    use super::*;

    // A single 1920×1080 display at the origin — the common case.
    const ONE_MONITOR: [(i32, i32, i32, i32); 1] = [(0, 0, 1920, 1080)];

    #[test]
    fn rescale_100_to_150_keeps_apparent_size() {
        // The plan's §2.5 scenario: window saved at 100 %, display moved to 150 %.
        assert_eq!(rescaled_size(1280, 720, 1.0, 1.5), (1920, 1080));
    }

    #[test]
    fn rescale_150_to_100_keeps_apparent_size() {
        assert_eq!(rescaled_size(1920, 1080, 1.5, 1.0), (1280, 720));
    }

    #[test]
    fn unchanged_scale_is_a_noop() {
        assert_eq!(rescaled_size(1600, 900, 1.25, 1.25), (1600, 900));
    }

    #[test]
    fn corrupt_scale_factor_keeps_the_size() {
        // A missing `scaleFactor` fails deserialization entirely (no
        // `#[serde(default)]`), so 0/negative here means explicit corruption:
        // unknown scale → keep the saved size, do not guess a rescale.
        assert_eq!(rescaled_size(1280, 720, 0.0, 1.5), (1280, 720));
        assert_eq!(rescaled_size(1280, 720, -1.0, 1.5), (1280, 720));
    }

    #[test]
    fn centre_inside_a_monitor_rect_is_kept() {
        assert!(centre_on_screen(100, 100, 800, 600, &ONE_MONITOR));
    }

    #[test]
    fn centre_on_the_far_edge_is_inside() {
        // Half-open interval: centre_x == 1919 is the last inside pixel.
        assert!(centre_on_screen(1519, 0, 800, 600, &ONE_MONITOR));
        assert!(!centre_on_screen(1520, 0, 800, 600, &ONE_MONITOR));
    }

    #[test]
    fn centre_off_every_monitor_is_rejected() {
        // The unplugged-monitor case: the rect sits where the second display
        // used to be.
        assert!(!centre_on_screen(2560, 0, 800, 600, &ONE_MONITOR));
        // Straddle: top-left on-screen but centre past the right edge —
        // Electron's top-left-only check (windowUtils.js:20-35) would accept
        // this; the centre test rejects it (plan M3 criterion 3).
        assert!(!centre_on_screen(1600, 0, 800, 600, &ONE_MONITOR));
        // Fully off-screen below.
        assert!(!centre_on_screen(0, 1200, 800, 600, &ONE_MONITOR));
    }

    #[test]
    fn negative_monitor_coords_are_handled() {
        // A display to the left of the primary one.
        let two_monitors = [(-1920, 0, 1920, 1080), (0, 0, 1920, 1080)];
        assert!(centre_on_screen(-1500, 100, 800, 600, &two_monitors));
        // Centre left of every rect is rejected.
        assert!(!centre_on_screen(-2800, 100, 800, 600, &two_monitors));
    }

    #[test]
    fn no_monitors_enumerated_is_not_rejected() {
        // Transient enumeration failure: keep the saved rect.
        assert!(centre_on_screen(9999, 9999, 100, 100, &[]));
    }
}