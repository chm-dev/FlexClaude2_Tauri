//! One process-wide Job Object with `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`.
//!
//! Every spawned shell is assigned to it (plan R5, decision D20 — which
//! declined this *for parity with Electron's single-PID kill*; parity was
//! dropped 2026-12-13, decision D22). Job membership is inherited by child
//! processes, so a shell's detached grandchildren (`Start-Process` with its
//! own console — the one case that survived an app kill, HANDOFF "Known
//! rough edges") die with the app: the OS closes the job handle when the
//! process terminates — including a hard `taskkill /F` — and terminates
//! everything left inside.
//!
//! Failure to create the job is non-fatal: logging and carrying on degrades
//! back to the old behaviour, never blocks startup.
//!
//! Linux (issue #25): there is no Job Object equivalent here yet, so the
//! Unix `Job` is an inert stub with the same shape — the real process reaper
//! (cgroup / session teardown) lands with the PTY-lifecycle work, issue #26.
//! The startup log says so honestly instead of claiming KILL_ON_JOB_CLOSE.

#[cfg(windows)]
use windows::Win32::System::JobObjects::{
    AssignProcessToJobObject, CreateJobObjectW, SetInformationJobObject,
    JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JobObjectExtendedLimitInformation,
    JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
};
#[cfg(windows)]
use windows::core::PCWSTR;

/// A job handle. `HANDLE` is not `Send`/`Sync` in the windows crate, but job
/// handles are kernel objects shared only to *assign* processes to them —
/// safe to share across the app's threads.
#[cfg(windows)]
pub struct Job(windows::Win32::Foundation::HANDLE);

// SAFETY: see type docs — assignment from any thread is a documented,
// thread-safe operation; the handle is never closed while the app lives.
#[cfg(windows)]
unsafe impl Send for Job {}
#[cfg(windows)]
unsafe impl Sync for Job {}

#[cfg(windows)]
impl Job {
    /// Create the job and arm `KILL_ON_JOB_CLOSE`.
    pub fn create() -> Result<Self, String> {
        // SAFETY: no security attributes, no name (a name would collide with a
        // second instance and is not needed — nothing external attaches).
        let handle = unsafe { CreateJobObjectW(None, PCWSTR::null()) }
            .map_err(|e| format!("CreateJobObjectW failed: {e}"))?;

        let mut info = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
        info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        // SAFETY: `info` outlives the call; the size argument matches the type.
        unsafe {
            SetInformationJobObject(
                handle,
                JobObjectExtendedLimitInformation,
                std::ptr::from_ref(&info).cast(),
                std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
            )
        }
        .map_err(|e| format!("SetInformationJobObject failed: {e}"))?;

        Ok(Job(handle))
    }

    /// Assign a process to the job. `process` is borrowed only for the call.
    pub fn assign(&self, process: windows::Win32::Foundation::HANDLE) -> Result<(), String> {
        // SAFETY: both handles are valid process/job handles owned by this
        // process.
        unsafe { AssignProcessToJobObject(self.0, process) }
            .map_err(|e| format!("AssignProcessToJobObject failed: {e}"))
    }
}

/// Inert Unix placeholder (issue #25): same public shape as the Windows job,
/// but nothing is created and nothing is assigned. The real reaper — killing
/// the shell and its detached descendants when the app dies — is issue #26;
/// until then a Unix shell's grandchildren may outlive the app, which is the
/// pre-job behaviour this stub keeps honest about.
#[cfg(not(windows))]
pub struct Job;

#[cfg(not(windows))]
impl Job {
    /// Always succeeds: there is no kernel object to create yet (#26).
    pub fn create() -> Result<Self, String> {
        Ok(Self)
    }

    /// Assignment entry point, keyed on the pid: what a future Unix reaper
    /// (#26) would use to find the shell's process group. The Windows job
    /// takes the child's raw handle instead (its `assign` above); the spawn
    /// site cfg-splits the two calls. No-op for now.
    pub fn assign(&self, _pid: u32) -> Result<(), String> {
        Ok(())
    }
}
