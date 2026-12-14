# Handoff

Last updated: 2026-12-14. This file is small on purpose — only what the next
session needs. All history, evidence and implementation detail lives in
`PROGRESS.md` (chronological, newest first); consult it when you need the why
or the proof. The plan, design and decision log live in `PORTING_PLAN.md`.

## Current state

**Branch `feature/post-m6-improvements`** (from `main@e44ed38`). Roadmap batch
1 is **implemented and committed** (2026-12-14, one commit each): F2 split-pane
UI (`b8e1a95`), P1 console gating (`813ffa2`), P3 config .bak fallback
(`f8cbabf`), F6 tray icon (`936c3a4`). Detail in PROGRESS.md. User policy this
session: **commit after each feature**. Remaining roadmap: F1, F3–F5, F7–F12,
P2, P4–P10 (`PORTING_PLAN.md` §7).

| Piece | State |
|---|---|
| Renderer (`src/`) | M6 + F2 split trigger + open-settings listener |
| `src-tauri` | M6 + split_terminal shortcut (serde per-field default), config .bak, tray icon |
| Vendored PTY | unchanged: `portable-pty` 0.9.0 + P1/P2, `PATCHES.md` |

## Next steps

1. Continue the roadmap in order: **F1** (per-tab cwd), **F3** (more shortcut
   actions), **F4** (WebLinksAddon), **F5** (exit notification), **F7**
   (single instance), **F8** (command palette), **F9** (file-backed editor
   tabs), **F10** (layout presets), **F11** (shell profiles), **F12** (quake
   position/size), then polish P2, P4–P10. Commit after each.
2. Pre-release gates unchanged and still parked by user decision: M5
   packaging/updater, M4 perf battery, M3 B1/B2/B6.

## Known rough edges, expected and not bugs

* **Pilot `ipc save_settings` does not update the running app's React state**
  (settings load once on mount) — backend-side settings changes need an app
  restart before the UI path sees them.
* **Test residue in the user's app state**: `defaultShell` left as `"wps"`
  (user can change/reset in Settings → Shell); a few test terminals remain in
  the saved layout; font size restored to 14.
* **Settings gear lives in the TopBar, which is hidden by default** — with the
  bar hidden, settings are reachable only via `Ctrl+,`. Roadmap item F6
  (tray icon) is the intended fix.
* Top bar hidden by default (Ctrl+T shows it); window immovable by design.
* **A restored terminal's viewport is blank — by design** (history above).
* Restored/old tabs keep their own shell — the default-shell setting only
  affects newly created terminals (by design).
* Shells verified end-to-end: `cmd`, `pwsh` (`powershell`), `wps`. `wsl` never
  run under this code (roadmap P10).
* Quake shortcut registration failure is fatal (modal + exit(1), D14/D22).
  The user's packaged Electron app owns `` Alt+` `` while running — quit it
  before testing the toggle. A stale Tauri instance also holds the hotkey:
  "HotKey already registered" in `app.log` means an old instance is alive.
* Dev-loop hygiene: launch only via `npm run dev`; killing the app exits
  `tauri dev` code 1 (expected). Editing files while Vite's startup watcher is
  still spinning can kill the dev job (EBUSY) — finish edits before first
  start, or restart the job. Vite transform-cache corruption symptom + fix in
  PROGRESS.md. A session ending can orphan its `node …vite.js` child —
  "Port 5173 already in use" means check for one (verify CommandLine before
  killing).
* `tauri-pilot`: `click` takes a positional ref and works unfocused;
  `press`/`type` need OS focus — for in-app shortcuts dispatch synthetic
  `KeyboardEvent`s via `eval` instead (plain DOM listeners, no `isTrusted`
  check). `ipc create_terminal` can't be driven from the CLI (Channel arg).
* Debounced saves lose ≤ ~250 ms on abrupt kill (accepted).
* `npm run dev` prints Dart Sass deprecation warnings. Cosmetic (roadmap P10).

## Future runs (explicitly deferred by user)

* **flexlayout-react 0.7.15 → 0.11.2 upgrade** — breaking chain (0.9.0
  functional-component rewrite, 0.10.6 getSelected semantics, 0.11.0 theme CSS
  vars `--color-*`→`--fl-*`); requires rewriting `src/scss/flex_theme.scss` and
  migrating to the new component API. Not in the current run.
* **@xterm/xterm 5.5.0 → 6.0 upgrade** (with addon-fit/search/webgl lockstep
  minors) — xterm 6 reworks viewport/scrollbar, removes `windowsMode`/
  `fastScrollModifier`/canvas renderer. Terminal rendering is core; needs a
  dedicated run. Not in the current run.

## Open questions

* The plan has not had a start-to-finish consistency read since D22.
* F2's trigger shape (TopBar button vs tab context menu vs both) — decide at
  implementation; F6's tray menu items likewise.
