//! One terminal = four threads and a mailbox (plan §2.3).
//!
//! ```text
//!   command ──PtyCmd──▶ owner ──▶ master/writer        (ConPTY I/O)
//!                          │
//!                          └── drop master ──▶ reader ─▶ coalescer ─▶ JS Channel
//!   waiter ──wait()──▶ ChildExited ──▶ owner
//! ```
//!
//! Why not `tokio`: the Windows reader is a blocking Win32 pipe read, the Unix
//! reader blocks in `poll()` over the master fd plus a wakeup socket, and the
//! waiter blocks in `wait()`; plain threads need no runtime plumbed through
//! the app.
//!
//! Two behaviours of `portable-pty` on Windows shape this (plan §2.6):
//!
//! * The reader gets **no EOF when the shell exits** — EOF only arrives after
//!   the master is dropped. Hence the mandatory waiter thread.
//! * The last output can arrive *after* `wait()` returns. Hence the exit event
//!   is emitted by the coalescer after the reader disconnects, never by the
//!   waiter, so "last output, then exit" ordering holds.
//!
//! Unix (issue #26): the reader polls the master alongside a wakeup socket the
//! owner signals when it stops (`ChildExited` after `wait()` / `Close`).
//! Master EOF/EIO only stops reading the master: the reader keeps waiting for
//! that wake, so the exit event is always emitted after the waiter stored
//! `exit_code` (an ordinary exit carries its real code). A shell that closes
//! its tty fds but keeps running is therefore reported only when it exits.

use std::collections::VecDeque;
use std::io::{ErrorKind, Read, Write};
#[cfg(not(windows))]
use std::os::unix::io::{AsRawFd, FromRawFd};
#[cfg(not(windows))]
use std::os::unix::net::UnixStream;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Sender, sync_channel};
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};

use base64::prelude::{Engine as _, BASE64_STANDARD};
use portable_pty::{ChildKiller, CommandBuilder, PtySize, native_pty_system};
use tauri::ipc::Channel;

use super::Manager;
use crate::job::Job;
use crate::shells;
use crate::shells::ShellDef;

const READ_BUF: usize = 8 * 1024;
/// Upper bound on one outgoing message: whatever the reader has queued is
/// merged into a single batch up to this size, then sent immediately.
/// (Plan R1's batching, minus the idle wait that made the terminal laggy —
/// see HANDOFF.md, "Performance: the PTY data path".)
const MAX_BATCH: usize = 64 * 1024;

/// Cap on the replay buffer, in bytes (R12): output produced while no
/// renderer is listening — the page is reloading, a Vite HMR remount is
/// in flight — is kept here and replayed to the reattached page instead of
/// being lost. 256 KiB is a few seconds of very heavy output; the renderer's
/// persisted scrollback covers anything older than this.
const REPLAY_MAX_BYTES: usize = 256 * 1024;

/// Bounds on the Unix reader's post-wake drain (issue #26): a surviving
/// background job can keep writing to the tty, keeping the master readable
/// forever. Without a bound the reader would never drop `chunk_tx`, so the
/// exit event would never fire. 75 ms / 256 KiB is far more than a shell's
/// final output (normally already buffered when the wake arrives) but caps
/// both latency and memory when a survivor floods the tty.
#[cfg(not(windows))]
const DRAIN_BUDGET: std::time::Duration = std::time::Duration::from_millis(75);
#[cfg(not(windows))]
const DRAIN_MAX_BYTES: usize = 256 * 1024;

/// Bounded log of recent output batches, oldest first. Timestamps are unix
/// milliseconds — the same clock as the renderer's `Date.now()`, which is how
/// the reattach handshake decides what the new page is missing.
struct ReplayBuf {
    /// `(captured_at_unix_ms, payload)`
    chunks: VecDeque<(u64, Vec<u8>)>,
    bytes: usize,
}

impl ReplayBuf {
    fn new() -> Self {
        Self { chunks: VecDeque::new(), bytes: 0 }
    }

    fn push(&mut self, at_ms: u64, payload: &[u8]) {
        self.bytes += payload.len();
        self.chunks.push_back((at_ms, payload.to_vec()));
        while self.bytes > REPLAY_MAX_BYTES {
            if let Some((_, old)) = self.chunks.pop_front() {
                self.bytes -= old.len();
            }
        }
    }

    /// Chunks captured strictly after `since_ms`, oldest first. Chunks at or
    /// before `since_ms` are already in the renderer's restored scrollback.
    fn newer_than<'a>(&'a self, since_ms: u64) -> impl Iterator<Item = &'a (u64, Vec<u8>)> + 'a {
        self.chunks.iter().skip_while(move |&(ts, _)| *ts <= since_ms)
    }
}

/// Upper bound on a single OSC 7 payload; anything longer aborts the scan
/// (guards against a stray `\x1b]7;` swallowing the stream).
const OSC7_MAX_PAYLOAD: usize = 4096;

/// F1/F16: incremental scanner for OSC 7 (`ESC ] 7 ; file://host/path BEL/ST`),
/// the shell's way of reporting its working directory. No built-in shell emits
/// it natively under ConPTY; `shells::with_cwd_hook` adds a hook to each (a
/// `prompt` wrapper for pwsh/wps, a prompt template for cmd, a bash
/// `PROMPT_COMMAND` hook for WSL), and any shell with integration of its own
/// works without changes here.
///
/// Stateful by design: ConPTY hands the reader arbitrary chunks, so a
/// sequence can split across them — including between `\x1b` and `]`.
pub struct Osc7Scanner {
    state: OscState,
    payload: Vec<u8>,
}

enum OscState {
    /// Looking for `\x1b`.
    Idle,
    /// Saw `\x1b`, expecting `]`.
    Esc,
    /// Saw `\x1b]`, expecting `7`.
    Bracket,
    /// Saw `\x1b]7`, expecting `;`.
    Start,
    /// Collecting the payload until BEL or `ESC \`.
    Payload,
    /// Payload saw `ESC`; next byte must be `\` (end) or the sequence aborts.
    PayloadEsc,
}

impl Osc7Scanner {
    pub fn new() -> Self {
        Self { state: OscState::Idle, payload: Vec::new() }
    }

    /// Feed one reader chunk; returns every cwd path parsed out of complete
    /// OSC 7 sequences in it (usually none, occasionally one).
    pub fn scan(&mut self, chunk: &[u8]) -> Vec<String> {
        // Fast path: while idle, a chunk with no `ESC` cannot start a
        // sequence, so skip the byte loop entirely (`contains` uses memchr).
        // Only valid when idle — mid-sequence states (`Esc`, `Payload`, …)
        // must still scan `ESC`-free chunks to advance / collect the payload.
        if matches!(self.state, OscState::Idle) && !chunk.contains(&0x1b) {
            return Vec::new();
        }
        // Lazy: most scanned chunks yield nothing, so don't allocate.
        let mut found: Option<Vec<String>> = None;
        for &b in chunk {
            match self.state {
                OscState::Idle => {
                    if b == 0x1b {
                        self.state = OscState::Esc;
                    }
                }
                OscState::Esc => {
                    self.state = if b == b']' { OscState::Bracket } else { OscState::Idle };
                }
                OscState::Bracket => {
                    self.state = if b == b'7' { OscState::Start } else { OscState::Idle };
                }
                OscState::Start => {
                    if b == b';' {
                        self.payload.clear();
                        self.state = OscState::Payload;
                    } else {
                        self.state = OscState::Idle;
                    }
                }
                OscState::Payload => {
                    if b == 0x07 {
                        if let Some(p) = parse_osc7_payload(&self.payload) {
                            found.get_or_insert_with(Vec::new).push(p);
                        }
                        self.state = OscState::Idle;
                    } else if b == 0x1b {
                        self.state = OscState::PayloadEsc;
                    } else if self.payload.len() < OSC7_MAX_PAYLOAD {
                        self.payload.push(b);
                    } else {
                        self.state = OscState::Idle;
                    }
                }
                OscState::PayloadEsc => {
                    if b == b'\\' {
                        if let Some(p) = parse_osc7_payload(&self.payload) {
                            found.get_or_insert_with(Vec::new).push(p);
                        }
                        self.state = OscState::Idle;
                    } else if b == 0x1b {
                        // `\x1b\x1b`: the second one may open a new sequence.
                        self.state = OscState::Esc;
                    } else {
                        // Any other escape (e.g. a title OSC) aborts this one.
                        self.state = OscState::Idle;
                    }
                }
            }
        }
        found.unwrap_or_default()
    }
}

impl Default for Osc7Scanner {
    fn default() -> Self {
        Self::new()
    }
}

/// `file://host/path` payload → a usable cwd, or `None` when it is not one we
/// can use. Only the empty-host form (`file:///...`) is accepted: a non-empty
/// host means a remote path with no local mapping. Two shapes are recognised:
///
/// - **Windows drive path** (`C:/...` or `C:\...` — cmd.exe's `$P` emits
///   backslashes): returned with backslashes normalised to `/`.
/// - **Unix path** (`file:///home/...`, the WSL hook): the leading `/` was
///   consumed as the authority separator, so it is restored (`/home/...`).
///
/// The path is percent-decoded (lenient: an invalid `%xx` stays literal). UNC
/// paths (`\\server\share`) and anything else are skipped.
fn parse_osc7_payload(payload: &[u8]) -> Option<String> {
    let s = std::str::from_utf8(payload).ok()?;
    let rest = s.strip_prefix("file://")?;
    let slash = rest.find('/')?;
    if !rest[..slash].is_empty() {
        return None; // remote host — cannot map to a local path
    }
    let path = percent_decode(&rest[slash + 1..])?;
    let bytes = path.as_bytes();
    // Windows drive path: `C:/...` or `C:\...` (cmd.exe's `$P`).
    if bytes.len() >= 3 && bytes[1] == b':' && (bytes[2] == b'/' || bytes[2] == b'\\') {
        return Some(path.replace('\\', "/"));
    }
    // Unix path (WSL): `file:///home/...` — restore the leading `/` that was
    // consumed as the authority separator. UNC (`\\...`) is not a Unix path.
    if slash == 0 && !bytes.is_empty() && bytes[0] != b'/' && bytes[0] != b'\\' {
        return Some(format!("/{path}"));
    }
    None
}

