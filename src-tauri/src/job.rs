//! Process-wide teardown for the shells the app spawns and their
//! descendants.
//!
//! # Windows
//!
//! One process-wide Job Object with `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`.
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
//! # Unix (issue #26): cooperative SessionReaper
//!
//! portable-pty calls `setsid()` in its forked child, so every shell is a
//! session leader of its own session (`sid == pid`). `Job` is a shared
//! registry (`Arc<Inner>`, cloned into each terminal) of `sid -> starttime`,
//! where starttime is field 22 of `/proc/<pid>/stat` (clock ticks since
//! boot). The starttime is the pid-reuse guard: a shell that exits can have
//! its pid recycled by an unrelated process, which must never be signalled.
//!
//! `kill_session(sid)` (tab close) looks up the registered starttime, then
//! scans `/proc/[0-9]*/stat` and sends `SIGKILL` to every process whose
//! session id equals `sid` — the shell plus background jobs still in its
//! session. That scan-and-kill pass is repeated a bounded number of times
//! (`MAX_SWEEP_PASSES`, currently 4) until a scan finds no members, so a
//! process that forks between a scan and its signals is caught on the next
//! pass without ever letting a fork loop or an unreaped zombie hold a tab
//! close or app exit open. `kill_all()` does the same for every registered
//! session on the app's exit paths (`lib.rs`) and clears the registry.
//!
//! Registry entries are removed *only* by `kill_all`: a tab close or a
//! natural shell exit leaves the entry in place so background jobs that
//! outlived the shell are still swept at quit. Repeated sweeps are safe
//! because the starttime guard — re-checked at the start of every pass, not
//! registry presence — decides whether a pid still belongs to the registered
//! shell. The registry mutex is never held while `/proc` is scanned or
//! signals are sent.
//!
//! Cooperative limitations (by design, not bugs):
//!
//! - A process that calls `setsid()` — a daemonised program — leaves the
//!   shell's session and is invisible to the session scan.
//! - `SIGKILL` only reaches processes owned by the same user. Another user's
//!   child (e.g. a `sudo` child) cannot be signalled; `EPERM` is ignored.
//! - The sweep runs only on the app's clean exit paths. A crashed or
//!   force-killed app (SIGKILL, OOM killer, ...) runs no code, so its shells
//!   survive until they exit on their own. A kernel-enforced scope
//!   (systemd/cgroup) is post-v1 work (#31).
//!
//! Unlike Windows, creation cannot fail on Unix (`create` always returns
//! `Ok`); the `Result` keeps the cross-platform call site uniform.

#[cfg(windows)]
use windows::Win32::System::JobObjects::{
    AssignProcessToJobObject, CreateJobObjectW, SetInformationJobObject,
    JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JobObjectExtendedLimitInformation,
    JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
};
#[cfg(windows)]
use windows::core::PCWSTR;

#[cfg(not(windows))]
use std::collections::HashMap;
#[cfg(not(windows))]
use std::sync::{Arc, Mutex};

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

#[cfg(not(windows))]
struct Inner {
    /// Registered shell sessions: session id (`==` the setsid() shell pid)
    /// -> starttime, field 22 of `/proc/<pid>/stat`, clock ticks since boot.
    sessions: Mutex<HashMap<u32, u64>>,
}

/// Cooperative Unix session reaper: a shared registry of the shell sessions
/// the app spawned. Clones share one registry; see the module docs for the
/// sweep semantics and their limits.
#[cfg(not(windows))]
#[derive(Clone)]
pub struct Job {
    inner: Arc<Inner>,
}

/// The two `/proc/<pid>/stat` fields the reaper needs.
#[cfg(not(windows))]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct ProcStat {
    /// Field 6: session id.
    session: u32,
    /// Field 22: process start time in clock ticks since boot.
    starttime: u64,
}

