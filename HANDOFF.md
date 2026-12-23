# Handoff

Last updated: 2026-12-23. This file is small on purpose — only what the next
session needs. All history, evidence and implementation detail lives in
`PROGRESS.md` (chronological, newest first); consult it when you need the why
or the proof. The plan, design and decision log live in `PORTING_PLAN.md`.

## Current state

On `main`. Latest, **uncommitted**: **F24 — terminal cwd retained across app
restarts**. A restored terminal tab now reopens in the directory it was in at
the last app exit, not its creation-time `config.cwd` (or home). Backend-side,
exit-time capture:

- `config.rs`: new `terminalCwds` key (id → cwd map; empty removes it).
- `pty/manager.rs`: `live_cwds()` snapshots every Ready slot's cwd.
- `lib.rs`: `capture_terminal_cwds` runs before `close_all()` in all three
  shutdown paths, guarded by `AppState::cwds_captured` so the multiple exit
  events of one shutdown capture exactly once (later ones would otherwise see
  the closed PTYs and wipe the map). The capture *replaces* the map, so closed
  / exited terminals drop out automatically.
- `commands/terminal.rs`: `create_terminal` resolves spawn cwd as
  **stored (if valid) → renderer `cwd` arg (if valid) → home**. The stored
  entry wins over the renderer arg because for a restored tab that arg is the
  stale creation-time value; a split/new-tab carries a fresh id with no stored
  entry, so F1/F16 inheritance is unaffected.

Verified: cargo **85** (+1 config test), vitest **243**, `build:react`. Live
end-to-end via tauri-pilot on the real 8-tab layout: cd'd terminal-30 (cmd, no
`config.cwd`) to `…\FlexClaude2_RUST\src`, closed → `terminalCwds` captured it,
restarted → it reopened there; and terminal-26 (layout `config.cwd=C:/Users`)
cd'd to `C:\dev` reopened in `C:/dev` — the store beats the stale
creation-time value. Details + evidence in PROGRESS.md.

Everything before this is committed and merged: status bar (pwd + editor file
path + folder icon + dirty dot), open-in-Explorer (context menu + status-bar
folder icon, `open_path_in_explorer`), floating top bar, native Tauri
drag-and-drop, F16 pwd tracing (OSC 7 hooks + PEB fallback for cmd/bash.exe),
F23 shortcuts, and the earlier milestones. See PROGRESS.md for the record.

| Piece | State |
|---|---|
| Renderer (`src/`) | M6 + all F/P features + Batch 2 + fixes + native DnD + status bar + open-in-Explorer; vitest **243 tests** |
| `src-tauri` | M6 + F1 cwd, clipboard, presets, history, log rotation, F15 reveal, F14 mtime, F16 pwd, F23 shortcuts, `open_path_in_explorer`, **F24 cwd retention**; native drag-drop; 85 cargo tests |
| Vendored PTY | unchanged: `portable-pty` 0.9.0 + P1/P2, `PATCHES.md` |
| Deps | tauri 2.13.1, monaco 0.58.0; skips documented in PROGRESS.md |

## Feature backlog

F13–F23 are **done** (details in PROGRESS.md). **F17 — status bar** has its
first slice (pwd only) plus the editor-path/folder-icon/dirty-dot slice;
further status-bar content is still **GATED by the user** — do not expand it
unprompted. **F24 — cwd retention across restarts** is done (this session).

## Next steps

1. **Await the user's test acceptance of F24, then commit it** (new workflow:
   the AI commits only after handover + acceptance). The cwd-retention change
   spans `config.rs`, `pty/manager.rs`, `lib.rs`, `commands/terminal.rs` + the
   new config test. Suggested message: `feat: retain terminal cwd across app
   restarts`. `npm run build` (full Tauri build) was run before this handover —
   see PROGRESS.md for the result.
2. **Optional live re-check** of the Open-in-Explorer forward-slash fix
   (2026-12-22): `files.rs` normalises `/`→`\` before `ShellExecuteW`; the
   fix is in the code and the debug exe was rebuilt since, but confirm on a
   real focused window that a Windows terminal's "Open current path in
   Explorer" opens the cwd (and a WSL tab shows it disabled).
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
* Quake shortcut registration failure is fatal (modal + exit(1)). The user's
  packaged Electron app owns `` Alt+` `` while running — quit it before testing.
* Dev-loop hygiene: launch only via `npm run dev`; killing the app exits
  `tauri dev` (expected). Vite transform-cache corruption symptom + fix in
  PROGRESS.md.
* `tauri-pilot`: `click` takes a positional ref and works unfocused;
  `press`/`type` need OS focus — for in-app shortcuts dispatch synthetic
  `KeyboardEvent`s via `eval`. Pilot `drag` must move >5 px and emits
  `button !== 0` on mousedown. Pilot can't simulate OS `CF_HDROP` file drags.
* Debounced saves lose ≤ ~250 ms on abrupt kill (accepted).

## Open questions

* The plan has not had a start-to-finish consistency read since D22.
* F23 rebinds the component-focus cycle to alt+arrowleft/right; worth a live
  check that they don't collide with shell word-movement (details in PROGRESS.md).