fn percent_decode(s: &str) -> Option<String> {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            match (
                (bytes[i + 1] as char).to_digit(16),
                (bytes[i + 2] as char).to_digit(16),
            ) {
                (Some(hi), Some(lo)) => {
                    out.push((hi * 16 + lo) as u8);
                    i += 3;
                    continue;
                }
                _ => {} // literal '%'
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8(out).ok()
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// The two Channels a terminal pushes into. Held behind a `Mutex` so a
/// remounted component can swap them without restarting the PTY (plan §3.3.2).
#[derive(Clone)]
pub struct Sinks {
    /// Base64-encoded terminal output, **not** raw bytes. Tauri delivers a
    /// raw payload (`Channel<Response>` with `Vec<u8>`) either as a JSON
    /// array of byte literals (< 1 KiB) or through a fetch round-trip whose
    /// response is serialized the same way (larger) — a ~320 KB numeric
    /// literal per 64 KiB batch that V8 parses one number at a time, which
    /// made output visibly laggy. A base64 string is a single string
    /// literal, decoded natively on the JS side (`electronAPICompat.js`).
    pub data: Channel<String>,
    pub exit: Channel<ExitEvent>,
}

/// Payload of the terminal-exit event. The renderer only cares that it fired;
/// the code is here for debugging.
#[derive(Clone, Copy, Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExitEvent {
    pub exit_code: Option<i32>,
}

/// Messages the owner thread accepts.
pub enum PtyCmd {
    Write(Vec<u8>),
    Resize { cols: u16, rows: u16 },
    /// The shell exited on its own: drop the master so the reader can drain.
    ChildExited,
    /// Explicit close: same teardown, but no exit event is emitted because the
    /// renderer has already unmounted the component.
    Close,
}

pub struct Terminal {
    /// Identity of the shell, kept for diagnostics: the M1 orphan-process
    /// check (plan §7 criterion 5) compares these against what is left running.
    #[allow(dead_code)]
    pub id: String,
    #[allow(dead_code)]
    pub generation: u64,
    #[allow(dead_code)]
    pub pid: u32,
    /// `child.clone_killer()`, taken before the child moved to the waiter.
    killer: Mutex<Box<dyn ChildKiller + Send + Sync>>,
    /// Unix SessionReaper handle (issue #26), kept only when the shell's
    /// session was successfully registered at spawn. `close()` kills the
    /// whole session through it; `None` falls back to `killer` (the
    /// portable-pty SIGHUP, which only reaches the shell itself).
    #[cfg(not(windows))]
    job: Option<Job>,
    tx: Sender<PtyCmd>,
    sinks: Arc<Mutex<Option<Sinks>>>,
    /// Set by `close()`; tells the coalescer to stay quiet about the exit.
    closing: Arc<AtomicBool>,
    /// Recent output kept for reattach replay (R12) — see `ReplayBuf`.
    replay: Arc<Mutex<ReplayBuf>>,
    /// F1: working directory reported by the shell via OSC 7 (see
    /// [`Osc7Scanner`]), updated by the reader thread. `None` until the
    /// shell reports one — split/new-tab then inherits nothing and spawns
    /// in home, the pre-F1 behaviour. On Unix (issue #27) no hooks are
    /// injected, so this is only a fallback if a shell emits OSC 7 itself.
    cwd: Arc<Mutex<Option<String>>>,
    /// Primary cwd source (see [`super::peb_cwd`]): on Windows the PEB for
    /// `cmd` and `bash.exe` custom shells (Clink / an unhooked bash never
    /// feed the OSC 7 tracker); on Unix every shell, via `/proc/<pid>/cwd`.
    /// Computed once at spawn from the shell id / executable.
    peb_eligible: bool,
}

impl Terminal {
    /// Point an existing terminal at new Channels (recreate-on-existing-id)
    /// and replay, in order, everything produced after `since_ms` — the
    /// timestamp of the renderer's last scrollback capture. The handshake
    /// makes restored history and replay complementary by construction:
    /// chunks at or before `since_ms` are already in the restored scrollback,
    /// chunks after it were produced while no page was listening (page
    /// reload — the R12 gap, HANDOFF "Known rough edges").
    ///
    /// Runs under the sinks lock: the coalescer's next flush (newer output)
    /// needs the same lock, so replayed — older — chunks can never arrive
    /// after live ones.
    pub fn reattach(&self, sinks: Sinks, since_ms: Option<u64>) {
        let mut guard = self.sinks.lock().unwrap();
        if let Some(since) = since_ms {
            // Clone out from under the replay lock before sending: sends are
            // webview round-trips and must not hold the replay lock.
            let replayed: Vec<Vec<u8>> = self
                .replay
                .lock()
                .unwrap()
                .newer_than(since)
                .map(|(_, payload)| payload.clone())
                .collect();
            for payload in replayed {
                let encoded = BASE64_STANDARD.encode(&payload);
                if sinks.data.send(encoded).is_err() {
                    break; // Page is gone again; nothing more to do.
                }
            }
        }
        *guard = Some(sinks);
    }

    pub fn write(&self, bytes: Vec<u8>) {
        let _ = self.tx.send(PtyCmd::Write(bytes));
    }

    pub fn resize(&self, cols: u16, rows: u16) {
        let _ = self.tx.send(PtyCmd::Resize { cols, rows });
    }

    /// Close the ConPTY and kill the shell as a backup. The result of `kill()`
    /// is deliberately ignored — it must never become the command's `error`
    /// (plan §2.3, §2.6 P2).
    ///
    /// Unix (issue #26): kill the shell's whole session (shell, background and
    /// stopped jobs) through the SessionReaper instead of portable-pty's
    /// SIGHUP-to-the-shell killer. Falls back to that killer only when the
    /// session was not registered at spawn.
    pub fn close(&self) {
        self.closing.store(true, Ordering::SeqCst);
        let _ = self.tx.send(PtyCmd::Close);
        #[cfg(not(windows))]
        {
            if let Some(job) = &self.job {
                job.kill_session(self.pid);
                return;
            }
        }
        let _ = self.killer.lock().unwrap().kill();
    }

    /// F1: the shell's current working directory. Read by
    /// `get_terminal_cwd` so a split can inherit it.
    ///
    /// Windows: PEB-eligible shells (`cmd`, `bash.exe` custom shells) are
    /// queried live from the child process's PEB — `cd` is visible on the
    /// next call and Clink / rc-file interference cannot hide it. If the
    /// PEB read fails, fall back to the OSC 7 tracker; all other shells use
    /// the tracker alone (PowerShell's PEB never tracks `Set-Location`).
    ///
    /// Unix (issue #27): every shell is eligible and the cwd comes from
    /// `/proc/<pid>/cwd`; the OSC 7 tracker remains the fallback when the
    /// process is gone or the proc entry is unreadable.
    pub fn cwd(&self) -> Option<String> {
        if self.peb_eligible {
            if let Some(cwd) = super::peb_cwd::query_process_cwd(self.pid) {
                return Some(cwd);
            }
        }
        self.cwd.lock().unwrap().clone()
    }
}

/// Read one chunk from the Unix master fd. `EIO` means the last slave closed —
/// the same EOF convention as the vendored `PtyFd`.
#[cfg(not(windows))]
fn read_pty_chunk(reader: &mut std::fs::File, buf: &mut [u8]) -> std::io::Result<usize> {
    loop {
        match reader.read(buf) {
            Ok(n) => return Ok(n),
            Err(e) if e.kind() == ErrorKind::Interrupted => continue,
            Err(e) if e.raw_os_error() == Some(libc::EIO) => return Ok(0),
            Err(e) => return Err(e),
        }
    }
}

/// OSC 7 scan + forward one reader chunk; `false` means the coalescer is gone.
#[cfg(not(windows))]
fn forward_pty_chunk(
    chunk: &[u8],
    scanner: &mut Osc7Scanner,
    cwd: &Mutex<Option<String>>,
    chunk_tx: &std::sync::mpsc::SyncSender<Vec<u8>>,
) -> bool {
    for path in scanner.scan(chunk) {
        *cwd.lock().unwrap() = Some(path);
    }
    chunk_tx.send(chunk.to_vec()).is_ok()
}

#[allow(clippy::too_many_arguments)]
pub fn spawn(
    id: String,
    generation: u64,
    shell: &ShellDef,
    // F1/F16: explicit spawn directory (inherited from the terminal being
    // split off). `None` keeps the shell default — home. For a Windows shell
    // the caller validates it is a real directory; for WSL it may be a Linux
    // path, which `with_cwd_hook` bakes into the spawn hook as a `cd` (it is
    // not a valid CreateProcess cwd, so it is skipped below).
    cwd: Option<&str>,
    // Shared sink holder — the same `Arc` the manager's `Starting` slot holds,
    // so a recreate landing mid-spawn swaps the Channels and the coalescer
    // below picks them up on its next flush (plan §3.3.1).
    sinks: super::manager::SinksHolder,
    initial: PtySize,
    manager: Manager,
    // App-wide job (D22): the shell and everything it spawns are killed when
    // the app process ends. `None` = job creation failed at startup; the
    // spawn still succeeds (behaviour degrades to the pre-job case).
    job: Option<&Job>,
    // Where `app.log` lives — job-assignment failures are logged there.
    log_dir: &std::path::Path,
) -> Result<Arc<Terminal>, String> {
    let pty_system = native_pty_system();
    let pair = pty_system
        .openpty(initial)
        .map_err(|e| format!("openpty failed: {e}"))?;

    // `CommandBuilder` starts from the process environment, so this only adds
    // or overrides. `TERM` is set by hand because, unlike node-pty, there is no
    // `name` option to derive it from (plan §2.3, R6). This is the interactive
    // non-login shell (no `-l`; matching Electron Linux `args: []`), so
    // `TERM`/`COLORTERM` advertise a 256-colour truecolor terminal before any
    // `shell.env` overrides.
    // PEB/proc eligibility (Windows cmd / bash.exe, every Unix shell): decided
    // on the un-hooked shell — `with_cwd_hook` never rewrites id or executable.
    let peb_eligible = super::peb_cwd::peb_cwd_eligible(&shell.id, &shell.executable);
    // F1/F16: on Windows each built-in shell gets an OSC 7 cwd hook so splits
    // can inherit the directory; `inherited_cwd` (a split's source dir) is
    // baked into the WSL hook as a `cd`. Custom shells are used verbatim (no
    // hook, F11). Unix (#27): no hook is added — cwd is read from /proc.
    let shell = shells::with_cwd_hook(shell, cwd);
    let mut cmd = CommandBuilder::new(&shell.executable);
    cmd.args(&shell.args);
    // F16 (Windows): a Linux cwd (WSL inheritance) is not a valid CreateProcess
    // cwd — `with_cwd_hook` already baked it into the hook as a `cd`, so skip
    // `cmd.cwd` and let the shell default apply. Unix (#27): an inherited cwd
    // is an ordinary absolute path and is passed straight to `cmd.cwd`.
    let cwd = match cwd {
        #[cfg(windows)]
        Some(c) if c.starts_with('/') => None,
        Some(c) => Some(c.to_owned()),
        None => {
            let resolved = shells::resolve_env_variables(&shell.cwd);
            if resolved.is_empty() { None } else { Some(resolved) }
        }
    };
    if let Some(cwd) = cwd {
        cmd.cwd(cwd);
    }
    cmd.env("TERM", "xterm-256color");
    cmd.env("COLORTERM", "truecolor");
    // Issue #27: advertise the selected shell to the shell (and its children)
    // as `SHELL`, resolved to an absolute path (bare executables through
    // PATH). Set before `shell.env`, so a profile can still override it.
    #[cfg(not(windows))]
    {
        let selected = shells::resolve_executable(&shell.executable);
        if !selected.is_empty() {
            cmd.env("SHELL", selected);
        }
    }
    for (key, value) in &shell.env {
        cmd.env(key, value);
    }

    let mut child = pair
        .slave
        .spawn_command(cmd)
        .map_err(|e| format!("spawn failed: {e}"))?;
    // The slave shares the master's `Arc<Mutex<Inner>>`, and that `Inner` is
    // what owns the pseudo console. Dropping the master therefore only runs
    // `ClosePseudoConsole` — and so only gives the reader its EOF — once the
    // slave is gone too. See the reader test at the bottom of this file.
    drop(pair.slave);

    // Both handles must be taken before the master moves to the owner thread.
    #[cfg(windows)]
    let reader = pair
        .master
        .try_clone_reader()
        .map_err(|e| format!("try_clone_reader failed: {e}"))?;
    // Unix (issue #26): a plain blocking read on the master never returns while
    // a background job still holds the slave, so `wait()`/the exit event would
    // never fire. The reader gets its own close-on-exec dup of the master fd
    // and polls it together with a wakeup socket the owner signals whenever it
    // stops (ChildExited after `wait()` returns, or Close).
    #[cfg(not(windows))]
    let (reader, wake_tx, wake_rx) = {
        let raw = pair
            .master
            .as_raw_fd()
            .ok_or_else(|| "master has no raw fd".to_owned())?;
        let fd = unsafe { libc::fcntl(raw, libc::F_DUPFD_CLOEXEC, 0) };
        if fd < 0 {
            return Err(format!(
                "fcntl(F_DUPFD_CLOEXEC) on master failed: {}",
                std::io::Error::last_os_error()
            ));
        }
        // SAFETY: `fd` is a fresh descriptor owned by this File.
        let reader = unsafe { std::fs::File::from_raw_fd(fd) };
        let (wake_tx, wake_rx) =
            UnixStream::pair().map_err(|e| format!("wakeup socket failed: {e}"))?;
        (reader, wake_tx, wake_rx)
    };
    let writer = pair
        .master
        .take_writer()
        .map_err(|e| format!("take_writer failed: {e}"))?;

    let killer = child.clone_killer();
    let pid = child.process_id().unwrap_or(0);

    // Job Object (D22): job membership is inherited, so a shell's detached
    // grandchildren (`Start-Process` with its own console — the one case that
    // survived an app kill) are killed with it. Done immediately after spawn:
    // the shell's startup output takes far longer than this assignment, so
    // nothing can escape the job in practice. Failure is non-fatal — log and
    // carry on. Windows-only: the assignment needs the child's raw process
    // handle.
    #[cfg(windows)]
    if let Some(job) = job {
        match child.as_raw_handle() {
            Some(raw) => {
                if let Err(e) = job.assign(windows::Win32::Foundation::HANDLE(raw as _)) {
                    crate::log::line(
                        log_dir,
                        &format!("job: assignment failed for {id} (pid {pid}): {e}"),
                    );
                }
            }
            None => crate::log::line(
                log_dir,
                &format!("job: no raw handle for {id}; grandchildren may outlive the app"),
            ),
        }
    }
    // Unix (issue #26): register the shell's session with the SessionReaper.
    // Keep a clone on the terminal only when registration succeeded; if it
    // failed or there is no job, `close()` falls back to portable-pty's killer.
    #[cfg(not(windows))]
    let job_for_terminal = match job {
        Some(job) => match job.assign(pid) {
            Ok(()) => Some(job.clone()),
            Err(e) => {
                crate::log::line(
                    log_dir,
                    &format!("job: assignment failed for {id} (pid {pid}): {e}"),
                );
                None
            }
        },
        None => None,
    };

    let (tx, rx) = mpsc::channel::<PtyCmd>();
    let (chunk_tx, chunk_rx) = sync_channel::<Vec<u8>>(64);
    let exit_code: Arc<Mutex<Option<i32>>> = Arc::new(Mutex::new(None));
    let closing = Arc::new(AtomicBool::new(false));
    // `sinks` is the caller's shared holder, used as-is: a mid-spawn swap by a
    // recreate is visible to the coalescer without any further plumbing.

    // ── owner: the only thread that touches the master and the writer ──────
    {
        let mut writer = Some(writer);
        let master = pair.master;
        std::thread::Builder::new()
            .name(format!("pty-owner-{id}"))
            .spawn(move || {
                while let Ok(cmd) = rx.recv() {
                    match cmd {
                        PtyCmd::Write(bytes) => {
                            if let Some(w) = writer.as_mut() {
                                let _ = w.write_all(&bytes);
                                let _ = w.flush();
                            }
                        }
                        PtyCmd::Resize { cols, rows } => {
                            let _ = master.resize(PtySize {
                                rows,
                                cols,
                                pixel_width: 0,
                                pixel_height: 0,
                            });
                        }
                        PtyCmd::ChildExited | PtyCmd::Close => break,
                    }
                }
                // Unix (issue #26): wake the reader before dropping the
                // master/writer. The reader drains whatever the master has
                // buffered and stops even when a background job still holds
                // the slave open.
                #[cfg(not(windows))]
                {
                    let mut wake = &wake_tx;
                    // `write_all` retries EINTR; the single byte always fits in
                    // the socket buffer, so a lost wakeup cannot strand the
                    // reader.
                    let _ = wake.write_all(&[1]);
                }
                // Dropping the master closes the ConPTY, which also ends a
                // still-running shell and gives the reader its EOF.
                drop(writer);
                drop(master);
            })
            .map_err(|e| format!("owner thread: {e}"))?;
    }

    // F1: cwd reported by the shell (OSC 7), scanned off the raw output in
    // the reader thread. The bytes themselves are passed through untouched —
    // xterm.js consumes the OSC sequence, nothing is stripped here.
    let cwd_tracker: Arc<Mutex<Option<String>>> = Arc::new(Mutex::new(None));

    // ── reader: master reads, forwarded to the coalescer ──────────────────
    {
        let mut scanner = Osc7Scanner::new();
        let cwd_for_reader = Arc::clone(&cwd_tracker);
        #[cfg(windows)]
        {
            std::thread::Builder::new()
                .name(format!("pty-reader-{id}"))
                .spawn(move || {
                    let mut reader = reader;
                    let mut buf = vec![0u8; READ_BUF];
                    loop {
                        match reader.read(&mut buf) {
                            Ok(0) => break, // EOF: the master was dropped
                            Ok(n) => {
                                for path in scanner.scan(&buf[..n]) {
                                    *cwd_for_reader.lock().unwrap() = Some(path);
                                }
                                if chunk_tx.send(buf[..n].to_vec()).is_err() {
                                    break; // coalescer is gone
                                }
                            }
                            Err(e) if e.kind() == ErrorKind::Interrupted => continue,
                            Err(_) => break,
                        }
                    }
                    // chunk_tx drops here, which is the coalescer's stop signal.
                })
                .map_err(|e| format!("reader thread: {e}"))?;
        }
        // Unix (issue #26): poll the dup'd master fd together with the wakeup
        // socket. The blocking read alone would never return while a
        // background job holds the slave, so the shell's exit would never be
        // reported. Master EOF only stops reading the master: the wake is the
        // exit trigger, so the waiter has always stored `exit_code` before the
        // reader disconnects. On wake, drain buffered output (bounded) and stop.
        #[cfg(not(windows))]
        {
            std::thread::Builder::new()
                .name(format!("pty-reader-{id}"))
                .spawn(move || {
                    let mut reader = reader;
                    let wake_rx = wake_rx;
                    let master_fd = reader.as_raw_fd();
                    let wake_fd = wake_rx.as_raw_fd();
                    let mut fds = [
                        libc::pollfd { fd: master_fd, events: libc::POLLIN, revents: 0 },
                        libc::pollfd { fd: wake_fd, events: libc::POLLIN, revents: 0 },
                    ];
                    let mut buf = vec![0u8; READ_BUF];
                    let mut master_open = true;
                    'read: loop {
                        fds[0].revents = 0;
                        fds[1].revents = 0;
                        let (ready, master_ready) = if master_open {
                            let ready = unsafe { libc::poll(fds.as_mut_ptr(), 2, -1) };
                            (ready, fds[0].revents != 0)
                        } else {
                            // Master EOF/EIO: stop reading it; only the wake
                            // can end the reader now.
                            let ready = unsafe { libc::poll(&mut fds[1], 1, -1) };
                            (ready, false)
                        };
                        if ready < 0 {
                            if std::io::Error::last_os_error().kind()
                                == ErrorKind::Interrupted
                            {
                                continue 'read;
                            }
                            break;
                        }
                        if ready == 0 {
                            continue;
                        }
                        let wake_ready = fds[1].revents != 0;
                        // Master first: if output and wake are ready together,
                        // the output must go out before the reader stops.
                        if master_open && master_ready {
                            match read_pty_chunk(&mut reader, &mut buf) {
                                // EOF / EIO: the last slave closed. Keep the
                                // terminal alive until the owner's wake — the
                                // waiter stores `exit_code` before signalling
                                // it, so the exit event carries the real code.
                                Ok(0) => master_open = false,
                                Ok(n) => {
                                    if !forward_pty_chunk(
                                        &buf[..n],
                                        &mut scanner,
                                        &cwd_for_reader,
                                        &chunk_tx,
                                    ) {
                                        break;
                                    }
                                }
                                Err(_) => master_open = false,
                            }
                        }
                        if wake_ready {
                            if !master_open {
                                // Master already hit EOF/EIO; nothing left to
                                // read, so the wake ends the reader at once.
                                break 'read;
                            }
                            // Owner/waiter stopped the terminal: drain what the
                            // master has buffered right now (poll timeout 0),
                            // then stop even though a survivor holds the slave.
                            // Bounded by time and bytes: a survivor that keeps
                            // writing would otherwise keep the master readable
                            // forever and the reader would never drop
                            // `chunk_tx` (no exit event). The shell's final
                            // output was already written before `wait()`
                            // returned, so it is in the buffer this drain reads
                            // first, well inside the budget.
                            let drain_start = std::time::Instant::now();
                            let mut drained = 0usize;
                            loop {
                                if drained >= DRAIN_MAX_BYTES
                                    || drain_start.elapsed() >= DRAIN_BUDGET
                                {
                                    break;
                                }
                                let mut pfd = libc::pollfd {
                                    fd: master_fd,
                                    events: libc::POLLIN,
                                    revents: 0,
                                };
                                let r = unsafe { libc::poll(&mut pfd, 1, 0) };
                                if r < 0 {
                                    if std::io::Error::last_os_error().kind()
                                        == ErrorKind::Interrupted
                                    {
                                        continue;
                                    }
                                    break;
                                }
                                if r == 0 || pfd.revents == 0 {
                                    break;
                                }
                                match read_pty_chunk(&mut reader, &mut buf) {
                                    Ok(0) => break,
                                    Ok(n) => {
                                        drained += n;
                                        if !forward_pty_chunk(
                                            &buf[..n],
                                            &mut scanner,
                                            &cwd_for_reader,
                                            &chunk_tx,
                                        ) {
                                            break;
                                        }
                                    }
                                    Err(_) => break,
                                }
                            }
                            break 'read;
                        }
                    }
                    // `reader`, `wake_rx` and `chunk_tx` drop here; the
                    // coalescer sees the disconnect and flushes any last
                    // output before emitting the exit event.
                })
                .map_err(|e| format!("reader thread: {e}"))?;
        }
    }

    // Replay buffer (R12): every flushed batch is recorded here, whether or
    // not a renderer was listening — that is exactly the gap reattach fills.
    let replay: Arc<Mutex<ReplayBuf>> = Arc::new(Mutex::new(ReplayBuf::new()));

    // ── coalescer: the only thread that talks to the webview ───────────────
    {
        let sinks = Arc::clone(&sinks);
        let closing = Arc::clone(&closing);
        let exit_code = Arc::clone(&exit_code);
        let replay = Arc::clone(&replay);
        std::thread::Builder::new()
            .name(format!("pty-coalescer-{id}"))
            .spawn(move || {
                let mut batch: Vec<u8> = Vec::new();
                loop {
                    match chunk_rx.recv() {
                        Ok(chunk) => {
                            // Take ownership when the batch is empty instead of
                            // copying the first chunk into a fresh buffer.
                            if batch.is_empty() {
                                batch = chunk;
                            } else {
                                batch.extend_from_slice(&chunk);
                            }
                            // Merge whatever else the reader already queued so
                            // a burst becomes one message, not one per read.
                            while batch.len() < MAX_BATCH {
                                match chunk_rx.try_recv() {
                                    Ok(more) => batch.extend_from_slice(&more),
                                    Err(_) => break,
                                }
                            }
                            // Drain done (or batch full): send immediately.
                            // The old design waited for 50 ms of idle before
                            // flushing, which held every keystroke echo and
                            // every streaming burst in the queue (HANDOFF.md).
                            flush(&sinks, &mut batch, &replay);
                        }
                        Err(_) => {
                            // The reader is gone: emit what is left, then the
                            // exit event, so "last output, then exit" holds.
                            flush(&sinks, &mut batch, &replay);
                            emit_exit(&sinks, &closing, &exit_code);
                            break;
                        }
                    }
                }
            })
            .map_err(|e| format!("coalescer thread: {e}"))?;
    }

    // ── waiter: owns the child, blocks in wait() ───────────────────────────
    {
        let manager_clone = manager.clone();
        let waiter_id = id.clone();
        let waiter_tx = tx.clone();
        std::thread::Builder::new()
            .name(format!("pty-waiter-{id}"))
            .spawn(move || {
                let status = child.wait();
                let code = status.ok().map(|s| s.exit_code() as i32);
                // Set before signalling the owner; the owner wakes/drops the
                // reader only after this, so the coalescer can never observe a
                // disconnect and read a missing exit code.
                *exit_code.lock().unwrap() = code;

                // Mirror `main.js:246-252`: the registry entry goes away when
                // the shell exits, so a later create with the same id spawns
                // instead of resurrecting a dead terminal.
                manager_clone.remove(&waiter_id, generation);

                let _ = waiter_tx.send(PtyCmd::ChildExited);
            })
            .map_err(|e| format!("waiter thread: {e}"))?;
    }

    Ok(Arc::new(Terminal {
        id,
        generation,
        pid,
        killer: Mutex::new(killer),
        tx,
        sinks,
        closing,
        replay,
        cwd: cwd_tracker,
        peb_eligible,
        #[cfg(not(windows))]
        job: job_for_terminal,
    }))
}

