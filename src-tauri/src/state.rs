use std::sync::atomic::AtomicBool;

use crate::config::Config;
use crate::pty::Manager;

/// Owned by Tauri and shared by every command and by the run loop.
pub struct AppState {
    pub terminals: Manager,
    pub config: Config,
    /// Mirrors `WindowEvent::Focused`; the Alt+` toggle needs it to decide
    /// between hiding and focusing (port of `globalShortcuts.js:12-13, 22-26`).
    pub focused: AtomicBool,
}