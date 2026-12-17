//! Application preferences (plan §7 "After M6" backlog, decision D23).
//!
//! Persisted under the `settings` key of `config.json` — the same opaque
//! document `config.rs` manages, so `layout` / `bounds` / `migratedFrom`
//! survive untouched. Every field has a default and unknown stored keys are
//! ignored, so a settings document from a future version degrades instead of
//! breaking startup.
//!
//! The `quake_shortcut` field is the one setting with a Rust-side side
//! effect: changing it re-registers the global hotkey
//! (`commands::settings::set_quake_shortcut`), so it is deliberately **not**
//! accepted through `save_settings` patches.

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

pub const SCHEMA_VERSION: u32 = 1;

/// The quake toggle's accelerator, in `global-hotkey` syntax — the same
/// parser the plugin uses (`globalShortcuts.js:17`).
pub const DEFAULT_QUAKE_SHORTCUT: &str = "alt+`";

/// Matches the Electron app's xterm default
/// (`TerminalComponent.jsx` font stack).
pub const DEFAULT_FONT_FAMILY: &str =
    "\"FiraCode Nerd Font\",Consolas, \"Courier New\", monospace";

/// Terminal colour preset ids. Kept in sync with `src/settings/themes.js`
/// (the renderer refuses to render an unknown id, the backend refuses to
/// store one).
pub const THEMES: [&str; 4] = ["default", "light", "high-contrast", "solarized-dark"];

pub const DEFAULT_THEME: &str = "default";
/// F12: the quake window's slide edges, in `window::quake`'s vocabulary.
pub const QUAKE_EDGES: [&str; 4] = ["top", "bottom", "left", "right"];
pub const DEFAULT_QUAKE_EDGE: &str = "top";
/// F12: quake window height as a percentage of the monitor height.
pub const DEFAULT_QUAKE_HEIGHT_PERCENT: u32 = 50;
pub const MIN_QUAKE_HEIGHT_PERCENT: u32 = 10;
pub const MAX_QUAKE_HEIGHT_PERCENT: u32 = 100;

pub const MIN_FONT_SIZE: u32 = 8;
pub const MAX_FONT_SIZE: u32 = 32;
pub const DEFAULT_FONT_SIZE: u32 = 14;
/// Cap so a fat-fingered paste cannot push a 100 kB string into the config.
pub const MAX_FONT_FAMILY_LEN: usize = 200;

/// In-app keyboard shortcuts, as accelerator strings in the same syntax the
/// global-shortcut plugin parses (`ctrl+shift+f`). The renderer matches
/// `KeyboardEvent`s against these (`src/platform/shortcuts.js`).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Shortcuts {
    pub toggle_top_bar: String,
    pub focus_next: String,
    pub focus_previous: String,
    /// F23: cycle the selected tab within the focused tabset (next/previous,
    /// wrapping). Scoped to the active tabset, never global. These took over
    /// the tab keys (`ctrl+tab` / `ctrl+shift+tab`); the component-focus cycle
    /// (`focus_next`/`focus_previous`) rebinds to alt+arrows.
    pub tab_next: String,
    pub tab_previous: String,
    pub terminal_search: String,
    pub open_settings: String,
    pub split_terminal: String,
    /// F3: close the selected node in the active tabset.
    pub close_tab: String,
    /// F3: copy the active terminal's selection to the clipboard.
    pub copy_selection: String,
    /// F3: paste the clipboard into the active terminal.
    pub paste: String,
    /// F8: open the command palette. Not a global binding — the renderer
    /// matches it in-app only.
    pub open_command_palette: String,
    /// Post-M6: resize the quake window vertically (the renderer calls
    /// `adjust_quake_height` with +5/-5 when these fire). Arrow keys arrive
    /// as `KeyboardEvent.key` = 'ArrowUp'/'ArrowDown'; the binding is stored
    /// lower-cased like every other key.
    pub quake_height_up: String,
    pub quake_height_down: String,
}

