# Handoff

Last updated: 2026-12-23. This file is small on purpose — only what the next
session needs. All history, evidence and implementation detail lives in
`PROGRESS.md` (chronological, newest first); consult it when you need the why
or the proof. The original porting plan (design, milestones, decision log
D1–D26) is archived at `archive/PORTING_PLAN.md` — the port is complete and
the app has moved beyond the Electron source. Bugs and feature requests are
tracked separately in `BACKLOG.md`.

## Current state

On `main`. **F24 — terminal cwd retained across app restarts** is committed
(`3b86c1e`); the app is feature-complete through M6 + the whole F/P line
(status bar, open-in-Explorer, native DnD, F16 pwd tracing, F23 shortcuts,
F24 cwd retention). 255 vitest tests pass; full `npm run build` passes.

**Backlog bugs 1/2/3/4/5 are fixed + user-accepted and committed**
(2026-12-23; details in PROGRESS.md). Bug 5 was committed earlier
(`dirtyBuffer.js` exact comparison); the rest of the batch — including the
terminal scrollbar follow-up — is in the commit made after the release
re-test. The TEMP DEBUG block has been removed from `EditorComponent.jsx`.
Bug 2 uses an unpadded `.terminal-xterm-host` inside the 4 px theme-coloured
wrapper so FitAddon measures the correct content box. The scrollbar work is
variable-driven viewport offsets that reserve the focus outline on
top/right/bottom, and the native scrollbar hidden unless the terminal is
focused. Bug 6 (maximize/restore loses focus) is captured for the next
session — see Next steps.

This session (2026-12-23, second sitting):

- **Open-in-Explorer live re-check done** (closes the old next-step #2): on
  the running debug app, a cmd terminal cd'd into a fresh dir reported a
  forward-slash cwd, and the status-bar "Open current path in Explorer"
  folder icon opened exactly that folder in Explorer — the 2026-12-22
  `/`→`\` normalisation fix confirmed end-to-end; a wsl tab shows no folder
  icon (the gate rejects the no-cwd / Linux path). Evidence in PROGRESS.md.
- **Porting plan archived**: `PORTING_PLAN.md` → `archive/PORTING_PLAN.md`
  (`git mv`). The port is complete and the app moved beyond the Electron
  source; the decision log D1–D26 lives on inside the archived file.

| Piece | State |
|---|---|
| Renderer (`src/`) | M6 + all F/P features + Batch 2 + fixes + native DnD + status bar + open-in-Explorer; vitest **255 tests** |
| `src-tauri` | M6 + F1 cwd, clipboard, presets, history, log rotation, F15 reveal, F14 mtime, F16 pwd, F23 shortcuts, `open_path_in_explorer`, **F24 cwd retention**; native drag-drop; 85 cargo tests |
| Vendored PTY | unchanged: `portable-pty` 0.9.0 + P1/P2, `PATCHES.md` |
| Deps | tauri 2.13.1, monaco 0.58.0; skips documented in PROGRESS.md |

## Feature backlog

F13–F23 are **done** (details in PROGRESS.md). **F17 — status bar** has its
first slice (pwd only) plus the editor-path/folder-icon/dirty-dot slice;
further status-bar content is still **GATED by the user** — do not expand it
unprompted. **F24 — cwd retention across restarts** is done and committed
(`3b86c1e`).

## Next steps

1. **Next session: bugs 6 and 7.** Bug 6 — maximize/restore loses focus:
   focus should return to the affected component after maximize/restore.
   Bug 7 — disable SPLIT when a terminal is maximized (re-enable on restore).
   See BACKLOG.md. Bug 6 likely involves a missing focus funnel on the
   maximize/restore model change, akin to the MOVE_NODE fix for bug 4.
2. **Optional live follow-up**: start a dev instance, then use tauri-pilot to
   inspect the terminal ring/geometry. Quit any running instance before
   launching another because the `` Alt+` `` quake hotkey is exclusive.
3. **Future run (user-deferred, do not start unprompted)**: flexlayout-react
   0.7.15 → 0.11.2 upgrade and @xterm/xterm 5.5 → 6.0 (reasons in PROGRESS.md).
4. Pre-release gates parked by user decision: M5 packaging/updater, M4 perf
   battery, M3 B1/B2/B6.

## Known rough edges, expected and not bugs

* **F24 hard-kill edge**: a hard kill (taskkill /F) never runs the exit
  handlers, so that session's cwds are not captured — same posture as the
  scrollback "abrupt kill" note. Only the selected tab of each tabset is
  mounted (FlexLayout), so only those tabs' cwds are captured; a non-selected
  tab is created on demand and spawns in home until it has been selected once.
* **F16 cwd tracing**: pwsh/wps/WSL via OSC 7 hooks; cmd and `bash.exe`
  custom shells via the PEB fallback (`pty/peb_cwd.rs`). Non-bash custom
  shells still report no cwd (splits and restarts spawn in home).
* **Multi-file drop opens only the first path** (`paths[0]`) — avoids an
  `editorCounter` collision; multi-file is a possible follow-up.
* **Positional drop leans on FlexLayout internals**: the drag-leave teardown
  calls `DragDrop.instance._onDragCancel()` (a private method); a flexlayout
  upgrade could break it.
* **Pilot `ipc save_settings`/`save_shells` don't update the running app's
  React state** (settings load once on mount) — backend changes need a restart.
* **The user's `openCommandPalette` binding is `f1`**, not the default.
* **Test residue in the user's app state**: `defaultShell` left as `"wps"`; a
  few test terminals/tabs in the saved layout; font size 14. The F24 live test
  added a `terminalCwds` key to `config.json` (real dirs; harmless, overwritten
  on the next exit).
* Top bar hidden by default (Ctrl+T shows it) and floats over the tab row;
  window immovable by design; a restored terminal's viewport is blank — by
  design.
* Quake shortcut registration failure is fatal (modal + exit(1)). The
  `` Alt+` `` hotkey is held by whichever instance of this project is running
  (dev or built exe, both named `flexclaude-terminal`; the Electron app is
  retired) — quit any running instance before launching another.
* Dev-loop hygiene: launch only via `npm run dev`; killing the app exits
  `tauri dev` (expected). Vite transform-cache corruption symptom + fix in
  PROGRESS.md.
* `tauri-pilot`: `click` takes a positional ref and works unfocused;
  `press`/`type` need OS focus — for in-app shortcuts dispatch synthetic
  `KeyboardEvent`s via `eval`. Pilot `drag` must move >5 px and emits
  `button !== 0` on mousedown. Pilot can't simulate OS `CF_HDROP` file drags.
* Debounced saves lose ≤ ~250 ms on abrupt kill (accepted).

## Open questions

* F23 rebinds the component-focus cycle to alt+arrowleft/right; worth a live
  check that they don't collide with shell word-movement (details in PROGRESS.md).
