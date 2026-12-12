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
use std::sync::mpsc::{self, Sender, sync_channel};
use std::sync::{Arc, Mutex};

use base64::prelude::{Engine as _, BASE64_STANDARD};
use portable_pty::{ChildKiller, CommandBuilder, PtySize, native_pty_system};
use tauri::ipc::Channel;

use super::Manager;
use crate::shells;
use crate::shells::ShellDef;

const READ_BUF: usize = 8 * 1024;
/// Upper bound on one outgoing message: whatever the reader has queued is
/// merged into a single batch up to this size, then sent immediately.
/// (Plan R1's batching, minus the idle wait that made the terminal laggy —
/// see HANDOFF.md, "Performance: the PTY data path".)
const MAX_BATCH: usize = 64 * 1024;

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
    // Shared sink holder — the same `Arc` the manager's `Starting` slot holds,
    // so a recreate landing mid-spawn swaps the Channels and the coalescer
    // below picks them up on its next flush (plan §3.3.1).
    sinks: super::manager::SinksHolder,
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
                    match chunk_rx.recv() {
                        Ok(chunk) => {
                            batch.extend_from_slice(&chunk);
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
                            flush(&sinks, &mut batch);
                        }
                        Err(_) => {
                            // The reader is gone: emit what is left, then the
                            // exit event, so "last output, then exit" holds.
                            flush(&sinks, &mut batch);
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
    }))
}

fn flush(sinks: &Arc<Mutex<Option<Sinks>>>, batch: &mut Vec<u8>) {
    if batch.is_empty() {
        return;
    }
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

        // A shell that stays silent for ~2 s (ping's output suppressed) and
        // then prints, so the swap below lands long before the first byte.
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
        let terminal = spawn(
            "race-test".to_owned(),
            generation,
            &shell,
            Arc::clone(&holder),
            size(),
            manager.clone(),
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
        flush(&sinks, &mut batch);
        assert!(batch.is_empty(), "flush must reset the buffer for reuse");

        match rx.recv().expect("a message was sent") {
            InvokeResponseBody::Json(json) => {
                let expected = BASE64_STANDARD.encode(b"hello pty\n");
                assert_eq!(json, format!("\"{expected}\""));
            }
            other => panic!("expected a Json body, got {other:?}"),
        }
    }
}