//! Linux-only window activation via the EWMH `_NET_ACTIVE_WINDOW` client
//! message (task-3, reported after the Mint 27 / Ubuntu 26.04 upgrade).
//!
//! Why this exists: tao's `set_focus` resolves to
//! `gtk_window_present_with_time(GDK_CURRENT_TIME)`, and Muffin's
//! focus-stealing prevention denies that request from a background process —
//! the window gets mapped, but `_NET_ACTIVE_WINDOW` on the root stays with the
//! previously focused app, our window collects
//! `_NET_WM_STATE_DEMANDS_ATTENTION`, and `WindowEvent::Focused` never fires.
//! The quake toggle then cannot tell "visible + unfocused" from "visible +
//! focused", so Alt+` shows the window once and every later press only retries
//! the denied `set_focus` — the window never hides again.
//!
//! The verified workaround (what `wmctrl -i -a <xid>` does under the hood) is
//! an EWMH `_NET_ACTIVE_WINDOW` ClientMessage to the root window carrying:
//!
//! * the event's `window` field = the app window's XID — **not** the root:
//!   with the root in that field Muffin ignores the message (verified live
//!   2026-12-25),
//! * `message_type` = `_NET_ACTIVE_WINDOW`, format 32,
//! * `data.l[0] = 2` — source indication "pager", the trusted-source value
//!   `wmctrl` uses, `data.l[1] = 0` (CurrentTime), `data.l[2..] = 0`,
//! * event mask `SubstructureRedirect | SubstructureNotify` (0x180000).
//!
//! The message must also be **synchronised before its connection closes**:
//! x11rb's `send_event` + `flush` is fire-and-forget, and dropping the
//! connection straight after the write loses the activation often enough to
//! look random — measured live on Mint 27, an immediate close activated the
//! window 2/8 times, a round-trip after the flush 8/8 (the Python and `wmctrl`
//! references stay connected long enough for the same effect).
//! `send_active_window_message` therefore waits for a `GetInputFocus` reply
//! before returning.
//!
//! That activates the window for real: root `_NET_ACTIVE_WINDOW` switches to
//! our XID and DEMANDS_ATTENTION clears.
//!
//! The toggle also **decides** hide vs focus from that same root property
//! (`is_active`) rather than from the event-tracked `state.focused`: after an
//! EWMH activation the GTK `WindowEvent::Focused(true)` can lag by seconds
//! (or be missed) while the main loop is busy, so a hotkey press in the gap
//! read stale-false and took "visible but unfocused → focus" again — the
//! window only ever focused and never hid. `_NET_ACTIVE_WINDOW` is current as
//! soon as the window manager applies the activation. `state.focused` stays
//! the fallback when the property cannot be read.
//!
//! Callers keep their `set_focus()` (GTK-side focus) — this only adds the
//! X11-level activation Muffin actually honors. On Windows the helper is a
//! no-op and nothing here compiles in; on a Wayland session the `gdkx11`
//! downcast fails and a WARN is logged instead of activating.

use tauri::WebviewWindow;

/// Give `window` real keyboard focus.
///
/// Safe from any worker thread (the quake hotkey, single-instance, animation
/// and tray callbacks all qualify): on the GTK main thread tauri resolves the
/// window handle inline; from any other thread the call blocks on the main
/// loop for the same handle, exactly like the `set_focus`/`is_visible` calls
/// the callers already make. Do **not** call it from the main thread before
/// the window is realized (e.g. directly inside `setup`): the XID retry
/// sleeps on the calling thread, which would stall the main loop that has to
/// process the pending `show()`. Hand that call to a spawned thread instead.
pub fn activate(window: &WebviewWindow) {
    #[cfg(target_os = "linux")]
    linux::activate(window);
    #[cfg(not(target_os = "linux"))]
    let _ = window;
}

