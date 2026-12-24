//! One terminal = four threads and a mailbox (plan §2.3).
//!
//! ```text
//!   command ──PtyCmd──▶ owner ──▶ master/writer        (ConPTY I/O)
//!                          │
//!                          └── drop master ──▶ reader ─▶ coalescer ─▶ JS Channel
//!   waiter ──wait()──▶ ChildExited ──▶ owner
//! ```
//!
//! Why not `tokio`: the reader is a blocking Win32 pipe read and the waiter
//! blocks in `wait()`; plain threads need no runtime plumbed through the app.
//!
//! Two behaviours of `portable-pty` on Windows shape this (plan §2.6):
//!
//! * The reader gets **no EOF when the shell exits** — EOF only arrives after
//!   the master is dropped. Hence the mandatory waiter thread.
//! * The last output can arrive *after* `wait()` returns. Hence the exit event
//!   is emitted by the coalescer after the reader disconnects, never by the
//!   waiter, so "last output, then exit" ordering holds.

use std::collections::VecDeque;
use std::io::{ErrorKind, Read, Write};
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
    tx: Sender<PtyCmd>,
    sinks: Arc<Mutex<Option<Sinks>>>,
    /// Set by `close()`; tells the coalescer to stay quiet about the exit.
    closing: Arc<AtomicBool>,
    /// Recent output kept for reattach replay (R12) — see `ReplayBuf`.
    replay: Arc<Mutex<ReplayBuf>>,
    /// F1: working directory reported by the shell via OSC 7 (see
    /// [`Osc7Scanner`]), updated by the reader thread. `None` until the
    /// shell reports one — split/new-tab then inherits nothing and spawns
    /// in home, the pre-F1 behaviour.
    cwd: Arc<Mutex<Option<String>>>,
    /// PEB fallback (see [`super::peb_cwd`]): for `cmd` and `bash.exe`
    /// custom shells the cwd comes from the child process's PEB on demand
    /// instead of the OSC 7 tracker, which Clink / an unhooked bash never
    /// feeds. Computed once at spawn from the shell id / executable.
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
    pub fn close(&self) {
        self.closing.store(true, Ordering::SeqCst);
        let _ = self.tx.send(PtyCmd::Close);
        let _ = self.killer.lock().unwrap().kill();
    }

    /// F1: the shell's current working directory. Read by
    /// `get_terminal_cwd` so a split can inherit it.
    ///
    /// PEB-eligible shells (`cmd`, `bash.exe` custom shells) are queried
    /// live from the child process's PEB — `cd` is visible on the next
    /// call and Clink / rc-file interference cannot hide it. If the PEB
    /// read fails, fall back to the OSC 7 tracker; all other shells use
    /// the tracker alone (PowerShell's PEB never tracks `Set-Location`).
    pub fn cwd(&self) -> Option<String> {
        if self.peb_eligible {
            if let Some(cwd) = super::peb_cwd::query_process_cwd(self.pid) {
                return Some(cwd);
            }
        }
        self.cwd.lock().unwrap().clone()
    }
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
    // `name` option to derive it from (plan §2.3, R6).
    // PEB fallback eligibility (cmd / bash.exe): decided on the un-hooked
    // shell — `with_cwd_hook` only rewrites args, never id or executable.
    let peb_eligible = super::peb_cwd::peb_cwd_eligible(&shell.id, &shell.executable);
    // F1/F16: each built-in shell gets an OSC 7 cwd hook so splits can inherit
    // the directory; `inherited_cwd` (a split's source dir) is baked into the
    // WSL hook as a `cd`. Custom shells are used verbatim (no hook, F11).
    let shell = shells::with_cwd_hook(shell, cwd);
    let mut cmd = CommandBuilder::new(&shell.executable);
    cmd.args(&shell.args);
    // F16: a Linux cwd (WSL inheritance) is not a valid CreateProcess cwd —
    // `with_cwd_hook` already baked it into the hook as a `cd`, so skip
    // `cmd.cwd` and let the shell default apply.
    let cwd = match cwd {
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
    cmd.env("TERM", "xterm-color");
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
    let reader = pair
        .master
        .try_clone_reader()
        .map_err(|e| format!("try_clone_reader failed: {e}"))?;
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
    // handle; on Unix the job is an inert stub until the reaper lands (#26,
    // issue #25), so the call is keyed on the pid and does nothing yet.
    if let Some(job) = job {
        #[cfg(windows)]
        {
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
        #[cfg(not(windows))]
        {
            if let Err(e) = job.assign(pid) {
                crate::log::line(
                    log_dir,
                    &format!("job: assignment failed for {id} (pid {pid}): {e}"),
                );
            }
        }
    }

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

    // ── reader: blocking pipe reads, forwarded to the coalescer ────────────
    {
        let mut scanner = Osc7Scanner::new();
        let cwd_for_reader = Arc::clone(&cwd_tracker);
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
                // Set before signalling the owner, so the coalescer can never
                // observe a disconnect and read a missing exit code.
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
}
