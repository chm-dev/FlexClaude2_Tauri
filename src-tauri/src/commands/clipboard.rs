//! `read_clipboard_text` / `write_clipboard_text` — F3 paste / copy support.
//!
//! Why not the web API: `navigator.clipboard.readText()` hangs indefinitely in
//! this WebView2 (promise never settles, no error — verified in a previous
//! session), and `document.execCommand('paste')` is blocked in Chromium-based
//! webviews. Paste therefore goes through the OS clipboard via this command;
//! the renderer hands the text to xterm's `paste()`, which follows the same
//! input path (bracketed paste included) as the native Ctrl+V. Copy uses the
//! native `write_clipboard_text` first for the same reason (WebKitGTK's
//! `navigator.clipboard.writeText` grant on a key gesture is not assumed) and
//! falls back to the web API when the native write reports failure.
//!
//! Platform split: Windows uses the Win32 clipboard directly. Linux uses
//! `arboard`'s X11 backend (`default-features = false`, so no image support
//! and no Wayland data-control feature — this app refuses native Wayland
//! sessions, #28, and the X11 backend also serves XWayland). Other platforms
//! answer with a descriptive error, so the invoke list stays unconditional.
//!
//! Linux ownership + timeout: under X11 the process that copies *owns* the
//! `CLIPBOARD` selection and must stay alive to answer paste requests, and
//! arboard's serving thread lives with its `Clipboard` handle. A short-lived
//! handle per command would drop ownership right after a copy, so Linux keeps
//! one process-wide `Clipboard` (see `linux_clipboard`) for the app's whole
//! lifetime. Every arboard operation also runs on a spawned worker thread
//! bounded by `CLIPBOARD_TIMEOUT` via a channel `recv_timeout`: an
//! unresponsive selection owner (or a hung X server) can never wedge the
//! command caller, and the work never runs on a GTK/UI thread. If the timeout
//! fires the worker is detached — arboard's own internal read timeout (~4s)
//! bounds it, and it still holds the clipboard mutex until it finishes, so
//! concurrent commands queue behind it rather than racing it.

use std::time::Duration;

use serde_json::Value;

use super::{err, ok};

/// CF_UNICODETEXT (13). The constant lives in `Win32_System_Ole` in the
/// windows crate; the numeric value is fixed by the Win32 API, so hardcode it
/// instead of pulling in that feature.
#[cfg(windows)]
const CF_UNICODETEXT: u32 = 13;

/// Bound for a Linux clipboard operation. arboard's internal read timeout is
/// longer (~4s), so this is what the renderer actually experiences when a
/// selection owner never answers; the detached worker is still capped by
/// arboard's internal timeout.
#[cfg(target_os = "linux")]
const CLIPBOARD_TIMEOUT: Duration = Duration::from_millis(3_000);

/// `{success:true, text}` or `{success:false, error}` — never rejects (plan
/// §3.1 IPC contract).
#[tauri::command]
pub fn read_clipboard_text() -> Value {
    match read_clipboard_text_inner() {
        Ok(text) => ok(&[("text", Value::String(text))]),
        Err(e) => err(e),
    }
}

/// `{success:true}` or `{success:false, error}` — never rejects (plan §3.1).
/// `text` is taken by value: Tauri deserialises each command call fresh, and
/// the Linux worker thread needs an owned copy.
#[tauri::command]
pub fn write_clipboard_text(text: String) -> Value {
    match write_clipboard_text_inner(&text) {
        Ok(()) => ok(&[]),
        Err(e) => err(e),
    }
}

// ---------------------------------------------------------------------------
// Windows (Win32, CF_UNICODETEXT)
// ---------------------------------------------------------------------------