/// Whether `window` is currently the window manager's active window, queried
/// straight from X11 (`_NET_ACTIVE_WINDOW` on the root) instead of from the
/// GTK/tao focus event stream.
///
/// Why this exists: `WindowEvent::Focused` is delivered by the GTK main loop
/// and can lag behind the window manager's activation by seconds (or be
/// missed altogether) while the main loop is busy, e.g. right after an EWMH
/// activation, a slide, or while the dev webview is loading. `toggle` reading
/// `state.focused` during that gap decides "visible but unfocused → focus
/// again" every time, so the hotkey appears to only show/focus and never
/// hide. `_NET_ACTIVE_WINDOW` is the window manager's own answer and is
/// current as soon as the activation has been applied.
///
/// Returns `None` when the window has no X11 id or the query fails (Wayland
/// session, connection error, window not realized yet); callers fall back to
/// the event-tracked state. On non-Linux targets this is always `None`.
pub fn is_active(window: &WebviewWindow) -> Option<bool> {
    #[cfg(target_os = "linux")]
    {
        linux::is_active(window)
    }
    #[cfg(not(target_os = "linux"))]
    {
        let _ = window;
        None
    }
}

#[cfg(target_os = "linux")]
mod linux {
    use std::time::Duration;

    use tauri::{Manager, WebviewWindow};

    /// How long to keep looking for the window's XID before giving up:
    /// `show()` only *queues* the map on the main thread, so the GDK window
    /// may not exist yet when a toggle calls us right after it.
    const XID_RETRY_ATTEMPTS: u32 = 20;
    const XID_RETRY_DELAY: Duration = Duration::from_millis(20);

    pub(super) fn activate(window: &WebviewWindow) {
        let log_dir = window
            .app_handle()
            .path()
            .app_config_dir()
            .unwrap_or_else(|_| std::env::temp_dir());

        let xid = match window_xid(window) {
            WindowXid::Found(xid) => xid,
            WindowXid::NotX11(e) => {
                warn(&log_dir, &format!("activate: {e}"));
                return;
            }
            WindowXid::Exhausted => {
                warn(
                    &log_dir,
                    "activate: no X11 window id after retries; window not activated",
                );
                return;
            }
            WindowXid::Failed(e) => {
                warn(&log_dir, &format!("activate: {e}"));
                return;
            }
        };

        if let Err(e) = send_active_window_message(xid) {
            warn(
                &log_dir,
                &format!("activate: _NET_ACTIVE_WINDOW failed for window {xid:#x}: {e}"),
            );
        }
    }

    fn warn(log_dir: &std::path::Path, message: &str) {
        crate::log::line(log_dir, &format!("WARN: {message}"));
    }

    enum WindowXid {
        Found(u32),
        /// The GTK window exists but is not an X11 window (Wayland session).
        NotX11(String),
        /// Still no realized GDK window after the retry budget.
        Exhausted,
        /// A permanent error (window gone, IPC refused, ...).
        Failed(String),
    }

    /// The window's X11 id, retrying briefly while the window is not realized
    /// yet (a `show()` queued moments ago may not have mapped it yet).
    fn window_xid(window: &WebviewWindow) -> WindowXid {
        use gtk::glib::object::Cast;
        use gtk::prelude::WidgetExt;

        for attempt in 0..XID_RETRY_ATTEMPTS {
            let gtk_window = match window.gtk_window() {
                Ok(w) => w,
                Err(e) => return WindowXid::Failed(format!("gtk_window: {e}")),
            };
            let Some(gdk_window) = gtk_window.window() else {
                // Not realized yet — the main thread has the show queued;
                // give it a moment and ask again.
                if attempt + 1 < XID_RETRY_ATTEMPTS {
                    std::thread::sleep(XID_RETRY_DELAY);
                    continue;
                }
                return WindowXid::Exhausted;
            };
            let Some(x11_window) = gdk_window.downcast_ref::<gdkx11::X11Window>() else {
                return WindowXid::NotX11(
                    "GDK window is not an X11 window (Wayland session?)".into(),
                );
            };
            // `xlib::Window` is `c_ulong` (u64 here); X protocol ids are
            // CARD32, so the high bits are always zero.
            return WindowXid::Found(x11_window.xid() as u32);
        }
        WindowXid::Exhausted
    }

