//! Blocks the shell's maximize command (Win+Up) on the main window.
//!
//! # Why this is needed
//!
//! Win+Up makes the shell send `WM_SYSCOMMAND`/`SC_MAXIMIZE` to the active
//! top-level window. tao's window proc forwards it to `DefWindowProc`
//! (`tao` `event_loop.rs`, the `WM_SYSCOMMAND` arm sets
//! `ProcResult::DefWindowProc`), which maximizes the window. `.maximizable(false)`
//! does not help: it only drops `WS_MAXIMIZEBOX` (hiding the caption button),
//! and the shell ignores that for Win+Up. The only reliable way to block it is
//! to intercept `WM_SYSCOMMAND` and swallow `SC_MAXIMIZE` before it reaches
//! `DefWindowProc`.
//!
//! # Why comctl32 subclassing (not replacing `GWLP_WNDPROC`)
//!
//! wry already subclasses this same top-level window via comctl32
//! (`SetWindowSubclass`/`DefSubclassProc` — see wry `webview2`'s
//! `parent_subclass_proc`, which resizes the WebView2 on `WM_SIZE` and moves
//! focus on `WM_SETFOCUS`). Replacing `GWLP_WNDPROC` with `SetWindowLongPtrW`
//! would discard wry's dispatcher and break webview resizing/focus. Chaining
//! through the same comctl32 mechanism keeps both subclasses alive, and
//! forwarding everything except `SC_MAXIMIZE` via `DefSubclassProc` leaves wry
//! and tao completely unaffected.
//!
//! This also survives tao rewriting `GWL_STYLE` (it does so via `SetWindowLong`
//! on flag changes, e.g. maximize/minimize from the top-bar buttons) — a WndProc
//! subclass is independent of the window style.
//!
//! # What is deliberately *not* blocked
//!
//! - The app's own maximize/minimize buttons: they go through
//!   `WebviewWindow::maximize()` -> tao `set_maximized` -> `ShowWindow`, never
//!   `WM_SYSCOMMAND`, so they keep working.
//! - Win+Down (minimize): left alone, matching the Electron app where Win+Down
//!   still minimizes.

use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
use windows::Win32::UI::Shell::{DefSubclassProc, SetWindowSubclass};
use windows::Win32::UI::WindowsAndMessaging::{SC_MAXIMIZE, WM_SYSCOMMAND, WM_USER};

/// comctl32 subclass id for this hook. Must not collide with the other
/// subclasses on the same window — wry uses `WM_USER + 0x64` and `WM_USER + 0x66`.
const SUBCLASS_ID: usize = (WM_USER + 0x100) as usize;

unsafe extern "system" fn no_maximize_proc(
    hwnd: HWND,
    msg: u32,
    wparam: WPARAM,
    lparam: LPARAM,
    _uidsubclass: usize,
    _dwrefdata: usize,
) -> LRESULT {
    // Win+Up (and the system menu's "Maximize" item) arrives as
    // WM_SYSCOMMAND/SC_MAXIMIZE. Swallow it; pass everything else down the
    // subclass chain (wry, then tao) untouched.
    if msg == WM_SYSCOMMAND && wparam.0 as u32 == SC_MAXIMIZE {
        return LRESULT(0);
    }
    DefSubclassProc(hwnd, msg, wparam, lparam)
}

/// Installs the maximize-block subclass on `hwnd`. Call once after the window
/// is created. Returns `false` if comctl32 refused the subclass, in which case
/// Win+Up will maximize the window as usual.
pub fn block_shell_maximize(hwnd: HWND) -> bool {
    unsafe { SetWindowSubclass(hwnd, Some(no_maximize_proc), SUBCLASS_ID, 0).as_bool() }
}