/// Parse the reaper-relevant fields out of one `/proc/<pid>/stat` line.
///
/// Field 2 (`comm`) is wrapped in parentheses and may itself contain spaces
/// and `)` characters, so the fixed fields are only found after the **last**
/// `)`. In that remainder, whitespace-separated index 0 is `state` (field 3),
/// 1 is `ppid` (4), 2 is `pgrp` (5), 3 is `session` (6) and 19 is `starttime`
/// (22). Returns `None` for a malformed or truncated line.
#[cfg(not(windows))]
fn parse_proc_stat(stat: &str) -> Option<ProcStat> {
    let close = stat.rfind(')')?;
    let mut fields = stat[close + 1..].split_whitespace();
    let _state = fields.next()?;
    let _ppid = fields.next()?;
    let _pgrp = fields.next()?;
    let session = fields.next()?.parse().ok()?;
    // Skip tty_nr..itrealvalue (fields 7..=21) to reach starttime (field 22).
    let starttime = fields.nth(15)?.parse().ok()?;
    Some(ProcStat { session, starttime })
}

/// Read `/proc/<pid>/stat`. The `comm` field may hold non-UTF-8 bytes, so the
/// file is read as bytes and decoded lossily; everything after the last `)`
/// is ASCII either way.
#[cfg(not(windows))]
fn read_proc_stat(pid: u32) -> Option<ProcStat> {
    let raw = std::fs::read(format!("/proc/{pid}/stat")).ok()?;
    parse_proc_stat(&String::from_utf8_lossy(&raw))
}

/// One sweep over `/proc/[0-9]*/stat`: the pids whose session is `sid`,
/// excluding init and this process. Races with exiting processes are
/// expected and simply skip entries that vanish while scanning.
#[cfg(not(windows))]
fn session_members(sid: u32) -> Vec<u32> {
    let mut members = Vec::new();
    let Ok(entries) = std::fs::read_dir("/proc") else {
        return members;
    };
    let our_pid = std::process::id();
    for entry in entries.flatten() {
        let name = entry.file_name();
        let Some(pid) = name.to_str().and_then(|s| s.parse::<u32>().ok()) else {
            continue;
        };
        // Never signal ourselves (nor init); the fixed pids cannot be in a
        // shell session, but the guard makes that independent of /proc.
        if pid <= 1 || pid == our_pid {
            continue;
        }
        if read_proc_stat(pid).is_some_and(|stat| stat.session == sid) {
            members.push(pid);
        }
    }
    members
}

/// Maximum number of scan -> SIGKILL passes per sweep. One pass can miss a
/// child forked between its `/proc` scan and its signals; the next pass
/// catches it. The cap keeps a fork loop — or a zombie that lingers in
/// `/proc` until its parent reaps it — from holding a tab close or app exit
/// open. Passes do not sleep or wait; anything left after the final pass is
/// still caught by a later sweep (e.g. `kill_all` at exit).
#[cfg(not(windows))]
const MAX_SWEEP_PASSES: usize = 4;

/// SIGKILL the registered session `sid`, guarded by the recorded leader
/// starttime. Shared by `kill_session` and `kill_all`; the caller supplies
/// `starttime` so the registry mutex is never held here (nor while scanning
/// `/proc` or sending signals).
#[cfg(not(windows))]
fn kill_session_guarded(sid: u32, recorded_starttime: u64) {
    for _ in 0..MAX_SWEEP_PASSES {
        // Pid-reuse guard, re-checked at the start of EVERY pass. If
        // `/proc/<sid>/stat` still exists but its starttime differs from the
        // recorded one, the original session leader is gone and the pid now
        // belongs to an unrelated process. Killing "session sid" could hit an
        // unrelated session, so stop entirely (members included). A missing
        // `/proc/<sid>/stat` is *not* a mismatch: the leader may have exited
        // while background jobs remain in its session.
        if let Some(stat) = read_proc_stat(sid) {
            if stat.starttime != recorded_starttime {
                return;
            }
        }

        let members = session_members(sid);
        if members.is_empty() {
            return;
        }
        for pid in members {
            // SAFETY: `pid` is a positive id read from /proc. SIGKILL has no
            // memory-safety preconditions; ESRCH (process already exited) and
            // EPERM (another user's process, e.g. a sudo child) are expected
            // and ignored — the reaper is cooperative.
            let _ = unsafe { libc::kill(pid as libc::pid_t, libc::SIGKILL) };
        }
    }
}