    /// X11 counterpart of [`super::is_active`]: compare `_NET_ACTIVE_WINDOW`
    /// on the root with this window's XID. `None` when the XID or the
    /// property cannot be read, so the caller can fall back.
    pub(super) fn is_active(window: &WebviewWindow) -> Option<bool> {
        let log_dir = window
            .app_handle()
            .path()
            .app_config_dir()
            .unwrap_or_else(|_| std::env::temp_dir());
        let xid = match window_xid(window) {
            WindowXid::Found(xid) => xid,
            WindowXid::NotX11(e) => {
                warn(&log_dir, &format!("is_active: {e}"));
                return None;
            }
            WindowXid::Exhausted => {
                // Not realized (or already hidden): certainly not the active
                // window, but leave the decision to the caller's fallback —
                // this is only consulted for a visible window.
                return None;
            }
            WindowXid::Failed(e) => {
                warn(&log_dir, &format!("is_active: {e}"));
                return None;
            }
        };
        match active_window() {
            Ok(Some(active)) => Some(active == xid),
            Ok(None) => Some(false),
            Err(e) => {
                warn(&log_dir, &format!("is_active: {e}"));
                None
            }
        }
    }

    /// Read `_NET_ACTIVE_WINDOW` from the root window (`None` when the
    /// property is missing or empty; a window manager always sets it once an
    /// active window exists).
    fn active_window() -> Result<Option<u32>, String> {
        use x11rb::connection::Connection;
        use x11rb::protocol::xproto::{AtomEnum, ConnectionExt as _};

        let (conn, screen) = x11rb::connect(None).map_err(|e| format!("x11rb connect: {e}"))?;
        let root = conn.setup().roots[screen].root;
        let atom = conn
            .intern_atom(false, b"_NET_ACTIVE_WINDOW")
            .map_err(|e| format!("intern_atom: {e}"))?
            .reply()
            .map_err(|e| format!("intern_atom reply: {e}"))?
            .atom;
        let reply = conn
            .get_property(false, root, atom, AtomEnum::WINDOW, 0, 1)
            .map_err(|e| format!("get_property: {e}"))?
            .reply()
            .map_err(|e| format!("get_property reply: {e}"))?;
        Ok(reply
            .value32()
            .and_then(|mut values| values.next())
            .filter(|&id| id != 0))
    }

    /// Send the EWMH `_NET_ACTIVE_WINDOW` client message that asks the window
    /// manager to activate `xid` (see the module docs for the exact wire
    /// format Muffin honors). Best-effort: errors are returned for the caller
    /// to log, never panicked on.
    fn send_active_window_message(xid: u32) -> Result<(), String> {
        use x11rb::connection::Connection;
        use x11rb::protocol::xproto::{ClientMessageEvent, ConnectionExt as _, EventMask};

        let (conn, screen) = x11rb::connect(None).map_err(|e| format!("x11rb connect: {e}"))?;
        let root = conn.setup().roots[screen].root;
        let atom = conn
            .intern_atom(false, b"_NET_ACTIVE_WINDOW")
            .map_err(|e| format!("intern_atom: {e}"))?
            .reply()
            .map_err(|e| format!("intern_atom reply: {e}"))?
            .atom;

        // `window` = the target XID (Muffin ignores the message when the root
        // sits in that field), format 32, source indication 2 (pager — the
        // trusted source `wmctrl` uses), CurrentTime timestamp, no hints.
        let event = ClientMessageEvent::new(32, xid, atom, [2, 0, 0, 0, 0]);
        // SubstructureRedirect | SubstructureNotify (0x180000) — the mask
        // `XSendEvent`/`wmctrl` use for EWMH root messages. `EventMask` has
        // no `BitOr`, so combine through `u32`.
        let event_mask = EventMask::from(
            u32::from(EventMask::SUBSTRUCTURE_REDIRECT)
                | u32::from(EventMask::SUBSTRUCTURE_NOTIFY),
        );
        conn.send_event(false, root, event_mask, event)
            .map_err(|e| format!("send_event: {e}"))?;
        conn.flush().map_err(|e| format!("flush: {e}"))?;
        // Wait until the server has processed the SendEvent before this
        // connection is dropped (`GetInputFocus` is the round-trip x11rb's
        // `sync()` uses; requests are processed in order). Without it the
        // activation can be lost before Muffin ever sees it — see module docs.
        conn.get_input_focus()
            .map_err(|e| format!("sync: {e}"))?
            .reply()
            .map_err(|e| format!("sync reply: {e}"))?;
        Ok(())
    }
}
