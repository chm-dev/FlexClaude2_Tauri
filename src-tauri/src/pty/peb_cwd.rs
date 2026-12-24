//! Fallback cwd source for shells whose prompt cannot be hooked: read the
//! target process's PEB `CurrentDirectoryPath`.
//!
//! The OSC 7 hooks (`shells::with_cwd_hook`) cover PowerShell (prompt
//! wrapper) and WSL (`PROMPT_COMMAND`), but two shells fall through:
//!
//! - **cmd.exe under Clink**: Clink injects and renders its own prompt
//!   under ConPTY, so the `prompt`-template OSC 7 never executes
//!   (verified 2026-12-22: zero OSC 7 in a ConPTY capture; with `/D` the
//!   hook works — but `/D` would strip the user's AutoRun/Clink).
//! - **git-bash / custom `bash.exe`**: custom shells get no hook, and a
//!   `PROMPT_COMMAND` wrapper cannot reliably survive the user's
//!   `~/.bashrc` (which overwrites it).
//!
//! Both are native Windows processes that call `SetCurrentDirectory` on
//! `cd`, and Windows keeps the PEB's `CurrentDirectoryPath` in sync with
//! it (verified live on this machine for cmd with and without Clink and
//! for MSYS2 bash). PowerShell is *not* covered — `Set-Location` keeps
//! its location in memory and never touches the PEB — so this is gated
//! to `cmd` and `bash.exe` executables and the OSC 7 tracker remains the
//! source for everything else.
//!
//! Mechanism (from psutil's `win_pwdx`, BSD): `OpenProcess` with
//! `PROCESS_QUERY_INFORMATION | PROCESS_VM_READ`, `NtQueryInformationProcess`
//! (`ProcessBasicInformation`) for the PEB base, then `ReadProcessMemory`
//! walks PEB → `RTL_USER_PROCESS_PARAMETERS` → `CurrentDirectoryPath`
//! (a `UNICODE_STRING`). The 32-bit (WoW64) layout is handled separately:
//! `ProcessWow64Information` distinguishes it, and its PEB/parameters
//! structures use 32-bit pointers. The PEB layout is undocumented and can
//! shift between Windows versions; [`normalize_peb_path`] rejects anything
//! that does not look like an absolute drive path, and callers fall back
//! to the OSC 7 value when the query fails.
//!
//! `Terminal::cwd` queries this *on demand* (pull, at `get_terminal_cwd`
//! time) rather than polling, so a `cd` is visible on the next query with
//! no background thread and no debounce race.

use std::path::Path;

/// Should this shell's cwd come from the PEB instead of OSC 7?
///
/// `cmd` (Clink-proof) and any custom shell whose executable is
/// `bash.exe` (git-bash / MSYS2). PowerShell and WSL keep their OSC 7
/// hooks — PowerShell's PEB never tracks `Set-Location`.
pub fn peb_cwd_eligible(shell_id: &str, executable: &str) -> bool {
    shell_id == "cmd"
        || Path::new(executable)
            .file_name()
            .is_some_and(|name| name.eq_ignore_ascii_case("bash.exe"))
}

/// `C:\Users\chm2\` → `C:/Users/chm2`; `D:\` → `D:/`. Rejects anything
/// that is not an absolute drive-letter path.
/// Compiled on every platform: the Windows PEB reader is its only caller,
/// but the pure normalization stays unit-testable everywhere (issue #25).
#[cfg(any(windows, test))]
pub fn normalize_peb_path(raw: &str) -> Option<String> {
    let bytes = raw.as_bytes();
    if bytes.len() < 3 || !bytes[0].is_ascii_alphabetic() || bytes[1] != b':' {
        return None;
    }
    let has_slash = raw.bytes().any(|b| b == b'\\' || b == b'/');
    let trimmed = raw.trim_end_matches(['\\', '/']);
    if trimmed.len() < 2 {
        return None;
    }
    let out = trimmed.replace('\\', "/");
    if out.len() == 2 {
        // Drive root (`D:\`) is usable; a bare drive letter (`C:`) is not.
        return if has_slash { Some(format!("{out}/")) } else { None };
    }
    Some(out)
}

/// Current working directory of `pid`, read from its PEB. `None` when the
/// process is gone, inaccessible, or the layout does not parse.
#[cfg(not(windows))]
pub fn query_process_cwd(_pid: u32) -> Option<String> {
    None
}

#[cfg(windows)]
mod peb {
    use super::normalize_peb_path;

    type Handle = *mut core::ffi::c_void;

    extern "system" {
        fn OpenProcess(desired_access: u32, inherit_handle: i32, pid: u32) -> Handle;
        fn CloseHandle(handle: Handle) -> i32;
        fn GetModuleHandleA(lp_module_name: *const u8) -> Handle;
        fn GetProcAddress(h_module: Handle, lp_proc_name: *const u8) -> *const core::ffi::c_void;
        fn ReadProcessMemory(
            h_process: Handle,
            lp_base_address: *const core::ffi::c_void,
            lp_buffer: *mut core::ffi::c_void,
            n_size: usize,
            lp_number_of_bytes_read: *mut usize,
        ) -> i32;
    }