fn flush(sinks: &Arc<Mutex<Option<Sinks>>>, batch: &mut Vec<u8>, replay: &Mutex<ReplayBuf>) {
    if batch.is_empty() {
        return;
    }
    // Record for reattach replay (R12) — including when no renderer is
    // listening, which is the case the buffer exists for. Recorded *before*
    // the sinks lock: `Terminal::reattach` takes the locks in the order
    // sinks → replay, so this must never hold replay while reaching for
    // sinks (deadlock by lock-order inversion otherwise).
    replay.lock().unwrap().push(now_ms(), batch);
    if let Some(sinks) = sinks.lock().unwrap().as_ref() {
        // Base64, not raw bytes: see the `Sinks::data` comment. The buffer is
        // cleared rather than taken so its capacity is reused by the next
        // burst.
        let encoded = BASE64_STANDARD.encode(batch.as_slice());
        batch.clear();
        let _ = sinks.data.send(encoded);
    } else {
        batch.clear();
    }
}

fn emit_exit(
    sinks: &Arc<Mutex<Option<Sinks>>>,
    closing: &AtomicBool,
    exit_code: &Mutex<Option<i32>>,
) {
    let code = *exit_code.lock().unwrap();
    let explicit = closing.load(Ordering::SeqCst);

    if let Some(sinks) = sinks.lock().unwrap().as_ref() {
        if !explicit {
            let _ = sinks.exit.send(ExitEvent { exit_code: code });
        }
    }
    // Either way the terminal is finished; drop the Channels so nothing more
    // is ever sent through them.
    *sinks.lock().unwrap() = None;
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pty::manager::{Reserve, SinksHolder};
    use tauri::ipc::InvokeResponseBody;
    use std::time::{Duration, Instant};

    fn size() -> PtySize {
        PtySize {
            rows: 24,
            cols: 80,
            pixel_width: 0,
            pixel_height: 0,
        }
    }

    /// M1 criterion: `clone_killer().kill()` must return `Ok` — that is what
    /// patch P2 fixes — and the child must really be gone.
    #[test]
    fn clone_killer_kill_succeeds_and_terminates_the_child() {
        let pair = native_pty_system().openpty(size()).expect("openpty");
        // Long-lived, silent child: on Windows `ping -n 60` (its output goes to
        // nul), on Unix `sleep 60` (issue #25 port) — either way the child must
        // still be running when `kill()` fires, so a no-op killer cannot pass.
        #[cfg(windows)]
        let cmd = {
            let mut cmd = CommandBuilder::new("cmd.exe");
            cmd.arg("/c");
            cmd.arg("ping -n 60 127.0.0.1 >nul");
            cmd
        };
        #[cfg(not(windows))]
        let cmd = {
            let mut cmd = CommandBuilder::new("bash");
            cmd.arg("-c");
            cmd.arg("sleep 60");
            cmd
        };
        let mut child = pair.slave.spawn_command(cmd).expect("spawn");
        drop(pair.slave);

        let mut killer = child.clone_killer();
        killer.kill().expect("kill() must return Ok (patch P2)");

        let deadline = Instant::now() + Duration::from_secs(10);
        loop {
            match child.try_wait().expect("try_wait") {
                Some(_) => break,
                None => {
                    assert!(
                        Instant::now() < deadline,
                        "child was still alive 10 s after kill()"
                    );
                    std::thread::sleep(Duration::from_millis(50));
                }
            }
        }
    }

    /// The reader must not see EOF while the master is alive — not even after
    /// the shell has exited and printed — and must see it once the master is
    /// dropped. This is the behaviour the whole exit sequence in `spawn` is
    /// built around (plan §2.6). ConPTY-specific: the Unix reader ends on its
    /// own once the shell exits (the next test), so this pins the Windows
    /// contract only (issue #25).
    ///
    /// Mechanism, verified in `vendor/portable-pty/src/win/conpty.rs`: the
    /// output pipe's write end is held by the pseudo console itself, and
    /// `PsuedoCon::drop` calls `ClosePseudoConsole`. That only runs when the
    /// last `Arc<Mutex<Inner>>` goes away, i.e. when both the slave and the
    /// master have been dropped. Hence `drop(pair.slave)` before spawning.
    #[cfg(windows)]
    #[test]
    fn reader_sees_eof_only_after_the_master_is_dropped() {
        let pair = native_pty_system().openpty(size()).expect("openpty");
        let mut cmd = CommandBuilder::new("cmd.exe");
        cmd.arg("/c");
        cmd.arg("echo hello");
        let mut child = pair.slave.spawn_command(cmd).expect("spawn");
        drop(pair.slave);

        let mut reader = pair.master.try_clone_reader().expect("reader");
        let (tx, rx) = std::sync::mpsc::channel();
        std::thread::spawn(move || {
            let mut buf = [0u8; 256];
            // 0 = EOF, -1 = read error, n>0 = bytes.
            let mut events: Vec<i32> = Vec::new();
            loop {
                match reader.read(&mut buf) {
                    Ok(0) => {
                        events.push(0);
                        break;
                    }
                    Ok(n) => events.push(n as i32),
                    Err(e) if e.kind() == ErrorKind::Interrupted => continue,
                    Err(_) => {
                        events.push(-1);
                        break;
                    }
                }
            }
            let _ = tx.send(events);
        });

        // The shell has printed and exited by now, but the read must still be
        // open: ConPTY keeps the pipe alive until the pseudo console closes.
        assert!(
            matches!(
                rx.recv_timeout(Duration::from_millis(750)),
                Err(std::sync::mpsc::RecvTimeoutError::Timeout)
            ),
            "the reader ended before the master was dropped"
        );

        // Teardown in the order `Terminal::close` uses.
        drop(pair.master);
        let events = rx
            .recv_timeout(Duration::from_secs(10))
            .expect("reader never finished after the master was dropped");
        assert!(
            matches!(events.last(), Some(0) | Some(-1)),
            "reader ended with {events:?}"
        );
        assert!(
            events.iter().any(|e| *e > 0),
            "no output from `echo hello`: {events:?}"
        );
        let _ = child.wait();
    }

    /// Unix counterpart (issue #25): a real PTY behaves opposite to ConPTY —
    /// when the shell exits and the slave side is gone, the reader drains the
    /// last output and then ends (EOF, or EIO on Linux) *while the master is
    /// still alive*. The spawn teardown must not rely on the master being
    /// dropped first for the reader to finish; this test pins that the output
    /// is delivered and the reader terminates on its own.
    #[cfg(not(windows))]
    #[test]
    fn reader_ends_after_the_shell_exits_while_the_master_is_alive() {
        let pair = native_pty_system().openpty(size()).expect("openpty");
        let mut cmd = CommandBuilder::new("bash");
        cmd.arg("-c");
        cmd.arg("echo UNIX_EOF_MARKER");
        let mut child = pair.slave.spawn_command(cmd).expect("spawn");
        drop(pair.slave);

        let mut reader = pair.master.try_clone_reader().expect("reader");
        let (tx, rx) = std::sync::mpsc::channel();
        std::thread::spawn(move || {
            let mut buf = [0u8; 256];
            // 0 = EOF, -1 = read error, n>0 = bytes.
            let mut events: Vec<i32> = Vec::new();
            let mut all: Vec<u8> = Vec::new();
            loop {
                match reader.read(&mut buf) {
                    Ok(0) => {
                        events.push(0);
                        break;
                    }
                    Ok(n) => {
                        events.push(n as i32);
                        all.extend_from_slice(&buf[..n]);
                    }
                    Err(e) if e.kind() == ErrorKind::Interrupted => continue,
                    Err(_) => {
                        events.push(-1);
                        break;
                    }
                }
            }
            let _ = tx.send((events, all));
        });

        // The shell prints and exits right away; the master is still held here,
        // so the reader must finish on its own and have delivered the output.
        let (events, all) = rx
            .recv_timeout(Duration::from_secs(10))
            .expect("reader never finished after the shell exited");
        assert!(
            matches!(events.last(), Some(0) | Some(-1)),
            "reader ended with {events:?}"
        );
        assert!(
            String::from_utf8_lossy(&all).contains("UNIX_EOF_MARKER"),
            "output lost before the reader ended: {events:?}"
        );
        let _ = child.wait();
    }

    /// Plan §3.3.1 regression: a recreate that lands while a spawn is in
    /// flight must hand the finished terminal the *new* Channels. Before the
    /// shared `SinksHolder` existed, the second `create_terminal` saw a
    /// `Starting` slot, found no `Ready` terminal, and silently dropped its
    /// Channels — the remounted component (e.g. after a tab drag) would show
    /// a blank terminal forever.
    #[test]
    fn sinks_swapped_mid_spawn_are_what_the_terminal_streams_to() {
        use std::sync::mpsc;

        let (tx_a, rx_a) = mpsc::channel::<InvokeResponseBody>();
        let (tx_b, rx_b) = mpsc::channel::<InvokeResponseBody>();
        let sinks_a = Sinks {
            data: Channel::new(move |body| {
                let _ = tx_a.send(body);
                Ok(())
            }),
            exit: Channel::new(|_| Ok(())),
        };
        let sinks_b = Sinks {
            data: Channel::new(move |body| {
                let _ = tx_b.send(body);
                Ok(())
            }),
            exit: Channel::new(|_| Ok(())),
        };

        let manager = Manager::new();
        let generation = manager.next_generation();
        let holder: SinksHolder = Arc::new(Mutex::new(Some(sinks_a)));
        assert!(matches!(
            manager.reserve("race-test", generation, Arc::clone(&holder)),
            Reserve::Reserved
        ));

        // A shell that stays silent for ~2 s and then prints, so the swap below
        // lands long before the first byte. cmd/ping on Windows (ping's output
        // suppressed); bash on Unix (issue #25 port).
        #[cfg(windows)]
        let shell = ShellDef {
            id: "cmd".to_owned(),
            name: "Command Prompt".to_owned(),
            executable: "cmd.exe".to_owned(),
            args: vec![
                "/c".to_owned(),
                "ping -n 3 127.0.0.1 >nul & echo RACED".to_owned(),
            ],
            cwd: String::new(),
            env: Default::default(),
            icon: "cmd".to_owned(),
        };
        #[cfg(not(windows))]
        let shell = ShellDef {
            id: "bash".to_owned(),
            name: "Bash".to_owned(),
            executable: "bash".to_owned(),
            args: vec!["-c".to_owned(), "sleep 2; echo RACED".to_owned()],
            cwd: String::new(),
            env: Default::default(),
            icon: "bash".to_owned(),
        };
        let terminal = spawn(
            "race-test".to_owned(),
            generation,
            &shell,
            None,
            Arc::clone(&holder),
            size(),
            manager.clone(),
            None,
            std::env::temp_dir().as_path(),
        )
        .expect("spawn");

        // The remounted component (tab drag) swaps its Channels in while the
        // first one is still "mounted".
        *holder.lock().unwrap() = Some(sinks_b);
        assert!(
            manager.install("race-test", generation, terminal).is_none(),
            "the swapped-in terminal must install cleanly"
        );

        // The marker must arrive on the new channel ...
        let decoded = |json: &str| -> String {
            let encoded = json.trim_matches('"');
            BASE64_STANDARD
                .decode(encoded)
                .map(|b| String::from_utf8_lossy(&b).into_owned())
                .unwrap_or_default()
        };
        let deadline = Instant::now() + Duration::from_secs(15);
        let mut got_raced = false;
        while Instant::now() < deadline && !got_raced {
            match rx_b.recv_timeout(Duration::from_millis(250)) {
                Ok(InvokeResponseBody::Json(json)) => {
                    if decoded(&json).contains("RACED") {
                        got_raced = true;
                    }
                }
                Ok(_) => {}
                Err(mpsc::RecvTimeoutError::Timeout) => continue,
                Err(_) => break,
            }
        }
        assert!(
            got_raced,
            "the remounted channel never received the terminal output"
        );

        // ... and never on the superseded one. The old channel may legitimately
        // carry startup noise (`cmd.exe` autoruns Clink on this machine), so we
        // only assert the marker is absent — a broken swap would send RACED to
        // A or drop it entirely.
        let mut a_saw_marker = false;
        while let Ok(InvokeResponseBody::Json(json)) = rx_a.try_recv() {
            if decoded(&json).contains("RACED") {
                a_saw_marker = true;
            }
        }
        assert!(
            !a_saw_marker,
            "the superseded channel received the terminal output"
        );
    }

    /// The renderer decodes every data message as base64
    /// (`electronAPICompat.js`). Pin that contract here: raw `Response`
    /// bytes would travel as a JSON array of byte literals — through a fetch
    /// round-trip for anything over 1 KiB — which is what made the terminal
    /// laggy (HANDOFF.md, "Performance: the PTY data path").
    #[test]
    fn flush_sends_the_batch_as_a_base64_string() {
        use tauri::ipc::InvokeResponseBody;

        let (tx, rx) = std::sync::mpsc::channel::<InvokeResponseBody>();
        let data = Channel::new(move |body| {
            let _ = tx.send(body);
            Ok(())
        });
        let sinks = Arc::new(Mutex::new(Some(Sinks {
            data,
            exit: Channel::new(|_| Ok(())),
        })));

        let mut batch = b"hello pty\n".to_vec();
        flush(&sinks, &mut batch, &Mutex::new(ReplayBuf::new()));
        assert!(batch.is_empty(), "flush must reset the buffer for reuse");

        match rx.recv().expect("a message was sent") {
            InvokeResponseBody::Json(json) => {
                let expected = BASE64_STANDARD.encode(b"hello pty\n");
                assert_eq!(json, format!("\"{expected}\""));
            }
            other => panic!("expected a Json body, got {other:?}"),
        }
    }

    /// R12 handshake: reattach replays only the chunks captured *after* the
    /// renderer's last capture timestamp, oldest first. Chunks at or before
    /// `since_ms` are already in the restored scrollback — replaying them
    /// would duplicate history.
    #[test]
    fn reattach_replays_only_chunks_after_since_ms() {
        use std::sync::mpsc;

        #[derive(Debug)]
        struct DummyKiller;
        impl ChildKiller for DummyKiller {
            fn kill(&mut self) -> std::io::Result<()> {
                Ok(())
            }
            fn clone_killer(&self) -> Box<dyn ChildKiller + Send + Sync> {
                Box::new(DummyKiller)
            }
        }

        let (tx, _rx) = mpsc::channel::<PtyCmd>();
        let (out_tx, out_rx) = mpsc::channel::<InvokeResponseBody>();
        let terminal = Terminal {
            id: "replay-test".to_owned(),
            generation: 1,
            pid: 0,
            killer: Mutex::new(Box::new(DummyKiller)),
            tx,
            sinks: Arc::new(Mutex::new(None)),
            closing: Arc::new(AtomicBool::new(false)),
            replay: Arc::new(Mutex::new(ReplayBuf::new())),
            cwd: Arc::new(Mutex::new(None)),
            peb_eligible: false,
            #[cfg(not(windows))]
            job: None,
        };

        // Three batches at t=100, 200, 300; the renderer's last capture was
        // at t=200, so only t=300 belongs to the gap.
        terminal.replay.lock().unwrap().push(100, b"old-1\n");
        terminal.replay.lock().unwrap().push(200, b"old-2\n");
        terminal.replay.lock().unwrap().push(300, b"new-1\n");

        let data = Channel::new(move |body| {
            let _ = out_tx.send(body);
            Ok(())
        });
        terminal.reattach(
            Sinks {
                data,
                exit: Channel::new(|_| Ok(())),
            },
            Some(200),
        );

        let mut got: Vec<String> = Vec::new();
        while let Ok(InvokeResponseBody::Json(json)) = out_rx.try_recv() {
            let encoded = json.trim_matches('"');
            let bytes = BASE64_STANDARD.decode(encoded).unwrap_or_default();
            got.push(String::from_utf8_lossy(&bytes).into_owned());
        }
        assert_eq!(got, vec!["new-1\n".to_owned()]);
        // The swap still happened: later live output goes to the new sinks.
        assert!(terminal.sinks.lock().unwrap().is_some());
    }

    /// The replay buffer must never grow past `REPLAY_MAX_BYTES`: the oldest
    /// chunks are dropped first (the renderer's scrollback covers older
    /// content anyway).
    #[test]
    fn replay_buf_stays_within_its_byte_cap() {
        let mut buf = ReplayBuf::new();
        let chunk = vec![b'x'; REPLAY_MAX_BYTES / 2];
        buf.push(1, &chunk);
        buf.push(2, &chunk);
        assert_eq!(buf.bytes, REPLAY_MAX_BYTES);
        buf.push(3, &chunk); // evicts the t=1 chunk
        assert_eq!(buf.bytes, REPLAY_MAX_BYTES);
        let ts: Vec<u64> = buf.chunks.iter().map(|(t, _)| *t).collect();
        assert_eq!(ts, vec![2, 3]);
    }

    // ── F1: OSC 7 scanner ──────────────────────────────────────────────────

    #[test]
    fn osc7_bel_terminated_sequence_yields_the_path() {
        let mut s = Osc7Scanner::new();
        let chunk = b"hello\x1b]7;file:///C:/Users/test\x07world";
        assert_eq!(s.scan(chunk), vec!["C:/Users/test".to_owned()]);
        assert!(s.scan(b"nothing here").is_empty());
    }

    #[test]
    fn osc7_st_terminated_sequence_yields_the_path() {
        let mut s = Osc7Scanner::new();
        let chunk = b"\x1b]7;file:///D:/work\x1b\\rest";
        assert_eq!(s.scan(chunk), vec!["D:/work".to_owned()]);
    }

    /// The sequence split across chunk boundaries at every possible point —
    /// ConPTY delivers arbitrary chunks, including inside `\x1b`.
    #[test]
    fn osc7_split_across_chunks_is_still_parsed() {
        let full = b"\x1b]7;file:///C:/dir%20with%20space\x07";
        for split in 1..full.len() {
            let mut s = Osc7Scanner::new();
            let mut found: Vec<String> = Vec::new();
            found.extend(s.scan(&full[..split]));
            found.extend(s.scan(&full[split..]));
            assert_eq!(found, vec!["C:/dir with space".to_owned()], "split at {split}");
        }
    }

    #[test]
    fn osc7_rejects_remote_hosts() {
        let mut s = Osc7Scanner::new();
        // Non-empty host: remote — no local mapping.
        assert!(s.scan(b"\x1b]7;file://wslbox/home/u\x07").is_empty());
    }

    /// F16: cmd.exe's `$P` emits backslashes; the scanner normalises them.
    #[test]
    fn osc7_normalises_cmd_backslash_paths() {
        let mut s = Osc7Scanner::new();
        assert_eq!(
            s.scan(b"\x1b]7;file:///C:\\Users\\test\x07"),
            vec!["C:/Users/test".to_owned()]
        );
        // Drive root.
        assert_eq!(s.scan(b"\x1b]7;file:///D:\\\x07"), vec!["D:/".to_owned()]);
        // UNC stays rejected.
        assert!(s.scan(b"\x1b]7;file:///\\\\server\\share\x07").is_empty());
    }

    /// F16: the WSL bash hook reports Linux paths; the leading `/` (consumed
    /// as the authority separator) is restored.
    #[test]
    fn osc7_accepts_unix_paths() {
        let mut s = Osc7Scanner::new();
        assert_eq!(
            s.scan(b"\x1b]7;file:///home/user/project\x07"),
            vec!["/home/user/project".to_owned()]
        );
        assert_eq!(s.scan(b"\x1b]7;file:///usr/bin\x07"), vec!["/usr/bin".to_owned()]);
        // A path with a space (the hook emits it raw).
        assert_eq!(
            s.scan(b"\x1b]7;file:///home/my dir\x07"),
            vec!["/home/my dir".to_owned()]
        );
    }

    /// Fast path (#3): an `ESC`-free chunk while idle is skipped, but the
    /// same guard must not drop an `ESC`-free chunk that continues a
    /// mid-sequence payload — the state check is what keeps split sequences
    /// (covered above) intact.
    #[test]
    fn osc7_fast_path_skips_plain_text_but_not_mid_payload_chunks() {
        let mut s = Osc7Scanner::new();
        assert!(s.scan(b"plain output, no escapes at all").is_empty());
        assert_eq!(
            s.scan(b"\x1b]7;file:///C:/"),
            Vec::<String>::new(),
            "sequence not complete yet"
        );
        assert_eq!(s.scan(b"Users/test\x07"), vec!["C:/Users/test".to_owned()]);
    }

    #[test]
    fn osc7_ignores_other_osc_sequences_and_stray_escapes() {
        let mut s = Osc7Scanner::new();
        // A title OSC between prompt renders must not disturb the scanner.
        assert!(s.scan(b"\x1b]0;some title\x07more text").is_empty());
        // A complete OSC 7 after noise.
        assert_eq!(
            s.scan(b"\x1b]0;t\x07\x1b]7;file:///E:/x\x07"),
            vec!["E:/x".to_owned()]
        );
        // ESC in the middle of a payload aborts it without a false positive.
        assert!(s.scan(b"\x1b]7;file:///C:/trunc\x1bX").is_empty());
    }

    // ── F16: live shell verification (temporary; machine-dependent) ─────────
    // Windows-only (issue #25): these drive `shells::get` for `cmd`/`wsl`,
    // ids that only exist on Windows. Linux shell detection is #27; when it
    // lands, add a bash equivalent here rather than un-gating these.

    /// Spawns `executable args...` under ConPTY, collects output for `settle`,
    /// then tears down (kill child, drop master) and returns the raw bytes.
    /// Also writes them to `out_name` under the temp dir for inspection.
    #[cfg(windows)]
    fn capture_pty_output(
        executable: &str,
        args: &[String],
        settle: Duration,
        out_name: &str,
    ) -> Vec<u8> {
        let pair = native_pty_system().openpty(size()).expect("openpty");
        let mut cmd = CommandBuilder::new(executable);
        cmd.args(args);
        let child = pair.slave.spawn_command(cmd).expect("spawn");
        drop(pair.slave);
        let mut reader = pair.master.try_clone_reader().expect("reader");
        let (tx, rx) = std::sync::mpsc::channel();
        std::thread::spawn(move || {
            let mut buf = [0u8; 4096];
            let mut all: Vec<u8> = Vec::new();
            loop {
                match reader.read(&mut buf) {
                    Ok(0) => break,
                    Ok(n) => all.extend_from_slice(&buf[..n]),
                    Err(e) if e.kind() == ErrorKind::Interrupted => continue,
                    Err(_) => break,
                }
            }
            let _ = tx.send(all);
        });
        std::thread::sleep(settle);
        let mut killer = child.clone_killer();
        let _ = killer.kill();
        drop(pair.master);
        let out = rx.recv_timeout(Duration::from_secs(10)).expect("reader finished");
        std::fs::write(std::env::temp_dir().join(out_name), &out).ok();
        out
    }

    #[test]
    #[cfg(windows)]
    #[ignore = "live shell verification (machine-dependent); run with --ignored"]
    fn f16_live_cmd_emits_osc7() {
        let shell = shells::get(Some("cmd"), &[]).expect("cmd available");
        let hooked = shells::with_cwd_hook(&shell, None);
        // `/D` disables registry AutoRun (Clink on this machine), isolating the
        // hook mechanism. The app itself does not pass /D.
        let mut args = hooked.args.clone();
        args.insert(0, "/D".to_owned());
        let out = capture_pty_output(
            &hooked.executable,
            &args,
            Duration::from_secs(5),
            "f16_cmd_out.bin",
        );
        let mut scanner = Osc7Scanner::new();
        let paths = scanner.scan(&out);
        assert!(
            !paths.is_empty(),
            "cmd emitted no parseable OSC 7; raw output in temp dir"
        );
    }

    #[test]
    #[cfg(windows)]
    #[ignore = "live shell verification (machine-dependent); run with --ignored"]
    fn f16_live_wsl_emits_osc7() {
        let shell = shells::get(Some("wsl"), &[]).expect("wsl available");
        let hooked = shells::with_cwd_hook(&shell, None);
        let out = capture_pty_output(
            &hooked.executable,
            &hooked.args,
            Duration::from_secs(20),
            "f16_wsl_out.bin",
        );
        let mut scanner = Osc7Scanner::new();
        let paths = scanner.scan(&out);
        assert!(
            !paths.is_empty(),
            "wsl emitted no parseable OSC 7; raw output in temp dir"
        );
    }

    /// F16: a split off a WSL terminal inherits its Linux cwd — the hook's
    /// `cd -- '<path>'` prefix must land the new shell there and report it.
    #[test]
    #[cfg(windows)]
    #[ignore = "live shell verification (machine-dependent); run with --ignored"]
    fn f16_live_wsl_inherits_cwd() {
        let shell = shells::get(Some("wsl"), &[]).expect("wsl available");
        let hooked = shells::with_cwd_hook(&shell, Some("/tmp"));
        let out = capture_pty_output(
            &hooked.executable,
            &hooked.args,
            Duration::from_secs(15),
            "f16_wsl_inherit_out.bin",
        );
        let mut scanner = Osc7Scanner::new();
        let paths = scanner.scan(&out);
        assert!(
            paths.contains(&"/tmp".to_owned()),
            "wsl did not inherit /tmp; parsed {paths:?}; raw output in temp dir"
        );
    }

    // ── issue #26: Unix PTY lifecycle + SessionReaper ─────────────────────

    /// Both Channels are called from the coalescer thread in order (data
    /// before exit), so one ordered event stream pins the observable order.
    #[cfg(not(windows))]
    enum TestEvent {
        Data(Vec<u8>),
        Exit(Option<i32>),
    }

    /// A real `bash -c` under a PTY with the app's spawn path, plus a job
    /// owned by the fixture so a failed test can never leak a session.
    #[cfg(not(windows))]
    struct PtyHarness {
        terminal: Arc<Terminal>,
        job: Option<Job>,
        rx: mpsc::Receiver<TestEvent>,
        output: Vec<u8>,
        /// Snapshot of `output` taken when the exit event was received.
        before_exit: Option<Vec<u8>>,
        /// `ExitEvent.exit_code` carried by the exit Channel payload.
        exit_code: Option<i32>,
        exited: bool,
        closed: bool,
    }

    #[cfg(not(windows))]
    impl PtyHarness {
        fn launch(script: &str, with_job: bool) -> Self {
            let shell = ShellDef {
                id: "bash-test".to_owned(),
                name: "Bash".to_owned(),
                executable: "bash".to_owned(),
                args: vec!["-c".to_owned(), script.to_owned()],
                cwd: String::new(),
                env: Default::default(),
                icon: "bash".to_owned(),
            };
            Self::launch_shell(&shell, None, with_job)
        }

        /// Launch an arbitrary shell definition / explicit cwd through the
        /// real `spawn` path (issue #27 tests).
        fn launch_shell(shell: &ShellDef, cwd: Option<&str>, with_job: bool) -> Self {
            let job = if with_job { Some(Job::create().expect("Job::create")) } else { None };
            let manager = Manager::new();
            let generation = manager.next_generation();
            let (tx, rx) = mpsc::channel::<TestEvent>();
            let data_tx = tx.clone();
            let data = Channel::new(move |body| {
                if let InvokeResponseBody::Json(json) = body {
                    let encoded = json.trim_matches('"');
                    if let Ok(bytes) = BASE64_STANDARD.decode(encoded) {
                        let _ = data_tx.send(TestEvent::Data(bytes));
                    }
                }
                Ok(())
            });
            let exit = Channel::new(move |body| {
                let code = match &body {
                    InvokeResponseBody::Json(json) => {
                        serde_json::from_str::<serde_json::Value>(json)
                            .ok()
                            .and_then(|v| v.get("exitCode").and_then(|c| c.as_i64()))
                            .and_then(|c| i32::try_from(c).ok())
                    }
                    InvokeResponseBody::Raw(_) => None,
                };
                let _ = tx.send(TestEvent::Exit(code));
                Ok(())
            });
            let holder: SinksHolder = Arc::new(Mutex::new(Some(Sinks { data, exit })));
            let terminal = spawn(
                format!("unix-lifecycle-{}-{}", std::process::id(), now_ms()),
                generation,
                shell,
                cwd,
                holder,
                size(),
                manager,
                job.as_ref(),
                std::env::temp_dir().as_path(),
            )
            .expect("spawn bash under test");
            Self {
                terminal,
                job,
                rx,
                output: Vec::new(),
                before_exit: None,
                exit_code: None,
                exited: false,
                closed: false,
            }
        }

        /// Process one event, waiting at most `timeout` for one to arrive.
        fn pump(&mut self, timeout: Duration) {
            if let Ok(event) = self.rx.recv_timeout(timeout) {
                match event {
                    TestEvent::Data(bytes) => self.output.extend_from_slice(&bytes),
                    TestEvent::Exit(code) => {
                        self.exited = true;
                        self.exit_code = code;
                        self.before_exit = Some(self.output.clone());
                    }
                }
            }
        }

        fn wait_until(
            &mut self,
            timeout: Duration,
            mut cond: impl FnMut(&Self) -> bool,
        ) -> bool {
            let deadline = Instant::now() + timeout;
            loop {
                if cond(self) {
                    return true;
                }
                let now = Instant::now();
                if now >= deadline {
                    return false;
                }
                let step = (deadline - now).min(Duration::from_millis(20));
                self.pump(step);
            }
        }

        fn wait_output(&mut self, needle: &str, timeout: Duration) -> bool {
            self.wait_until(timeout, |h| {
                String::from_utf8_lossy(&h.output).contains(needle)
            })
        }

        fn wait_exit(&mut self, timeout: Duration) -> bool {
            self.wait_until(timeout, |h| h.exited)
        }

        fn close(&mut self) {
            if !self.closed {
                self.closed = true;
                self.terminal.close();
            }
        }
    }

    #[cfg(not(windows))]
    impl Drop for PtyHarness {
        fn drop(&mut self) {
            if !self.closed {
                self.terminal.close();
            }
            if let Some(job) = &self.job {
                job.kill_all();
            }
        }
    }

    /// State field of `/proc/<pid>/stat`, parsed after the last `)` so a comm
    /// containing spaces or parentheses cannot shift the fields.
    #[cfg(not(windows))]
    fn proc_stat_fields(pid: u32) -> Option<(char, u32)> {
        let raw = std::fs::read_to_string(format!("/proc/{pid}/stat")).ok()?;
        let close = raw.rfind(')')?;
        let mut fields = raw[close + 1..].split_whitespace();
        let state = fields.next()?.chars().next()?;
        let _ppid = fields.next()?;
        let _pgrp = fields.next()?;
        let session: u32 = fields.next()?.parse().ok()?;
        Some((state, session))
    }

    /// Live means present and not a zombie / dead (a zombie counts as dead).
    #[cfg(not(windows))]
    fn pid_alive(pid: u32) -> bool {
        matches!(proc_stat_fields(pid), Some((state, _)) if state != 'Z' && state != 'X')
    }

    #[cfg(not(windows))]
    fn live_session_members(sid: u32) -> Vec<u32> {
        let Ok(entries) = std::fs::read_dir("/proc") else {
            return Vec::new();
        };
        let mut pids = Vec::new();
        for entry in entries.flatten() {
            let Some(pid) = entry.file_name().to_str().and_then(|s| s.parse::<u32>().ok())
            else {
                continue;
            };
            if matches!(proc_stat_fields(pid), Some((state, s)) if s == sid && state != 'Z' && state != 'X') {
                pids.push(pid);
            }
        }
        pids
    }

    #[cfg(not(windows))]
    fn wait_until(mut cond: impl FnMut() -> bool, timeout: Duration) -> bool {
        let deadline = Instant::now() + timeout;
        loop {
            if cond() {
                return true;
            }
            if Instant::now() >= deadline {
                return false;
            }
            std::thread::sleep(Duration::from_millis(20));
        }
    }

    /// `BG_PID=<digits>` with a following non-digit: waits out a split across
    /// reader chunks before accepting the number.
    #[cfg(not(windows))]
    fn parse_bg_pid(text: &str) -> Option<u32> {
        let start = text.find("BG_PID=")? + "BG_PID=".len();
        let rest = &text[start..];
        let end = rest.find(|c: char| !c.is_ascii_digit())?;
        if end == 0 {
            return None;
        }
        rest[..end].parse().ok()
    }

    #[cfg(not(windows))]
    fn read_pid_file(path: &std::path::Path) -> Option<u32> {
        std::fs::read_to_string(path).ok()?.trim().parse().ok()
    }

    #[cfg(not(windows))]
    struct KillOnDrop(Option<u32>);

    #[cfg(not(windows))]
    impl Drop for KillOnDrop {
        fn drop(&mut self) {
            if let Some(pid) = self.0 {
                // SAFETY: plain signal to a pid this test spawned; a failure
                // (already dead) is deliberately ignored.
                let _ = unsafe { libc::kill(pid as libc::pid_t, libc::SIGKILL) };
            }
        }
    }

    /// (a) The core issue #26 regression: a background job holds the slave, so
    /// the master never reaches EIO. The waiter still reports the shell's exit
    /// and the owner wakes the reader; the exit event must arrive promptly,
    /// after the shell's last output, without killing the survivor. `kill_all`
    /// then sweeps the session and no live member remains.
    #[cfg(not(windows))]
    #[test]
    fn exit_event_arrives_while_background_job_holds_the_tty_then_kill_all_reaps_it() {
        // `set -m`: job control puts the background job in its own process
        // group, as an interactive shell would. (Without it, Linux sends the
        // session leader's exit SIGHUP to the foreground group and the job
        // is killed by the kernel before our reader is even involved.)
        let mut h = PtyHarness::launch("set -m; sleep 60 & echo BG_PID=$!; exit", true);
        assert!(
            h.wait_exit(Duration::from_secs(10)),
            "exit event never arrived while `sleep` held the slave; output: {:?}",
            String::from_utf8_lossy(&h.output)
        );
        assert_eq!(
            h.exit_code,
            Some(0),
            "natural exit with a survivor should report exit code 0"
        );
        let before = h.before_exit.clone().expect("exit recorded a snapshot");
        let before = String::from_utf8_lossy(&before);
        let bg = parse_bg_pid(&before)
            .unwrap_or_else(|| panic!("BG_PID was not printed before the exit event: {before:?}"));
        let sid = h.terminal.pid;
        assert_eq!(
            proc_stat_fields(bg).map(|(_, s)| s),
            Some(sid),
            "background job should be in the shell's session"
        );
        assert!(pid_alive(bg), "background job was killed when the shell exited");

        h.job.as_ref().expect("job").kill_all();
        assert!(
            wait_until(|| !pid_alive(bg), Duration::from_secs(5)),
            "kill_all left background job {bg} alive"
        );
        assert!(
            wait_until(|| live_session_members(sid).is_empty(), Duration::from_secs(5)),
            "session {sid} still has live members: {:?}",
            live_session_members(sid)
        );
    }

    /// Ordinary natural exit (no survivor holding the slave): the reader hits
    /// master EOF/EIO, waits for the owner's wake, and only then disconnects,
    /// so the exit event carries the waiter's real exit code and the final
    /// output still arrives first.
    #[cfg(not(windows))]
    #[test]
    fn natural_exit_reports_its_exit_code() {
        let mut h = PtyHarness::launch("echo EXITING_7; exit 7", true);
        assert!(h.wait_exit(Duration::from_secs(10)), "shell exit event missing");
        assert_eq!(h.exit_code, Some(7), "ordinary exit lost its exit code");
        let before = h.before_exit.clone().expect("exit recorded a snapshot");
        assert!(
            String::from_utf8_lossy(&before).contains("EXITING_7"),
            "shell's final output was not delivered before the exit event"
        );
    }

    /// (b) A stopped (SIGSTOP) background job is not signalled by the shell
    /// exiting; `Terminal::close` must kill the whole session via the reaper.
    #[cfg(not(windows))]
    #[test]
    fn closing_terminal_kills_a_stopped_background_job() {
        let mut h = PtyHarness::launch(
            // Keep the shell alive after stopping the job: `wait` returns with
            // a "stopped" warning, and a shell exit would let the kernel's
            // orphaned-process-group SIGHUP kill the stopped job before close.
            "set -m; sleep 60 & echo BG_PID=$!; kill -STOP $!; echo STOPPED; sleep 60",
            true,
        );
        assert!(
            h.wait_output("STOPPED", Duration::from_secs(10)),
            "shell never reached the stop step; output: {:?}",
            String::from_utf8_lossy(&h.output)
        );
        let text = String::from_utf8_lossy(&h.output).into_owned();
        let bg = parse_bg_pid(&text).expect("BG_PID in output");
        assert!(
            wait_until(
                || matches!(proc_stat_fields(bg), Some((state, _)) if state == 'T'),
                Duration::from_secs(3)
            ),
            "background job {bg} did not enter stopped state"
        );
        let sid = h.terminal.pid;
        h.close();
        assert!(
            wait_until(|| !pid_alive(bg), Duration::from_secs(5)),
            "stopped background job {bg} survived Terminal::close"
        );
        assert!(
            wait_until(|| live_session_members(sid).is_empty(), Duration::from_secs(5)),
            "session {sid} still has live members after close: {:?}",
            live_session_members(sid)
        );
    }

    /// (c) Natural shell exit leaves its background job in the (now
    /// leaderless) session; the app-exit sweep `kill_all` is what reaps it.
    #[cfg(not(windows))]
    #[test]
    fn orphaned_background_job_is_reaped_by_kill_all() {
        let mut h = PtyHarness::launch("set -m; sleep 60 & echo BG_PID=$!; exit", true);
        assert!(h.wait_exit(Duration::from_secs(10)), "shell exit event missing");
        assert_eq!(
            h.exit_code,
            Some(0),
            "natural exit with an orphan should report exit code 0"
        );
        let before = h.before_exit.clone().expect("exit recorded a snapshot");
        let bg = parse_bg_pid(&String::from_utf8_lossy(&before)).expect("BG_PID before exit");
        assert!(pid_alive(bg), "orphan {bg} was not alive after natural shell exit");

        h.job.as_ref().expect("job").kill_all();
        assert!(
            wait_until(|| !pid_alive(bg), Duration::from_secs(5)),
            "kill_all left orphaned job {bg} alive"
        );
    }

    /// A survivor that keeps writing to the tty after the shell exits must not
    /// keep the exit event from firing: the post-wake drain is bounded by time
    /// and bytes. The small pre-exit delay makes the flood active before the
    /// shell exits (otherwise the flooder might not have written yet).
    #[cfg(not(windows))]
    #[test]
    fn flooding_background_job_does_not_block_the_exit_event() {
        let mut h = PtyHarness::launch(
            // Several independent flooders keep the master readable; one can
            // momentarily be caught up by the reader and let an unbounded
            // drain end on an empty poll.
            "set -m; (while :; do echo BG_FLOOD; done) & bg=$!; \
             for i in 2 3 4; do (while :; do echo BG_FLOOD; done) & done; \
             sleep 0.1; echo BG_PID=$bg; exit",
            true,
        );
        let started = Instant::now();
        assert!(
            h.wait_exit(Duration::from_secs(10)),
            "exit event blocked by a flooding background job; output tail: {:?}",
            String::from_utf8_lossy(&h.output[h.output.len().saturating_sub(200)..])
        );
        assert!(
            started.elapsed() < Duration::from_secs(10),
            "exit event took {:?}",
            started.elapsed()
        );
        assert_eq!(
            h.exit_code,
            Some(0),
            "natural exit with a flooding survivor should report exit code 0"
        );
        let before = h.before_exit.clone().expect("exit recorded a snapshot");
        let bg = parse_bg_pid(&String::from_utf8_lossy(&before))
            .expect("BG_PID was printed before the exit event");
        assert!(pid_alive(bg), "flooding job {bg} should survive shell exit");

        let sid = h.terminal.pid;
        h.job.as_ref().expect("job").kill_all();
        assert!(
            wait_until(|| !pid_alive(bg), Duration::from_secs(5)),
            "kill_all left flooder {bg} alive"
        );
        assert!(
            wait_until(|| live_session_members(sid).is_empty(), Duration::from_secs(5)),
            "session {sid} still has live members after kill_all: {:?}",
            live_session_members(sid)
        );
    }

    /// (d) Documented exception: a `setsid` daemon is in a new session, so
    /// neither `kill_session` nor `kill_all` reaches it. The test kills it.
    #[cfg(not(windows))]
    #[test]
    fn setsid_daemon_survives_kill_all_and_is_cleaned_up_by_the_test() {
        let path = std::env::temp_dir().join(format!(
            "flexterm-setsid-{}-{}.pid",
            std::process::id(),
            now_ms()
        ));
        let _ = std::fs::remove_file(&path);
        // Wait for the daemon's pid file before the shell exits so `setsid`
        // is guaranteed to have detached before the shell (session leader)
        // exits; otherwise the immediate exit could kill it first.
        let script = format!(
            "setsid sh -c 'echo $$ > {0}; exec sleep 60' & \
             while [ ! -s {0} ]; do sleep 0.02; done; exit",
            path.display()
        );
        let mut h = PtyHarness::launch(&script, true);
        assert!(h.wait_exit(Duration::from_secs(10)), "shell exit event missing");
        assert_eq!(
            h.exit_code,
            Some(0),
            "natural exit with a detached daemon should report exit code 0"
        );

        assert!(
            wait_until(|| read_pid_file(&path).is_some(), Duration::from_secs(5)),
            "daemon never wrote its pid file {}",
            path.display()
        );
        let daemon = read_pid_file(&path).expect("daemon pid");
        let mut guard = KillOnDrop(Some(daemon));
        assert!(pid_alive(daemon), "daemon {daemon} is not running");
        assert_ne!(
            proc_stat_fields(daemon).map(|(_, s)| s),
            Some(h.terminal.pid),
            "setsid daemon should be in a new session"
        );

        let sid = h.terminal.pid;
        h.job.as_ref().expect("job").kill_session(sid);
        std::thread::sleep(Duration::from_millis(150));
        assert!(
            pid_alive(daemon),
            "setsid daemon {daemon} should survive kill_session (documented exception)"
        );
        h.job.as_ref().expect("job").kill_all();
        std::thread::sleep(Duration::from_millis(250));
        assert!(
            pid_alive(daemon),
            "setsid daemon {daemon} should survive kill_all (documented exception)"
        );

        // SAFETY: plain SIGKILL to the daemon this test spawned.
        let _ = unsafe { libc::kill(daemon as libc::pid_t, libc::SIGKILL) };
        assert!(
            wait_until(|| !pid_alive(daemon), Duration::from_secs(5)),
            "daemon {daemon} survived direct SIGKILL"
        );
        guard.0 = None;
        let _ = std::fs::remove_file(&path);
    }

    /// (e) TERM/COLORTERM reach the shell (and its children' environment).
    #[cfg(not(windows))]
    #[test]
    fn shell_receives_xterm_256color_and_truecolor() {
        let mut h = PtyHarness::launch("echo TERM=$TERM COLORTERM=$COLORTERM", true);
        assert!(h.wait_exit(Duration::from_secs(10)), "shell exit event missing");
        assert_eq!(h.exit_code, Some(0), "natural exit should report exit code 0");
        let before = h.before_exit.clone().expect("exit recorded a snapshot");
        let before = String::from_utf8_lossy(&before);
        assert!(
            before.contains("TERM=xterm-256color COLORTERM=truecolor"),
            "TERM/COLORTERM not propagated; output: {before:?}"
        );
    }

    /// Fallback path: with no job (`assign` failed / no reaper handle),
    /// `Terminal::close` still stops the shell via portable-pty's killer.
    #[cfg(not(windows))]
    #[test]
    fn close_without_a_job_falls_back_to_the_portable_pty_killer() {
        let mut h = PtyHarness::launch("exec sleep 60", false);
        let pid = h.terminal.pid;
        assert!(pid_alive(pid), "test shell {pid} is not running");
        h.close();
        assert!(
            wait_until(|| !pid_alive(pid), Duration::from_secs(5)),
            "fallback killer did not stop shell {pid}"
        );
    }

    // ── issue #27: Unix spawn cwd (inherited / HOME) + SHELL env ──────────

    #[cfg(not(windows))]
    fn unique_test_dir(tag: &str) -> std::path::PathBuf {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!(
            "fct-session-{tag}-{}-{nanos}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[cfg(not(windows))]
    fn bash_shell(args: Vec<String>) -> ShellDef {
        ShellDef {
            id: "bash-test".to_owned(),
            name: "Bash".to_owned(),
            executable: "bash".to_owned(),
            args,
            cwd: "${HOMEPATH}".to_owned(),
            env: Default::default(),
            icon: "bash".to_owned(),
        }
    }

    /// Issue #27: an inherited absolute cwd reaches `cmd.cwd` on Unix (no WSL
    /// `/` special-case), and `SHELL` is exported as the selected shell's
    /// absolute path (a bare `bash` resolved through PATH).
    #[cfg(not(windows))]
    #[test]
    fn unix_spawn_uses_inherited_cwd_and_sets_shell_env() {
        let dir = unique_test_dir("cwd-env");
        let canonical = std::fs::canonicalize(&dir).unwrap();
        let dir_str = canonical.to_string_lossy().into_owned();
        let shell = bash_shell(vec![
            "-c".to_owned(),
            "pwd; echo SHELL=$SHELL; exit".to_owned(),
        ]);

        let mut h = PtyHarness::launch_shell(&shell, Some(&dir_str), true);
        assert!(
            h.wait_exit(Duration::from_secs(10)),
            "bash never exited; output: {:?}",
            String::from_utf8_lossy(&h.output)
        );
        assert_eq!(h.exit_code, Some(0), "bash should exit cleanly");
        let before = h.before_exit.clone().expect("exit recorded a snapshot");
        let text = String::from_utf8_lossy(&before).into_owned();
        let lines: Vec<&str> = text.lines().map(str::trim).collect();
        assert!(
            lines.contains(&dir_str.as_str()),
            "pwd did not report the inherited cwd {dir_str:?}; output: {text:?}"
        );
        let shell_line = lines
            .iter()
            .find(|line| line.starts_with("SHELL="))
            .unwrap_or_else(|| panic!("SHELL= line missing; output: {text:?}"));
        let shell_value = &shell_line["SHELL=".len()..];
        assert!(
            shell_value.starts_with('/') && shell_value.ends_with("/bash"),
            "SHELL should be an absolute bash path, got {shell_value:?}"
        );
        assert_eq!(
            shell_value,
            shells::resolve_executable("bash"),
            "SHELL should be the selected shell resolved through PATH"
        );
        h.close();
        std::fs::remove_dir_all(&dir).ok();
    }

    /// Issue #27: an interactive bash's `cd` is visible through
    /// `Terminal::cwd()` — the `/proc/<pid>/cwd` path used by splits and
    /// restart retention.
    #[cfg(not(windows))]
    #[test]
    fn unix_interactive_shell_cwd_follows_cd_via_proc() {
        let dir = unique_test_dir("cwd-live");
        let canonical = std::fs::canonicalize(&dir).unwrap();
        let dir_str = canonical.to_string_lossy().into_owned();
        let shell = bash_shell(Vec::new());

        let mut h = PtyHarness::launch_shell(&shell, None, true);
        h.terminal
            .write(format!("cd -- '{dir_str}'\n").into_bytes());
        let deadline = Instant::now() + Duration::from_secs(10);
        let mut reported = h.terminal.cwd();
        while reported.as_deref() != Some(dir_str.as_str()) && Instant::now() < deadline {
            h.pump(Duration::from_millis(20));
            reported = h.terminal.cwd();
        }
        assert_eq!(
            reported.as_deref(),
            Some(dir_str.as_str()),
            "Terminal::cwd() never followed `cd`; output tail: {:?}",
            String::from_utf8_lossy(&h.output[h.output.len().saturating_sub(400)..])
        );
        h.close();
        std::fs::remove_dir_all(&dir).ok();
    }

    /// Issue #27: with no explicit cwd the shell starts in `$HOME`
    /// (`${HOMEPATH}` resolves to HOME on Unix). Returns early if HOME is
    /// unset/empty or not a directory.
    #[cfg(not(windows))]
    #[test]
    fn unix_spawn_without_cwd_starts_in_home() {
        let Some(home) = std::env::var_os("HOME") else {
            return;
        };
        if home.is_empty() {
            return;
        }
        let home = std::path::PathBuf::from(home);
        if !home.is_dir() {
            return;
        }
        let home_str = home.to_string_lossy().into_owned();
        let canonical = std::fs::canonicalize(&home)
            .map(|p| p.to_string_lossy().into_owned())
            .unwrap_or_else(|_| home_str.clone());
        let shell = bash_shell(vec!["-c".to_owned(), "pwd; exit".to_owned()]);

        let mut h = PtyHarness::launch_shell(&shell, None, true);
        assert!(
            h.wait_exit(Duration::from_secs(10)),
            "bash never exited; output: {:?}",
            String::from_utf8_lossy(&h.output)
        );
        let before = h.before_exit.clone().expect("exit recorded a snapshot");
        let text = String::from_utf8_lossy(&before).into_owned();
        let lines: Vec<&str> = text.lines().map(str::trim).collect();
        assert!(
            lines.contains(&home_str.as_str()) || lines.contains(&canonical.as_str()),
            "expected HOME {home_str:?} (or canonical {canonical:?}), output: {text:?}"
        );
    }
}
