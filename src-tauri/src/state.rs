use std::path::PathBuf;
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex};

use crate::config::Config;
use crate::job::Job;
use crate::pty::Manager;
use crate::window::quake::QuakeCtl;

/// Owned by Tauri and shared by every command and by the run loop.
pub struct AppState {
    pub terminals: Manager,
    pub config: Config,
    /// Mirrors `WindowEvent::Focused`; the Alt+` toggle needs it to decide
    /// between hiding and focusing (port of `globalShortcuts.js:12-13, 22-26`).
    pub focused: AtomicBool,
    /// Process-wide process reaper (`job.rs`). Windows: a Job Object with
    /// `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE` — every shell is assigned to it,
    /// so a shell's detached grandchildren die with the app (decision D22,
    /// 2026-12-13). Unix (issue #26): a cooperative SessionReaper — `assign`
    /// records each shell's session id + `/proc` starttime, `kill_session`
    /// SIGKILLs that session on tab close, and `kill_all` sweeps every
    /// registered session at app exit. `None` when creation failed (Windows
    /// only; Unix `create` always succeeds) — behaviour degrades to the
    /// pre-job "grandchildren survive" case.
    pub job: Option<Job>,
    /// App config directory — where `app.log` lives (`log.rs`). Kept here so
    /// deep call sites (e.g. `pty::session`) can log without plumbing the
    /// Tauri app handle.
    pub log_dir: PathBuf,
    /// Quake toggle state (slide-animation guard + 250 ms debounce), shared
    /// with the animation threads (`window::quake`).
    pub quake: Arc<QuakeCtl>,
    /// The accelerator string currently registered with the global-shortcut
    /// plugin, so `set_quake_shortcut` can unregister it before re-registering
    /// (decision D23). Initialised from `settings.quakeShortcut` at startup.
    pub registered_shortcut: Mutex<String>,
    /// Restart retention (F24): set once the live terminals' cwds have been
    /// captured into the config, so the multiple exit events a shutdown emits
    /// (`WindowEvent::Destroyed` → `ExitRequested` → `Exit`) capture exactly
    /// once — the later ones would otherwise see the already-closed PTYs and
    /// overwrite the map with an empty one.
    pub cwds_captured: AtomicBool,
}