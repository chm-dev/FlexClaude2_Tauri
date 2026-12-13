use std::path::PathBuf;
use std::sync::atomic::AtomicBool;

use crate::config::Config;
use crate::job::Job;
use crate::pty::Manager;

/// Owned by Tauri and shared by every command and by the run loop.
pub struct AppState {
    pub terminals: Manager,
    pub config: Config,
    /// Mirrors `WindowEvent::Focused`; the Alt+` toggle needs it to decide
    /// between hiding and focusing (port of `globalShortcuts.js:12-13, 22-26`).
    pub focused: AtomicBool,
    /// Process-wide job with `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE` (`job.rs`):
    /// every shell is assigned to it, so a shell's detached grandchildren die
    /// with the app (decision D22, 2026-12-13). `None` when creation failed —
    /// behaviour degrades to the pre-job "grandchildren survive" case.
    pub job: Option<Job>,
    /// App config directory — where `app.log` lives (`log.rs`). Kept here so
    /// deep call sites (e.g. `pty::session`) can log without plumbing the
    /// Tauri app handle.
    pub log_dir: PathBuf,
}