//! Alt+` window toggle — port of the Electron app's slide animation
//! (`src/toggleAnimation.js`) plus its 250 ms toggle debounce
//! (`src/globalShortcuts.js:28-40`).
//!
//! Semantics kept from the source (`globalShortcuts.js:17-36`): visible and
//! focused → slide out and hide; visible but not focused → focus; hidden →
//! slide in and focus. **Alt+Shift+` is not implemented** — the
//! reset-to-default-bounds shortcut (`globalShortcuts.js:47-80`) stays dropped
//! (decision D22, 2026-12-13).
//!
//! Animation, matching the source exactly: 60 fps for 150 ms → 9 frames,
//! linear interpolation with the position floored per frame. Show parks the
//! window fully above its monitor *before* `show()`, so the first visible
//! frame is the top of the slide; hide slides back up and then hides.
//!
//! Two guards keep the animation from corrupting saved state:
//!
//! * `QuakeCtl::animating` — the run loop skips `bounds::save` while a slide
//!   is in flight, so mid-animation geometry never reaches `config.json`
//!   (the plan §2.4 guard, now that there is a frame loop to race).
//! * `QuakeCtl::generation` — a superseded animation thread exits without
//!   touching `animating`, which the newer animation owns.

use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use tauri::{Manager, PhysicalPosition, WebviewWindow};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

use crate::config::Config;
use crate::state::AppState;
use crate::window::bounds;

/// Toggle debounce (`globalShortcuts.js:36-40`): a second press within this
/// window is ignored, so one physical press can never queue two toggles.
pub const TOGGLE_DEBOUNCE_MS: u64 = 250;

/// `toggleAnimation.js`: 60 fps × 150 ms = 9 frames, linear, floored.
const FRAMES: u32 = 9;
const FRAME_DELAY: Duration = Duration::from_nanos(16_666_667);

/// Shared toggle state: the shortcut handler, the run loop and the animation
/// threads all touch it.
#[derive(Default)]
pub struct QuakeCtl {
    /// True while a slide is in flight. `bounds::save` is gated on this in
    /// the run loop (`lib.rs`).
    pub animating: AtomicBool,
    /// Bumped on every animation start; a thread whose generation is stale
    /// exits without clearing `animating`.
    pub generation: AtomicU64,
    /// Unix ms of the last accepted toggle, for the debounce.
    pub last_toggle_ms: AtomicU64,
}

impl QuakeCtl {
    pub fn new() -> Self {
        Self::default()
    }
}

/// Linear interpolation with per-frame flooring — `Math.floor(newY)` in the
/// Electron source. `frame` runs `0..=FRAMES`.
pub fn slide_y(start_y: i32, end_y: i32, frame: u32) -> i32 {
    let step = (end_y - start_y) as f64 / FRAMES as f64;
    (start_y as f64 + step * frame as f64).floor() as i32
}

/// Debounce predicate: a toggle is due when at least `TOGGLE_DEBOUNCE_MS`
/// have passed since the last accepted one. `saturating_sub` keeps a clock
/// jump backwards from ever un-debouncing.
pub fn toggle_due(last_toggle_ms: u64, now_ms: u64) -> bool {
    now_ms.saturating_sub(last_toggle_ms) >= TOGGLE_DEBOUNCE_MS
}

fn unix_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// Register the toggle handler for `shortcut` on the app's global-shortcut
/// plugin. Used at startup (`lib.rs`) and by `set_quake_shortcut` when the
/// user rebinds it in settings.
pub fn register(app: &tauri::AppHandle, shortcut: &str) -> Result<(), String> {
    let handle = app.clone();
    app.global_shortcut()
        .on_shortcut(shortcut, move |_app, _shortcut, event| {
            if event.state != ShortcutState::Pressed {
                return;
            }
            let Some(window) = handle.get_webview_window(crate::WINDOW_LABEL) else {
                return;
            };
            let state = handle.state::<AppState>();
            toggle(
                &window,
                state.focused.load(Ordering::SeqCst),
                &state.config,
                &state.quake,
            );
        })
        .map_err(|e| e.to_string())
}

pub fn toggle(window: &WebviewWindow, focused: bool, config: &Config, ctl: &Arc<QuakeCtl>) {
    let now = unix_ms();
    if !toggle_due(ctl.last_toggle_ms.load(Ordering::SeqCst), now) {
        return;
    }
    ctl.last_toggle_ms.store(now, Ordering::SeqCst);

    if window.is_visible().unwrap_or(false) {
        if focused {
            slide(window, config, ctl, false);
        } else {
            // Visible but not focused: bring it to front, no animation
            // (`globalShortcuts.js:24-25`).
            let _ = window.set_focus();
        }
    } else {
        slide(window, config, ctl, true);
    }
}

