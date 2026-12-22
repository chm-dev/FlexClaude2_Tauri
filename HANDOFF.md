# Handoff

Last updated: 2026-12-22. This file is small on purpose — only what the next
session needs. All history, evidence and implementation detail lives in
`PROGRESS.md` (chronological, newest first); consult it when you need the why
or the proof. The plan, design and decision log live in `PORTING_PLAN.md`.

## Current state

On `main` (the `feat/status-bar` work was committed and merged
2026-12-23). Latest, **uncommitted**: status bar now also shows a
focused **file-backed editor tab's file path** (read synchronously from
`config.filePath`), the folder icon opening its containing directory
on click (re-reads the config at click time), and the same blue dirty
● the tab title shows (via `dirtyTick` + `isEditorDirty` from App).
Latest merged work: **Open current path in Explorer** — terminal
context-menu item (between Split and Copy, cwd-gated via
`get_terminal_cwd` + `src/platform/explorerPath.js`; re-fetches on
click) and a clickable folder icon before the status-bar pwd, both
opening the focused terminal's cwd through the new Rust
`open_path_in_explorer` command (`commands/files.rs`, `ShellExecuteW`
like F15 reveal; folder-only guard). Only Windows-local paths are
openable: WSL Linux cwds get a disabled menu item / no icon. The
status bar renders Windows-local paths with backslashes
(`src/platform/displayPath.js`, shape-based so POSIX paths stay
untouched for a future Linux port). Verified: vitest 243, cargo 84,
`build:react`; first live test caught a forward-slash Explorer-parsing
bug (opened Documents) — fixed, restart needed to re-verify (see Next
steps). Before that: **F17 first slice — a
one-line status bar** showing only the focused terminal's pwd (500 ms
poll of `get_terminal_cwd`), plus the **PEB cwd fallback** for `cmd`
and `bash.exe` custom shells (`pty/peb_cwd.rs`): live-verified — cmd
under Clink tracks `cd`, git-bash tracks `cd /c/…` and `cd /home`
(`E:/msys64/home`), status bar follows. OSC 7 hooks remain the source
for pwsh/wps/wsl. See PROGRESS.md.

The top bar is now a
**floating rounded center pill** (absolute, `top: 12px`, centered via
`translateX(-50%)`, `border-radius: 5px`, shadow) overlaying a
full-height layout — all items/interactions kept, closing ✕ removed,
drag-hint removed, focus ring blue (`2px solid var(--accent-color)`,
same as terminal focus), Escape hides the bar when it is focused
(same hide + focus-restore as Ctrl+T close; live-verified, including
the focus-outside negative case). Live-verified geometry/items (details in
PROGRESS.md); the blue focus ring itself was only statically verified
(headless focus never activates the window — see rough edges). All
buttons (component, shell, settings) now share one 32px height
(`--top-bar-button-height`, `border-box`, `line-height: 1`) with
container `gap` spacing — build + compiled-CSS verified 2026-12-22,
live Ctrl+T glance still open (bar hidden by default). The
**native Tauri drag-and-drop rewrite** is **committed** (6e45316) and merged.
Files dropped from Explorer open **file-backed** (real path → "Open File
location") **and land where you release them** (drop zones + splits, parity with
FlexLayout's internal tab drag). Mechanics + evidence in PROGRESS.md:

- **Why**: WebView2 gives no path for HTML5 file drops (`text/uri-list` empty,
  no `File.path`), so dropped tabs had no `filePath` → no "Open File location",
  Save-As only. The native Tauri handler gets real `CF_HDROP` paths and emits
  `tauri://drag-enter/over/drop/leave`.
- **Phase 1**: the native handler replaces WebView2's `IDropTarget` (kills HTML5
  DnD), so the top-bar → layout drag was moved from HTML5 `draggable` to mouse
  events (`startDeferredDrag` → FlexLayout's mouse engine). FlexLayout's
  internal DnD + Monaco selection-drag are mouse-based (unaffected); only
  Monaco drop-into-editor is lost (accepted).
- **Phase 2**: `lib.rs` no longer calls `.disable_drag_drop_handler()`; the dead
  HTML5 file-drop path + `dragDropGuard.js` were removed.
- **Phase 3 (positional drop)**: App.jsx mirrors the OS drag into FlexLayout's
  own mouse-driven engine — each `tauri://drag-over` position becomes a
  synthesised `mousemove`, `tauri://drag-drop` a `mouseup`, so the user sees the
  same drop zones / edge-dock indicators and the file lands where released.
  `tauri://drag-leave` tears the mirrored drag down if released off-window.
- **Status**: **user live-tested a real OS drag — all confirmed** (drop zones
  appear, file lands where released, "Open File location" works). `npm run test`
  **220 pass**.
- **Close-focus last-tab fix (uncommitted, 2026-12-18)**: closing the last tab
  of a tabset no longer drops focus to the body — `resolveCloseFocusTarget`
  now falls back to the nearest surviving sibling tabset's selected tab (then
  visit order), `null` only when no component remains. Live-verified with
  tauri-pilot; mechanics + evidence in PROGRESS.md.
