//! Config document: one opaque JSON document, debounced atomic writes, and a
//! one-time migration from the previous Tauri identifier and, failing that,
//! from the Electron app (plan §2.5, issue #16). On Windows the file
//! lives at `%APPDATA%\<identifier>\config.json`; on Unix the app's config dir
//! (`$XDG_CONFIG_HOME/<identifier>` / `~/.config/<identifier>`) holds it
//! (issue #27), while the migration sources are the previous Tauri directory
//! `com.example.flexclaude-terminal` and the Electron directory
//! `flexclaude-terminal` in the XDG config dir.
//!
//! The document is held as a `serde_json::Map` and mutated key by key, so
//! fields written by a future version survive a rewrite.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::mpsc;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde_json::{Map, Value};

use crate::settings::Settings;
use crate::shells::CustomShell;

/// Coalesce to at most one write per interval (plan §2.5, M2 criterion 7).
///
/// 260 ms rather than the plan's 250 ms because the criterion is exact:
/// "200 rewrites in 10 s produce **at most 40** disk writes". At 250 ms a
/// rewrite storm spanning the full window can produce 41 (writes at t = 0,
/// 0.25, …, 9.75, 10.0). At 260 ms the bound is 39, with margin for timer
/// jitter. The difference is imperceptible for layout saves.
const WRITE_INTERVAL: Duration = Duration::from_millis(260);

const FILE_NAME: &str = "config.json";
/// Previous-generation backup (plan §8, R14): copied from `config.json`
/// before the first overwrite of a session, and consulted on load when
/// `config.json` is missing or corrupt.
const BACKUP_FILE_NAME: &str = "config.json.bak";
/// The layout key, exactly as the Electron file spells it (`main.js:304`,
/// `main.js:317`; M2 criterion 3).
const LAYOUT_KEY: &str = "layout";
/// Application preferences (plan §7 backlog): theme, font, default shell,
/// shortcut bindings — `settings.rs`.
const SETTINGS_KEY: &str = "settings";
/// Named layout snapshots (plan §7 F10): a map of preset name → layout JSON
/// object. Stored in the same document as `layout`/`bounds`/`settings` —
/// presets are small, and the debounced atomic writer covers them for free.
const PRESETS_KEY: &str = "presets";
/// F11 (plan §7): user-defined shell profiles — the Electron app's never-written
/// `shells` key (plan §1.6/C9), revived as an ordered array of
/// `{id, name, executable, args}` records. A value in the old Electron shape
/// (`{available: {...}}`) fails to parse and degrades to "no profiles".
const SHELLS_KEY: &str = "shells";
/// Restart retention (F24): the working directory each terminal had at the
/// last app exit, keyed by terminal id. `lib.rs` captures it before the PTYs
/// are torn down; `create_terminal` reads it back so a restored tab reopens
/// where the user left it. A map of id → cwd; the key is absent when nothing
/// is stored (an empty map removes it, same posture as `shells`).
const TERMINAL_CWDS_KEY: &str = "terminalCwds";
const MIGRATION_MARKER: &str = "migratedFrom";
/// The Electron app's own config directory (`%APPDATA%\flexclaude-terminal`).
const ELECTRON_DIR: &str = "flexclaude-terminal";
/// The previous Tauri identifier's config directory
/// (`%APPDATA%\com.example.flexclaude-terminal` / `$XDG_CONFIG_HOME/
/// com.example.flexclaude-terminal`), before the rename to
/// `com.flexterm.app` (issue #16). Its document is this app's own format,
/// so it migrates wholesale, unlike the Electron file.
const PREVIOUS_TAURI_DIR: &str = "com.example.flexclaude-terminal";
/// Source label returned by [`load_document`] when neither `config.json`
/// nor `config.json.bak` is readable — the genuine-first-run signal.
const DEFAULTS_SOURCE: &str = "defaults";

/// Window geometry in **physical** pixels plus the scale factor at save time
/// (plan §2.5, R8). Field names match the Electron file so the layout is
/// drop-in; `scaleFactor` is the one key we add.
#[derive(Clone, Copy, Debug, PartialEq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Bounds {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    pub scale_factor: f64,
}

struct Inner {
    doc: Mutex<Map<String, Value>>,
    path: PathBuf,
    dirty: AtomicBool,
    /// Serialises disk writes: the writer thread and `flush()` (window hide,
    /// app exit) can otherwise write the same temp file concurrently and
    /// interleave into a corrupt document.
    write_lock: Mutex<()>,
    /// Successful disk writes, for the debounce test (M2 criterion 7).
    writes: AtomicUsize,
    /// True once the pre-overwrite backup has been taken (R14): a session
    /// preserves exactly one `.bak` — the config as first found.
    backup_done: AtomicBool,
}

pub struct Config {
    inner: Arc<Inner>,
    tx: mpsc::Sender<()>,
}

// Both fields are shared handles (`Arc` / `mpsc::Sender`), so cloning a
// `Config` shares the document and the writer — the quake animation thread
// needs one to flush bounds at the end of a hide slide.
impl Clone for Config {
    fn clone(&self) -> Self {
        Self {
            inner: Arc::clone(&self.inner),
            tx: self.tx.clone(),
        }
    }
}

impl Config {
    /// Reads the document, migrating from the previous Tauri config (or,
    /// failing that, the Electron app) on a genuine first run.
    /// Never fails: an unreadable or unwritable config degrades to in-memory.
    pub fn load(config_dir: &Path) -> Self {
        let electron_source = electron_config_path();
        let previous_tauri_dir = previous_tauri_dir();
        Self::load_with_source(
            config_dir,
            electron_source.as_deref(),
            previous_tauri_dir.as_deref(),
        )
    }

    /// The body of [`Config::load`] with the Electron migration source passed
    /// in, so tests stay hermetic: they pass `None` or a temp source file and
    /// never read the real user config (issue #27). The previous-Tauri
    /// source is likewise injected as its config *directory* (so its
    /// `terminal-history/` can be migrated too). Production resolves both
    /// sources from the environment in [`electron_config_path`] and
    /// [`previous_tauri_dir`].
    fn load_with_source(
        config_dir: &Path,
        electron_source: Option<&Path>,
        previous_tauri_dir: Option<&Path>,
    ) -> Self {
        let path = config_dir.join(FILE_NAME);
        let _ = fs::create_dir_all(config_dir);

        // R14 load order: config.json, then config.json.bak, then defaults.
        let (mut doc, source) = load_document(&path);
        crate::log::line(config_dir, &format!("config: loaded from {source}"));

        // Issue #16: the previous-Tauri migration runs only on a genuine
        // first run — no readable `config.json` and no readable
        // `config.json.bak`. An `app.log` alone (e.g. from the Wayland
        // refusal) does not count. A readable new config is never
        // overwritten by the old document; the Electron migration below
        // still runs for it while the marker is absent, as before.
        let genuine_first_run = source == DEFAULTS_SOURCE;
        let mut migrated_from: Option<PathBuf> = None;
        if genuine_first_run {
            if let Some(prev_dir) = previous_tauri_dir {
                if migrate_previous_tauri(&mut doc, prev_dir) {
                    crate::log::line(
                        config_dir,
                        &format!(
                            "config: migrated previous Tauri config from {}",
                            prev_dir.display()
                        ),
                    );
                    migrated_from = Some(prev_dir.join(FILE_NAME));
                }
                // History is independent of the config document's parse
                // success: a corrupt old `config.json` must not strand the
                // user's scrollback when falling back to Electron below.
                // Best-effort only — it must not fail startup or block
                // either config migration.
                if migrate_terminal_history(prev_dir, config_dir) > 0 {
                    crate::log::line(
                        config_dir,
                        &format!(
                            "config: migrated terminal history from {}",
                            prev_dir.join(crate::history::HISTORY_DIR).display()
                        ),
                    );
                }
            }
        }

        // Issue #27: one-time Electron migration, only while the marker is
        // absent. The merge is pure apart from reading the source file.
        if !doc.contains_key(MIGRATION_MARKER) {
            if let Some(old) = electron_source {
                if migrate_from_path(&mut doc, old) {
                    crate::log::line(
                        config_dir,
                        &format!("config: migrated layout/shells from {}", old.display()),
                    );
                    migrated_from = Some(old.to_path_buf());
                }
            }
        }

        let inner = Arc::new(Inner {
            doc: Mutex::new(doc),
            path,
            // A migration must reach disk without waiting for a later edit.
            dirty: AtomicBool::new(migrated_from.is_some()),
            write_lock: Mutex::new(()),
            writes: AtomicUsize::new(0),
            backup_done: AtomicBool::new(false),
        });

        let (tx, rx) = mpsc::channel();
        let writer = Arc::clone(&inner);
        let _ = std::thread::Builder::new()
            .name("config-writer".to_owned())
            .spawn(move || writer_thread(writer, rx));

        // Wake the writer immediately: marker + layout/shells are persisted on
        // the first run even if the user changes nothing else (issue #27).
        if migrated_from.is_some() {
            let _ = tx.send(());
        }

        Self { inner, tx }
    }

    pub fn get_bounds(&self) -> Option<Bounds> {
        let doc = self.inner.doc.lock().unwrap();
        doc.get("bounds")
            .and_then(|v| serde_json::from_value::<Bounds>(v.clone()).ok())
    }

    pub fn set_bounds(&self, bounds: Bounds) {
        {
            let mut doc = self.inner.doc.lock().unwrap();
            if let Ok(value) = serde_json::to_value(bounds) {
                doc.insert("bounds".to_owned(), value);
            }
        }
        self.mark_dirty();
    }

