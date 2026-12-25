//! Alt+` window toggle — port of the Electron app's slide animation
//! (`src/toggleAnimation.js`) plus its 250 ms toggle debounce
//! (`src/globalShortcuts.js:28-40`).
//!
//! Semantics kept from the source (`globalShortcuts.js:17-36`): visible and
//! focused → slide out and hide; visible but not focused → focus; hidden →
//! show and focus. **Alt+Shift+` is not implemented** — the
//! reset-to-default-bounds shortcut (`globalShortcuts.js:47-80`) stays dropped
//! (decision D22, 2026-12-13).
//!
//! Slide animation (Windows only), matching the source exactly: 60 fps for
//! 150 ms → 9 frames,
//! linear interpolation with the position floored per frame. Show parks the
//! window fully beyond its monitor edge *before* `show()`, so the first
//! visible frame is the start of the slide; hide slides back beyond the edge
//! and then hides. Which edge that is, and how tall the window is, is the
//! user's `settings.quakeEdge` / `settings.quakeHeightPercent` (F12); the
//! slide always targets the window's own monitor, so the monitor the window
//! last opened on is where it reappears.
//!
//! Linux (#36) toggles instantly instead: Muffin clamps managed windows to
//! the work area, so the off-screen park/slide is never visible — the window
//! just pops in/out after a ~150 ms wait. The instant path applies the same
//! quake geometry (target size and position, no park) with no animation
//! thread, no sleeps and `animating` never set, so the run loop's bounds
//! save is never suppressed. The 250 ms toggle debounce still applies on
//! both platforms. On Linux the EWMH activation (`activate`) is likewise
//! deferred to a short-lived `quake-activate` worker: `show()` only queues
//! the map on the main loop, and the helper's XID retry sleeps on the
//! calling thread would block that loop from realizing the window, so a
//! synchronous call right after `show()` exhausts its retries and the
//! activation is lost. The worker's retries run off the main loop instead,
//! guarded by `QuakeCtl::generation` so a superseded show cannot re-focus
//! a window a newer toggle has hidden.
//!
//! Two guards keep the Windows animation from corrupting saved state:
//!
//! * `QuakeCtl::animating` — the run loop skips `bounds::save` while a slide
//!   is in flight, so mid-animation geometry never reaches `config.json`
//!   (the plan §2.4 guard, now that there is a frame loop to race).
//! * `QuakeCtl::generation` — a superseded animation thread exits without
//!   touching `animating`, which the newer animation owns; on Linux the same
//!   counter invalidates a deferred activation worker superseded by a newer
//!   toggle.

use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
#[cfg(not(target_os = "linux"))]
use std::time::Duration;
use std::time::{SystemTime, UNIX_EPOCH};

use tauri::{Manager, PhysicalPosition, PhysicalSize, WebviewWindow};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

use crate::config::Config;
use crate::settings::{MAX_QUAKE_HEIGHT_PERCENT, MIN_QUAKE_HEIGHT_PERCENT};
use crate::state::AppState;
use crate::window::activate::activate;
#[cfg(not(target_os = "linux"))]
use crate::window::bounds;

/// Toggle debounce (`globalShortcuts.js:36-40`): a second press within this
/// window is ignored, so one physical press can never queue two toggles.
pub const TOGGLE_DEBOUNCE_MS: u64 = 250;

/// `toggleAnimation.js`: 60 fps × 150 ms = 9 frames, linear, floored.
#[cfg(any(not(target_os = "linux"), test))]
const FRAMES: u32 = 9;
#[cfg(not(target_os = "linux"))]
const FRAME_DELAY: Duration = Duration::from_nanos(16_666_667);