impl Default for Shortcuts {
    fn default() -> Self {
        Self {
            toggle_top_bar: "ctrl+t".to_owned(),
            // F23: the tab keys moved to tab navigation (tab_next/tab_previous
            // below); the component-focus cycle rebinds to alt+arrows.
            focus_next: "alt+arrowright".to_owned(),
            focus_previous: "alt+arrowleft".to_owned(),
            // F23: cycle tabs within the focused tabset.
            tab_next: "ctrl+tab".to_owned(),
            tab_previous: "ctrl+shift+tab".to_owned(),
            terminal_search: "ctrl+f".to_owned(),
            open_settings: "ctrl+,".to_owned(),
            split_terminal: "ctrl+shift+d".to_owned(),
            close_tab: "ctrl+w".to_owned(),
            copy_selection: "ctrl+shift+c".to_owned(),
            paste: "ctrl+v".to_owned(),
            open_command_palette: "ctrl+shift+p".to_owned(),
            // Direction is inverted on purpose (2026-12-14, user preference):
            // ArrowUp decreases the console height, ArrowDown increases it.
            quake_height_up: "ctrl+alt+arrowdown".to_owned(),
            quake_height_down: "ctrl+alt+arrowup".to_owned(),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub schema_version: u32,
    pub theme: String,
    pub font_family: String,
    pub font_size: u32,
    pub cursor_blink: bool,
    /// `None` → backend picks the default shell (`shells::get(None)`).
    pub default_shell: Option<String>,
    pub quake_shortcut: String,
    /// F12: which screen edge the quake window slides from.
    pub quake_edge: String,
    /// F12: quake window height as a percentage of the monitor height.
    pub quake_height_percent: u32,
    /// Show the Monaco minimap (code preview) in editor tabs.
    pub editor_minimap: bool,
    pub shortcuts: Shortcuts,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            schema_version: SCHEMA_VERSION,
            theme: DEFAULT_THEME.to_owned(),
            font_family: DEFAULT_FONT_FAMILY.to_owned(),
            font_size: DEFAULT_FONT_SIZE,
            cursor_blink: true,
            default_shell: None,
            quake_shortcut: DEFAULT_QUAKE_SHORTCUT.to_owned(),
            quake_edge: DEFAULT_QUAKE_EDGE.to_owned(),
            quake_height_percent: DEFAULT_QUAKE_HEIGHT_PERCENT,
            editor_minimap: true,
            shortcuts: Shortcuts::default(),
        }
    }
}

impl Settings {
    /// Clamp/repair everything a patch or a hand-edited file could get
    /// wrong. Called on load and after every patch, so the persisted and the
    /// rendered values are always the sanitised ones.
    pub fn normalize(mut self) -> Self {
        self.schema_version = SCHEMA_VERSION;

        if self.font_family.trim().is_empty() {
            self.font_family = DEFAULT_FONT_FAMILY.to_owned();
        }
        if self.font_family.chars().count() > MAX_FONT_FAMILY_LEN {
            self.font_family = self.font_family.chars().take(MAX_FONT_FAMILY_LEN).collect();
        }

        self.font_size = self.font_size.clamp(MIN_FONT_SIZE, MAX_FONT_SIZE);

        if !THEMES.contains(&self.theme.as_str()) {
            self.theme = DEFAULT_THEME.to_owned();
        }

        if self.quake_shortcut.trim().is_empty() {
            self.quake_shortcut = DEFAULT_QUAKE_SHORTCUT.to_owned();
        }

        if !QUAKE_EDGES.contains(&self.quake_edge.as_str()) {
            self.quake_edge = DEFAULT_QUAKE_EDGE.to_owned();
        }
        self.quake_height_percent = self
            .quake_height_percent
            .clamp(MIN_QUAKE_HEIGHT_PERCENT, MAX_QUAKE_HEIGHT_PERCENT);

        // F23 migration: the tab keys (`ctrl+tab` / `ctrl+shift+tab`) moved
        // from the component-focus cycle to tab navigation (tab_next /
        // tab_previous). A stored document that still carries the pre-F23
        // defaults for *both* focus bindings — i.e. the user never customised
        // them — would now collide with the new tab defaults, so rebind the
        // focus cycle to its new defaults. A user who deliberately set both to
        // exactly those old values is indistinguishable and gets migrated too
        // (they can rebind in Settings); anyone who customised either binding
        // is left untouched. Idempotent: after the rebind the guard no longer
        // matches.
        if self.shortcuts.focus_next == "ctrl+tab"
            && self.shortcuts.focus_previous == "ctrl+shift+tab"
        {
            self.shortcuts.focus_next = "alt+arrowright".to_owned();
            self.shortcuts.focus_previous = "alt+arrowleft".to_owned();
        }

        self
    }