    /// The stored layout, exactly as saved — an opaque JSON value (plan §2.5).
    /// `None` when nothing is stored, which `load_layout` turns into a
    /// `{success:true}` with no `layoutJson` key (M2 criterion 5).
    pub fn get_layout(&self) -> Option<Value> {
        self.inner.doc.lock().unwrap().get(LAYOUT_KEY).cloned()
    }

    /// Store the layout verbatim. The renderer sends `model.toJson()` — a JSON
    /// object — and the document is mutated key by key, so `bounds`, `shells`
    /// and any future keys survive the rewrite (plan §2.5).
    pub fn set_layout(&self, layout: Value) {
        {
            let mut doc = self.inner.doc.lock().unwrap();
            doc.insert(LAYOUT_KEY.to_owned(), layout);
        }
        self.mark_dirty();
    }

    /// The named layout presets (plan §7 F10): a map of preset name → layout
    /// JSON object. A missing or non-object value degrades to an empty map.
    pub fn get_presets(&self) -> Map<String, Value> {
        self.inner
            .doc
            .lock()
            .unwrap()
            .get(PRESETS_KEY)
            .and_then(|v| v.as_object().cloned())
            .unwrap_or_default()
    }

    /// Store one preset under `name`, replacing any preset of the same name
    /// (map semantics — a duplicate save overwrites; the F10 decision).
    pub fn set_preset(&self, name: &str, layout: Value) {
        {
            let mut doc = self.inner.doc.lock().unwrap();
            let entry = doc
                .entry(PRESETS_KEY.to_owned())
                .or_insert_with(|| Value::Object(Map::new()));
            if !entry.is_object() {
                *entry = Value::Object(Map::new());
            }
            entry
                .as_object_mut()
                .expect("presets entry just normalised to an object")
                .insert(name.to_owned(), layout);
        }
        self.mark_dirty();
    }

    /// Remove one preset. Returns whether a preset was removed; marking dirty
    /// only on an actual change keeps the writer from waking for no-ops.
    pub fn delete_preset(&self, name: &str) -> bool {
        let removed = {
            let mut doc = self.inner.doc.lock().unwrap();
            doc.get_mut(PRESETS_KEY)
                .and_then(|v| v.as_object_mut())
                .map(|presets| presets.remove(name).is_some())
                .unwrap_or(false)
        };
        if removed {
            self.mark_dirty();
        }
        removed
    }

    /// The application preferences, with defaults for anything missing (plan
    /// §7 backlog, D23). A corrupt `settings` value degrades to defaults
    /// rather than breaking the app.
    pub fn get_settings(&self) -> Settings {
        let doc = self.inner.doc.lock().unwrap();
        doc.get(SETTINGS_KEY)
            .and_then(|v| serde_json::from_value::<Settings>(v.clone()).ok())
            .map(Settings::normalize)
            .unwrap_or_default()
    }

    /// Store the full settings document. Persisted through the same debounced
    /// writer as `layout`/`bounds` — one atomic file, three keys.
    pub fn set_settings(&self, settings: &Settings) {
        {
            let mut doc = self.inner.doc.lock().unwrap();
            if let Ok(value) = serde_json::to_value(settings) {
                doc.insert(SETTINGS_KEY.to_owned(), value);
            }
        }
        self.mark_dirty();
    }

    /// F11: the stored user shell profiles, in order. A missing, corrupt, or
    /// old-Electron-shaped `shells` value degrades to an empty list rather
    /// than breaking startup (same posture as `get_settings`).
    pub fn get_custom_shells(&self) -> Vec<CustomShell> {
        self.inner
            .doc
            .lock()
            .unwrap()
            .get(SHELLS_KEY)
            .and_then(|v| serde_json::from_value::<Vec<CustomShell>>(v.clone()).ok())
            .unwrap_or_default()
    }

    /// F11: replace the whole profile list. An empty list removes the key, so
    /// a config the user never touched keeps reading as `shells: ABSENT`.
    pub fn set_custom_shells(&self, shells: &[CustomShell]) {
        {
            let mut doc = self.inner.doc.lock().unwrap();
            if shells.is_empty() {
                doc.remove(SHELLS_KEY);
            } else if let Ok(value) = serde_json::to_value(shells) {
                doc.insert(SHELLS_KEY.to_owned(), value);
            }
        }
        self.mark_dirty();
    }

    /// Restart retention (F24): the cwd a terminal reported at the last app
    /// exit. `None` when the terminal never reported one (a shell with no cwd
    /// hook, or before its first prompt) or nothing is stored.
    pub fn get_terminal_cwd(&self, id: &str) -> Option<String> {
        let doc = self.inner.doc.lock().unwrap();
        doc.get(TERMINAL_CWDS_KEY)?
            .get(id)?
            .as_str()
            .map(|s| s.to_owned())
    }

    /// Restart retention (F24): replace the whole cwd map. An empty list
    /// removes the key, so a config with no terminals keeps reading as
    /// `terminalCwds: ABSENT` rather than `terminalCwds: {}`.
    pub fn set_terminal_cwds(&self, cwds: Vec<(String, String)>) {
        {
            let mut doc = self.inner.doc.lock().unwrap();
            if cwds.is_empty() {
                doc.remove(TERMINAL_CWDS_KEY);
            } else {
                let mut value = Map::new();
                for (id, cwd) in cwds {
                    value.insert(id, Value::String(cwd));
                }
                doc.insert(TERMINAL_CWDS_KEY.to_owned(), Value::Object(value));
            }
        }
        self.mark_dirty();
    }

    /// Forced write, for window hide and process exit. Bypasses the debounce.
    ///
    /// `write_lock` is taken **before** claiming `dirty`, exactly like the
    /// writer thread: if the writer already claimed a change and is writing,
    /// waiting for the lock means that write has completed; only then is the
    /// `dirty` check conclusive. A completed `flush()` therefore guarantees
    /// every change made before the call is on disk (issue #27 review).
    pub fn flush(&self) {
        let _guard = self.inner.write_lock.lock().unwrap();
        if !self.inner.dirty.swap(false, Ordering::SeqCst) {
            return;
        }
        backup_once(&self.inner.path, &self.inner.backup_done);
        let value = self.serialize();
        match write_atomic(&self.inner.path, &value) {
            Ok(()) => {
                self.inner.writes.fetch_add(1, Ordering::SeqCst);
            }
            Err(e) => eprintln!("config flush failed: {e}"),
        }
    }

    /// Successful disk writes so far (M2 criterion 7 counts these). Used by
    /// the debounce test; kept out of the production surface deliberately.
    #[allow(dead_code)]
    pub fn write_count(&self) -> usize {
        self.inner.writes.load(Ordering::SeqCst)
    }

    fn mark_dirty(&self) {
        self.inner.dirty.store(true, Ordering::SeqCst);
        // Wake the writer; a full channel just means one is already pending.
        let _ = self.tx.send(());
    }

    fn serialize(&self) -> Value {
        let doc = self.inner.doc.lock().unwrap();
        Value::Object(doc.clone())
    }
}

fn writer_thread(inner: Arc<Inner>, rx: mpsc::Receiver<()>) {
    // Time of the last disk write; `None` until the first one, so the very
    // first change is written without waiting.
    let mut last_write: Option<Instant> = None;

    loop {
        // A timeout with nothing dirty is a no-op, so the thread is idle most
        // of the time and still picks up a `mark_dirty` that raced the send.
        // The signal alone must NOT trigger a write, though: every `mark_dirty`
        // signals, so writing on signal would make a rewrite storm (an editor
        // keystroke, a spreadsheet op) write once per rewrite. The rate limit
        // below is what enforces the debounce (M2 criterion 7).
        //
        // A disconnected channel means every `Config` handle is gone: write
        // out any final dirty document (a dropped handle's pending change is
        // still persisted) and stop, instead of spinning forever.
        let disconnected = matches!(
            rx.recv_timeout(WRITE_INTERVAL),
            Err(mpsc::RecvTimeoutError::Disconnected)
        );

        if !inner.dirty.load(Ordering::SeqCst) {
            if disconnected {
                break;
            }
            continue;
        }

        // Never write twice within WRITE_INTERVAL: a storm of rewrites
        // coalesces into one write per interval.
        if let Some(t) = last_write {
            let since = t.elapsed();
            if since < WRITE_INTERVAL {
                std::thread::sleep(WRITE_INTERVAL - since);
            }
        }

        // `write_lock` first, then `dirty`, then `backup_once`/`doc`: the same
        // lock order as `flush`, so a concurrent flush can never observe
        // `dirty == false` while this thread has claimed a change it has not
        // written yet. The claim + write must be atomic under the lock.
        let wrote = {
            let _guard = inner.write_lock.lock().unwrap();
            if inner.dirty.swap(false, Ordering::SeqCst) {
                backup_once(&inner.path, &inner.backup_done);
                let value = {
                    let doc = inner.doc.lock().unwrap();
                    Value::Object(doc.clone())
                };
                match write_atomic(&inner.path, &value) {
                    Ok(()) => {
                        inner.writes.fetch_add(1, Ordering::SeqCst);
                    }
                    Err(e) => eprintln!("config write failed: {e}"),
                }
                true
            } else {
                false
            }
        };
        // A flush may have taken the lock first and written this change while
        // we waited; only a write this thread actually performed counts as
        // the last write for the debounce interval.
        if wrote {
            last_write = Some(Instant::now());
        }

        if disconnected {
            break;
        }
    }
}

/// Reads `path` as a JSON object. `None` when the file is missing,
/// unreadable, or not an object — any of which mean "this file cannot seed
/// the document".
fn read_doc(path: &Path) -> Option<Map<String, Value>> {
    let bytes = fs::read(path).ok()?;
    match serde_json::from_slice::<Value>(&bytes) {
        Ok(Value::Object(map)) => Some(map),
        _ => None,
    }
}