- **Launch-focus editor fix (uncommitted, 2026-12-18)**: launching with an
  editor-only layout no longer loses focus — `focusFirstVisible`'s retry budget
  is now **time-based (5 s)** instead of 60 frames, because a cold Monaco editor
  registers ~1.8 s in and the frame budget expired (~250 ms observed) first.
  Live-verified cold start; mechanics + evidence in PROGRESS.md.
- **Palette Quit entry (uncommitted, 2026-12-18)**: the command palette now has
  a "Quit" command (last entry) reusing `window_control("close")` — the same
  path as the tray Quit / top-bar ✕. Live-verified end-to-end (F1 → "quit" →
  Enter → app exits); mechanics + evidence in PROGRESS.md.
- **Optimizations #1–#5 (uncommitted, 2026-12-19, from `OPTIMIZATIONS.md`)**:
  #1 `terminal-data` dispatch keyed by terminal id; #3 OSC 7 scanner fast
  path (idle + no `ESC`); #5 coalescer takes ownership of the first chunk;
  #4 spreadsheet dedupe compares one new serialization against a cached
  last-persisted JSON; #2 editor keystrokes update `editorStatesRef` only
  (language handler rebased on the ref). #6 skipped (speculative cold
  path, no annoyance reported). Live-verified #2 (marker survives top-bar
  re-renders; saved layout captures it) and #1 sanity via `ipc
  write_terminal`; mechanics + evidence in PROGRESS.md.
- **Dirty-dot fix (uncommitted, 2026-12-20)**: in-memory (top-bar) editors
  showed the unsaved dot after a restart because their auto-persisted layout
  content round-tripped through `initialContent` and was seeded as a dirty
  baseline. Dirty baseline/reporting is now file-backed only
  (`initialDirtyBaseline` in `dirtyBuffer.js` + `filePath` gates in
  `EditorComponent.jsx`); mechanics + evidence in PROGRESS.md. Unit +
  build verified; live create-restart-edit check still open.

| Piece | State |
|---|---|
| Renderer (`src/`) | M6 + all F/P features + Batch 2 + fixes + file-drop (now native DnD) + close-focus & launch-focus fixes + palette Quit + optimizations #1/#2/#4 + floating top bar + dirty-dot fix + open-in-Explorer (context menu + status-bar folder icon); vitest **243 tests** |
| `src-tauri` | M6 + F1 cwd, clipboard, presets, history, log rotation, F15 reveal, F14 mtime, F16 pwd, F23 shortcuts, `open_path_in_explorer`; native drag-drop enabled; optimizations #3/#5; 84 cargo tests |
| Vendored PTY | unchanged: `portable-pty` 0.9.0 + P1/P2, `PATCHES.md` |
| Deps | tauri 2.13.1, monaco 0.58.0; skips documented in PROGRESS.md |

## Feature backlog

F13–F23 are **done** (details in PROGRESS.md). **F17 — status bar** has its
first slice (pwd only, `feat/status-bar`); further status-bar content is
still **GATED by the user** — do not expand it unprompted.

## Next steps

1. **Restart the dev instance to pick up the Open-in-Explorer fix**
   (2026-12-22 23:56): forward-slash cwds were ignored by Explorer's
   parameter parser (opened Documents, success code anyway); `files.rs`
   now normalises `/`→`\` before `ShellExecuteW` (84 cargo tests pass,
   debug exe rebuilt — but the running instance still has the old code).
   Quit it, `npm run dev`, then confirm: right-click a Windows terminal →
   "Open current path in Explorer" enabled and opens the cwd (after a
   `cd` too); status-bar folder icon opens it; on a WSL tab the item is
   disabled and the icon hidden.
2. **Clean up test tabs** in `%APPDATA%\com.example.flexclaude-terminal\config.json`
   (grew during drag testing, plus an "Editor 2" tab from the optimization
   live check) — optional; the user may prefer to close them in-app.
   (The "cmd 2" terminal tab was closed during the close-focus live check;
   a "drv.txt" editor test tab remains.)
3. **Future run (user-deferred, do not start unprompted)**: flexlayout-react
   0.7.15 → 0.11.2 upgrade and @xterm/xterm 5.5 → 6.0 (reasons in PROGRESS.md).
4. Pre-release gates parked by user decision: M5 packaging/updater, M4 perf
   battery, M3 B1/B2/B6.

## Known rough edges, expected and not bugs

* **Multi-file drop opens only the first path** (`paths[0]`) — avoids an
  `editorCounter` collision; multi-file is a possible follow-up.
* **Positional drop leans on FlexLayout internals**: the drag-leave teardown
  calls `DragDrop.instance._onDragCancel()` (a private method — the only clean
  one); a flexlayout upgrade could break it. The `dpr` coordinate conversion
  assumes the WebView2 child-window client area == page viewport (offset ~0).
* **The 10 MiB front-end drop gate is gone**; the backend's 20 MiB cap + UTF-8
  gate apply (oversized/binary → toast, no tab).
* **F16 cwd tracing**: pwsh/wps/WSL via OSC 7 hooks; cmd and `bash.exe`
  custom shells via the PEB fallback (`pty/peb_cwd.rs`, implemented
  2026-12-22 on `feat/status-bar`) — both live-verified. Non-bash custom
  shells still report no cwd (splits spawn in home). The old manyterm
  `pid-cwd` approach was found and assessed first (PROGRESS.md): the PEB
  read was ported, not the polling/helper-exe wrapper.
* **Pilot `ipc save_settings`/`save_shells` don't update the running app's React
  state** (settings load once on mount) — backend changes need an app restart.
* **The user's `openCommandPalette` binding is `f1`**, not the default. Live
  palette tests must press **F1**.
* **Test residue in the user's app state**: `defaultShell` left as `"wps"`; a few
  test terminals/tabs in the saved layout (incl. an "Editor 2" tab from the
  2026-12-19 optimization check, whose buffer was typed into in-app);
  font size 14.
* Top bar hidden by default (Ctrl+T shows it) and floats over the tab row;
  window immovable by design; a restored terminal's viewport is blank — by design.
* Floating-bar focus ring (blue, mirrors terminal focus) is in the live
  stylesheet and the production build, but was **not** seen rendered:
  pilot/`SetForegroundWindow` never gave the WebView `document.hasFocus()`,
  so `:focus` never matched headlessly. One-glance check under a real
  focused window next live session.
* Quake shortcut registration failure is fatal (modal + exit(1)). The user's
  packaged Electron app owns `` Alt+` `` while running — quit it before testing.
* Dev-loop hygiene: launch only via `npm run dev`; killing the app exits
  `tauri dev` code 1 (expected). Vite transform-cache corruption symptom + fix
  in PROGRESS.md.
* `tauri-pilot`: `click` takes a positional ref and works unfocused;
  `press`/`type` need OS focus — for in-app shortcuts dispatch synthetic
  `KeyboardEvent`s via `eval`. Pilot `drag` must move >5 px and emits
  `button !== 0` on mousedown (won't pass a `button===0` guard — use synthetic
  `dispatchEvent` for those). Pilot can't simulate OS `CF_HDROP` file drags.
* Debounced saves lose ≤ ~250 ms on abrupt kill (accepted).

## Open questions

* The plan has not had a start-to-finish consistency read since D22.
* F23 rebinds the component-focus cycle to alt+arrowleft/right; worth a live
  check that they don't collide with shell word-movement (details in PROGRESS.md).
