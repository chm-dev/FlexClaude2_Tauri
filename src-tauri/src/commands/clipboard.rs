//! `read_clipboard_text` — F3 paste support.
//!
//! Why not the web API: `navigator.clipboard.readText()` hangs indefinitely in
//! this WebView2 (promise never settles, no error — verified in a previous
//! session), and `document.execCommand('paste')` is blocked in Chromium-based
//! webviews. Paste therefore goes through the OS clipboard via this Win32
//! command; the renderer hands the text to xterm's `paste()`, which follows
//! the same input path (bracketed paste included) as the native Ctrl+V.
//!
//! Non-Windows builds answer with a descriptive error — the app is Windows
//! x64-only, but the module compiles everywhere so the invoke list stays
//! unconditional.

use serde_json::Value;

use super::{err, ok};

/// CF_UNICODETEXT (13). The constant lives in `Win32_System_Ole` in the
/// windows crate; the numeric value is fixed by the Win32 API, so hardcode it
/// instead of pulling in that feature.
#[cfg(windows)]
const CF_UNICODETEXT: u32 = 13;

/// `{success:true, text}` or `{success:false, error}` — never rejects (plan
/// §3.1 IPC contract).
#[tauri::command]
pub fn read_clipboard_text() -> Value {
    match read_clipboard_text_inner() {
        Ok(text) => ok(&[("text", Value::String(text))]),
        Err(e) => err(e),
    }
}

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

#[cfg(not(windows))]
fn read_clipboard_text_inner() -> Result<String, String> {
    Err("clipboard is not supported on this platform".to_owned())
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;
    use windows::Win32::Foundation::HANDLE;
    use windows::Win32::System::DataExchange::{
        CloseClipboard, EmptyClipboard, OpenClipboard, SetClipboardData,
    };
    use windows::Win32::System::Memory::{GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE};

    #[test]
    fn round_trips_text_through_the_win32_clipboard() {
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
}