/// R14 load order: `config.json`, then `config.json.bak`, then an empty
/// document (which `Settings`/layout accessors turn into defaults). Returns
/// the document plus a source label for the startup log.
fn load_document(path: &Path) -> (Map<String, Value>, &'static str) {
    if let Some(doc) = read_doc(path) {
        return (doc, FILE_NAME);
    }
    if let Some(doc) = read_doc(&path.with_file_name(BACKUP_FILE_NAME)) {
        return (doc, BACKUP_FILE_NAME);
    }
    (Map::new(), DEFAULTS_SOURCE)
}

/// R14: before the first overwrite of a session, preserve the config as
/// found — `config.json` → `config.json.bak`. Exactly once per session: a
/// later write never rotates the backup away. A missing source is a no-op
/// (nothing to back up yet); any other copy error is logged and retried on
/// the next write. Called under `write_lock`, before `write_atomic`.
fn backup_once(path: &Path, done: &AtomicBool) {
    if done.load(Ordering::SeqCst) {
        return;
    }
    let backup = path.with_file_name(BACKUP_FILE_NAME);
    match fs::copy(path, &backup) {
        Ok(_) => done.store(true, Ordering::SeqCst),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            // Nothing on disk yet: nothing to back up.
            done.store(true, Ordering::SeqCst);
        }
        Err(e) => eprintln!("config backup failed ({} -> {:?}): {e}", path.display(), backup),
    }
}

/// Temp file in the same directory, then `std::fs::rename` — which maps to
/// `MoveFileExW` with replace-existing semantics on Windows (plan §2.5, M1
/// criterion 7 asserts this in `rename_overwrites_an_existing_file`).
fn write_atomic(path: &Path, value: &Value) -> std::io::Result<()> {
    let bytes = serde_json::to_vec_pretty(value)?;
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, &bytes)?;
    fs::rename(&tmp, path)?;
    Ok(())
}

/// Where the Electron app keeps its config.
///
/// Windows: `%APPDATA%\flexclaude-terminal\config.json` (unchanged). `None`
/// when `APPDATA` is absent.
#[cfg(windows)]
fn electron_config_path() -> Option<PathBuf> {
    let appdata = std::env::var_os("APPDATA")?;
    Some(PathBuf::from(appdata).join(ELECTRON_DIR).join(FILE_NAME))
}

/// Unix (issue #27): `$XDG_CONFIG_HOME/flexclaude-terminal/config.json` when
/// `XDG_CONFIG_HOME` is set and non-empty, else
/// `$HOME/.config/flexclaude-terminal/config.json`. No `APPDATA` needed.
#[cfg(not(windows))]
fn electron_config_path() -> Option<PathBuf> {
    let xdg = std::env::var_os("XDG_CONFIG_HOME");
    let home = std::env::var_os("HOME");
    electron_config_path_in(xdg.as_deref(), home.as_deref())
}

/// Where the previous Tauri app kept its config directory.
///
/// Windows: `%APPDATA%\com.example.flexclaude-terminal` (unchanged). `None`
/// when `APPDATA` is absent.
#[cfg(windows)]
fn previous_tauri_dir() -> Option<PathBuf> {
    let appdata = std::env::var_os("APPDATA")?;
    Some(PathBuf::from(appdata).join(PREVIOUS_TAURI_DIR))
}

/// Unix (issue #16): `$XDG_CONFIG_HOME/com.example.flexclaude-terminal`
/// when `XDG_CONFIG_HOME` is set and non-empty, else
/// `$HOME/.config/com.example.flexclaude-terminal`. Mirrors
/// [`electron_config_path`]'s resolution.
#[cfg(not(windows))]
fn previous_tauri_dir() -> Option<PathBuf> {
    let xdg = std::env::var_os("XDG_CONFIG_HOME");
    let home = std::env::var_os("HOME");
    previous_tauri_dir_in(xdg.as_deref(), home.as_deref())
}

/// Unix: an XDG/HOME directory is usable only when non-empty and absolute —
/// the XDG spec says a relative value must be treated as unset.
#[cfg(not(windows))]
fn usable_env_dir(value: Option<&std::ffi::OsStr>) -> Option<&Path> {
    let value = value.filter(|value| !value.is_empty())?;
    let path = Path::new(value);
    if path.is_absolute() { Some(path) } else { None }
}

/// Unix: the config base shared by both migration sources —
/// `$XDG_CONFIG_HOME` when usable, else `$HOME/.config`.
#[cfg(not(windows))]
fn unix_config_base_in(
    xdg_config_home: Option<&std::ffi::OsStr>,
    home: Option<&std::ffi::OsStr>,
) -> Option<PathBuf> {
    match usable_env_dir(xdg_config_home) {
        Some(xdg) => Some(xdg.to_path_buf()),
        None => usable_env_dir(home).map(|home| home.join(".config")),
    }
}

/// Pure Unix XDG/HOME resolution for the Electron config source; the caller
/// injects the environment values so tests need no env mutation. A relative
/// `XDG_CONFIG_HOME` falls back to `$HOME/.config`; a relative `HOME` (or
/// none) yields `None` unless XDG is usable.
#[cfg(not(windows))]
fn electron_config_path_in(
    xdg_config_home: Option<&std::ffi::OsStr>,
    home: Option<&std::ffi::OsStr>,
) -> Option<PathBuf> {
    unix_config_base_in(xdg_config_home, home)
        .map(|base| base.join(ELECTRON_DIR).join(FILE_NAME))
}

/// Pure Unix XDG/HOME resolution for the previous-Tauri config directory;
/// the caller injects the environment values so tests need no env mutation.
/// The same absolute/non-empty rules as [`electron_config_path_in`].
#[cfg(not(windows))]
fn previous_tauri_dir_in(
    xdg_config_home: Option<&std::ffi::OsStr>,
    home: Option<&std::ffi::OsStr>,
) -> Option<PathBuf> {
    unix_config_base_in(xdg_config_home, home)
        .map(|base| base.join(PREVIOUS_TAURI_DIR))
}

/// Copies the user's existing Electron `layout`/`shells` across so M2 finds
/// them on first run (plan §2.5, issue #27).
///
/// Only `layout` and `shells` are copied, and only when the Electron file has
/// them; every unrelated key already in `doc` survives. `bounds` is
/// deliberately **not** migrated: Electron stores device-independent pixels
/// (`windowUtils.js:13-38`) while this app stores physical pixels plus a scale
/// factor, so importing them verbatim would put the window at the wrong size
/// on a scaled display. M3 does that conversion properly. On success the
/// `migratedFrom` marker is set (once present it prevents any re-migration);
/// `false` (missing/unreadable/non-object source) leaves `doc` untouched.
fn migrate_from_path(doc: &mut Map<String, Value>, source: &Path) -> bool {
    let Ok(bytes) = fs::read(source) else {
        return false;
    };
    let Ok(Value::Object(old_doc)) = serde_json::from_slice::<Value>(&bytes) else {
        return false;
    };

    for key in ["layout", "shells"] {
        if let Some(value) = old_doc.get(key) {
            doc.insert((*key).to_owned(), value.clone());
        }
    }
    doc.insert(
        MIGRATION_MARKER.to_owned(),
        Value::String(ELECTRON_DIR.to_owned()),
    );
    true
}

/// Copies the whole previous-Tauri document across on a genuine first run
/// (issue #16). The source is this app's own format, so unlike the Electron
/// file every key is valid verbatim — `bounds`, `layout`, `settings`,
/// `presets`, `shells`, `terminalCwds`, and anything else the old document
/// carries. The document is replaced wholesale (the caller only invokes
/// this when `doc` is the empty defaults document), and `migratedFrom` is
/// set to the previous Tauri identifier — overwriting any marker the old
/// document already carried, since the marker records the immediate
/// source. `false` (missing/unreadable/non-object source) leaves `doc`
/// untouched, so the caller can fall back to the Electron migration.
fn migrate_previous_tauri(doc: &mut Map<String, Value>, source_dir: &Path) -> bool {
    let Some(old_doc) = read_doc(&source_dir.join(FILE_NAME)) else {
        return false;
    };
    *doc = old_doc;
    doc.insert(
        MIGRATION_MARKER.to_owned(),
        Value::String(PREVIOUS_TAURI_DIR.to_owned()),
    );
    true
}