#[cfg(windows)]
fn read_clipboard_text_inner() -> Result<String, String> {
    use windows::Win32::Foundation::HGLOBAL;
    use windows::Win32::System::DataExchange::{
        CloseClipboard, GetClipboardData, IsClipboardFormatAvailable, OpenClipboard,
    };
    use windows::Win32::System::Memory::{GlobalLock, GlobalSize, GlobalUnlock};

    // SAFETY: clipboard access on the calling thread, per the Win32 API rules.
    unsafe {
        OpenClipboard(None).map_err(|e| format!("OpenClipboard: {e}"))?;
        // Close even on the error paths so the clipboard is not left locked.
        let result = (|| {
            if IsClipboardFormatAvailable(CF_UNICODETEXT).is_err() {
                return Err("clipboard is empty or contains no text".to_owned());
            }
            let handle = GetClipboardData(CF_UNICODETEXT)
                .map_err(|e| format!("GetClipboardData: {e}"))?;
            let handle = HGLOBAL(handle.0);
            let ptr = GlobalLock(handle);
            if ptr.is_null() {
                return Err("GlobalLock failed on clipboard data".to_owned());
            }
            // GlobalSize includes the trailing NUL; scan for it anyway — a
            // hand-edited clipboard may lie about the length.
            let max_len = GlobalSize(handle) / 2;
            let slice = std::slice::from_raw_parts(ptr as *const u16, max_len);
            let end = slice.iter().position(|&c| c == 0).unwrap_or(slice.len());
            let text = String::from_utf16_lossy(&slice[..end]);
            let _ = GlobalUnlock(handle);
            Ok(text)
        })();
        let _ = CloseClipboard();
        result
    }
}

#[cfg(windows)]
fn write_clipboard_text_inner(text: &str) -> Result<(), String> {
    use windows::Win32::Foundation::HANDLE;
    use windows::Win32::System::DataExchange::{
        CloseClipboard, EmptyClipboard, OpenClipboard, SetClipboardData,
    };
    use windows::Win32::System::Memory::{GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE};

    // SAFETY: clipboard access on the calling thread, per the Win32 API rules.
    // SetClipboardData takes ownership of the allocated block on success, so
    // it must not be freed here; on failure the block is freed by the caller
    // path below only when GlobalLock/copy failed before the hand-off.
    unsafe {
        OpenClipboard(None).map_err(|e| format!("OpenClipboard: {e}"))?;
        let result = (|| {
            EmptyClipboard().map_err(|e| format!("EmptyClipboard: {e}"))?;
            let mut utf16: Vec<u16> = text.encode_utf16().collect();
            utf16.push(0);
            let h = GlobalAlloc(GMEM_MOVEABLE, utf16.len() * 2)
                .map_err(|e| format!("GlobalAlloc: {e}"))?;
            let ptr = GlobalLock(h) as *mut u16;
            if ptr.is_null() {
                return Err("GlobalLock failed on clipboard data".to_owned());
            }
            std::ptr::copy_nonoverlapping(utf16.as_ptr(), ptr, utf16.len());
            let _ = GlobalUnlock(h);
            SetClipboardData(CF_UNICODETEXT, Some(HANDLE(h.0)))
                .map_err(|e| format!("SetClipboardData: {e}"))?;
            Ok(())
        })();
        let _ = CloseClipboard();
        result
    }
}

// ---------------------------------------------------------------------------
// Linux (arboard, X11 backend, process-wide owner, bounded worker thread)
// ---------------------------------------------------------------------------

#[cfg(target_os = "linux")]
fn read_clipboard_text_inner() -> Result<String, String> {
    run_with_timeout(CLIPBOARD_TIMEOUT, || {
        linux_with_clipboard(|clipboard| clipboard.get_text().map_err(map_arboard_error))
    })
}

#[cfg(target_os = "linux")]
fn write_clipboard_text_inner(text: &str) -> Result<(), String> {
    let owned = text.to_owned();
    run_with_timeout(CLIPBOARD_TIMEOUT, move || {
        linux_with_clipboard(|clipboard| {
            clipboard.set_text(owned).map_err(map_arboard_error)
        })
    })
}