/// The y coordinate of the monitor the window is on, or `None` when the
/// monitor cannot be determined — in which case the caller falls back to a
/// plain (unanimated) show/hide rather than guessing.
fn monitor_y(window: &WebviewWindow) -> Option<i32> {
    let monitor = window
        .current_monitor()
        .ok()
        .flatten()
        .or_else(|| window.primary_monitor().ok().flatten())?;
    Some(monitor.position().y)
}

fn slide(window: &WebviewWindow, config: &Config, ctl: &Arc<QuakeCtl>, show: bool) {
    // A maximized window has no meaningful off-screen start position; a
    // missing position/size/monitor means the window is not in a state we
    // can animate. All of these fall back to the plain toggle.
    if window.is_maximized().unwrap_or(true) {
        plain(window, config, show);
        return;
    }
    let Ok(pos) = window.outer_position() else {
        plain(window, config, show);
        return;
    };
    let Ok(size) = window.outer_size() else {
        plain(window, config, show);
        return;
    };
    let Some(monitor_y) = monitor_y(window) else {
        plain(window, config, show);
        return;
    };

    let height = size.height as i32;
    // `toggleAnimation.js`: the window starts (or ends) fully above the top
    // of its monitor, off-screen.
    let offscreen_y = monitor_y - height;
    let (start_y, end_y) = if show {
        (offscreen_y, monitor_y)
    } else {
        (pos.y, offscreen_y)
    };

    let gen = ctl.generation.fetch_add(1, Ordering::SeqCst) + 1;
    ctl.animating.store(true, Ordering::SeqCst);

    if show {
        // Park off-screen *before* showing, like the source (`setBounds` then
        // `show`), so the first visible frame is already the top of the slide.
        let _ = window.set_position(PhysicalPosition::new(pos.x, start_y));
        let _ = window.show();
        let _ = window.set_focus();
    }

    let win = window.clone();
    let cfg = config.clone();
    let ctl = Arc::clone(ctl);
    let _ = std::thread::Builder::new()
        .name("quake-slide".to_owned())
        .spawn(move || {
            for frame in 0..=FRAMES {
                // Frame 0 lands immediately (the start position); each
                // subsequent frame one tick later, so the slide spans
                // FRAMES × 16.67 ms ≈ 150 ms like the source.
                if frame > 0 {
                    std::thread::sleep(FRAME_DELAY);
                }
                if ctl.generation.load(Ordering::SeqCst) != gen {
                    // Superseded by a newer toggle: it owns `animating` now.
                    return;
                }
                let y = slide_y(start_y, end_y, frame);
                let _ = win.set_position(PhysicalPosition::new(pos.x, y));
            }

            ctl.animating.store(false, Ordering::SeqCst);
            if show {
                // The final position is the real one — persist it now that
                // the run loop's `animating` guard is off.
                bounds::save(&win, &cfg);
            } else {
                let _ = win.hide();
                // The webview survives `hide()`, so the PTYs keep running;
                // make sure the geometry we are about to lose track of is on
                // disk.
                cfg.flush();
            }
        });
}

/// Fallback path: the pre-animation behaviour (decision D22's original cut).
fn plain(window: &WebviewWindow, config: &Config, show: bool) {
    if show {
        let _ = window.show();
        let _ = window.set_focus();
    } else {
        let _ = window.hide();
        config.flush();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn slide_y_hits_both_endpoints_and_is_linear_in_between() {
        // Endpoints: frame 0 is the start, frame FRAMES is the end (both
        // exact because floor of an integer is itself).
        assert_eq!(slide_y(40, 640, 0), 40);
        assert_eq!(slide_y(40, 640, FRAMES), 640);
        // Negative direction (hide) works the same way.
        assert_eq!(slide_y(640, -300, 0), 640);
        assert_eq!(slide_y(640, -300, FRAMES), -300);

        // Linear in between, floored per frame: midpoint of 0→100 over 9
        // frames is 500/9 = 55.55… → 55.
        assert_eq!(slide_y(0, 100, 4), 44);
        assert_eq!(slide_y(0, 100, 5), 55);
        // Flooring, not rounding: 0.9 must not become 1.
        assert_eq!(slide_y(0, 1, 1), 0);
    }

    #[test]
    fn toggle_debounce_blocks_rapid_repeats() {
        // First toggle ever (last = 0): due.
        assert!(toggle_due(0, 1_000));
        // 249 ms later: still blocked (Electron blocks < 250).
        assert!(!toggle_due(1_000, 1_249));
        // Exactly 250 ms: due.
        assert!(toggle_due(1_000, 1_250));
        // A backwards clock jump saturates to 0 and stays blocked rather
        // than letting a toggle through.
        assert!(!toggle_due(5_000, 100));
    }

    #[test]
    fn quake_ctl_starts_idle() {
        let ctl = QuakeCtl::new();
        assert!(!ctl.animating.load(Ordering::SeqCst));
        assert_eq!(ctl.generation.load(Ordering::SeqCst), 0);
        assert_eq!(ctl.last_toggle_ms.load(Ordering::SeqCst), 0);
    }
}