#[cfg(not(windows))]
impl Job {
    /// Always succeeds: the Unix reaper has no kernel object to create.
    pub fn create() -> Result<Self, String> {
        Ok(Self {
            inner: Arc::new(Inner {
                sessions: Mutex::new(HashMap::new()),
            }),
        })
    }

    /// Register a freshly spawned shell as session `pid` (portable-pty's child
    /// `pre_exec` calls `setsid()`, so the session id equals the child pid),
    /// recording its `/proc/<pid>/stat` starttime for the pid-reuse guard.
    ///
    /// Called right after spawn, before the waiter can reap the child. If the
    /// child is already gone (`/proc/<pid>/stat` unreadable) returns `Err`
    /// and registers nothing; likewise if the pid is not its own session
    /// leader, since the reaper could not locate the shell's session. The
    /// caller then falls back to portable-pty's killer.
    pub fn assign(&self, pid: u32) -> Result<(), String> {
        if pid <= 1 {
            return Err(format!("pid {pid} is not a shell session"));
        }
        let stat = read_proc_stat(pid)
            .ok_or_else(|| format!("cannot read /proc/{pid}/stat (child already gone?)"))?;
        if stat.session != pid {
            return Err(format!(
                "pid {pid} is not a session leader (session {})",
                stat.session
            ));
        }
        self.inner
            .sessions
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .insert(pid, stat.starttime);
        Ok(())
    }

    /// SIGKILL `sid` and every process still in its session. A no-op when
    /// `sid` was never registered (or `kill_all` already cleared the
    /// registry). The entry is deliberately kept: a tab close or natural
    /// shell exit must leave it for the app-exit sweep, and the starttime
    /// guard makes repeated calls safe.
    pub fn kill_session(&self, sid: u32) {
        let starttime = {
            let sessions = self
                .inner
                .sessions
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            match sessions.get(&sid) {
                Some(&starttime) => starttime,
                None => return,
            }
        }; // lock released before scanning /proc or signalling
        kill_session_guarded(sid, starttime);
    }

    /// App-exit sweep: SIGKILL every registered session, then leave the
    /// registry empty. Idempotent — the shutdown emits several exit events
    /// (`Destroyed` -> `ExitRequested` -> `Exit`), and later calls find no
    /// entries. Never call this outside the exit paths: entries are the only
    /// record of sessions whose background jobs still need sweeping.
    pub fn kill_all(&self) {
        // Take the registered set and clear the registry under one short
        // lock; scan /proc and signal with the lock released.
        let sessions: Vec<(u32, u64)> = {
            let mut sessions = self
                .inner
                .sessions
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            sessions.drain().collect()
        };
        for (sid, starttime) in sessions {
            kill_session_guarded(sid, starttime);
        }
    }
}

#[cfg(all(test, not(windows)))]
mod tests {
    use super::*;
    use std::os::unix::process::CommandExt;
    use std::path::{Path, PathBuf};
    use std::process::{Child, Command, Stdio};
    use std::sync::atomic::{AtomicU64, Ordering};
    use std::time::{Duration, Instant};

    /// Upper bound for any wait in these tests; failures report instead of
    /// hanging the suite.
    const WAIT: Duration = Duration::from_secs(5);
    static NEXT_TAG: AtomicU64 = AtomicU64::new(0);

    /// A unique temp path removed on drop, even if an assertion fails.
    struct TempPath(PathBuf);

