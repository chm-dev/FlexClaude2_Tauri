# Handoff

Last updated: 2026-12-14. This file is small on purpose — only what the next
session needs. All history, evidence and implementation detail lives in
`PROGRESS.md` (chronological, newest first); consult it when you need the why
or the proof. The plan, design and decision log live in `PORTING_PLAN.md`.

## Current state

**Branch `feature/post-m6-improvements`** (from `main@e44ed38`, clean at fork
point). The post-M6 roadmap agreed with the user 2026-12-14 is recorded in
`PORTING_PLAN.md` §7 "After M6 — roadmap": features **F1–F12** and polish
**P1–P10**, each with its code anchor. **Batch 1 = F2 → P1 → P3 → F6.**
Docs changes are uncommitted (committing is the user's).

| Piece | State |
|---|---|
| Renderer (`src/`) | As at M6 cutover: settings surface, terminal search, scrollback persistence, quake slide (D23/D24) |
| `src-tauri` | As at M6 cutover: `settings.rs`, `job.rs`, config store, replay buffer all as before |
| Vendored PTY | unchanged: `portable-pty` 0.9.0 + P1/P2, `PATCHES.md` |

## Next steps

1. **F2 — split-pane UI (start here).** `App.jsx::addSplitTerminal` (~line
   403) is fully implemented and `TopBar` receives the prop, but nothing ever
   calls it — dead wiring. Add a trigger: a TopBar button and/or tab context
   menu; optionally a new shortcut action (mirror in Rust
   `settings.rs Shortcuts::default()` + `shortcuts.js SHORTCUT_ACTIONS`,
   conflict detection comes for free). Verify: `npm run build:react`, then
   `npm run dev` + tauri-pilot — trigger the split, confirm a second PTY tab
   appears beside the first (filesystem-side-effect check per AGENTS pitfalls).
2. Then batch 1 in order: **P1** (gate `console.log` out of prod builds —
   `App.jsx`/`TopBar.jsx`/`TerminalComponent.jsx`), **P3** (`config.json.bak`
   + fallback in `config.rs`, per R14), **F6** (system tray icon: show/hide,
   settings, quit).
3. After batch 1: rest of the roadmap per `PORTING_PLAN.md` §7. Pre-release
   gates unchanged and still parked by user decision: M5 packaging/updater,
   M4 perf battery, M3 B1/B2/B6.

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

## Open questions

* The plan has not had a start-to-finish consistency read since D22.
* F2's trigger shape (TopBar button vs tab context menu vs both) — decide at
  implementation; F6's tray menu items likewise.