    /// Apply a partial settings object (camelCase keys, as the renderer
    /// sends them). Unknown keys are an error — typos in the settings UI
    /// must surface, not silently vanish. `quakeShortcut` is rejected here:
    /// it needs a live re-registration, which only
    /// `set_quake_shortcut` can do.
    pub fn apply_patch(&mut self, patch: &Map<String, Value>) -> Result<(), String> {
        for (key, value) in patch {
            match key.as_str() {
                "theme" => {
                    let theme = value.as_str().ok_or("theme must be a string")?;
                    if !THEMES.contains(&theme) {
                        return Err(format!("unknown theme '{theme}'"));
                    }
                    self.theme = theme.to_owned();
                }
                "fontFamily" => {
                    let family = value.as_str().ok_or("fontFamily must be a string")?;
                    if family.trim().is_empty() {
                        return Err("fontFamily must not be empty".to_owned());
                    }
                    self.font_family = family.to_owned();
                }
                "fontSize" => {
                    // Lenient: the UI stepper sends integers, but a hand-edited
                    // document or a stray float should still land sanely.
                    let size = value
                        .as_f64()
                        .ok_or("fontSize must be a number")?
                        .round() as i64;
                    self.font_size = size.clamp(MIN_FONT_SIZE as i64, MAX_FONT_SIZE as i64) as u32;
                }
                "cursorBlink" => {
                    self.cursor_blink = value.as_bool().ok_or("cursorBlink must be a boolean")?;
                }
                "editorMinimap" => {
                    self.editor_minimap = value.as_bool().ok_or("editorMinimap must be a boolean")?;
                }
                "defaultShell" => {
                    match value {
                        Value::Null => self.default_shell = None,
                        Value::String(id) => self.default_shell = Some(id.clone()),
                        _ => return Err("defaultShell must be a string or null".to_owned()),
                    }
                }
                "shortcuts" => {
                    let Value::Object(map) = value else {
                        return Err("shortcuts must be an object".to_owned());
                    };
                    self.apply_shortcut_patch(map)?;
                }
                "quakeShortcut" => {
                    return Err(
                        "quakeShortcut is changed through the set_quake_shortcut command".to_owned()
                    );
                }
                "quakeEdge" => {
                    let edge = value.as_str().ok_or("quakeEdge must be a string")?;
                    if !QUAKE_EDGES.contains(&edge) {
                        return Err(format!("unknown quake edge '{edge}'"));
                    }
                    self.quake_edge = edge.to_owned();
                }
                "quakeHeightPercent" => {
                    // Lenient like fontSize: the slider sends integers, but a
                    // hand-edited document or a stray float should land sanely.
                    let pct = value
                        .as_f64()
                        .ok_or("quakeHeightPercent must be a number")?;
                    self.quake_height_percent = (pct.round() as i64)
                        .clamp(
                            MIN_QUAKE_HEIGHT_PERCENT as i64,
                            MAX_QUAKE_HEIGHT_PERCENT as i64,
                        ) as u32;
                }
                "schemaVersion" => {
                    return Err("schemaVersion is managed by the app".to_owned());
                }
                other => return Err(format!("unknown setting '{other}'")),
            }
        }
        Ok(())
    }