    impl TempPath {
        fn new(tag: &str) -> Self {
            let n = NEXT_TAG.fetch_add(1, Ordering::Relaxed);
            let path = std::env::temp_dir().join(format!(
                "flexterm-reaper-{}-{tag}-{n}",
                std::process::id()
            ));
            let _ = std::fs::remove_file(&path);
            Self(path)
        }

        fn path(&self) -> &Path {
            &self.0
        }
    }

    impl Drop for TempPath {
        fn drop(&mut self) {
            let _ = std::fs::remove_file(&self.0);
        }
    }

    /// Spawn `program` as the leader of a fresh session (`setsid` in the
    /// forked child, like portable-pty's `pre_exec`), with all stdio detached
    /// so no test waits on a pipe.
    fn spawn_in_new_session(program: &str, args: &[&str]) -> Child {
        let mut cmd = Command::new(program);
        cmd.args(args)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        // SAFETY: between fork and exec only the async-signal-safe `setsid`
        // (and errno read) runs; no allocation, no locks.
        unsafe {
            cmd.pre_exec(|| {
                if libc::setsid() == -1 {
                    Err(std::io::Error::last_os_error())
                } else {
                    Ok(())
                }
            });
        }
        cmd.spawn()
            .unwrap_or_else(|e| panic!("spawn {program} {args:?}: {e}"))
    }

    /// Tracks every helper a test spawns. On drop it kills the direct child
    /// and any tracked session members that are still in that session, then
    /// reaps and waits (bounded), so a failed assertion cannot leak a
    /// `sleep 60` into the suite.
    struct Helpers {
        child: Option<Child>,
        sid: u32,
        members: Vec<u32>,
    }

    impl Helpers {
        fn new(child: Child) -> Self {
            let sid = child.id();
            Self {
                child: Some(child),
                sid,
                members: Vec::new(),
            }
        }

        fn leader(&self) -> u32 {
            self.sid
        }

        fn track_member(&mut self, pid: u32) {
            if pid != self.sid && !self.members.contains(&pid) {
                self.members.push(pid);
            }
        }

        /// Reap the direct child once it has exited or been killed. Callers
        /// only use this after `wait_dead` or a kill, so it cannot block.
        fn reap(&mut self) {
            if let Some(mut child) = self.child.take() {
                let _ = child.wait();
            }
        }
    }

    impl Drop for Helpers {
        fn drop(&mut self) {
            if let Some(child) = self.child.as_mut() {
                let _ = child.kill();
            }
            for &pid in &self.members {
                // Only signal a pid still in this helper's session: if the
                // member already died and its pid was recycled elsewhere,
                // leave the unrelated process alone.
                if read_proc_stat(pid).is_some_and(|stat| stat.session == self.sid) {
                    let _ = unsafe { libc::kill(pid as libc::pid_t, libc::SIGKILL) };
                }
            }
            self.reap();
            for &pid in &self.members {
                let _ = wait_dead(pid, Duration::from_secs(2));
            }
        }
    }

    fn registered(job: &Job) -> Vec<u32> {
        let mut sids: Vec<u32> = job
            .inner
            .sessions
            .lock()
            .expect("registry lock")
            .keys()
            .copied()
            .collect();
        sids.sort_unstable();
        sids
    }

    fn read_pid_file(path: &Path) -> Option<u32> {
        std::fs::read_to_string(path)
            .ok()?
            .trim()
            .parse::<u32>()
            .ok()
    }

    fn wait_for_pid_file(path: &Path, timeout: Duration) -> Option<u32> {
        let deadline = Instant::now() + timeout;
        loop {
            if let Some(pid) = read_pid_file(path) {
                return Some(pid);
            }
            if Instant::now() >= deadline {
                return None;
            }
            std::thread::sleep(Duration::from_millis(10));
        }
    }

