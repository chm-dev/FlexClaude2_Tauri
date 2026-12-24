# Handoff

Last updated: 2026-12-24. Only what the next session needs; history and
evidence live in `PROGRESS.md` (newest first). The porting plan (D1–D26) is
archived at `archive/PORTING_PLAN.md`; open bugs/features are in `BACKLOG.md`.

## Current state

On `fix/backlog-bugs`. Feature-complete through M6 + the whole F/P line
(status bar, open-in-Explorer, native DnD, F16 pwd tracing, F23 shortcuts,
F24 cwd retention). **341 vitest tests pass**; full `npm run build` passes
(release exe + NSIS bundle 5.76 MiB).

**Bugs 11–12 are fixed in the working tree (2026-12-24), live-verified and
awaiting user re-test; uncommitted — do not commit before acceptance.** Bug 11:
restored disk-file editors defer the Monaco mount until the initial file read
settles (Ctrl+Z after launch no longer wipes them); bug 12: the status-bar
dirty dot only shows while the dirty editor is the focused component. Full
`npm run build` already passed on this tree. Bugs 1–10 are accepted/committed.

| Piece | State |
|---|---|
| Renderer (`src/`) | M6 + all F/P features + Batch 2 + fixes + native DnD + status bar + open-in-Explorer; vitest **341 tests** |
| `src-tauri` | M6 + F1 cwd, clipboard, presets, history, log rotation, F15 reveal, F14 mtime, F16 pwd, F23 shortcuts, `open_path_in_explorer`, F24 cwd retention; native drag-drop; 85 cargo tests |
| Vendored PTY | unchanged: `portable-pty` 0.9.0 + P1/P2, `PATCHES.md` |
| Deps | tauri 2.13.1, monaco 0.58.0; skips documented in PROGRESS.md |

## Next steps

1. **User re-test bugs 11–12**; on acceptance commit the bug 11–12 batch
   (`46a00d2` holds bugs 6–10).
2. **New feature backlog (BACKLOG.md #3–#7) is for subsequent sessions.** Gates:
   #5 Monaco hotkey list needs the user's decision before implementation; #6
   hardware metrics requires research first (PowerToys Performance Monitor is
   only a starting point — evaluate Rust libraries/Windows APIs for efficiency);
   #7 settings tabs/layout overhaul needs user tests before the final commit.
3. **Future run (user-deferred, do not start unprompted)**: flexlayout-react
   0.7.15 → 0.11.2 and @xterm/xterm 5.5 → 6.0 (reasons in PROGRESS.md).
4. Pre-release gates parked by user decision: M5 packaging/updater, M4 perf
   battery, M3 B1/B2/B6.

## Known rough edges, expected and not bugs

* **F24 hard-kill edge**: hard kill (taskkill /F) never runs the exit handlers,
  so that session's cwds are not captured — same posture as the scrollback
  "abrupt kill" note. Only the selected tab of each tabset is mounted, so only
  those tabs' cwds are captured; unselected tabs restore in home until selected
  once.
* **F16 cwd tracing**: pwsh/wps/WSL via OSC 7 hooks; cmd and `bash.exe` custom
  shells via the PEB fallback (`pty/peb_cwd.rs`). Non-bash custom shells still
  report no cwd (splits and restarts spawn in home).
* **File-backed editor language**: the effective language (persisted
  `config.editorLanguage`, else extension) is resolved at tab mount and saved on
  the next layout save; content lives only in the file. Changing language never
  touches the buffer (bug 9). Restored file-backed tabs show "Loading <file>…"
  while the initial disk read is in flight (bug 11 — keeps the load off
  Monaco's undo stack).
* **Status bar follows the active tabset's selected component** (not DOM focus
  in modals/top bar). Dirty dot is editor-only; alt+arrow cycles dispatch only
  `SET_ACTIVE_TABSET` (no layout revision), so it can clear up to one 500 ms
  poll late there; mouse/tab/palette selection clears immediately.
* **Multi-file drop opens only the first path** (`paths[0]`) — avoids an
  `editorCounter` collision; multi-file is a possible follow-up.
* **Positional drop leans on FlexLayout internals**: the drag-leave teardown
  calls `DragDrop.instance._onDragCancel()` (private); a flexlayout upgrade
  could break it.
* **Pilot `ipc save_settings`/`save_shells` don't update the running app's
  React state** (settings load once on mount) — backend changes need a restart.
* **User config**: `defaultShell` is `powershell`, font size 14,
  `openCommandPalette` is `f1`, and some test tabs remain. Live checks back up
  and restore `%APPDATA%\com.example.flexclaude-terminal\config.json`.
* Top bar hidden by default (Ctrl+T shows it) and floats over the tab row;
  window immovable by design; a restored terminal's viewport is blank — by
  design.
* Dev-loop hygiene: launch only via `npm run dev`; killing the app exits
  `tauri dev` (expected). Vite transform-cache corruption symptom + fix in
  PROGRESS.md.
* Debounced saves lose ≤ ~250 ms on abrupt kill (accepted).
