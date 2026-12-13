# Handoff

Last updated: 2026-12-13. This file is small on purpose — only what the next
session needs. All history, evidence and implementation detail lives in
`PROGRESS.md` (chronological, newest first); consult it when you need the why
or the proof. The plan, design and decision log live in `PORTING_PLAN.md`.

## Current state

**The §7 "After M6" backlog is complete** (user instruction 2026-12-13: build
all three deferred features without pausing). All live-verified;
`cargo test` **34/34**; frontend builds clean. Uncommitted — committing is
left to the user:

1. **Quake slide animation** (`window/quake.rs`, D21 superseded): 9 frames /
   150 ms, 250 ms debounce, `animating` guard on bounds saves (D24),
   `generation` supersede counter; slide + focus-only + plain paths all
   observed live via `GetWindowRect` sampling; final bounds persisted.
2. **Application preferences** (D23): `settings` key in `config.json`
   (`settings.rs`, strict `apply_patch`, `normalize`); commands
   `get_settings` / `save_settings` / `set_quake_shortcut` (register-new-first,
   persists only on success); `SettingsModal.jsx` (Appearance / Shell /
   Shortcuts, shortcut capture, conflict detection, reset); themes apply to
   xterm live; gear button in TopBar; `Ctrl+,` opens settings.
3. **Keyboard shortcuts**: global quake shortcut rebindable at runtime with
   occupied-shortcut feedback; in-app bindings (Ctrl+Tab family, Ctrl+T,
   Ctrl+F, Ctrl+,) rebindable via the same modal; `platform/shortcuts.js`
   shared matcher; modal keyboard-isolated.

Plan updated same day: §2.4 note, §3.1 rows 9–11, §7 backlog marks, D21
revised, **D23/D24 added**. Evidence and live-verification details:
PROGRESS.md → "After-M6 backlog implemented".

**Release-build editor bug fixed same day** (tauri-codegen asset-cache
poisoning: a 0-byte brotli entry made Tauri serve index.html for a .js
chunk). `src-tauri/build.rs` now self-heals by deleting 0-byte cache entries;
release build rebuilt and verified. Details: PROGRESS.md → "Release-build
editor fix".

| Piece | State |
|---|---|
| Renderer (`src/`) | D22 edits + new: `SettingsModal.jsx`, `useSettings.jsx`, `settings/themes.js`, `platform/shortcuts.js`; `App.jsx`, `TopBar.jsx`, `TerminalComponent.jsx`, `useFocusManager.js`, `main.jsx`, `app.scss`, `electronAPICompat.js` edited |
| `src-tauri` | new `settings.rs`, `commands/settings.rs`; `quake.rs` rewritten (slide); `config.rs`, `state.rs`, `lib.rs`, `commands/mod.rs` extended |
| Vendored PTY | unchanged: `portable-pty` 0.9.0 + P1/P2, `PATCHES.md` |

## Next steps

- **Settings bugs (user-reported 2026-12-13, not yet reproduced/fixed):**
  1. Font size: changing it updates the font but not the input value; the
     input only shows the real value after reopening settings — the two seem
     decoupled (check `SettingsModal.jsx` / `useSettings.jsx`).
  2. Default terminal setting does nothing — the default terminal button
     always opens cmd (check the shell default in `create_terminal`).
- **M6 cutover** (user decision 2026-12-13; plan §7).
  Scope is now just six file deletions — everything else is already done:
  1. `git rm` these (they reference only each other; the renderer imports
     none of them — verified by repo-wide grep, `index.html` loads
     `src/main.jsx`): `src/main.js`, `src/preload.js`,
     `src/globalShortcuts.js`, `src/toggleAnimation.js`,
     `src/windowUtils.js`, `src/shellConfig.js`.
  2. `package.json` / `package-lock.json` are already Electron-free —
     nothing to remove (verified 2026-12-13).
  3. Do **not** touch `C:\dev\AI\FlexClaude2` (read-only rule; the user's
     packaged Electron app stays independent).
  4. Verify: `npm run build:react`, `npm run dev` (app + toggle + settings
     still work), `cargo test` (34/34). Then log in PROGRESS.md.
- **M5 packaging deferred in full** (user decision 2026-12-13) — icons,
  installer, updater story all parked. The release binary already builds and
  runs (`cargo build --release --features tauri/custom-protocol`;
  smoke-tested 2026-12-13 — editor and terminal verified live via CDP after
  the asset-cache fix), so nothing blocks on it.
- **M4 perf battery deferred** (user decision 2026-12-13) — return near
  release. M3 B1/B2/B6 likewise deferred.

## Known rough edges, expected and not bugs

* **Settings gear lives in the TopBar, which is hidden by default** — with the
  bar hidden, settings are reachable only via `Ctrl+,`. Deliberate for now;
  revisit if users miss it.
* Top bar hidden by default (Ctrl+T shows it); window immovable by design.
* **A restored terminal's viewport is blank — by design** (history above).
* Shells verified end-to-end: `cmd`, `pwsh` (`powershell`), `wps`. `wsl` never
  run under this code.
* Quake shortcut registration failure is fatal (modal + exit(1), D14/D22).
  The user's packaged Electron app owns `` Alt+` `` while running — quit it
  before testing the toggle.
* Dev-loop hygiene: launch only via `npm run dev`; killing the app exits
  `tauri dev` code 1 (expected). Vite transform-cache corruption symptom +
  fix in PROGRESS.md.
* `tauri-pilot ipc create_terminal` can't be driven from the CLI (Channel
  arg); use restored-layout ids with `write_terminal`/`close_terminal`.
* `press`/`type` need OS focus; when the window is hidden, fire the global
  hotkey via `keybd_event` with correct scan codes (Alt=0x38, `` ` ``=0x29;
  scan code 0 does **not** fire `RegisterHotKey`).
* Debounced saves lose ≤ ~250 ms on abrupt kill (accepted).
* `npm run dev` prints Dart Sass deprecation warnings. Cosmetic, inherited.
* Debug app currently **stopped**; restart via background `npm run dev`.

## Git state

HEAD `8528d1a` (After-M6 backlog; `2d70d4a` = docs sync, `47501d6` = D22).
Working tree **dirty** with the uncommitted release-build fix + doc updates
(list via `git status`). Committing is left to the user.

## Open questions

* Whether the settings gear should be reachable with the TopBar hidden.
* The plan has not had a start-to-finish consistency read since D22.
* M5 packaging specifics (icons, installer, updater) — parked with M5.