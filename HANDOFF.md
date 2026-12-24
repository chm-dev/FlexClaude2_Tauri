# Handoff

Last updated: 2026-12-24. Only what the next session needs; history and
evidence live in `PROGRESS.md` (newest first). The porting plan (D1–D26) is
archived at `archive/PORTING_PLAN.md`; bugs/features are in `BACKLOG.md`.

## Current state

On `main`. **F24 — terminal cwd retained across app restarts** is committed
(`3b86c1e`); the app is feature-complete through M6 + the whole F/P line
(status bar, open-in-Explorer, native DnD, F16 pwd tracing, F23 shortcuts,
F24 cwd retention). **320 vitest tests pass**; full `npm run build` passes
(release exe + NSIS bundle 5.76 MiB).

**Backlog bugs 1/2/3/4/5 are fixed + user-accepted and committed**
(2026-12-23; details in PROGRESS.md). **Bugs 6–10 were fixed, live-verified,
user-tested/accepted and committed** (2026-12-24; details in PROGRESS.md).
All five were implemented via sequential qwen4-35b-a3b subagents on shared
tasks (`task-1`…`task-5`), then checked by the lead (tests, diff review, live
pilot checks).

| Piece | State |
|---|---|
| Renderer (`src/`) | M6 + all F/P features + Batch 2 + fixes + native DnD + status bar + open-in-Explorer; vitest **320 tests** |
| `src-tauri` | M6 + F1 cwd, clipboard, presets, history, log rotation, F15 reveal, F14 mtime, F16 pwd, F23 shortcuts, `open_path_in_explorer`, **F24 cwd retention**; native drag-drop; 85 cargo tests; unchanged this batch |
| Vendored PTY | unchanged: `portable-pty` 0.9.0 + P1/P2, `PATCHES.md` |
| Deps | tauri 2.13.1, monaco 0.58.0; skips documented in PROGRESS.md |

## Fixed in the 2026-12-24 batch (accepted & committed)

- **Bug 6 — maximize/restore loses focus.** `platform/maximizeFocus.js`
  resolves the toggled tabset's selected tab; `App.jsx` hooks
  `MAXIMIZE_TOGGLE` to the existing `focusComponent` funnel (both directions).
- **Bug 7 — SPLIT disabled while maximized.** `platform/splitGuard.js`;
  `addSplitTerminal` early-returns, the terminal context-menu Split item is
  disabled with a tooltip, and the palette entry is omitted while the active
  tabset is maximized; all re-enable on restore.
- **Bug 8 — restored disk files opened as plaintext.** Bat/cmd → Monaco `bat`,
  ps1/psm1/psd1 → `powershell`; dropdown options now derive from the map;
  extension language is derived on mount for both restore and pre-read opens.
- **Bug 9 — language change after relaunch wiped content/dirty state.**
  `platform/initialContentSync.js`: file-backed tabs never sync parent
  `initialContent`, and the language merge never fabricates `content: ''`.
  Verified content survives the dropdown change, dirty stays clear, and a
  later edit still marks dirty.
- **Bug 10 — disk-file language not persisted.** `platform/editorLayoutState.js`:
  file-backed tabs persist `editorLanguage` (chosen or derived) without
  `editorContent`; restore seeds a language-only entry; both open paths seed
  the effective language. Verified a chosen Python language survives restart.

## Next steps

1. **No open bugs from the 2026-12-23/24 backlog batch** — it is accepted and
   committed. Any new report gets a fresh `BACKLOG.md` entry and a subagent
   task; do not commit before user acceptance.
2. **Future run (user-deferred, do not start unprompted)**: flexlayout-react
   0.7.15 → 0.11.2 upgrade and @xterm/xterm 5.5 → 6.0 (reasons in PROGRESS.md).
3. Pre-release gates parked by user decision: M5 packaging/updater, M4 perf
   battery, M3 B1/B2/B6.

## Feature backlog

F13–F23 are **done** (details in PROGRESS.md). **F17 — status bar** has its
first slice (pwd only) plus the editor-path/folder-icon/dirty-dot slice;
further status-bar content is still **GATED by the user** — do not expand it
unprompted. **F24 — cwd retention across restarts** is done and committed
(`3b86c1e`).

## Known rough edges, expected and not bugs

* **F24 hard-kill edge**: a hard kill (taskkill /F) never runs the exit
  handlers, so that session's cwds are not captured — same posture as the
  scrollback "abrupt kill" note. Only the selected tab of each tabset is
  mounted (FlexLayout), so only those tabs' cwds are captured; a non-selected
  tab is created on demand and spawns in home until it has been selected once.
* **F16 cwd tracing**: pwsh/wps/WSL via OSC 7 hooks; cmd and `bash.exe`
  custom shells via the PEB fallback (`pty/peb_cwd.rs`). Non-bash custom
  shells still report no cwd (splits and restarts spawn in home).
* **File-backed editor language**: the effective language (persisted
  `config.editorLanguage`, else extension) is resolved at tab mount and is
  saved on the next layout save; the content still lives only in the file.
  Changing language never touches the buffer (bug 9).
* **Multi-file drop opens only the first path** (`paths[0]`) — avoids an
  `editorCounter` collision; multi-file is a possible follow-up.
* **Positional drop leans on FlexLayout internals**: the drag-leave teardown
  calls `DragDrop.instance._onDragCancel()` (a private method); a flexlayout
  upgrade could break it.
* **Pilot `ipc save_settings`/`save_shells` don't update the running app's
  React state** (settings load once on mount) — backend changes need a restart.
* **The user's `openCommandPalette` binding is `f1`**, not the default.
* **Test residue in the user's app state**: `defaultShell` left as
  `"powershell"` (was `"wps"` in the 2026-12-23 note); a few test
  terminals/tabs remain in the saved layout; font size 14. The 2026-12-24 live
  checks backed up and restored `%APPDATA%\com.example.flexclaude-terminal\
  config.json` (original SHA-256 restored), so they added no residue.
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
  The terminal context menu has no pilot right-click — dispatch a synthetic
  `contextmenu` event via `eval` to inspect it.
* Debounced saves lose ≤ ~250 ms on abrupt kill (accepted).

## Open questions

* F23 rebinds the component-focus cycle to alt+arrowleft/right; worth a live
  check that they don't collide with shell word-movement (details in PROGRESS.md).
