# Handoff

Last updated: 2026-12-13. This file is small on purpose — only what the next
session needs. All history, evidence and implementation detail lives in
`PROGRESS.md` (chronological, newest first); consult it when you need the why
or the proof. The plan, design and decision log live in `PORTING_PLAN.md`.

## Current state

**M6 cutover is done** (user decision 2026-12-13; plan §7, simplified by D22 —
no parity soak). The six Electron-era leftover files
(`src/main.js`, `src/preload.js`, `src/globalShortcuts.js`,
`src/toggleAnimation.js`, `src/windowUtils.js`, `src/shellConfig.js`) are
deleted via `git rm`. Pre-delete grep: they referenced only each other;
`index.html` loads `src/main.jsx`. `package.json`/`package-lock.json` were
already Electron-free. `C:\dev\AI\FlexClaude2` untouched (read-only rule).

Verification all green (details: PROGRESS.md → "M6 cutover"):
`npm run build:react` ok; `cargo test` **34/34**; `npm run dev` — app runs,
`tauri-pilot ping` ✓, `get_available_shells` contract intact, renderer
mounted with xterm, quake shortcut registered.

**Committed and pushed 2026-12-13** (`02d822c` chore: M6 cutover, on top of
`4c4bae6`); working tree clean.

**2026-12-14 (uncommitted)**: spreadsheet canvas background lifted from black
to mid-gray via the CSS filter in `src/scss/app.scss` (fortune-sheet 1.0.4
has no dark theme; see PROGRESS.md → "Spreadsheet canvas"). Build + pilot
screenshot verified.

| Piece | State |
|---|---|
| Renderer (`src/`) | Six Electron leftovers deleted; everything else as before (D22 + backlog files + settings bugfixes) |
| `src-tauri` | unchanged; `settings.rs`, quake slide, config store all as before |
| Vendored PTY | unchanged: `portable-pty` 0.9.0 + P1/P2, `PATCHES.md` |

## Next steps

- Nothing is pending — the §7 "After M6" backlog is complete and verified,
  and M6 is committed (`02d822c`).
- Everything scheduled is deferred by user decision (2026-12-13) and returns
  near release: **M5 packaging** (icons, installer, updater — the release
  binary already builds and runs), **M4 perf battery**, **M3 B1/B2/B6**.
  Await the user's choice; don't start these unprompted.

## Known rough edges, expected and not bugs

* **Pilot `ipc save_settings` does not update the running app's React state**
  (settings load once on mount) — backend-side settings changes need an app
  restart before the UI path sees them.
* **Test residue in the user's app state**: `defaultShell` left as `"wps"`
  (user can change/reset in Settings → Shell); a few test terminals remain in
  the saved layout; font size restored to 14.
* **Settings gear lives in the TopBar, which is hidden by default** — with the
  bar hidden, settings are reachable only via `Ctrl+,`. Deliberate for now.
* Top bar hidden by default (Ctrl+T shows it); window immovable by design.
* **A restored terminal's viewport is blank — by design** (history above).
* Restored/old tabs keep their own shell — the default-shell setting only
  affects newly created terminals (by design).
* Shells verified end-to-end: `cmd`, `pwsh` (`powershell`), `wps`. `wsl` never
  run under this code.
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
* `npm run dev` prints Dart Sass deprecation warnings. Cosmetic, inherited.

## Open questions

* Whether the settings gear should be reachable with the TopBar hidden.
* The plan has not had a start-to-finish consistency read since D22.
* M5 packaging specifics (icons, installer, updater) — parked with M5.