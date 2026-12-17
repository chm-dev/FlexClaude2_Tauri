# Handoff

Last updated: 2026-12-17. This file is small on purpose — only what the next
session needs. All history, evidence and implementation detail lives in
`PROGRESS.md` (chronological, newest first); consult it when you need the why
or the proof. The plan, design and decision log live in `PORTING_PLAN.md`.

## Current state

**Branch `feature/post-m6-improvements`** at `43686e1`, tree clean. The
post-M6 roadmap is **complete**: F1–F12, P1–P10, the user-added features
(context menu, shell-based tab naming, floating editor controls, top-bar
title removal) and a dependency-upgrade pass — plus post-roadmap fixes:
split shell inheritance (`ba9f29e`), editor Save/Open (`4815283`), build
fix record (`06a86b4`), tab-jump shortcut removal (`10cd9cf`), quake-height
resize shortcuts (`6c4be2d`, default direction inverted in `0b491f1`:
ArrowUp decreases / ArrowDown increases), unified tab naming (`949baa8`),
top-bar trim + 2x cog (`b209700`), zero terminal-wrapper padding (`21f58fe`),
panel chrome unification (`5f2ef92`), terminal 3px inset + tabset fix
(`43686e1`). PROGRESS.md has the hashes + evidence.

| Piece | State |
|---|---|
| Renderer (`src/`) | M6 + all F/P features; vitest suite (58 tests, `npm run test`) |
| `src-tauri` | M6 + F1 cwd hook, clipboard, presets, history store, log rotation; 69 cargo tests |
| Vendored PTY | unchanged: `portable-pty` 0.9.0 + P1/P2, `PATCHES.md` |
| Deps | tauri 2.13.1, monaco 0.58.0; skips documented in PROGRESS.md |

## Feature backlog — requested 2026-12-17 (docs-only session; not started)

For the next dev sessions; details in PROGRESS.md and PORTING_PLAN.md §7
("Batch 2", F13–F18). F17 is gated — do not start it unprompted.

1. **F13 — disable tab rename for file-backed editor tabs**: when a tab holds
   the actual file from disk, the tab name is the filename; rename disabled.
2. **F14 — modified-file protection in the editor**: star on the tab title +
   alert before closing when a file opened from disk changes. *Confirm scope
   with the user first* (dirty buffer vs. external change detection).
3. **F15 — "Open File location" in the editor context menu** for tabs opened
   from disk (reveal the file in Explorer).
4. **F16 — pwd tracing across all known shells**: custom implementation per
   shell (cmd, bash); shell ids `cmd`, `powershell`, `wps`, `wsl`.
5. **F17 — status bar: GATED by the user.** More specifics needed before
   actionable; kept in the backlog so it is not forgotten.
6. **F18 — trim the Monaco editor context menu (if possible)**: remove the
   first group — Go to Definition, Go to References, Go to Symbol, Peek.
   Feasibility to confirm in Monaco 0.58.0; user said "if possible".

## Next steps

1. **Future run (user-deferred, do not start unprompted)**: flexlayout-react
   0.7.15 → 0.11.2 upgrade (needs `flex_theme.scss` rewrite for the
   `--fl-*` theme vars + new component API) and @xterm/xterm 5.5 → 6.0
   (viewport/scrollbar rework). Both skipped in the upgrade pass with full
   reasons in PROGRESS.md.
2. Pre-release gates parked by user decision: M5 packaging/updater, M4 perf
   battery, M3 B1/B2/B6.
3. Optional loose ends if ever picked up: P7 "history restored" watermark was
   skipped; `npm audit`'s 7 pre-existing advisories resolve only via the
   deferred majors above.

## Known rough edges, expected and not bugs

* **Pilot `ipc save_settings` / `save_shells` do not update the running app's
  React state** (settings load once on mount) — backend-side changes need an
  app restart before the UI path sees them.
* **Synthetic `` Alt+` `` does not trigger `RegisterHotKey`** in headless
  sessions (SendInput/keybd_event/enigo all fail) — F12's live hotkey-toggle
  check is impossible here; geometry is covered by unit tests instead.
* **Test residue in the user's app state**: `defaultShell` left as `"wps"`
  (user can reset in Settings → Shell); a few test terminals remain in the
  saved layout; font size restored to 14. The user's stored layout still
  carries the pre-P6 `"global": {}` — future app saves rewrite it with the
  full block.
* Top bar hidden by default (Ctrl+T shows it); window immovable by design;
  a restored terminal's viewport is blank — by design (history restores on
  app restart with the tab still in the layout; closing a tab deletes its
  history file).
* Quake shortcut registration failure is fatal (modal + exit(1), D14/D22).
  The user's packaged Electron app owns `` Alt+` `` while running — quit it
  before testing the toggle. A stale Tauri instance also holds the hotkey:
  "HotKey already registered" in `app.log` means an old instance is alive.
* Dev-loop hygiene: launch only via `npm run dev`; killing the app exits
  `tauri dev` code 1 (expected). Editing files while Vite's startup watcher is
  still spinning can kill the dev job (EBUSY). Vite transform-cache corruption
  symptom + fix in PROGRESS.md. An orphaned `node …vite.js` child → "Port
  5173 already in use" (verify CommandLine before killing).
* `tauri-pilot`: `click` takes a positional ref and works unfocused;
  `press`/`type` need OS focus — for in-app shortcuts dispatch synthetic
  `KeyboardEvent`s via `eval` (plain DOM listeners, no `isTrusted` check).
  `ipc create_terminal` can't be driven from the CLI (Channel arg). Pilot
  `drag` must move >5 px; FlexLayout honors shell drops only on dragenter.
* Debounced saves lose ≤ ~250 ms on abrupt kill (accepted).

## Open questions

* The plan has not had a start-to-finish consistency read since D22.