    /// State character from `/proc/<pid>/stat` (field 3), `None` if gone.
    fn proc_state(pid: u32) -> Option<char> {
        let raw = std::fs::read(format!("/proc/{pid}/stat")).ok()?;
        let text = String::from_utf8_lossy(&raw);
        let tail = &text[text.rfind(')')? + 1..];
        tail.split_whitespace().next()?.chars().next()
    }

    /// A zombie (not yet reaped) counts as dead everywhere in these tests.
    fn is_alive(pid: u32) -> bool {
        proc_state(pid).is_some_and(|state| state != 'Z' && state != 'X')
    }

    fn wait_dead(pid: u32, timeout: Duration) -> bool {
        let deadline = Instant::now() + timeout;
        loop {
            if !is_alive(pid) {
                return true;
            }
            if Instant::now() >= deadline {
                return false;
            }
            std::thread::sleep(Duration::from_millis(10));
        }
    }

    /// Build a synthetic `/proc/<pid>/stat` line: fields 3..=21 after comm,
    /// then starttime as field 22 (index 19 in the post-comm remainder).
    fn make_stat(pid: u32, comm: &str, session: u32, starttime: u64) -> String {
        let mut fields: Vec<String> = vec![
            "S".to_owned(),
            "1".to_owned(),
            "99".to_owned(),
            session.to_string(),
        ];
        // tty_nr .. itrealvalue: 15 fields (7..=21).
        fields.extend(std::iter::repeat_n("0".to_owned(), 15));
        fields.push(starttime.to_string());
        format!("{pid} ({comm}) {}", fields.join(" "))
    }

    #[test]
    fn proc_stat_parses_session_and_starttime_after_comm() {
        // A realistic line: session (field 6) and starttime (field 22) are at
        // post-comm indices 3 and 19.
        let stat = "1234 (bash) S 1 1234 1234 34816 4321 4194304 100 0 0 0 0 0 0 0 20 0 1 0 98765 1234 456 0 0 0";
        let parsed = parse_proc_stat(stat).expect("parse realistic stat line");
        assert_eq!(
            parsed,
            ProcStat {
                session: 1234,
                starttime: 98765
            }
        );

        // `comm` may contain spaces and `)`: the LAST `)` ends it.
        let stat = make_stat(77, "my (weird) shell", 77, 1_234_567_890);
        let parsed = parse_proc_stat(&stat).expect("parse awkward comm");
        assert_eq!(
            parsed,
            ProcStat {
                session: 77,
                starttime: 1_234_567_890
            }
        );
        let stat = make_stat(8, "a) b ) c", 9, 10);
        let parsed = parse_proc_stat(&stat).expect("parse nested parens");
        assert_eq!(
            parsed,
            ProcStat {
                session: 9,
                starttime: 10
            }
        );

        // Malformed / truncated lines are rejected, never panic.
        assert!(parse_proc_stat("").is_none());
        assert!(parse_proc_stat("1234 (bash S 1 1 1234").is_none());
        assert!(parse_proc_stat("1234 (bash) S 1 1 not-a-pid 0 0 0").is_none());
        assert!(parse_proc_stat("1234 (bash) S 1 1 1234 0 0 0").is_none());
        let bad_start = format!("1 (bash) S 1 99 1234 {} nope", vec!["0"; 15].join(" "));
        assert!(parse_proc_stat(&bad_start).is_none());
    }

    #[test]
    fn assign_rejects_unreadable_and_non_session_leader_pids() {
        let job = Job::create().expect("create");
        assert!(job.assign(0).is_err());
        assert!(job.assign(u32::MAX).is_err());
        assert!(registered(&job).is_empty());

        // A plain child has not called setsid(); its session is the test
        // runner's, so registering sid == pid would record the wrong session.
        let child = Command::new("sleep")
            .arg("60")
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .expect("spawn plain sleep");
        let helpers = Helpers::new(child);
        let err = job
            .assign(helpers.leader())
            .expect_err("non-session-leader pid must be rejected");
        assert!(err.contains("not a session leader"), "unexpected error: {err}");
        assert!(registered(&job).is_empty());
    }