    type NtQueryInformationProcessFn = unsafe extern "system" fn(
        Handle,
        u32,
        *mut core::ffi::c_void,
        u32,
        *mut u32,
    ) -> i32;

    const PROCESS_QUERY_INFORMATION: u32 = 0x0400;
    const PROCESS_VM_READ: u32 = 0x0010;
    const PROCESS_BASIC_INFORMATION: u32 = 0;
    const PROCESS_WOW64_INFORMATION: u32 = 26;
    const STATUS_SUCCESS: i32 = 0;

    /// Zero-terminated ASCII literal for the C entry points above.
    fn c_str(text: &str) -> Vec<u8> {
        let mut bytes = text.as_bytes().to_vec();
        bytes.push(0);
        bytes
    }

    pub fn query_process_cwd(pid: u32) -> Option<String> {
        unsafe {
            let handle = OpenProcess(PROCESS_QUERY_INFORMATION | PROCESS_VM_READ, 0, pid);
            if handle.is_null() {
                return None;
            }
            let result = resolve(handle);
            let _ = CloseHandle(handle);
            result
        }
    }

    unsafe fn resolve(handle: Handle) -> Option<String> {
        let module = GetModuleHandleA(c_str("ntdll.dll").as_ptr());
        if module.is_null() {
            return None;
        }
        let proc = GetProcAddress(module, c_str("NtQueryInformationProcess").as_ptr());
        if proc.is_null() {
            return None;
        }
        let nt_query: NtQueryInformationProcessFn =
            std::mem::transmute::<*const core::ffi::c_void, NtQueryInformationProcessFn>(proc);

        // ProcessWow64Information: non-zero pointer => 32-bit (WoW64) target.
        let mut wow64_ptr: usize = 0;
        let is_wow64 = {
            let mut return_length: u32 = 0;
            let status = nt_query(
                handle,
                PROCESS_WOW64_INFORMATION,
                &mut wow64_ptr as *mut usize as *mut core::ffi::c_void,
                core::mem::size_of::<usize>() as u32,
                &mut return_length,
            );
            status == STATUS_SUCCESS && wow64_ptr != 0
        };

        // PROCESS_BASIC_INFORMATION (48 bytes): ExitStatus at 0,
        // PebBaseAddress at 8.
        let mut pbi = [0u8; 48];
        {
            let mut return_length: u32 = 0;
            let status = nt_query(
                handle,
                PROCESS_BASIC_INFORMATION,
                pbi.as_mut_ptr() as *mut core::ffi::c_void,
                pbi.len() as u32,
                &mut return_length,
            );
            if status != STATUS_SUCCESS {
                return None;
            }
        }
        let peb = u64::from_le_bytes(pbi[8..16].try_into().ok()?) as usize;

        // PEB: ProcessParameters at 0x20 (64-bit) / 0x10 (32-bit).
        let peb_raw = read_bytes(handle, peb, if is_wow64 { 32 } else { 48 })?;
        let params_offset = if is_wow64 { 0x10 } else { 0x20 };
        let params = if is_wow64 {
            u32::from_le_bytes(peb_raw[params_offset..params_offset + 4].try_into().ok()?) as usize
        } else {
            u64::from_le_bytes(peb_raw[params_offset..params_offset + 8].try_into().ok()?) as usize
        };
        if params == 0 {
            return None;
        }

        // RTL_USER_PROCESS_PARAMETERS: CurrentDirectoryPath (UNICODE_STRING)
        // at 0x24 (32-bit) / 0x38 (64-bit); Length is USHORT bytes, Buffer
        // is 8-byte aligned at 0x28 / 0x40.
        let pp = read_bytes(handle, params, if is_wow64 { 48 } else { 96 })?;
        let (len_offset, buf_offset) = if is_wow64 { (0x24, 0x28) } else { (0x38, 0x40) };
        let length = u16::from_le_bytes(pp[len_offset..len_offset + 2].try_into().ok()?) as usize;
        if length == 0 || length % 2 != 0 || length > 32 * 1024 {
            return None;
        }
        let buffer = if is_wow64 {
            u32::from_le_bytes(pp[buf_offset..buf_offset + 4].try_into().ok()?) as usize
        } else {
            u64::from_le_bytes(pp[buf_offset..buf_offset + 8].try_into().ok()?) as usize
        };
        if buffer == 0 {
            return None;
        }
        let raw = read_bytes(handle, buffer, length)?;
        let units: Vec<u16> = raw
            .chunks_exact(2)
            .map(|pair| u16::from_le_bytes([pair[0], pair[1]]))
            .collect();
        normalize_peb_path(&String::from_utf16_lossy(&units))
    }

    unsafe fn read_bytes(handle: Handle, address: usize, size: usize) -> Option<Vec<u8>> {
        let mut buf = vec![0u8; size];
        let mut read: usize = 0;
        let ok = ReadProcessMemory(
            handle,
            address as *const core::ffi::c_void,
            buf.as_mut_ptr() as *mut core::ffi::c_void,
            size,
            &mut read,
        );
        if ok != 0 && read == size {
            Some(buf)
        } else {
            None
        }
    }
}

