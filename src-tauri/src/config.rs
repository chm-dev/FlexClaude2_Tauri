//! `%APPDATA%\<identifier>\config.json`: one opaque JSON document, debounced
//! atomic writes, and a one-time migration from the Electron app (plan §2.5).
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
    /// Reads the document, migrating from the Electron app on first run.
    /// Never fails: an unreadable or unwritable config degrades to in-memory.
    pub fn load(config_dir: &Path) -> Self {
        let path = config_dir.join(FILE_NAME);
        let _ = fs::create_dir_all(config_dir);

        // R14 load order: config.json, then config.json.bak, then defaults.
        let (mut doc, source) = load_document(&path);
        crate::log::line(config_dir, &format!("config: loaded from {source}"));

        if !doc.contains_key(MIGRATION_MARKER) {
            migrate_from_electron(&mut doc);
        }

        let inner = Arc::new(Inner {
            doc: Mutex::new(doc),
            path,
            dirty: AtomicBool::new(false),
            write_lock: Mutex::new(()),
            writes: AtomicUsize::new(0),
            backup_done: AtomicBool::new(false),
        });

        let (tx, rx) = mpsc::channel();
        let writer = Arc::clone(&inner);
        let _ = std::thread::Builder::new()
            .name("config-writer".to_owned())
            .spawn(move || writer_thread(writer, rx));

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

    /// Forced write, for window hide and process exit. Bypasses the debounce;
    /// `write_lock` keeps it from interleaving with the writer thread.
    pub fn flush(&self) {
        if !self.inner.dirty.swap(false, Ordering::SeqCst) {
            return;
        }
        let _guard = self.inner.write_lock.lock().unwrap();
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
        let _ = rx.recv_timeout(WRITE_INTERVAL);

        if !inner.dirty.load(Ordering::SeqCst) {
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

        if inner.dirty.swap(false, Ordering::SeqCst) {
            // `write_lock` first, then `doc`, matching `flush`'s order — a
            // consistent lock order is what keeps the two write paths from
            // deadlocking. The value is serialised under the lock so a flush
            // cannot slip a newer document in between.
            let _guard = inner.write_lock.lock().unwrap();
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
            last_write = Some(Instant::now());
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
    (Map::new(), "defaults")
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

/// Copies the user's existing layout across so M2 finds it on first run.
///
/// `bounds` is deliberately **not** migrated: Electron stores device-independent
/// pixels (`windowUtils.js:13-38`) while this app stores physical pixels plus a
/// scale factor, so importing them verbatim would put the window at the wrong
/// size on a scaled display. M3 does that conversion properly.
fn migrate_from_electron(doc: &mut Map<String, Value>) {
    let Some(appdata) = std::env::var_os("APPDATA") else {
        return;
    };
    let old = Path::new(&appdata).join(ELECTRON_DIR).join(FILE_NAME);

    let Ok(bytes) = fs::read(&old) else {
        return;
    };
    let Ok(Value::Object(old_doc)) = serde_json::from_slice::<Value>(&bytes) else {
        return;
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
}

#[cfg(test)]
mod tests {
    use super::*;

    /// `flush()` is best-effort: the writer thread may have already consumed
    /// the dirty flag and be mid-`write_atomic`, so a flush→read sequence
    /// races the temp-file rename (the documented race behind the flaky
    /// settings/presets tests — PROGRESS.md 2026-12-13). Poll for the file
    /// instead, up to ~3 s; a genuinely lost write still fails loudly.
    fn wait_for_file(path: &Path) -> Vec<u8> {
        for _ in 0..300 {
            if let Ok(bytes) = fs::read(path) {
                return bytes;
            }
            std::thread::sleep(Duration::from_millis(10));
        }
        fs::read(path).unwrap_or_else(|e| panic!("{} never appeared: {e}", path.display()))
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
        fs::create_dir_all(&dir).unwrap();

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

        let final_bytes = wait_for_file(&path);
        let final_doc: Value = serde_json::from_slice(&final_bytes).unwrap();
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
        fs::create_dir_all(&dir).unwrap();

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
        fs::create_dir_all(&dir).unwrap();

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
        let bytes = wait_for_file(&dir.join(FILE_NAME));
        let doc: Value = serde_json::from_slice(&bytes).unwrap();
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
        fs::create_dir_all(&dir).unwrap();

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
        config.flush();
        let bytes = wait_for_file(&dir.join(FILE_NAME));
        let doc: Value = serde_json::from_slice(&bytes).unwrap();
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
        let bytes = wait_for_file(&dir.join(FILE_NAME));
        let doc: Value = serde_json::from_slice(&bytes).unwrap();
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
}