/// Copies `terminal-history/*.json` from the previous Tauri config directory
/// into the new config dir's history directory, best-effort (issue #16).
///
/// Only when the new history directory is absent or empty — an existing
/// non-empty history is the user's current data and is never touched.
/// Regular `*.json` files only; a file already present at the destination
/// is never overwritten, and per-file failures are skipped. Returns the
/// number of files copied. The caller gates this on a genuine first run.
fn migrate_terminal_history(source_dir: &Path, config_dir: &Path) -> usize {
    let source_history = source_dir.join(crate::history::HISTORY_DIR);
    let target_history = config_dir.join(crate::history::HISTORY_DIR);

    if fs::read_dir(&target_history)
        .map(|mut entries| entries.next().is_some())
        .unwrap_or(false)
    {
        return 0;
    }
    let Ok(entries) = fs::read_dir(&source_history) else {
        return 0;
    };
    // Collect first, then create the target: a second call then sees a
    // non-empty target and copies nothing, and a source/target alias
    // (never in practice) no-ops through the per-file existence check.
    let mut files: Vec<PathBuf> = Vec::new();
    for entry in entries.flatten() {
        let is_json_file = entry.file_type().map(|t| t.is_file()).unwrap_or(false)
            && entry
                .path()
                .extension()
                .is_some_and(|ext| ext == "json");
        if is_json_file {
            files.push(entry.path());
        }
    }
    if files.is_empty() || fs::create_dir_all(&target_history).is_err() {
        return 0;
    }
    let mut copied = 0;
    for file in files {
        let Some(name) = file.file_name() else {
            continue;
        };
        let dest = target_history.join(name);
        if dest.exists() {
            continue;
        }
        if fs::copy(&file, &dest).is_ok() {
            copied += 1;
        }
    }
    copied
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Poll for a file to appear (up to ~3 s). `flush()` is now durable
    /// (write_lock covers the dirty claim + write in both paths), so this is
    /// only needed for files written asynchronously by the writer thread or
    /// the backup; tests that read a file pre-seeded in the temp dir use
    /// [`wait_for_json`] with an expected-content predicate instead, because
    /// mere existence would accept the stale seed.
    fn wait_for_file(path: &Path) -> Vec<u8> {
        for _ in 0..300 {
            if let Ok(bytes) = fs::read(path) {
                return bytes;
            }
            std::thread::sleep(Duration::from_millis(10));
        }
        fs::read(path).unwrap_or_else(|e| panic!("{} never appeared: {e}", path.display()))
    }

    /// Issue #27: pre-seed the migration marker so a `Config::load` in a temp
    /// dir is hermetic — it can never fall through to the real user Electron
    /// config at `~/.config/flexclaude-terminal/config.json` / `%APPDATA%`.
    fn seed_migration_marker(dir: &Path) {
        fs::create_dir_all(dir).unwrap();
        fs::write(
            dir.join(FILE_NAME),
            serde_json::to_vec_pretty(&serde_json::json!({ MIGRATION_MARKER: ELECTRON_DIR }))
                .unwrap(),
        )
        .unwrap();
    }

    /// Poll a JSON document until `pred` accepts it (up to ~3 s) and return
    /// the accepted value. Used to observe the writer thread without `flush`
    /// and, after a `flush`, to match the expected content rather than mere
    /// file existence (a seeded `config.json` may already exist).
    fn wait_for_json(path: &Path, pred: impl Fn(&Value) -> bool) -> Value {
        let deadline = Instant::now() + Duration::from_secs(3);
        loop {
            if let Ok(bytes) = fs::read(path) {
                if let Ok(value) = serde_json::from_slice::<Value>(&bytes) {
                    if pred(&value) {
                        return value;
                    }
                }
            }
            assert!(
                Instant::now() < deadline,
                "{} never reached the expected document",
                path.display()
            );
            std::thread::sleep(Duration::from_millis(10));
        }
    }

    fn unique_test_dir(tag: &str) -> PathBuf {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!(
            "fct-config-{tag}-{}-{nanos}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    /// M1 criterion 7: renaming over an existing file must succeed and leave
    /// the new content, with no temp file behind.
    #[test]
    fn rename_overwrites_an_existing_file() {
        let dir = std::env::temp_dir().join(format!("fct-rename-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();

        let path = dir.join(FILE_NAME);
        fs::write(&path, b"pre-existing content that must be replaced").unwrap();

        let value = serde_json::json!({ "bounds": { "x": 1, "y": 2 } });
        write_atomic(&path, &value).unwrap();

        let after = fs::read(&path).unwrap();
        assert_eq!(serde_json::from_slice::<Value>(&after).unwrap(), value);
        assert!(
            !path.with_extension("json.tmp").exists(),
            "temp file was left behind"
        );

        fs::remove_dir_all(&dir).ok();
    }

    /// M2 criterion 7: 200 rewrites in 10 s produce at most 40 disk writes
    /// (the 260 ms rate limit allows at most floor(10 s / 260 ms) + 1 = 39
    /// during the storm) and the file is never truncated — a reader thread
    /// parses it continuously while the storm runs.
    #[test]
    fn rewrite_storms_coalesce_and_never_truncate_the_file() {
        let dir = std::env::temp_dir().join(format!("fct-debounce-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        seed_migration_marker(&dir);

        let config = Config::load(&dir);
        let path = dir.join(FILE_NAME);

        // Reader: every read of an existing file must be complete JSON. An
        // atomic temp+rename can only ever expose the old or the new document.
        let reader_done = Arc::new(AtomicBool::new(false));
        let reader_failures = Arc::new(AtomicUsize::new(0));
        let reader_reads = Arc::new(AtomicUsize::new(0));
        {
            let done = Arc::clone(&reader_done);
            let failures = Arc::clone(&reader_failures);
            let reads = Arc::clone(&reader_reads);
            let reader_path = path.clone();
            std::thread::spawn(move || {
                while !done.load(Ordering::SeqCst) {
                    match fs::read(&reader_path) {
                        Ok(bytes) => {
                            reads.fetch_add(1, Ordering::SeqCst);
                            if bytes.is_empty()
                                || !matches!(
                                    serde_json::from_slice::<Value>(&bytes),
                                    Ok(Value::Object(_))
                                )
                            {
                                failures.fetch_add(1, Ordering::SeqCst);
                            }
                        }
                        // The file legitimately does not exist until the first
                        // debounced write lands.
                        Err(_) => {}
                    }
                    std::thread::sleep(Duration::from_millis(2));
                }
            });
        }

        // 200 rewrites paced at exactly 50 ms (absolute deadlines, so no
        // drift): the storm spans ~10 s, like the criterion describes.
        const REWRITES: usize = 200;
        let start = Instant::now();
        let last = serde_json::json!({ "layout": {"global":{}}, "rewrite": REWRITES - 1 });
        for i in 0..REWRITES {
            let target = start + Duration::from_millis(50 * i as u64);
            while Instant::now() < target {
                std::thread::sleep(Duration::from_millis(4));
            }
            config.set_layout(serde_json::json!({ "layout": {"global":{}}, "rewrite": i }));
        }
        let storm = start.elapsed();

        // Let the writer drain, then force any straggler to disk.
        std::thread::sleep(Duration::from_millis(600));
        config.flush();

        reader_done.store(true, Ordering::SeqCst);
        std::thread::sleep(Duration::from_millis(50));

        let writes = config.write_count();
        assert!(
            writes <= 40,
            "debounce failed: {writes} disk writes for {REWRITES} rewrites over {storm:?}"
        );
        assert_eq!(
            reader_failures.load(Ordering::SeqCst),
            0,
            "the config file was observed truncated or corrupt"
        );
        assert!(
            reader_reads.load(Ordering::SeqCst) > 10,
            "the reader thread never saw the file"
        );

        let final_doc = wait_for_json(&path, |doc| doc.get("layout") == Some(&last));
        assert_eq!(final_doc["layout"], last, "the final write lost the last rewrite");

        fs::remove_dir_all(&dir).ok();
    }

    /// The layout key is named exactly like the Electron file's, and the value
    /// round-trips verbatim — an object, not a string (AGENTS.md IPC
    /// contract, M2 criterion 3).
    #[test]
    fn layout_round_trips_verbatim_under_the_electron_key_name() {
        let dir = std::env::temp_dir().join(format!("fct-layout-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        seed_migration_marker(&dir);

        let config = Config::load(&dir);

        // An editor tab's config, as App.jsx saves it: object, with
        // editorContent + editorLanguage (M2 criterion 3).
        let layout = serde_json::json!({
            "global": {},
            "borders": [],
            "layout": {
                "type": "row",
                "children": [{
                    "type": "tabset",
                    "children": [{
                        "type": "tab",
                        "id": "editor-2",
                        "name": "Editor 2",
                        "component": "editor",
                        "config": {
                            "editorContent": "console.log('hi');\n",
                            "editorLanguage": "javascript"
                        }
                    }]
                }]
            }
        });
        config.set_layout(layout.clone());
        assert_eq!(config.get_layout().unwrap(), layout);

        // Nothing else is disturbed: the document is mutated key by key.
        config.set_bounds(Bounds {
            x: 0,
            y: 0,
            width: 2560,
            height: 720,
            scale_factor: 1.0,
        });
        assert_eq!(config.get_layout().unwrap(), layout);
        assert!(config.get_bounds().is_some());

        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn bounds_round_trip_through_the_document() {
        let bounds = Bounds {
            x: -1920,
            y: 40,
            width: 2560,
            height: 720,
            scale_factor: 1.5,
        };
        let mut doc = Map::new();
        doc.insert("bounds".to_owned(), serde_json::to_value(bounds).unwrap());

        let restored: Bounds =
            serde_json::from_value(doc.get("bounds").unwrap().clone()).unwrap();
        assert_eq!(restored, bounds);

        // The key name on the wire is the Electron one.
        assert!(doc["bounds"].get("scaleFactor").is_some());
    }

    /// Presets (F10) live under their own key of the same opaque document:
    /// they round-trip verbatim, a duplicate name overwrites (the F10
    /// decision), delete is idempotent, and `layout`/`bounds` are untouched.
    #[test]
    fn presets_round_trip_and_overwrite_on_duplicate_name() {
        let dir = std::env::temp_dir().join(format!("fct-presets-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        seed_migration_marker(&dir);

        let config = Config::load(&dir);
        assert!(config.get_presets().is_empty());

        let first = serde_json::json!({ "global": {}, "marker": "first" });
        config.set_preset("work", first.clone());
        assert_eq!(config.get_presets()["work"], first);

        // Duplicate name: overwrite, not append or reject.
        let second = serde_json::json!({ "global": {}, "marker": "second" });
        config.set_preset("work", second.clone());
        assert_eq!(config.get_presets().len(), 1);
        assert_eq!(config.get_presets()["work"], second);

        // Other keys survive; delete removes exactly one name.
        config.set_layout(serde_json::json!({ "global": {} }));
        config.set_preset("home", serde_json::json!({ "global": {} }));
        assert!(config.delete_preset("work"));
        assert!(!config.delete_preset("work"), "second delete is a no-op");
        assert_eq!(config.get_presets().len(), 1);
        assert_eq!(config.get_layout(), Some(serde_json::json!({ "global": {} })));

        // The debounced writer plus flush lands it on disk under `presets`,
        // and a fresh load (app restart) sees the same map.
        config.flush();
        let doc = wait_for_json(&dir.join(FILE_NAME), |doc| {
            doc.get(PRESETS_KEY).and_then(|p| p.get("home")).is_some()
        });
        assert_eq!(doc[PRESETS_KEY]["home"], serde_json::json!({ "global": {} }));
        let reopened = Config::load(&dir);
        assert_eq!(reopened.get_presets().len(), 1);

        fs::remove_dir_all(&dir).ok();
    }

    /// Settings live under their own key of the same opaque document
    /// (D23): they round-trip through the atomic writer and never disturb
    /// `layout`/`bounds`. A corrupt value degrades to defaults.
    #[test]
    fn settings_round_trip_and_leave_other_keys_alone() {
        let dir = std::env::temp_dir().join(format!("fct-settings-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        seed_migration_marker(&dir);

        let config = Config::load(&dir);

        // Fresh document: defaults.
        let settings = config.get_settings();
        assert_eq!(settings.font_size, 14);
        assert_eq!(settings.quake_shortcut, "alt+`");

        // Change one field, persist, re-read.
        let mut patched = settings.clone();
        patched.font_size = 18;
        patched.default_shell = Some("powershell".to_owned());
        config.set_settings(&patched);

        let restored = config.get_settings();
        assert_eq!(restored.font_size, 18);
        assert_eq!(restored.default_shell.as_deref(), Some("powershell"));
        assert_eq!(restored.theme, settings.theme);

        // The debounced writer plus flush lands it on disk under `settings`.
        // Wait for the expected content: the pre-seeded marker file already
        // exists, so a bare existence check could read the stale seed.
        config.flush();
        let doc = wait_for_json(&dir.join(FILE_NAME), |doc| {
            doc.get(SETTINGS_KEY)
                .and_then(|s| s.get("fontSize"))
                .and_then(Value::as_u64)
                == Some(18)
        });
        assert_eq!(doc[SETTINGS_KEY]["fontSize"], 18);

        // A fresh load (app restart) sees the persisted settings.
        let reopened = Config::load(&dir);
        assert_eq!(reopened.get_settings().font_size, 18);

        // A corrupt value degrades to defaults instead of breaking startup.
        {
            let mut doc = config.inner.doc.lock().unwrap();
            doc.insert(
                SETTINGS_KEY.to_owned(),
                serde_json::json!({ "fontFamily": 42, "font_size": "big" }),
            );
        }
        let degraded = config.get_settings();
        assert_eq!(degraded.font_family, Settings::default().font_family);
        assert_eq!(degraded.font_size, 14);

        fs::remove_dir_all(&dir).ok();
    }

    /// R14 write side: the first successful write of a session preserves the
    /// config it replaces as `config.json.bak`; later writes never rotate the
    /// backup away.
    #[test]
    fn first_write_backs_up_the_replaced_config_once() {
        let dir = std::env::temp_dir().join(format!("fct-bak-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();

        // A config as a previous session left it, migration already done.
        let original = serde_json::json!({
            MIGRATION_MARKER: ELECTRON_DIR,
            "layout": { "generation": "original" }
        });
        fs::write(dir.join(FILE_NAME), serde_json::to_vec_pretty(&original).unwrap()).unwrap();

        let config = Config::load(&dir);
        config.set_layout(serde_json::json!({ "generation": "first" }));
        config.flush();

        let backup = dir.join(BACKUP_FILE_NAME);
        let backed: Value = serde_json::from_slice(&wait_for_file(&backup)).unwrap();
        assert_eq!(
            backed["layout"]["generation"], "original",
            "the backup did not capture the config as first found"
        );

        // A second write must not replace the backup.
        config.set_layout(serde_json::json!({ "generation": "second" }));
        config.flush();
        let backed: Value = serde_json::from_slice(&fs::read(&backup).unwrap()).unwrap();
        assert_eq!(backed["layout"]["generation"], "original");

        fs::remove_dir_all(&dir).ok();
    }

    /// R14 load side: `config.json` → `config.json.bak` → defaults, and the
    /// choice is logged (tested via the source label `load_document` returns).
    #[test]
    fn load_falls_back_to_backup_then_defaults() {
        let dir = std::env::temp_dir().join(format!("fct-fallback-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let path = dir.join(FILE_NAME);

        // Healthy config.json wins over a stale backup.
        fs::write(&path, br#"{ "layout": "live" }"#).unwrap();
        fs::write(dir.join(BACKUP_FILE_NAME), br#"{ "layout": "stale" }"#).unwrap();
        let (doc, source) = load_document(&path);
        assert_eq!(source, FILE_NAME);
        assert_eq!(doc["layout"], "live");

        // Corrupt config.json recovers from the backup.
        fs::write(&path, b"{ not json").unwrap();
        let (doc, source) = load_document(&path);
        assert_eq!(source, BACKUP_FILE_NAME);
        assert_eq!(doc["layout"], "stale");

        // Both unreadable: an empty document (accessors then serve defaults).
        fs::write(dir.join(BACKUP_FILE_NAME), b"also not json").unwrap();
        let (doc, source) = load_document(&path);
        assert_eq!(source, "defaults");
        assert!(doc.is_empty());

        // End to end through `Config::load` (marker present so the Electron
        // migration stays out of the way): the recovered layout is served.
        let recovered = serde_json::json!({
            MIGRATION_MARKER: ELECTRON_DIR,
            "layout": { "generation": "backup" }
        });
        fs::write(&path, b"{ not json").unwrap();
        fs::write(
            dir.join(BACKUP_FILE_NAME),
            serde_json::to_vec_pretty(&recovered).unwrap(),
        )
        .unwrap();
        let config = Config::load(&dir);
        assert_eq!(config.get_layout(), Some(recovered["layout"].clone()));

        fs::remove_dir_all(&dir).ok();
    }

    /// F11: custom shell profiles round-trip through the `shells` key; an
    /// empty list removes the key; an old-Electron-shaped value degrades to
    /// an empty list instead of breaking startup.
    #[test]
    fn custom_shells_round_trip_and_degrade() {
        let dir = std::env::temp_dir().join(format!("fct-shells-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();

        // Marker present so the Electron migration stays out of the way, and
        // the old Electron shape pre-seeded: it must not poison the load.
        let path = dir.join(FILE_NAME);
        fs::write(
            &path,
            serde_json::to_vec_pretty(&serde_json::json!({
                MIGRATION_MARKER: ELECTRON_DIR,
                SHELLS_KEY: { "available": { "cmd": { "name": "old" } } }
            }))
            .unwrap(),
        )
        .unwrap();
        let config = Config::load(&dir);
        assert!(config.get_custom_shells().is_empty());

        // Round trip.
        let profiles = vec![CustomShell {
            id: "custom-1".to_owned(),
            name: "Git Bash".to_owned(),
            executable: "bash.exe".to_owned(),
            args: vec!["--login".to_owned()],
        }];
        config.set_custom_shells(&profiles);
        assert_eq!(config.get_custom_shells(), profiles);

        // Empty list removes the key.
        config.set_custom_shells(&[]);
        assert!(config.get_custom_shells().is_empty());
        assert!(config
            .inner
            .doc
            .lock()
            .unwrap()
            .get(SHELLS_KEY)
            .is_none());

        fs::remove_dir_all(&dir).ok();
    }

    /// Restart retention (F24): the `terminalCwds` map round-trips through the
    /// atomic writer, an empty map removes the key, and a fresh load (the app
    /// restart) sees the persisted cwds.
    #[test]
    fn terminal_cwds_round_trip_and_empty_removes_the_key() {
        let dir = std::env::temp_dir().join(format!("fct-cwds-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        // Pre-seed the migration marker so the Electron migration stays out of
        // the way (same posture as the custom-shells test).
        fs::write(
            dir.join(FILE_NAME),
            serde_json::to_vec_pretty(&serde_json::json!({ MIGRATION_MARKER: ELECTRON_DIR }))
                .unwrap(),
        )
        .unwrap();
        let config = Config::load(&dir);

        // Nothing stored yet.
        assert_eq!(config.get_terminal_cwd("terminal-1"), None);

        // Two terminals report cwds (a Windows path and a WSL Linux path);
        // they round-trip and survive a reload.
        config.set_terminal_cwds(vec![
            ("terminal-1".to_owned(), "C:/Users/test".to_owned()),
            ("terminal-2".to_owned(), "/home/test".to_owned()),
        ]);
        assert_eq!(
            config.get_terminal_cwd("terminal-1").as_deref(),
            Some("C:/Users/test")
        );
        assert_eq!(
            config.get_terminal_cwd("terminal-2").as_deref(),
            Some("/home/test")
        );
        assert_eq!(config.get_terminal_cwd("terminal-3"), None);

        // Other keys are untouched by a cwd write.
        config.set_layout(serde_json::json!({ "global": {} }));
        assert_eq!(
            config.get_terminal_cwd("terminal-1").as_deref(),
            Some("C:/Users/test")
        );

        // The debounced writer plus flush lands it on disk; a fresh load (the
        // app restart) sees the persisted cwds.
        config.flush();
        let doc = wait_for_json(&dir.join(FILE_NAME), |doc| {
            doc.get(TERMINAL_CWDS_KEY).is_some()
        });
        assert_eq!(doc[TERMINAL_CWDS_KEY]["terminal-1"], "C:/Users/test");
        let reopened = Config::load(&dir);
        assert_eq!(
            reopened.get_terminal_cwd("terminal-2").as_deref(),
            Some("/home/test")
        );

        // An empty list removes the key entirely.
        config.set_terminal_cwds(vec![]);
        assert_eq!(config.get_terminal_cwd("terminal-1"), None);
        assert!(config
            .inner
            .doc
            .lock()
            .unwrap()
            .get(TERMINAL_CWDS_KEY)
            .is_none());

        fs::remove_dir_all(&dir).ok();
    }

    // ── issue #27: Electron config migration (Unix XDG + pure merge) ───────

    /// The merge copies `layout` and `shells` only when the Electron file has
    /// them, never `bounds`, sets `migratedFrom`, and returns `true`.
    #[test]
    fn migrate_from_path_copies_layout_and_shells_without_bounds() {
        let dir = unique_test_dir("migrate-merge");
        let source = dir.join("electron-config.json");
        let layout = serde_json::json!({
            "global": {},
            "layout": { "type": "row", "children": [] }
        });
        let shells = serde_json::json!([
            { "id": "custom-1", "name": "My Shell", "executable": "/bin/sh", "args": [] }
        ]);
        fs::write(
            &source,
            serde_json::to_vec_pretty(&serde_json::json!({
                "layout": layout,
                "shells": shells,
                "bounds": { "x": 0, "y": 0, "width": 2560, "height": 720, "scaleFactor": 1.0 },
                "desktopOnly": true
            }))
            .unwrap(),
        )
        .unwrap();

        let mut doc = Map::new();
        assert!(migrate_from_path(&mut doc, &source));
        assert_eq!(doc.get("layout"), Some(&layout));
        assert_eq!(doc.get("shells"), Some(&shells));
        assert_eq!(
            doc.get(MIGRATION_MARKER).and_then(Value::as_str),
            Some(ELECTRON_DIR)
        );
        assert!(!doc.contains_key("bounds"), "Electron bounds must not be migrated");
        assert!(!doc.contains_key("desktopOnly"), "only layout/shells are migrated");

        fs::remove_dir_all(&dir).ok();
    }

    /// Unrelated target keys survive; only fields actually present in the
    /// Electron file are copied (no empty `layout`/`shells` is fabricated),
    /// and a target `bounds` is not overwritten by the Electron `bounds`.
    #[test]
    fn migrate_from_path_preserves_unrelated_target_keys_and_only_present_fields() {
        let dir = unique_test_dir("migrate-keys");
        let source = dir.join("electron-config.json");
        let shells = serde_json::json!([
            { "id": "custom-2", "name": "Other", "executable": "/usr/bin/dash", "args": [] }
        ]);
        let electron_bounds = serde_json::json!({
            "x": 10, "y": 20, "width": 1000, "height": 700, "scaleFactor": 1.0
        });
        fs::write(
            &source,
            serde_json::to_vec_pretty(&serde_json::json!({
                "shells": shells,
                "bounds": electron_bounds
            }))
            .unwrap(),
        )
        .unwrap();

        let target_bounds = serde_json::json!({
            "x": 1, "y": 2, "width": 800, "height": 600, "scaleFactor": 1.5
        });
        let settings = serde_json::json!({ "fontSize": 17 });
        let presets = serde_json::json!({ "work": { "global": {} } });
        let mut doc = Map::new();
        doc.insert("bounds".to_owned(), target_bounds.clone());
        doc.insert("settings".to_owned(), settings.clone());
        doc.insert("presets".to_owned(), presets.clone());

        assert!(migrate_from_path(&mut doc, &source));
        assert_eq!(doc.get("shells"), Some(&shells));
        assert_eq!(doc.get("bounds"), Some(&target_bounds));
        assert_eq!(doc.get("settings"), Some(&settings));
        assert_eq!(doc.get("presets"), Some(&presets));
        assert!(!doc.contains_key("layout"), "absent Electron layout must not invent one");
        assert_eq!(
            doc.get(MIGRATION_MARKER).and_then(Value::as_str),
            Some(ELECTRON_DIR)
        );

        fs::remove_dir_all(&dir).ok();
    }

    /// Missing, corrupt, or non-object sources fail without touching the
    /// target document (no marker, no partial copy). A valid object without
    /// `layout`/`shells` still marks the migration as done (Electron's file
    /// was read; there is nothing to import).
    #[test]
    fn migrate_from_path_missing_or_corrupt_source_leaves_doc_unchanged() {
        let dir = unique_test_dir("migrate-bad");

        for (name, bytes) in [
            ("corrupt.json", b"{ not json".as_slice()),
            ("array.json", b"[1, 2, 3]".as_slice()),
            ("string.json", b"\"not an object\"".as_slice()),
        ] {
            let source = dir.join(name);
            fs::write(&source, bytes).unwrap();
            let mut doc = Map::new();
            doc.insert("settings".to_owned(), serde_json::json!({ "fontSize": 15 }));
            let before = doc.clone();
            assert!(!migrate_from_path(&mut doc, &source), "{name}");
            assert_eq!(doc, before, "{name} must leave the document untouched");
        }

        // Missing file.
        let mut doc = Map::new();
        doc.insert("presets".to_owned(), serde_json::json!({ "keep": {} }));
        let before = doc.clone();
        assert!(!migrate_from_path(&mut doc, &dir.join("does-not-exist.json")));
        assert_eq!(doc, before);
        assert!(!doc.contains_key(MIGRATION_MARKER));

        // Valid JSON object with neither key: marker set, true, no layout.
        let empty_source = dir.join("empty.json");
        fs::write(&empty_source, b"{}").unwrap();
        let mut doc = Map::new();
        assert!(migrate_from_path(&mut doc, &empty_source));
        assert_eq!(
            doc.get(MIGRATION_MARKER).and_then(Value::as_str),
            Some(ELECTRON_DIR)
        );
        assert_eq!(doc.len(), 1, "only the marker should be added");

        fs::remove_dir_all(&dir).ok();
    }

    /// Unix Electron source resolution: `$XDG_CONFIG_HOME` when set and
    /// non-empty, else `$HOME/.config`; no source when neither is usable.
    #[cfg(not(windows))]
    #[test]
    fn electron_config_path_in_prefers_xdg_then_home() {
        use std::ffi::OsStr;

        assert_eq!(
            electron_config_path_in(Some(OsStr::new("/tmp/xdg")), Some(OsStr::new("/home/u"))),
            Some(PathBuf::from("/tmp/xdg/flexclaude-terminal/config.json"))
        );
        assert_eq!(
            electron_config_path_in(None, Some(OsStr::new("/home/u"))),
            Some(PathBuf::from("/home/u/.config/flexclaude-terminal/config.json"))
        );
        assert_eq!(
            electron_config_path_in(Some(OsStr::new("")), Some(OsStr::new("/home/u"))),
            Some(PathBuf::from("/home/u/.config/flexclaude-terminal/config.json"))
        );
        // XDG set works even when HOME is missing.
        assert_eq!(
            electron_config_path_in(Some(OsStr::new("/tmp/xdg")), None),
            Some(PathBuf::from("/tmp/xdg/flexclaude-terminal/config.json"))
        );
        // Per the XDG spec a relative XDG_CONFIG_HOME counts as unset: it
        // falls back to $HOME/.config, and never yields a relative source.
        assert_eq!(
            electron_config_path_in(Some(OsStr::new("relative/xdg")), Some(OsStr::new("/home/u"))),
            Some(PathBuf::from("/home/u/.config/flexclaude-terminal/config.json"))
        );
        assert_eq!(
            electron_config_path_in(Some(OsStr::new("relative/xdg")), Some(OsStr::new("relative/home"))),
            None
        );
        // An absolute XDG wins even when HOME is relative or absent.
        assert_eq!(
            electron_config_path_in(Some(OsStr::new("/tmp/xdg")), Some(OsStr::new("relative/home"))),
            Some(PathBuf::from("/tmp/xdg/flexclaude-terminal/config.json"))
        );
        // No usable XDG or HOME → no migration source.
        assert_eq!(electron_config_path_in(None, None), None);
        assert_eq!(electron_config_path_in(Some(OsStr::new("")), None), None);
        assert_eq!(
            electron_config_path_in(Some(OsStr::new("")), Some(OsStr::new(""))),
            None
        );
        assert_eq!(electron_config_path_in(None, Some(OsStr::new(""))), None);
        assert_eq!(
            electron_config_path_in(None, Some(OsStr::new("relative/home"))),
            None
        );
    }

    /// End to end through the injectable source: a first load migrates,
    /// wakes the writer so the marker + layout/shells reach disk **without**
    /// a flush, preserves unrelated target keys, and a second load with the
    /// marker present ignores the Electron source.
    #[test]
    fn first_run_migration_persists_marker_and_layout_without_flush() {
        let dir = unique_test_dir("migrate-first-run");
        let src_dir = unique_test_dir("migrate-src");
        let source = src_dir.join("electron-config.json");
        let layout = serde_json::json!({ "global": {}, "generation": "electron" });
        let shells = serde_json::json!([
            { "id": "custom-9", "name": "X", "executable": "/bin/sh", "args": [] }
        ]);
        fs::write(
            &source,
            serde_json::to_vec_pretty(&serde_json::json!({
                "layout": layout,
                "shells": shells,
                "bounds": { "x": 1, "y": 2, "width": 3, "height": 4, "scaleFactor": 1.0 }
            }))
            .unwrap(),
        )
        .unwrap();
        // Target already holds unrelated data but no migration marker.
        let target = dir.join(FILE_NAME);
        fs::write(
            &target,
            serde_json::to_vec_pretty(&serde_json::json!({
                "settings": { "fontSize": 17 }
            }))
            .unwrap(),
        )
        .unwrap();

        let config = Config::load_with_source(&dir, Some(&source), None);
        assert_eq!(config.get_layout(), Some(layout.clone()));
        assert_eq!(config.get_custom_shells().len(), 1);

        // No flush: the migration itself must have woken the writer.
        let disk = wait_for_json(&target, |doc| doc.get(MIGRATION_MARKER).is_some());
        assert_eq!(disk[MIGRATION_MARKER].as_str(), Some(ELECTRON_DIR));
        assert_eq!(disk["layout"], layout);
        assert_eq!(disk["shells"], shells);
        assert!(disk.get("bounds").is_none(), "bounds must not be migrated");
        assert_eq!(disk["settings"]["fontSize"], 17, "target keys must survive");

        // A second load (marker now present) ignores a different source.
        let other = src_dir.join("other.json");
        fs::write(
            &other,
            serde_json::to_vec_pretty(&serde_json::json!({
                "layout": { "generation": "second" }
            }))
            .unwrap(),
        )
        .unwrap();
        let reopened = Config::load_with_source(&dir, Some(&other), None);
        assert_eq!(
            reopened.get_layout(),
            Some(layout),
            "an already-migrated config must not import again"
        );

        drop(reopened);
        drop(config);
        fs::remove_dir_all(&dir).ok();
        fs::remove_dir_all(&src_dir).ok();
    }

    // ── issue #16: previous-Tauri config migration ─────────────────────────

    /// The whole previous-Tauri document is copied verbatim — bounds,
    /// settings, presets, shells, terminalCwds and unknown future keys —
    /// and a stale marker the old document carried is overwritten with the
    /// previous Tauri identifier (the immediate source).
    #[test]
    fn migrate_previous_tauri_copies_whole_document_and_overrides_marker() {
        let src_dir = unique_test_dir("prev-tauri-merge");
        let old_doc = serde_json::json!({
            "bounds": { "x": 10, "y": 20, "width": 2560, "height": 720, "scaleFactor": 1.5 },
            "layout": { "global": {}, "generation": "previous-tauri" },
            "settings": { "fontSize": 19 },
            "presets": { "work": { "global": {} } },
            "shells": [{ "id": "custom-1", "name": "Sh", "executable": "/bin/sh", "args": [] }],
            "terminalCwds": { "terminal-1": "/home/u" },
            MIGRATION_MARKER: ELECTRON_DIR,
            "futureKey": { "keep": true }
        });
        fs::write(
            src_dir.join(FILE_NAME),
            serde_json::to_vec_pretty(&old_doc).unwrap(),
        )
        .unwrap();

        let mut doc = Map::new();
        doc.insert("stale".to_owned(), serde_json::json!("from defaults"));
        assert!(migrate_previous_tauri(&mut doc, &src_dir));
        assert_eq!(
            doc.get(MIGRATION_MARKER).and_then(Value::as_str),
            Some(PREVIOUS_TAURI_DIR)
        );
        for key in ["bounds", "layout", "settings", "presets", "shells", "terminalCwds", "futureKey"] {
            assert_eq!(doc.get(key), old_doc.get(key), "{key} must be copied verbatim");
        }
        assert!(!doc.contains_key("stale"), "whole-document copy replaces the target");

        fs::remove_dir_all(&src_dir).ok();
    }

    /// Missing, corrupt, or non-object previous-Tauri sources fail without
    /// touching the target document, so the caller can fall back to Electron.
    #[test]
    fn migrate_previous_tauri_missing_or_corrupt_leaves_doc_unchanged() {
        let src_dir = unique_test_dir("prev-tauri-bad");
        for (name, bytes) in [
            ("corrupt", b"{ not json".as_slice()),
            ("array", b"[1, 2, 3]".as_slice()),
        ] {
            let dir = src_dir.join(name);
            fs::create_dir_all(&dir).unwrap();
            fs::write(dir.join(FILE_NAME), bytes).unwrap();
            let mut doc = Map::new();
            doc.insert("settings".to_owned(), serde_json::json!({ "fontSize": 15 }));
            let before = doc.clone();
            assert!(!migrate_previous_tauri(&mut doc, &dir), "{name}");
            assert_eq!(doc, before, "{name} must leave the document untouched");
        }
        let mut doc = Map::new();
        assert!(!migrate_previous_tauri(&mut doc, &src_dir.join("does-not-exist")));
        assert!(doc.is_empty());

        fs::remove_dir_all(&src_dir).ok();
    }

    /// Unix previous-Tauri directory resolution: `$XDG_CONFIG_HOME` when set
    /// and non-empty, else `$HOME/.config`; relative values count as unset.
    #[cfg(not(windows))]
    #[test]
    fn previous_tauri_dir_in_prefers_xdg_then_home() {
        use std::ffi::OsStr;

        assert_eq!(
            previous_tauri_dir_in(Some(OsStr::new("/tmp/xdg")), Some(OsStr::new("/home/u"))),
            Some(PathBuf::from("/tmp/xdg/com.example.flexclaude-terminal"))
        );
        assert_eq!(
            previous_tauri_dir_in(None, Some(OsStr::new("/home/u"))),
            Some(PathBuf::from("/home/u/.config/com.example.flexclaude-terminal"))
        );
        assert_eq!(
            previous_tauri_dir_in(Some(OsStr::new("")), Some(OsStr::new("/home/u"))),
            Some(PathBuf::from("/home/u/.config/com.example.flexclaude-terminal"))
        );
        assert_eq!(
            previous_tauri_dir_in(Some(OsStr::new("/tmp/xdg")), None),
            Some(PathBuf::from("/tmp/xdg/com.example.flexclaude-terminal"))
        );
        assert_eq!(
            previous_tauri_dir_in(Some(OsStr::new("relative/xdg")), Some(OsStr::new("/home/u"))),
            Some(PathBuf::from("/home/u/.config/com.example.flexclaude-terminal"))
        );
        assert_eq!(
            previous_tauri_dir_in(Some(OsStr::new("relative/xdg")), Some(OsStr::new("relative/home"))),
            None
        );
        assert_eq!(
            previous_tauri_dir_in(Some(OsStr::new("/tmp/xdg")), Some(OsStr::new("relative/home"))),
            Some(PathBuf::from("/tmp/xdg/com.example.flexclaude-terminal"))
        );
        assert_eq!(previous_tauri_dir_in(None, None), None);
        assert_eq!(previous_tauri_dir_in(Some(OsStr::new("")), None), None);
        assert_eq!(
            previous_tauri_dir_in(Some(OsStr::new("")), Some(OsStr::new(""))),
            None
        );
        assert_eq!(previous_tauri_dir_in(None, Some(OsStr::new("relative/home"))), None);
    }

    /// History migration copies regular `*.json` files only, into an absent
    /// or empty target history directory, and never overwrites once the
    /// target is non-empty.
    #[test]
    fn migrate_terminal_history_copies_only_json_files_into_absent_or_empty_target() {
        let src_dir = unique_test_dir("prev-tauri-history-src");
        let src_history = src_dir.join(crate::history::HISTORY_DIR);
        fs::create_dir_all(src_history.join("subdir")).unwrap();
        fs::write(src_history.join("a.json"), b"a").unwrap();
        fs::write(src_history.join("b.json"), b"b").unwrap();
        fs::write(src_history.join("notes.txt"), b"not json").unwrap();
        fs::write(src_history.join("subdir/c.json"), b"nested").unwrap();

        // Absent target history directory.
        let target = unique_test_dir("prev-tauri-history-target");
        assert_eq!(migrate_terminal_history(&src_dir, &target), 2);
        let target_history = target.join(crate::history::HISTORY_DIR);
        assert_eq!(fs::read(target_history.join("a.json")).unwrap(), b"a");
        assert_eq!(fs::read(target_history.join("b.json")).unwrap(), b"b");
        assert!(!target_history.join("notes.txt").exists());
        assert!(!target_history.join("subdir").exists());

        // Pre-created empty target history directory also receives the copy.
        let target_empty = unique_test_dir("prev-tauri-history-empty");
        fs::create_dir_all(target_empty.join(crate::history::HISTORY_DIR)).unwrap();
        assert_eq!(migrate_terminal_history(&src_dir, &target_empty), 2);

        // A non-empty target is left completely alone, even for new files.
        fs::write(src_history.join("a.json"), b"changed").unwrap();
        fs::write(src_history.join("d.json"), b"d").unwrap();
        assert_eq!(migrate_terminal_history(&src_dir, &target), 0);
        assert_eq!(fs::read(target_history.join("a.json")).unwrap(), b"a");
        assert!(!target_history.join("d.json").exists());

        fs::remove_dir_all(&src_dir).ok();
        fs::remove_dir_all(&target).ok();
        fs::remove_dir_all(&target_empty).ok();
    }

    /// Genuine first run (only an `app.log` in the new dir) migrates the
    /// whole previous-Tauri document and its history, persists the marker
    /// without a flush, and leaves the source directory untouched.
    #[test]
    fn first_run_with_only_app_log_migrates_previous_tauri_config_and_history() {
        let dir = unique_test_dir("prev-tauri-first-run");
        fs::write(dir.join("app.log"), b"Wayland refusal\n").unwrap();
        let src_dir = unique_test_dir("prev-tauri-first-run-src");
        let old_doc = serde_json::json!({
            "bounds": { "x": 1, "y": 2, "width": 2560, "height": 720, "scaleFactor": 1.0 },
            "layout": { "global": {}, "generation": "previous-tauri" },
            "settings": { "fontSize": 19 },
            "terminalCwds": { "terminal-1": "/home/u/work" },
            MIGRATION_MARKER: ELECTRON_DIR
        });
        let old_bytes = serde_json::to_vec_pretty(&old_doc).unwrap();
        fs::write(src_dir.join(FILE_NAME), &old_bytes).unwrap();
        let src_history = src_dir.join(crate::history::HISTORY_DIR);
        fs::create_dir_all(&src_history).unwrap();
        fs::write(src_history.join("terminal-1.json"), b"{ \"lines\": [] }").unwrap();
        fs::write(src_history.join("terminal-2.json"), b"{ \"lines\": [\"hi\"] }").unwrap();

        let config = Config::load_with_source(&dir, None, Some(&src_dir));
        assert_eq!(config.get_layout(), Some(old_doc["layout"].clone()));
        assert_eq!(config.get_settings().font_size, 19);
        assert_eq!(config.get_terminal_cwd("terminal-1").as_deref(), Some("/home/u/work"));
        assert_eq!(
            config
                .inner
                .doc
                .lock()
                .unwrap()
                .get(MIGRATION_MARKER)
                .and_then(Value::as_str),
            Some(PREVIOUS_TAURI_DIR)
        );
        let bounds = config.get_bounds().expect("previous bounds must be migrated");
        assert_eq!((bounds.width, bounds.height), (2560, 720));

        // No flush: the migration itself must have woken the writer.
        let disk = wait_for_json(&dir.join(FILE_NAME), |doc| {
            doc.get(MIGRATION_MARKER)
                .and_then(Value::as_str)
                == Some(PREVIOUS_TAURI_DIR)
        });
        assert_eq!(disk["layout"], old_doc["layout"]);
        assert_eq!(disk["settings"]["fontSize"], 19);

        let target_history = dir.join(crate::history::HISTORY_DIR);
        assert_eq!(
            fs::read(target_history.join("terminal-1.json")).unwrap(),
            b"{ \"lines\": [] }"
        );
        assert_eq!(
            fs::read(target_history.join("terminal-2.json")).unwrap(),
            b"{ \"lines\": [\"hi\"] }"
        );
        assert_eq!(
            fs::read(src_dir.join(FILE_NAME)).unwrap(),
            old_bytes,
            "the previous config must be read-only"
        );

        fs::remove_dir_all(&dir).ok();
        fs::remove_dir_all(&src_dir).ok();
    }

    /// A readable `config.json.bak` means this is not a genuine first run,
    /// even when `config.json` itself is corrupt: the backup document is
    /// served and the previous-Tauri document/history are not copied over it.
    #[test]
    fn previous_tauri_migration_skipped_when_backup_is_readable() {
        let dir = unique_test_dir("prev-tauri-bak-guard");
        fs::write(dir.join(FILE_NAME), b"{ not json").unwrap();
        fs::write(
            dir.join(BACKUP_FILE_NAME),
            serde_json::to_vec_pretty(&serde_json::json!({
                "layout": { "generation": "backup" },
                "settings": { "fontSize": 16 }
            }))
            .unwrap(),
        )
        .unwrap();
        let src_dir = unique_test_dir("prev-tauri-bak-src");
        fs::write(
            src_dir.join(FILE_NAME),
            serde_json::to_vec_pretty(&serde_json::json!({
                "layout": { "generation": "previous-tauri" }
            }))
            .unwrap(),
        )
        .unwrap();
        fs::create_dir_all(src_dir.join(crate::history::HISTORY_DIR)).unwrap();
        fs::write(src_dir.join(crate::history::HISTORY_DIR).join("terminal-1.json"), b"{}").unwrap();

        let config = Config::load_with_source(&dir, None, Some(&src_dir));
        assert_eq!(
            config.get_layout(),
            Some(serde_json::json!({ "generation": "backup" }))
        );
        assert_eq!(config.get_settings().font_size, 16);
        assert!(!dir.join(crate::history::HISTORY_DIR).exists());

        fs::remove_dir_all(&dir).ok();
        fs::remove_dir_all(&src_dir).ok();
    }

    /// A readable new `config.json` (no marker yet) is never overwritten by
    /// the previous-Tauri document; the Electron migration still runs for
    /// it, and no history is copied.
    #[test]
    fn no_previous_tauri_copy_when_new_config_exists() {
        let dir = unique_test_dir("prev-tauri-new-config");
        fs::write(
            dir.join(FILE_NAME),
            serde_json::to_vec_pretty(&serde_json::json!({ "settings": { "fontSize": 17 } }))
                .unwrap(),
        )
        .unwrap();
        let src_dir = unique_test_dir("prev-tauri-new-src");
        fs::write(
            src_dir.join(FILE_NAME),
            serde_json::to_vec_pretty(&serde_json::json!({
                "bounds": { "x": 1, "y": 2, "width": 2560, "height": 720, "scaleFactor": 1.0 },
                "layout": { "generation": "previous-tauri" },
                "settings": { "fontSize": 19 }
            }))
            .unwrap(),
        )
        .unwrap();
        fs::create_dir_all(src_dir.join(crate::history::HISTORY_DIR)).unwrap();
        fs::write(src_dir.join(crate::history::HISTORY_DIR).join("terminal-1.json"), b"{}").unwrap();
        let electron = src_dir.join("electron-config.json");
        fs::write(
            &electron,
            serde_json::to_vec_pretty(&serde_json::json!({
                "layout": { "generation": "electron" },
                "shells": [{ "id": "custom-1", "name": "Sh", "executable": "/bin/sh", "args": [] }]
            }))
            .unwrap(),
        )
        .unwrap();

        let config = Config::load_with_source(&dir, Some(&electron), Some(&src_dir));
        assert_eq!(
            config.get_layout(),
            Some(serde_json::json!({ "generation": "electron" }))
        );
        assert_eq!(config.get_settings().font_size, 17, "new settings must survive");
        assert!(config.get_bounds().is_none(), "previous bounds must not be copied");
        assert_eq!(
            config
                .inner
                .doc
                .lock()
                .unwrap()
                .get(MIGRATION_MARKER)
                .and_then(Value::as_str),
            Some(ELECTRON_DIR)
        );
        assert!(!dir.join(crate::history::HISTORY_DIR).exists());

        fs::remove_dir_all(&dir).ok();
        fs::remove_dir_all(&src_dir).ok();
    }

    /// With no previous-Tauri directory at all, the first run falls back to
    /// the Electron migration (layout/shells only, marker
    /// `flexclaude-terminal`), persisted without a flush.
    #[test]
    fn electron_fallback_when_previous_tauri_absent() {
        let dir = unique_test_dir("prev-tauri-absent");
        let src_dir = unique_test_dir("prev-tauri-absent-src");
        let electron = src_dir.join("electron-config.json");
        let layout = serde_json::json!({ "global": {}, "generation": "electron" });
        let shells = serde_json::json!([
            { "id": "custom-9", "name": "X", "executable": "/bin/sh", "args": [] }
        ]);
        fs::write(
            &electron,
            serde_json::to_vec_pretty(&serde_json::json!({
                "layout": layout,
                "shells": shells,
                "bounds": { "x": 1, "y": 2, "width": 3, "height": 4, "scaleFactor": 1.0 }
            }))
            .unwrap(),
        )
        .unwrap();

        let config = Config::load_with_source(
            &dir,
            Some(&electron),
            Some(&src_dir.join("no-such-previous")),
        );
        assert_eq!(config.get_layout(), Some(layout.clone()));
        assert_eq!(config.get_custom_shells().len(), 1);
        assert!(config.get_bounds().is_none());

        let disk = wait_for_json(&dir.join(FILE_NAME), |doc| {
            doc.get(MIGRATION_MARKER).is_some()
        });
        assert_eq!(disk[MIGRATION_MARKER].as_str(), Some(ELECTRON_DIR));
        assert_eq!(disk["layout"], layout);
        assert_eq!(disk["shells"], shells);

        fs::remove_dir_all(&dir).ok();
        fs::remove_dir_all(&src_dir).ok();
    }

    /// A corrupt previous-Tauri `config.json` falls back to the Electron
    /// migration; its history is still copied, since history migration is
    /// independent of the config document's parse success.
    #[test]
    fn corrupt_previous_tauri_falls_back_to_electron() {
        let dir = unique_test_dir("prev-tauri-corrupt");
        let src_dir = unique_test_dir("prev-tauri-corrupt-src");
        fs::write(src_dir.join(FILE_NAME), b"{ not json").unwrap();
        fs::create_dir_all(src_dir.join(crate::history::HISTORY_DIR)).unwrap();
        fs::write(src_dir.join(crate::history::HISTORY_DIR).join("terminal-1.json"), b"{}").unwrap();
        let electron = src_dir.join("electron-config.json");
        let layout = serde_json::json!({ "generation": "electron" });
        fs::write(
            &electron,
            serde_json::to_vec_pretty(&serde_json::json!({ "layout": layout }))
                .unwrap(),
        )
        .unwrap();

        let config = Config::load_with_source(&dir, Some(&electron), Some(&src_dir));
        assert_eq!(config.get_layout(), Some(layout.clone()));
        assert_eq!(
            config
                .inner
                .doc
                .lock()
                .unwrap()
                .get(MIGRATION_MARKER)
                .and_then(Value::as_str),
            Some(ELECTRON_DIR)
        );
        assert!(dir.join(crate::history::HISTORY_DIR).join("terminal-1.json").exists());

        fs::remove_dir_all(&dir).ok();
        fs::remove_dir_all(&src_dir).ok();
    }
}