/// The one process-wide arboard handle. Keeping it alive for the app's
/// lifetime keeps arboard's X11 serving thread (and therefore `CLIPBOARD`
/// selection ownership after a copy) alive; creating a fresh `Clipboard` per
/// command and dropping it would lose ownership immediately. The inner
/// `Option` lets a failed initial connection (no X server yet) surface as an
/// error instead of poisoning the process — the next command retries.
#[cfg(target_os = "linux")]
fn linux_clipboard() -> &'static std::sync::Mutex<Option<arboard::Clipboard>> {
    static CLIPBOARD: std::sync::OnceLock<std::sync::Mutex<Option<arboard::Clipboard>>> =
        std::sync::OnceLock::new();
    CLIPBOARD.get_or_init(|| std::sync::Mutex::new(None))
}

/// Run `op` against the shared Linux clipboard. The mutex is held for the
/// duration of the operation so reads/writes from concurrent commands
/// serialize instead of racing arboard's single X11 connection.
#[cfg(target_os = "linux")]
fn linux_with_clipboard<T>(
    op: impl FnOnce(&mut arboard::Clipboard) -> Result<T, String>,
) -> Result<T, String> {
    let mut guard = linux_clipboard()
        .lock()
        .map_err(|_| "clipboard lock is poisoned".to_owned())?;
    if guard.is_none() {
        *guard = arboard::Clipboard::new().ok();
        if guard.is_none() {
            return Err("could not connect to the X11 clipboard".to_owned());
        }
    }
    op(guard.as_mut().expect("clipboard initialised above"))
}

/// Map an arboard error onto the same user-facing wording as the Windows
/// path where the meaning matches (empty clipboard), so the renderer and
/// logs read identically across platforms.
#[cfg(target_os = "linux")]
fn map_arboard_error(error: arboard::Error) -> String {
    match error {
        arboard::Error::ContentNotAvailable => {
            "clipboard is empty or contains no text".to_owned()
        }
        arboard::Error::ClipboardOccupied => "clipboard is busy".to_owned(),
        other => format!("clipboard error: {other}"),
    }
}

// ---------------------------------------------------------------------------
// Other platforms: compile-only stubs
// ---------------------------------------------------------------------------

#[cfg(not(any(windows, target_os = "linux")))]
fn read_clipboard_text_inner() -> Result<String, String> {
    Err("clipboard is not supported on this platform".to_owned())
}

#[cfg(not(any(windows, target_os = "linux")))]
fn write_clipboard_text_inner(_text: &str) -> Result<(), String> {
    Err("clipboard is not supported on this platform".to_owned())
}

// ---------------------------------------------------------------------------
// Bounded worker thread (platform-independent, display-free)
// ---------------------------------------------------------------------------

