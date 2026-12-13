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

use windows::Win32::System::JobObjects::{
    AssignProcessToJobObject, CreateJobObjectW, SetInformationJobObject,
    JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JobObjectExtendedLimitInformation,
    JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
};
use windows::core::PCWSTR;

/// A job handle. `HANDLE` is not `Send`/`Sync` in the windows crate, but job
/// handles are kernel objects shared only to *assign* processes to them —
/// safe to share across the app's threads.
pub struct Job(windows::Win32::Foundation::HANDLE);

// SAFETY: see type docs — assignment from any thread is a documented,
// thread-safe operation; the handle is never closed while the app lives.
unsafe impl Send for Job {}
unsafe impl Sync for Job {}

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