/// Shared toggle state: the shortcut handler, the run loop and the animation
/// threads all touch it.
#[derive(Default)]
pub struct QuakeCtl {
    /// True while a Windows slide is in flight. `bounds::save` is gated on
    /// this in the run loop (`lib.rs`); the Linux instant path never sets it.
    pub animating: AtomicBool,
    /// Bumped on every Windows animation start and on every Linux instant
    /// toggle (show and hide); a thread/worker whose generation is stale
    /// exits without clearing `animating` (Windows) or activating the
    /// window (Linux).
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
/// Electron source. `frame` runs `0..=FRAMES`. Axis-agnostic: F12 slides may
/// move x as well (left/right edges), so both axes interpolate through this.
/// Windows slide only; kept (and unit-tested) on Linux too.
#[cfg(any(not(target_os = "linux"), test))]
pub fn slide_y(start: i32, end: i32, frame: u32) -> i32 {
    let step = (end - start) as f64 / FRAMES as f64;
    (start as f64 + step * frame as f64).floor() as i32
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

    let visible = window.is_visible().unwrap_or(false);
    // Linux (task-3, post-reboot user report "hotkey only shows or focuses,
    // never hides"): decide focus from the window manager's own
    // `_NET_ACTIVE_WINDOW`, not from the GTK `Focused` event stream. The
    // event can lag by seconds (or be missed) around an EWMH activation or
    // while the main loop is busy — during that gap `state.focused` is
    // stale-false although the window is already the active window, so every
    // press takes the "visible but unfocused → focus" branch and the window
    // never hides. X11's active window is current the moment Muffin applies
    // the activation, so the next press hides as intended. The event state
    // stays the fallback when no X11 answer is available (and is the only
    // source on Windows).
    #[cfg(target_os = "linux")]
    let focused = if visible {
        crate::window::activate::is_active(window).unwrap_or(focused)
    } else {
        focused
    };

    if visible {
        if focused {
            slide(window, config, ctl, false);
        } else {
            // Visible but not focused: bring it to front, no animation
            // (`globalShortcuts.js:24-25`).
            let _ = window.set_focus();
            // Linux (task-3): `set_focus` alone is denied by Muffin's
            // focus-stealing prevention, so also send the EWMH
            // `_NET_ACTIVE_WINDOW` activation that really focuses the window.
            activate(window);
        }
    } else {
        slide(window, config, ctl, true);
    }
}

/// The monitor rect `(x, y, width, height)` the window is on, or `None` when
/// the monitor cannot be determined — in which case the caller falls back to a
/// plain (unanimated) show/hide rather than guessing. `pub(crate)`: the
/// `adjust_quake_height` command reuses it for the live (unanimated) resize.
///
/// Per-monitor behaviour (F12): the rect is the one the window *currently*
/// occupies, and `bounds::save` persists the window's geometry whenever it
/// moves, so the monitor the window last opened on is remembered by the saved
/// bounds and the slide always targets the window's own monitor.
pub(crate) fn monitor_rect(window: &WebviewWindow) -> Option<(i32, i32, u32, u32)> {
    let monitor = window
        .current_monitor()
        .ok()
        .flatten()
        .or_else(|| window.primary_monitor().ok().flatten())?;
    let position = monitor.position();
    let size = monitor.size();
    Some((position.x, position.y, size.width, size.height))
}

/// F12: where the quake window lands and where it waits off-screen, derived
/// from the monitor rect, the window's current rect, the configured edge and
/// the height percentage (physical pixels).
///
/// * `top`/`bottom`: full monitor width, height = `height_percent` % of the
///   monitor height, pinned flush to the monitor's top/bottom edge; the window
///   waits fully beyond that edge.
/// * `left`/`right`: the window keeps its current width (capped to the
///   monitor), same height rule, vertically centred on the monitor; it waits
///   fully beyond the chosen side.
///
/// `height_percent` is clamped to `[MIN_QUAKE_HEIGHT_PERCENT,
/// MAX_QUAKE_HEIGHT_PERCENT]` here too, so a hand-edited config cannot push
/// the window off-screen even before `Settings::normalize` runs.
pub struct QuakeGeometry {
    /// Where the window comes to rest: `(x, y, width, height)`.
    pub target: (i32, i32, u32, u32),
    /// Fully off-screen parking position on the slide axis.
    #[cfg_attr(target_os = "linux", allow(dead_code))]
    pub park: (i32, i32),
}

pub fn quake_geometry(
    monitor: (i32, i32, u32, u32),
    window: (i32, i32, u32, u32),
    edge: &str,
    height_percent: u32,
) -> QuakeGeometry {
    let (mx, my, mw, mh) = monitor;
    let ww = window.2; // current window width (x, y, width, height)
    let pct = height_percent.clamp(MIN_QUAKE_HEIGHT_PERCENT, MAX_QUAKE_HEIGHT_PERCENT);
    let h = (((mh as f64) * (pct as f64)) / 100.0).round().max(1.0) as u32;
    let h = h.min(mh);
    // Side-edge windows keep their current width, never wider than the monitor.
    let w = match edge {
        "top" | "bottom" => mw,
        _ => ww.min(mw).max(1),
    };
    let (tx, ty) = match edge {
        "bottom" => (mx, my + mh as i32 - h as i32),
        "left" => (mx, my + (mh as i32 - h as i32) / 2),
        "right" => (mx + mw as i32 - w as i32, my + (mh as i32 - h as i32) / 2),
        // "top" and anything unrecognised: flush to the monitor's top-left.
        _ => (mx, my),
    };
    let park = match edge {
        "bottom" => (tx, my + mh as i32),
        "left" => (mx - w as i32, ty),
        "right" => (mx + mw as i32, ty),
        _ => (tx, my - h as i32),
    };
    QuakeGeometry {
        target: (tx, ty, w, h),
        park,
    }
}

/// Resolve the quake geometry for `window` from its current position/size,
/// its monitor and the fresh settings, or `None` when the window cannot be
/// placed per the quake rules: a maximized window has no meaningful
/// off-screen start position, and a missing position/size/monitor means it is
/// not in a state we can place. Callers then fall back to the plain toggle.
/// Returns the geometry plus the window's current position, which a slide
/// hide starts from. Read fresh on every toggle, so a settings change
/// persisted elsewhere takes effect on the next toggle.
fn quake_geometry_for(
    window: &WebviewWindow,
    config: &Config,
) -> Option<(QuakeGeometry, (i32, i32))> {
    if window.is_maximized().unwrap_or(true) {
        return None;
    }
    let pos = window.outer_position().ok()?;
    let size = window.outer_size().ok()?;
    let monitor = monitor_rect(window)?;
    let settings = config.get_settings();
    let geo = quake_geometry(
        monitor,
        (pos.x, pos.y, size.width, size.height),
        &settings.quake_edge,
        settings.quake_height_percent,
    );
    Some((geo, (pos.x, pos.y)))
}

/// Linux (#36): instant quake toggle, no slide. Applies the same target
/// size/position the Windows slide ends at — never the off-screen park —
/// then shows and focuses, or hides immediately. No animation thread, no
/// sleeps, `animating` never set: bounds persistence relies on the
/// `Resized`/`Moved` events `set_size`/`set_position` emit, which the run
/// loop saves because `animating` stays false. No synchronous
/// `bounds::save` here — that could persist the pre-apply position before
/// the window manager honours the request.
///
/// Every toggle bumps `generation` first, so a deferred activation worker
/// from a previous show is stale even when this toggle hides. A show then
/// defers its EWMH activation to a `quake-activate` worker (see
/// `spawn_deferred_activate`) instead of calling `activate` inline: the
/// helper's XID retry sleeps on the calling thread would block the main
/// loop that must still process the pending `show()`/map, exhausting the
/// retries before the window is realized. Hide stays immediate — `hide()`
/// plus `config.flush()`, no waits.
#[cfg(target_os = "linux")]
fn instant(
    window: &WebviewWindow,
    config: &Config,
    ctl: &Arc<QuakeCtl>,
    show: bool,
    geo: &QuakeGeometry,
) {
    let gen = ctl.generation.fetch_add(1, Ordering::SeqCst) + 1;
    if show {
        let _ = window.set_size(PhysicalSize::new(geo.target.2, geo.target.3));
        let _ = window.set_position(PhysicalPosition::new(geo.target.0, geo.target.1));
        let _ = window.show();
        let _ = window.set_focus();
        spawn_deferred_activate(window, ctl, gen);
    } else {
        let _ = window.hide();
        config.flush();
    }
}

/// Schedule the Linux EWMH activation for a just-shown window on a
/// short-lived `quake-activate` worker instead of calling `activate`
/// synchronously on the toggle thread. The toggle may run on the GTK main
/// thread, and `activate`'s XID retry loop sleeps on its calling thread
/// (see `activate::activate`); running it inline would stall the main loop
/// that has to process the pending `show()`/map, so the window would never
/// be realized during the retries and the activation would be lost. On the
/// worker the retries are free to wait while the main loop realizes the
/// window, and the show itself returns immediately.
///
/// The worker re-checks `generation` and visibility before activating, so
/// a worker spawned by an earlier show cannot re-focus the window after a
/// newer toggle (hide bumps the generation) has put it away.
#[cfg(target_os = "linux")]
fn spawn_deferred_activate(window: &WebviewWindow, ctl: &Arc<QuakeCtl>, gen: u64) {
    let win = window.clone();
    let ctl = Arc::clone(ctl);
    let _ = std::thread::Builder::new()
        .name("quake-activate".to_owned())
        .spawn(move || {
            if ctl.generation.load(Ordering::SeqCst) != gen {
                return;
            }
            if !win.is_visible().unwrap_or(false) {
                return;
            }
            activate(&win);
        });
}

/// Quake toggle entry point: shared geometry resolution, then the instant
/// path on Linux and the 9-frame slide on other platforms.
fn slide(window: &WebviewWindow, config: &Config, ctl: &Arc<QuakeCtl>, show: bool) {
    let Some(geo_and_pos) = quake_geometry_for(window, config) else {
        plain(window, config, ctl, show);
        return;
    };

    #[cfg(target_os = "linux")]
    {
        instant(window, config, ctl, show, &geo_and_pos.0);
    }

    #[cfg(not(target_os = "linux"))]
    slide_animated(window, config, ctl, show, geo_and_pos.0, geo_and_pos.1);
}

/// Windows slide: park fully off-screen, then move through `FRAMES` frames
/// to the target (show) or back to the park spot, then hide. The animation
/// runs on a thread; `animating`/`generation` keep it from corrupting saved
/// bounds or racing a newer toggle.
#[cfg(not(target_os = "linux"))]
fn slide_animated(
    window: &WebviewWindow,
    config: &Config,
    ctl: &Arc<QuakeCtl>,
    show: bool,
    geo: QuakeGeometry,
    current_pos: (i32, i32),
) {
    // Show: park fully off-screen, then slide to the target. Hide: slide from
    // wherever the window is back to the parking spot, then hide.
    let (start_x, start_y) = if show { geo.park } else { current_pos };
    let (end_x, end_y) = if show {
        (geo.target.0, geo.target.1)
    } else {
        geo.park
    };

    let gen = ctl.generation.fetch_add(1, Ordering::SeqCst) + 1;
    ctl.animating.store(true, Ordering::SeqCst);

    if show {
        // Resize to the configured quake size *before* parking, so the first
        // visible frame is already the right size sliding in. The window is
        // frameless, so outer == inner size here.
        let _ = window.set_size(PhysicalSize::new(geo.target.2, geo.target.3));
        let _ = window.set_position(PhysicalPosition::new(start_x, start_y));
        let _ = window.show();
        let _ = window.set_focus();
        // The call runs before the map has necessarily landed, so the
        // animation thread activates again after the slide if the window
        // still is not the active window.
        activate(window);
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
                let x = slide_y(start_x, end_x, frame);
                let y = slide_y(start_y, end_y, frame);
                let _ = win.set_position(PhysicalPosition::new(x, y));
            }

            // A newer toggle may have superseded this slide after our last
            // frame check (or while we were preempted right after it): it owns
            // `animating`, `activate` and `hide` now. Without this check a
            // stale show thread could re-activate — and thereby re-show — a
            // window the newer hide just put away.
            if ctl.generation.load(Ordering::SeqCst) != gen {
                return;
            }
            ctl.animating.store(false, Ordering::SeqCst);
            if show {
                // Belt-and-braces activation now that the window is
                // definitely mapped and parked at its final position — the
                // first attempt can race the map request. Only when the
                // window is not already active: re-sending activation to the
                // active window makes the WM bounce focus (FocusOut +
                // FocusIn), and that transient gap made the next hotkey
                // press take the "unfocused → focus" branch instead of
                // hiding.
                if !crate::window::activate::is_active(&win).unwrap_or(false) {
                    activate(&win);
                }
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
fn plain(window: &WebviewWindow, config: &Config, ctl: &Arc<QuakeCtl>, show: bool) {
    if show {
        let _ = window.show();
        let _ = window.set_focus();
        #[cfg(target_os = "linux")]
        {
            // Linux (task-3): EWMH activation on top of the denied
            // present-with-time, deferred to a worker for the same reason
            // as `instant`: a synchronous call here would sleep through
            // the pending `show()`/map on the main loop.
            let gen = ctl.generation.fetch_add(1, Ordering::SeqCst) + 1;
            spawn_deferred_activate(window, ctl, gen);
        }
        #[cfg(not(target_os = "linux"))]
        {
            let _ = ctl;
            activate(window);
        }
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

    // F12 geometry: a 1920×1080 monitor at the origin, window currently
    // 1920×540 at (0, 0).
    const MON: (i32, i32, u32, u32) = (0, 0, 1920, 1080);
    const WIN: (i32, i32, u32, u32) = (0, 0, 1920, 540);

    #[test]
    fn top_edge_parks_above_and_targets_monitor_top() {
        let g = quake_geometry(MON, WIN, "top", 50);
        assert_eq!(g.target, (0, 0, 1920, 540));
        // Parked fully above the monitor's top edge.
        assert_eq!(g.park, (0, -540));
    }

    #[test]
    fn bottom_edge_parks_below_and_targets_monitor_bottom() {
        let g = quake_geometry(MON, WIN, "bottom", 50);
        assert_eq!(g.target, (0, 1080 - 540, 1920, 540));
        // Parked fully below the monitor's bottom edge.
        assert_eq!(g.park, (0, 1080));
    }

    #[test]
    fn left_and_right_edges_keep_width_and_centre_vertically() {
        let l = quake_geometry(MON, WIN, "left", 50);
        assert_eq!(l.target, (0, (1080 - 540) / 2, 1920, 540));
        assert_eq!(l.park, (-1920, (1080 - 540) / 2));

        let r = quake_geometry(MON, WIN, "right", 50);
        assert_eq!(r.target, (1920 - 1920, (1080 - 540) / 2, 1920, 540));
        assert_eq!(r.park, (1920, (1080 - 540) / 2));
    }

    #[test]
    fn height_percent_drives_height_and_is_clamped() {
        // 25 % of 1080 = 270.
        assert_eq!(quake_geometry(MON, WIN, "top", 25).target.3, 270);
        // 100 % = full monitor height.
        assert_eq!(quake_geometry(MON, WIN, "top", 100).target.3, 1080);
        // Out-of-range values clamp to the documented bounds rather than
        // pushing the window off-screen (5 % → 10 % = 108).
        assert_eq!(quake_geometry(MON, WIN, "top", 5).target.3, 108);
        assert_eq!(quake_geometry(MON, WIN, "top", 500).target.3, 1080);
    }

    #[test]
    fn side_edges_never_exceed_the_monitor_width() {
        // A window wider than the monitor is capped to the monitor width.
        let wide: (i32, i32, u32, u32) = (0, 0, 3000, 540);
        let g = quake_geometry(MON, wide, "right", 50);
        assert_eq!(g.target.2, 1920);
        assert_eq!(g.target.0, 0); // right edge, width == monitor width
    }

    #[test]
    fn geometry_respects_monitor_origin() {
        // A secondary monitor to the left of the primary at (-1920, 0).
        let mon = (-1920, 0, 1920, 1080);
        let win = (-1920, 0, 1920, 540);
        let g = quake_geometry(mon, win, "bottom", 50);
        assert_eq!(g.target, (-1920, 1080 - 540, 1920, 540));
        assert_eq!(g.park, (-1920, 1080));
    }
}