    #[test]
    fn kill_session_with_unregistered_sid_is_noop() {
        let job = Job::create().expect("create");
        let child = spawn_in_new_session("sleep", &["60"]);
        let helpers = Helpers::new(child);
        let pid = helpers.leader();

        job.kill_session(pid);
        std::thread::sleep(Duration::from_millis(100));
        assert!(is_alive(pid), "unregistered sid must not be signalled");
        assert!(registered(&job).is_empty());
        // `helpers` is still alive here; its Drop SIGKILLs and reaps it.
    }

    #[test]
    fn assign_and_kill_session_kills_shell_and_background_job() {
        let job = Job::create().expect("create");
        let pid_file = TempPath::new("pid");
        let script = format!(
            "sleep 60 & echo $! > '{}'; wait",
            pid_file.path().display()
        );
        let child = spawn_in_new_session("bash", &["-c", &script]);
        let mut helpers = Helpers::new(child);
        let leader = helpers.leader();

        job.assign(leader).expect("assign live session leader");
        assert_eq!(registered(&job), vec![leader]);

        let member = wait_for_pid_file(pid_file.path(), WAIT).expect("background sleep pid file");
        helpers.track_member(member);
        assert_ne!(member, leader);
        assert!(is_alive(leader), "shell should be alive");
        assert!(is_alive(member), "background job should be alive");
        assert_eq!(read_proc_stat(leader).expect("leader stat").session, leader);
        assert_eq!(read_proc_stat(member).expect("member stat").session, leader);

        job.kill_session(leader);
        assert!(
            wait_dead(leader, WAIT),
            "session leader should be SIGKILLed"
        );
        assert!(
            wait_dead(member, WAIT),
            "background job in the session should be SIGKILLed"
        );

        // Entries survive kill_session: only kill_all at app exit removes
        // them, so surviving background jobs remain sweepable.
        assert_eq!(registered(&job), vec![leader]);

        // Repeating kill_session (tab close then app exit) is safe and keeps
        // the entry; with the leader already gone there is nothing to signal.
        job.kill_session(leader);
        assert_eq!(registered(&job), vec![leader]);

        // App-exit sweep clears the registry and is idempotent.
        job.kill_all();
        assert!(registered(&job).is_empty());
        job.kill_all();
        assert!(registered(&job).is_empty());
        helpers.reap();
    }

    #[test]
    fn kill_all_sweeps_background_job_after_natural_shell_exit() {
        let job = Job::create().expect("create");
        let pid_file = TempPath::new("pid");
        let release_file = TempPath::new("release");
        let script = format!(
            "sleep 60 & echo $! > '{}'; while [ ! -e '{}' ]; do sleep 0.02; done",
            pid_file.path().display(),
            release_file.path().display()
        );
        let child = spawn_in_new_session("bash", &["-c", &script]);
        let mut helpers = Helpers::new(child);
        let leader = helpers.leader();
        job.assign(leader).expect("assign live session leader");

        let member = wait_for_pid_file(pid_file.path(), WAIT).expect("background sleep pid file");
        helpers.track_member(member);
        assert!(is_alive(leader));
        assert!(is_alive(member));

        // Let the shell exit on its own (its loop sees the release file), then
        // reap it so /proc/<leader> really disappears.
        std::fs::write(release_file.path(), b"go").expect("write release file");
        assert!(wait_dead(leader, WAIT), "shell should exit naturally");
        helpers.reap();
        assert!(
            read_proc_stat(leader).is_none(),
            "/proc/<leader> should be gone after reap"
        );
        assert!(is_alive(member), "background job outlives the shell");
        assert_eq!(read_proc_stat(member).expect("member stat").session, leader);

        // Natural shell exit does not remove the registry entry.
        assert_eq!(registered(&job), vec![leader]);

        // The exit sweep must still find the surviving job although the
        // session leader is gone, then clear the registry.
        job.kill_all();
        assert!(
            wait_dead(member, WAIT),
            "kill_all should sweep the orphaned background job"
        );
        assert!(registered(&job).is_empty());

        job.kill_all();
        assert!(registered(&job).is_empty());
    }