#[cfg(windows)]
pub fn query_process_cwd(pid: u32) -> Option<String> {
    peb::query_process_cwd(pid)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalize_converts_backslashes_and_strips_trailing() {
        assert_eq!(normalize_peb_path(r"C:\Users\chm2\"), Some("C:/Users/chm2".to_owned()));
        assert_eq!(normalize_peb_path(r"D:\"), Some("D:/".to_owned()));
        assert_eq!(normalize_peb_path(r"E:\msys64\home\"), Some("E:/msys64/home".to_owned()));
        assert_eq!(normalize_peb_path("C:/already"), Some("C:/already".to_owned()));
        assert_eq!(normalize_peb_path(r"C:\"), Some("C:/".to_owned()));
    }

    #[test]
    fn normalize_rejects_non_drive_paths() {
        assert_eq!(normalize_peb_path(""), None);
        assert_eq!(normalize_peb_path(r"relative\path"), None);
        assert_eq!(normalize_peb_path("/home/user"), None);
        assert_eq!(normalize_peb_path("C:"), None);
        assert_eq!(normalize_peb_path(r"1:\"), None);
    }

    #[test]
    fn eligibility_is_cmd_or_bash_exe_only() {
        assert!(peb_cwd_eligible("cmd", "cmd.exe"));
        assert!(peb_cwd_eligible("custom-1", "bash.exe"));
        assert!(peb_cwd_eligible("custom-2", "BASH.EXE"));
        assert!(!peb_cwd_eligible("powershell", "pwsh.exe"));
        assert!(!peb_cwd_eligible("wps", "powershell.exe"));
        assert!(!peb_cwd_eligible("wsl", "wsl.exe"));
        assert!(!peb_cwd_eligible("custom-1", "zsh.exe"));
        // Windows absolute paths: `Path::file_name` only splits on `\` under
        // Windows, so a backslash path is one long filename elsewhere and the
        // assertions below would test the wrong thing (issue #25).
        #[cfg(windows)]
        {
            assert!(peb_cwd_eligible("custom-1", r"E:\msys64\usr\bin\bash.exe"));
            assert!(peb_cwd_eligible("custom-2", r"C:\Program Files\Git\bin\BASH.EXE"));
            assert!(!peb_cwd_eligible("custom-1", r"E:\bash.exe.bak"));
            assert!(!peb_cwd_eligible("custom-1", r"E:\bin\"));
        }
    }

    /// Live: the PEB read itself, for a process spawned in a known cwd.
    /// (Tracking `cd` inside a live shell was verified separately, with a
    /// ctypes probe on this machine — see PROGRESS.md 2026-12-22.)
    #[cfg(windows)]
    #[test]
    #[ignore = "live shell verification (machine-dependent); run with --ignored"]
    fn peb_live_cmd_reports_spawn_cwd() {
        use portable_pty::{native_pty_system, CommandBuilder, PtySize};

        let dir = std::env::temp_dir().join(format!("fct-peb-cmd-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let pair = native_pty_system().openpty(PtySize {
            rows: 24,
            cols: 80,
            pixel_width: 0,
            pixel_height: 0,
        }).unwrap();
        let mut cmd = CommandBuilder::new("cmd.exe");
        cmd.cwd(&dir);
        let child = pair.slave.spawn_command(cmd).unwrap();
        drop(pair.slave);
        let pid = child.process_id().unwrap();
        let reported = query_process_cwd(pid);
        let _ = child.clone_killer().kill();
        drop(pair.master);
        let expected = normalize_peb_path(&dir.to_string_lossy().replace('/', "\\"));
        assert_eq!(reported, expected, "cmd.exe PEB cwd mismatch");
        std::fs::remove_dir_all(&dir).ok();
    }

    /// Live: same for MSYS2 bash (git-bash). Skips when bash is absent.
    #[cfg(windows)]
    #[test]
    #[ignore = "live shell verification (machine-dependent); run with --ignored"]
    fn peb_live_bash_reports_spawn_cwd() {
        use portable_pty::{native_pty_system, CommandBuilder, PtySize};

        let bash = std::path::Path::new(r"E:\msys64\usr\bin\bash.exe");
        if !bash.exists() {
            return;
        }
        let dir = std::env::temp_dir().join(format!("fct-peb-bash-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let pair = native_pty_system().openpty(PtySize {
            rows: 24,
            cols: 80,
            pixel_width: 0,
            pixel_height: 0,
        }).unwrap();
        let mut cmd = CommandBuilder::new(bash);
        cmd.cwd(&dir);
        let child = pair.slave.spawn_command(cmd).unwrap();
        drop(pair.slave);
        let pid = child.process_id().unwrap();
        let reported = query_process_cwd(pid);
        let _ = child.clone_killer().kill();
        drop(pair.master);
        let expected = normalize_peb_path(&dir.to_string_lossy().replace('/', "\\"));
        assert_eq!(reported, expected, "bash.exe PEB cwd mismatch");
        std::fs::remove_dir_all(&dir).ok();
    }
}
