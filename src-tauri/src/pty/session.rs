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

use std::io::{ErrorKind, Read, Write};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, RecvTimeoutError, Sender, sync_channel};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use portable_pty::{ChildKiller, CommandBuilder, PtySize, native_pty_system};
use tauri::ipc::{Channel, Response};

use super::Manager;
use crate::shells;
use crate::shells::ShellDef;

const READ_BUF: usize = 8 * 1024;
/// Coalesce until 64 KiB before sending (plan R1).
const MAX_BATCH: usize = 64 * 1024;
/// Wait this long for more output before flushing what we have.
const IDLE_TIMEOUT: Duration = Duration::from_millis(50);

/// The two Channels a terminal pushes into. Held behind a `Mutex` so a
/// remounted component can swap them without restarting the PTY (plan §3.3.2).
#[derive(Clone)]
pub struct Sinks {
    pub data: Channel<Response>,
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
}

impl Terminal {
    /// Point an existing terminal at new Channels (recreate-on-existing-id).
    pub fn set_sinks(&self, sinks: Sinks) {
        *self.sinks.lock().unwrap() = Some(sinks);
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
}

#[allow(clippy::too_many_arguments)]
pub fn spawn(
    id: String,
    generation: u64,
    shell: &ShellDef,
    sinks: Sinks,
    initial: PtySize,
    manager: Manager,
) -> Result<Arc<Terminal>, String> {
    let pty_system = native_pty_system();
    let pair = pty_system
        .openpty(initial)
        .map_err(|e| format!("openpty failed: {e}"))?;

    // `CommandBuilder` starts from the process environment, so this only adds
    // or overrides. `TERM` is set by hand because, unlike node-pty, there is no
    // `name` option to derive it from (plan §2.3, R6).
    let mut cmd = CommandBuilder::new(&shell.executable);
    cmd.args(&shell.args);
    let cwd = shells::resolve_env_variables(&shell.cwd);
    if !cwd.is_empty() {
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

    let (tx, rx) = mpsc::channel::<PtyCmd>();
    let (chunk_tx, chunk_rx) = sync_channel::<Vec<u8>>(64);
    let exit_code: Arc<Mutex<Option<i32>>> = Arc::new(Mutex::new(None));
    let closing = Arc::new(AtomicBool::new(false));
    let sinks: Arc<Mutex<Option<Sinks>>> = Arc::new(Mutex::new(Some(sinks)));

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

    // ── reader: blocking pipe reads, forwarded to the coalescer ────────────
    std::thread::Builder::new()
        .name(format!("pty-reader-{id}"))
        .spawn(move || {
            let mut reader = reader;
            let mut buf = vec![0u8; READ_BUF];
            loop {
                match reader.read(&mut buf) {
                    Ok(0) => break, // EOF: the master was dropped
                    Ok(n) => {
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

    // ── coalescer: the only thread that talks to the webview ───────────────
    {
        let sinks = Arc::clone(&sinks);
        let closing = Arc::clone(&closing);
        let exit_code = Arc::clone(&exit_code);
        std::thread::Builder::new()
            .name(format!("pty-coalescer-{id}"))
            .spawn(move || {
                let mut batch: Vec<u8> = Vec::new();
                loop {
                    let mut idle = false;
                    match chunk_rx.recv_timeout(IDLE_TIMEOUT) {
                        Ok(chunk) => {
                            batch.extend_from_slice(&chunk);
                            while batch.len() < MAX_BATCH {
                                match chunk_rx.try_recv() {
                                    Ok(more) => batch.extend_from_slice(&more),
                                    Err(_) => break,
                                }
                            }
                        }
                        Err(RecvTimeoutError::Timeout) => idle = true,
                        Err(RecvTimeoutError::Disconnected) => {
                            flush(&sinks, &mut batch);
                            emit_exit(&sinks, &closing, &exit_code);
                            break;
                        }
                    }
                    // Flush when the stream goes quiet, or when the batch is
                    // full and more may still be coming.
                    if !batch.is_empty() && (idle || batch.len() >= MAX_BATCH) {
                        flush(&sinks, &mut batch);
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
    }))
}

fn flush(sinks: &Arc<Mutex<Option<Sinks>>>, batch: &mut Vec<u8>) {
    if batch.is_empty() {
        return;
    }
    if let Some(sinks) = sinks.lock().unwrap().as_ref() {
        // `Response::new(Vec<u8>)` takes Tauri's raw-bytes path, which the
        // frontend receives as an ArrayBuffer (verified in tauri's
        // `ipc/channel.rs` and `@tauri-apps/api/core.js`).
        let _ = sinks.data.send(Response::new(std::mem::take(batch)));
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
    use std::time::Instant;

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
        let mut cmd = CommandBuilder::new("cmd.exe");
        cmd.arg("/c");
        cmd.arg("ping -n 60 127.0.0.1 >nul");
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
    /// built around (plan §2.6).
    ///
    /// Mechanism, verified in `vendor/portable-pty/src/win/conpty.rs`: the
    /// output pipe's write end is held by the pseudo console itself, and
    /// `PsuedoCon::drop` calls `ClosePseudoConsole`. That only runs when the
    /// last `Arc<Mutex<Inner>>` goes away, i.e. when both the slave and the
    /// master have been dropped. Hence `drop(pair.slave)` before spawning.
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
}