    #[test]
    fn kill_session_leaves_other_registered_sessions_alone() {
        let job = Job::create().expect("create");
        let pid_a = TempPath::new("pid-a");
        let pid_b = TempPath::new("pid-b");
        let script_a = format!("sleep 60 & echo $! > '{}'; wait", pid_a.path().display());
        let script_b = format!("sleep 60 & echo $! > '{}'; wait", pid_b.path().display());
        let child_a = spawn_in_new_session("bash", &["-c", &script_a]);
        let mut a = Helpers::new(child_a);
        let child_b = spawn_in_new_session("bash", &["-c", &script_b]);
        let mut b = Helpers::new(child_b);
        let leader_a = a.leader();
        let leader_b = b.leader();
        assert_ne!(leader_a, leader_b);

        job.assign(leader_a).expect("assign session a");
        job.assign(leader_b).expect("assign session b");
        let member_a = wait_for_pid_file(pid_a.path(), WAIT).expect("a member pid");
        let member_b = wait_for_pid_file(pid_b.path(), WAIT).expect("b member pid");
        a.track_member(member_a);
        b.track_member(member_b);

        job.kill_session(leader_a);
        assert!(wait_dead(leader_a, WAIT), "session a leader should die");
        assert!(wait_dead(member_a, WAIT), "session a member should die");
        assert!(is_alive(leader_b), "session b leader must survive");
        assert!(is_alive(member_b), "session b member must survive");

        let mut both = vec![leader_a, leader_b];
        both.sort_unstable();
        assert_eq!(registered(&job), both);

        job.kill_all();
        assert!(wait_dead(leader_b, WAIT), "kill_all should kill session b");
        assert!(wait_dead(member_b, WAIT));
        assert!(registered(&job).is_empty());

        a.reap();
        b.reap();
    }

    #[test]
    fn kill_session_skips_when_session_leader_pid_was_recycled() {
        let job = Job::create().expect("create");
        let pid_file = TempPath::new("pid");
        let script = format!(
            "sleep 60 & echo $! > '{}'; wait",
            pid_file.path().display()
        );
        let child = spawn_in_new_session("bash", &["-c", &script]);
        let mut helpers = Helpers::new(child);
        let leader = helpers.leader();
        job.assign(leader).expect("assign live session leader");

        let member = wait_for_pid_file(pid_file.path(), WAIT).expect("background sleep pid file");
        helpers.track_member(member);
        assert!(is_alive(leader));
        assert!(is_alive(member));

        // Simulate pid reuse: the registry still refers to the shell that
        // owned this sid, but the process now at /proc/<sid> is a different
        // one (its starttime differs). The guard must skip the entire
        // session, members included, instead of signalling an unrelated
        // process.
        {
            let mut sessions = job.inner.sessions.lock().expect("registry lock");
            let recorded = *sessions.get(&leader).expect("registered entry");
            sessions.insert(leader, recorded.wrapping_add(1));
        }
        job.kill_session(leader);
        std::thread::sleep(Duration::from_millis(100));
        assert!(is_alive(leader), "recycled leader pid must not be killed");
        assert!(
            is_alive(member),
            "guard must skip the whole session, not just the leader"
        );
        assert_eq!(registered(&job), vec![leader]);

        // kill_all applies the same guard: the recorded starttime still
        // mismatches /proc/<leader>, so nothing is signalled; the registry is
        // cleared regardless.
        job.kill_all();
        std::thread::sleep(Duration::from_millis(100));
        assert!(is_alive(leader), "kill_all must honour the recycled-pid guard");
        assert!(is_alive(member));
        assert!(registered(&job).is_empty());

        // Helpers' Drop kills the two processes the guard correctly refused.
    }
}
