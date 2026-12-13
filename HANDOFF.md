# Handoff

Last updated: 2026-12-13. This file is small on purpose — only what the next
session needs. All history, evidence and implementation detail lives in
`PROGRESS.md` (chronological, newest first); consult it when you need the why
or the proof. The plan, design and decision log live in `PORTING_PLAN.md`.

## Current state

**Both user-reported settings bugs are fixed and live-verified** (details:
PROGRESS.md → "Settings bugfixes"). `cargo test` **34/34**; no Rust changes.

1. **Font-size input decoupling — fixed.** `SettingsModal.jsx` font field is
   now a controlled `FontSizeInput` (draft state + focused ref): stepper/reset
   clicks update the display immediately, typed values commit on blur/Enter
   with NaN-revert and 8..=32 clamp. Verified live both directions (stepper →
   input → terminal → backend and back).
2. **Default terminal "always cmd" — click path was already correct** (audit +
   live check: with `defaultShell: "wps"` the 🖥️ button spawned
   `powershell.exe` and the tab carried `config.shellId`). **Real gap was the
   drag path**: dragged terminals got no `shellId` and fell back to cmd.
   `App.onExternalDrag` now injects `settings.defaultShell` for dragged
   terminal components without one (same value as the click path).

**Committed and pushed 2026-12-13** (settings-bugfix commit on top of
`ceb1d31` docs-sync); working tree clean.

The §7 "After M6" backlog (quake slide, preferences D23, shortcut rebinding)
and the release-build asset-cache fix remain complete and verified; see
PROGRESS.md.

| Piece | State |
|---|---|
| Renderer (`src/`) | `SettingsModal.jsx` (FontSizeInput), `App.jsx` (drag default-shell) edited this session; everything else as before (D22 + backlog files) |
| `src-tauri` | unchanged this session; `settings.rs`, quake slide, config store all as before |
| Vendored PTY | unchanged: `portable-pty` 0.9.0 + P1/P2, `PATCHES.md` |

## Next steps

- **M6 cutover** (user decision 2026-12-13; plan §7).
  Scope is just six file deletions — everything else is already done:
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
  smoke-tested 2026-12-13 via CDP), so nothing blocks on it.
- **M4 perf battery deferred** (user decision 2026-12-13) — return near
  release. M3 B1/B2/B6 likewise deferred.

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
  before testing the toggle.
* Dev-loop hygiene: launch only via `npm run dev`; killing the app exits
  `tauri dev` code 1 (expected). Editing files while Vite's startup watcher is
  still spinning can kill the dev job (EBUSY) — finish edits before first
  start, or restart the job. Vite transform-cache corruption symptom + fix in
  PROGRESS.md.
* `tauri-pilot`: `click` takes a positional ref and works unfocused;
  `press`/`type` need OS focus — for in-app shortcuts dispatch synthetic
  `KeyboardEvent`s via `eval` instead (plain DOM listeners, no `isTrusted`
  check). `ipc create_terminal` can't be driven from the CLI (Channel arg).
* Debounced saves lose ≤ ~250 ms on abrupt kill (accepted).
* `npm run dev` prints Dart Sass deprecation warnings. Cosmetic, inherited.
* Debug app currently **running** (background `npm run dev` job).

## Open questions

* Whether the settings gear should be reachable with the TopBar hidden.
* The plan has not had a start-to-finish consistency read since D22.
* M5 packaging specifics (icons, installer, updater) — parked with M5.