    fn apply_shortcut_patch(&mut self, patch: &Map<String, Value>) -> Result<(), String> {
        for (key, value) in patch {
            let text = value.as_str().ok_or("shortcut must be a string")?;
            if text.trim().is_empty() {
                return Err(format!("shortcut '{key}' must not be empty"));
            }
            match key.as_str() {
                "toggleTopBar" => self.shortcuts.toggle_top_bar = text.to_owned(),
                "focusNext" => self.shortcuts.focus_next = text.to_owned(),
                "focusPrevious" => self.shortcuts.focus_previous = text.to_owned(),
                "tabNext" => self.shortcuts.tab_next = text.to_owned(),
                "tabPrevious" => self.shortcuts.tab_previous = text.to_owned(),
                "terminalSearch" => self.shortcuts.terminal_search = text.to_owned(),
                "openSettings" => self.shortcuts.open_settings = text.to_owned(),
                "splitTerminal" => self.shortcuts.split_terminal = text.to_owned(),
                "closeTab" => self.shortcuts.close_tab = text.to_owned(),
                "copySelection" => self.shortcuts.copy_selection = text.to_owned(),
                "paste" => self.shortcuts.paste = text.to_owned(),
                "openCommandPalette" => self.shortcuts.open_command_palette = text.to_owned(),
                "quakeHeightUp" => self.shortcuts.quake_height_up = text.to_owned(),
                "quakeHeightDown" => self.shortcuts.quake_height_down = text.to_owned(),
                other => return Err(format!("unknown shortcut '{other}'")),
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn defaults_match_the_pre_settings_behaviour() {
        let s = Settings::default();
        assert_eq!(s.theme, "default");
        assert_eq!(s.font_family, DEFAULT_FONT_FAMILY);
        assert_eq!(s.font_size, 14);
        assert!(s.cursor_blink);
        assert_eq!(s.default_shell, None);
        assert_eq!(s.quake_shortcut, "alt+`");
        assert_eq!(s.quake_edge, "top");
        assert_eq!(s.quake_height_percent, 50);
        assert_eq!(s.shortcuts.toggle_top_bar, "ctrl+t");
        // F23: the component-focus cycle moved to alt+arrows; the tab keys
        // now drive tab navigation within the focused tabset.
        assert_eq!(s.shortcuts.focus_next, "alt+arrowright");
        assert_eq!(s.shortcuts.focus_previous, "alt+arrowleft");
        assert_eq!(s.shortcuts.tab_next, "ctrl+tab");
        assert_eq!(s.shortcuts.tab_previous, "ctrl+shift+tab");
        assert_eq!(s.shortcuts.terminal_search, "ctrl+f");
        assert_eq!(s.shortcuts.open_settings, "ctrl+,");
        assert_eq!(s.shortcuts.split_terminal, "ctrl+shift+d");
        assert_eq!(s.shortcuts.close_tab, "ctrl+w");
        assert_eq!(s.shortcuts.copy_selection, "ctrl+shift+c");
        assert_eq!(s.shortcuts.paste, "ctrl+v");
        assert_eq!(s.shortcuts.open_command_palette, "ctrl+shift+p");
        assert_eq!(s.shortcuts.quake_height_up, "ctrl+alt+arrowdown");
        assert_eq!(s.shortcuts.quake_height_down, "ctrl+alt+arrowup");
    }

    #[test]
    fn a_stored_document_missing_fields_falls_back_to_defaults() {
        // A future/older/partial document: only one field present.
        let partial = json!({ "fontFamily": "Consolas" });
        let s: Settings = serde_json::from_value::<Settings>(partial).unwrap().normalize();
        assert_eq!(s.font_family, "Consolas");
        assert_eq!(s.font_size, DEFAULT_FONT_SIZE);
        assert_eq!(s.theme, DEFAULT_THEME);
        assert_eq!(s.shortcuts.focus_next, "alt+arrowright");
    }

    #[test]
    fn a_partial_shortcuts_object_falls_back_to_defaults() {
        // A document saved before `splitTerminal` existed: the missing key
        // must not sink the whole settings document (serde `default` on the
        // struct fills it from `Shortcuts::default()`).
        let partial = json!({ "shortcuts": { "toggleTopBar": "ctrl+j" } });
        let s: Settings = serde_json::from_value::<Settings>(partial).unwrap().normalize();
        assert_eq!(s.shortcuts.toggle_top_bar, "ctrl+j");
        assert_eq!(s.shortcuts.split_terminal, "ctrl+shift+d");
    }

    #[test]
    fn patch_touches_only_the_listed_fields() {
        let mut s = Settings::default();
        let patch = json!({ "fontFamily": "Cascadia Code", "fontSize": 18 });
        s.apply_patch(patch.as_object().unwrap()).unwrap();
        s = s.normalize();

        assert_eq!(s.font_family, "Cascadia Code");
        assert_eq!(s.font_size, 18);
        // Everything else survived.
        assert_eq!(s.theme, DEFAULT_THEME);
        assert_eq!(s.quake_shortcut, DEFAULT_QUAKE_SHORTCUT);
        assert_eq!(s.shortcuts.focus_next, "alt+arrowright");
    }

    #[test]
    fn patch_rejects_unknown_keys() {
        let mut s = Settings::default();
        let err = s
            .apply_patch(&json!({ "fontColour": "red" })
                .as_object()
                .unwrap()
                .clone())
            .unwrap_err();
        assert!(err.contains("unknown setting"), "{err}");

        let err = s
            .apply_patch(&json!({ "shortcuts": { "nope": "ctrl+x" } })
                .as_object()
                .unwrap()
                .clone())
            .unwrap_err();
        assert!(err.contains("unknown shortcut"), "{err}");
    }

    #[test]
    fn patch_rejects_the_fields_with_side_effects_or_app_ownership() {
        let mut s = Settings::default();
        let err = s
            .apply_patch(&json!({ "quakeShortcut": "ctrl+g" })
                .as_object()
                .unwrap()
                .clone())
            .unwrap_err();
        assert!(err.contains("set_quake_shortcut"), "{err}");

        let err = s
            .apply_patch(&json!({ "schemaVersion": 99 })
                .as_object()
                .unwrap()
                .clone())
            .unwrap_err();
        assert!(err.contains("schemaVersion"), "{err}");
    }

    #[test]
    fn normalize_clamps_and_repairs() {
        let s = Settings {
            font_size: 999,
            font_family: "   ".to_owned(),
            theme: "chartreuse".to_owned(),
            quake_shortcut: "  ".to_owned(),
            ..Default::default()
        }
        .normalize();

        assert_eq!(s.font_size, MAX_FONT_SIZE);
        assert_eq!(s.font_family, DEFAULT_FONT_FAMILY);
        assert_eq!(s.theme, DEFAULT_THEME);
        assert_eq!(s.quake_shortcut, DEFAULT_QUAKE_SHORTCUT);

        let s = Settings {
            font_size: 0,
            ..Default::default()
        }
        .normalize();
        assert_eq!(s.font_size, MIN_FONT_SIZE);

        // F12: bad edge falls back, out-of-range percent clamps to the bounds.
        let s = Settings {
            quake_edge: "middle".to_owned(),
            quake_height_percent: 500,
            ..Default::default()
        }
        .normalize();
        assert_eq!(s.quake_edge, DEFAULT_QUAKE_EDGE);
        assert_eq!(s.quake_height_percent, MAX_QUAKE_HEIGHT_PERCENT);

        let s = Settings {
            quake_height_percent: 1,
            ..Default::default()
        }
        .normalize();
        assert_eq!(s.quake_height_percent, MIN_QUAKE_HEIGHT_PERCENT);
    }

    #[test]
    fn f12_quake_edge_and_height_patch_and_validate() {
        let mut s = Settings::default();
        let patch = json!({ "quakeEdge": "bottom", "quakeHeightPercent": 33 });
        s.apply_patch(patch.as_object().unwrap()).unwrap();
        s = s.normalize();
        assert_eq!(s.quake_edge, "bottom");
        assert_eq!(s.quake_height_percent, 33);
        // Untouched neighbours survive.
        assert_eq!(s.quake_shortcut, DEFAULT_QUAKE_SHORTCUT);
        assert_eq!(s.theme, DEFAULT_THEME);

        // Unknown edge is rejected; height clamps instead of erroring.
        let err = s
            .apply_patch(&json!({ "quakeEdge": "sideways" })
                .as_object()
                .unwrap()
                .clone())
            .unwrap_err();
        assert!(err.contains("unknown quake edge"), "{err}");

        s.apply_patch(&json!({ "quakeHeightPercent": 5 })
            .as_object()
            .unwrap())
            .unwrap();
        assert_eq!(s.quake_height_percent, MIN_QUAKE_HEIGHT_PERCENT);
    }

    #[test]
    fn quake_height_shortcut_keys_patch_and_validate() {
        // Post-M6: the console-height shortcuts are rebindable through the
        // same key-by-key shortcut patch as everything else.
        let mut s = Settings::default();
        let patch = json!({ "shortcuts": {
            "quakeHeightUp": "ctrl+alt+arrowup",
            "quakeHeightDown": "ctrl+alt+pagedown"
        } });
        s.apply_patch(patch.as_object().unwrap()).unwrap();
        assert_eq!(s.shortcuts.quake_height_up, "ctrl+alt+arrowup");
        assert_eq!(s.shortcuts.quake_height_down, "ctrl+alt+pagedown");
        // Untouched neighbours survive.
        assert_eq!(s.shortcuts.toggle_top_bar, "ctrl+t");

        let err = s
            .apply_patch(&json!({ "shortcuts": { "quakeHeightUp": "  " } })
                .as_object()
                .unwrap()
                .clone())
            .unwrap_err();
        assert!(err.contains("must not be empty"), "{err}");
    }

    #[test]
    fn shortcut_patch_merges_key_by_key() {
        let mut s = Settings::default();
        let patch = json!({ "shortcuts": { "focusNext": "alt+right" } });
        s.apply_patch(patch.as_object().unwrap()).unwrap();

        assert_eq!(s.shortcuts.focus_next, "alt+right");
        assert_eq!(s.shortcuts.focus_previous, "alt+arrowleft");

        let err = s
            .apply_patch(&json!({ "shortcuts": { "focusNext": "  " } })
                .as_object()
                .unwrap()
                .clone())
            .unwrap_err();
        assert!(err.contains("must not be empty"), "{err}");
    }

    #[test]
    fn f23_tab_shortcut_keys_patch_and_validate() {
        // F23: tab navigation is rebindable through the same key-by-key
        // shortcut patch as everything else.
        let mut s = Settings::default();
        let patch = json!({ "shortcuts": {
            "tabNext": "ctrl+arrowdown",
            "tabPrevious": "ctrl+arrowup"
        } });
        s.apply_patch(patch.as_object().unwrap()).unwrap();
        assert_eq!(s.shortcuts.tab_next, "ctrl+arrowdown");
        assert_eq!(s.shortcuts.tab_previous, "ctrl+arrowup");
        // Untouched neighbours survive.
        assert_eq!(s.shortcuts.focus_next, "alt+arrowright");
        assert_eq!(s.shortcuts.toggle_top_bar, "ctrl+t");

        let err = s
            .apply_patch(&json!({ "shortcuts": { "tabNext": "  " } })
                .as_object()
                .unwrap()
                .clone())
            .unwrap_err();
        assert!(err.contains("must not be empty"), "{err}");
    }

    #[test]
    fn f23_migration_rebinds_stale_focus_defaults() {
        // A stored document from before F23 carries the old component-focus
        // defaults (ctrl+tab / ctrl+shift+tab). Those keys now belong to tab
        // navigation, so normalize() rebinds the focus cycle to alt+arrows
        // instead of leaving a collision with tab_next/tab_previous.
        let stored = json!({
            "shortcuts": { "focusNext": "ctrl+tab", "focusPrevious": "ctrl+shift+tab" }
        });
        let s: Settings = serde_json::from_value::<Settings>(stored).unwrap().normalize();
        assert_eq!(s.shortcuts.focus_next, "alt+arrowright");
        assert_eq!(s.shortcuts.focus_previous, "alt+arrowleft");
        // The tab keys keep their (new) defaults.
        assert_eq!(s.shortcuts.tab_next, "ctrl+tab");
        assert_eq!(s.shortcuts.tab_previous, "ctrl+shift+tab");

        // Idempotent: a second normalize changes nothing.
        let s2 = s.clone().normalize();
        assert_eq!(s2.shortcuts.focus_next, "alt+arrowright");

        // A user who customised only one focus binding is left alone (no
        // collision to resolve, and their intent is preserved).
        let stored = json!({
            "shortcuts": { "focusNext": "ctrl+tab", "focusPrevious": "ctrl+j" }
        });
        let s: Settings = serde_json::from_value::<Settings>(stored).unwrap().normalize();
        assert_eq!(s.shortcuts.focus_next, "ctrl+tab");
        assert_eq!(s.shortcuts.focus_previous, "ctrl+j");
    }

    #[test]
    fn f3_shortcut_keys_patch_and_validate() {
        let mut s = Settings::default();
        let patch = json!({ "shortcuts": {
            "closeTab": "ctrl+q",
            "copySelection": "ctrl+c", "paste": "shift+insert"
        } });
        s.apply_patch(patch.as_object().unwrap()).unwrap();
        assert_eq!(s.shortcuts.close_tab, "ctrl+q");
        assert_eq!(s.shortcuts.copy_selection, "ctrl+c");
        assert_eq!(s.shortcuts.paste, "shift+insert");
        // Untouched neighbours survive.
        assert_eq!(s.shortcuts.toggle_top_bar, "ctrl+t");
    }

    #[test]
    fn stale_tab_jump_keys_in_a_stored_document_are_ignored() {
        // Old config.json files may still carry the removed F3 tab-jump
        // keys (`tabJump` array and `tabJumpN`). The struct has no
        // deny_unknown_fields, so unknown keys must not sink deserialisation.
        let stored = json!({
            "shortcuts": { "tabJump": ["ctrl+1", "ctrl+2"], "tabJump3": "alt+3" }
        });
        let s: Settings = serde_json::from_value::<Settings>(stored).unwrap().normalize();
        assert_eq!(s.shortcuts.close_tab, "ctrl+w"); // defaults intact
        assert_eq!(s.shortcuts.copy_selection, "ctrl+shift+c");
    }

    #[test]
    fn themes_list_matches_the_renderer_presets() {
        // If this fails, update src/settings/themes.js (or vice versa).
        assert_eq!(
            THEMES,
            ["default", "light", "high-contrast", "solarized-dark"]
        );
    }
}