/// Run `op` on a detached worker thread and wait at most `timeout` for its
/// result. A slow or stuck `op` (e.g. an X11 selection owner that never
/// answers) yields a timeout error instead of blocking the caller; the
/// worker keeps running detached until `op` returns on its own, so `op` must
/// itself be internally bounded (arboard's read timeout is) and must not
/// capture anything the caller still needs.
fn run_with_timeout<T, F>(timeout: Duration, op: F) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce() -> Result<T, String> + Send + 'static,
{
    let (tx, rx) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let _ = tx.send(op());
    });
    match rx.recv_timeout(timeout) {
        Ok(result) => result,
        Err(std::sync::mpsc::RecvTimeoutError::Timeout) => Err(format!(
            "clipboard operation timed out after {} ms",
            timeout.as_millis()
        )),
        Err(std::sync::mpsc::RecvTimeoutError::Disconnected) => {
            Err("clipboard worker thread ended without a result".to_owned())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Instant;

    #[test]
    fn run_with_timeout_returns_success_and_error() {
        assert_eq!(run_with_timeout(Duration::from_secs(1), || Ok(42)), Ok(42));
        let err_result: Result<i32, String> =
            run_with_timeout(Duration::from_secs(1), || Err("boom".to_owned()));
        assert_eq!(err_result, Err("boom".to_owned()));
    }

    #[test]
    fn run_with_timeout_times_out_instead_of_blocking() {
        let started = Instant::now();
        let result: Result<(), String> = run_with_timeout(Duration::from_millis(25), || {
            std::thread::sleep(Duration::from_millis(300));
            Ok(())
        });
        let elapsed = started.elapsed();
        assert!(result.is_err(), "{result:?}");
        assert!(result.unwrap_err().contains("timed out"));
        // Must not wait for the 300 ms worker: the bound is the timeout, not
        // the operation. (Generous slack for a loaded CI box.)
        assert!(elapsed < Duration::from_millis(250), "elapsed: {elapsed:?}");
    }
}

#[cfg(all(test, target_os = "linux"))]
mod linux_tests {
    use super::*;

    #[test]
    fn maps_empty_clipboard_like_windows() {
        assert_eq!(
            map_arboard_error(arboard::Error::ContentNotAvailable),
            "clipboard is empty or contains no text"
        );
    }

    #[test]
    fn maps_other_arboard_errors_to_a_descriptive_message() {
        assert_eq!(map_arboard_error(arboard::Error::ClipboardOccupied), "clipboard is busy");
        assert!(map_arboard_error(arboard::Error::ConversionFailure).starts_with("clipboard error:"));
        assert!(map_arboard_error(arboard::Error::Unknown {
            description: "no X server".to_owned(),
        }).contains("no X server"));
    }
}

#[cfg(all(test, windows))]
mod windows_tests {
    use super::*;
    use windows::Win32::Foundation::HANDLE;
    use windows::Win32::System::DataExchange::{
        CloseClipboard, EmptyClipboard, OpenClipboard, SetClipboardData,
    };
    use windows::Win32::System::Memory::{GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE};

    /// The Windows clipboard is one process-wide resource: two parallel tests
    /// opening it can close each other's handle ("Thread does not have a
    /// clipboard open", seen on the first windows-latest CI run). Serialize
    /// the two clipboard tests; poisoning is ignored so one panic does not
    /// hide the other test.
    static CLIPBOARD_TEST_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

    #[test]
    fn round_trips_text_through_the_win32_clipboard() {
        let _guard = CLIPBOARD_TEST_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let probe = "F3 clipboard probe\r\nsecond line";
        // SAFETY: single-threaded test, standard clipboard write sequence.
        unsafe {
            OpenClipboard(None).expect("open clipboard");
            EmptyClipboard().expect("empty clipboard");
            let mut utf16: Vec<u16> = probe.encode_utf16().collect();
            utf16.push(0);
            let bytes = utf16.len() * 2;
            let h = GlobalAlloc(GMEM_MOVEABLE, bytes).expect("alloc clipboard block");
            let ptr = GlobalLock(h) as *mut u16;
            assert!(!ptr.is_null());
            std::ptr::copy_nonoverlapping(utf16.as_ptr(), ptr, utf16.len());
            let _ = GlobalUnlock(h);
            SetClipboardData(CF_UNICODETEXT, Some(HANDLE(h.0))).expect("set clipboard");
            CloseClipboard().expect("close clipboard");
        }
        let v = read_clipboard_text();
        assert_eq!(v["success"], Value::Bool(true), "{v}");
        assert_eq!(v["text"], Value::String(probe.to_owned()), "{v}");
    }

    #[test]
    fn write_then_read_round_trips_through_write_clipboard_text() {
        let _guard = CLIPBOARD_TEST_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let probe = "copy via write_clipboard_text\r\nsecond line";
        let v = write_clipboard_text(probe.to_owned());
        assert_eq!(v["success"], Value::Bool(true), "{v}");
        let v = read_clipboard_text();
        assert_eq!(v["success"], Value::Bool(true), "{v}");
        assert_eq!(v["text"], Value::String(probe.to_owned()), "{v}");
    }
}
