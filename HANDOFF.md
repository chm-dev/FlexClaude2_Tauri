# Handoff

Last updated: 2026-12-17. This file is small on purpose — only what the next
session needs. All history, evidence and implementation detail lives in
`PROGRESS.md` (chronological, newest first); consult it when you need the why
or the proof. The plan, design and decision log live in `PORTING_PLAN.md`.

## Current state

**Branch `main`** (HEAD `4e6e263`); the dirty-buffer feature and the earlier
close/tab-click/launch-focus fixes are **uncommitted** on top (committing is
left to the user). The post-M6 roadmap is **complete** (F1–F12, P1–P10,
user-added features, dependency-upgrade pass, post-roadmap fixes, Batch 2
F13–F23). The latest work is the **editor right-click context menu** (F22) and
the **unsaved-changes (dirty-buffer) feature** (mechanics + evidence in
PROGRESS.md):

- **Editor context menu (F22)** — the fab (⋮) menu's options are now also in
  Monaco's right-click editor context menu: **Open File location / Open / Save /
  Save As** on top (group `'0_file'`, auto divider under them), then the built-in
  groups, then **Minimap** directly before **Command Palette** (group
  `'z_commands'`, order 0 vs 1). "Open File location" shows only for file-backed
  tabs (per-editor context key `flexclaudeFileBacked`). The fab menu stays.
  Pure registry in `src/platform/editorContextMenu.js` (unit-tested), items
  registered via `monaco.editor.addEditorAction` in
  `src/platform/editorContextMenuActions.js`; per-tab callbacks + context key
  wired in EditorComponent, global actions (Open/Minimap) in App.jsx.
- **Dirty-buffer star + close prompt** — a file-backed editor tab shows a blue
  ● when its buffer has unsaved changes (differs from the last load/save), and
  closing such a tab prompts before discarding. **Exact buffer-vs-baseline
  comparison** (undo-back-to-original clears the flag). A tab that is BOTH dirty
  and externally modified (F14) shows both markers (● + amber ★) and gets a
  combined close prompt. Pure decisions in `src/platform/dirtyBuffer.js`
  (`isBufferDirty`, `resolveEditorClosePrompt`), unit-tested. Reporting follows
  the F14 `onExternalChange` pattern (`onDirtyChange` → `dirtyRef` + tick).
  **File-backed tabs only** (in-memory tabs auto-save to the layout). F14
  unchanged. Known narrow limit: preset apply (F10) reusing a dirty file tab
  (see PROGRESS.md).
- Earlier this session (details in PROGRESS.md): **close-focus** (closing a tab
  focuses the tab flexlayout reveals; `src/platform/closeFocus.js`),
  **tab-click focus** (clicking a tab focuses the component inside;
  `src/platform/tabFocus.js`), **launch-focus** (app launch focuses the first
  visible component; `focusFirstVisible` + `src/platform/initialFocus.js`), and
  Bug A/B (active-tabset sync `src/platform/focusTabset.js`; top bar closes
  after a chord).

| Piece | State |
|---|---|
| Renderer (`src/`) | M6 + all F/P features + Batch 2 + post-roadmap fixes + Bug A/B + focus fixes + dirty-buffer + editor context menu (F22); vitest suite (**170 tests**, `npm run test`) |
| `src-tauri` | M6 + F1 cwd hook, clipboard, presets, history store, log rotation, F15 reveal, F14 `get_file_mtime`, F16 pwd tracing (cmd/WSL OSC 7 hooks), F23 shortcut keys (`tab_next`/`tab_previous` + migration); 78 cargo tests |
| Vendored PTY | unchanged: `portable-pty` 0.9.0 + P1/P2, `PATCHES.md` |
| Deps | tauri 2.13.1, monaco 0.58.0; skips documented in PROGRESS.md |

## Feature backlog

F13–F23 are **done** (details in PROGRESS.md). Only **F17 — status bar** remains,
**GATED by the user** (more specifics needed) — do not start it unprompted.

## Next steps

1. **Live-verify the editor context menu (F22)**: launch the app, right-click
   in an editor tab — confirm the menu shows **Open File location / Open / Save /
   Save As** on top with a divider under them, and **Minimap** directly before
   **Command Palette**; confirm "Open File location" is hidden for a plain
   in-memory tab and shown for a file-backed one; confirm Save/Save As/reveal
   act on the right-clicked tab. Also re-verify the dirty-buffer feature (and
   the launch/close/tab-click focus fixes): open a file, edit it, confirm the
   blue ● appears on the tab; close the tab, confirm the unsaved-changes prompt
   (and that a both-dirty-and-changed-on-disk tab shows ● + ★ and the combined
   prompt). Blocked while a Tauri/Electron instance holds the global `` Alt+` ``
   hotkey (the app exits 1 if quake-shortcut registration fails) — quit it
   first. Unit tests + build are green.
2. **Future run (user-deferred, do not start unprompted)**: flexlayout-react
   0.7.15 → 0.11.2 upgrade (needs `flex_theme.scss` rewrite for the
   `--fl-*` theme vars + new component API) and @xterm/xterm 5.5 → 6.0
   (viewport/scrollbar rework). Both skipped in the upgrade pass with full
   reasons in PROGRESS.md.
3. Pre-release gates parked by user decision: M5 packaging/updater, M4 perf
   battery, M3 B1/B2/B6.
4. Optional loose ends: P7 "history restored" watermark skipped; `npm audit`'s
   7 advisories resolve only via the deferred majors above.

## Known rough edges, expected and not bugs

* **F16 cwd tracing works only for PowerShell — user-deferred, do not start
  fixing unprompted**: cmd is blocked by this machine's Clink autorun (Clink
  replaces the cmd prompt, so the OSC 7 hook never fires — graceful, cwd
  unknown; the app deliberately does not pass `/D`, which would strip the
  user's AutoRun/Clink) and WSL is unconfirmed. The hook is verified correct on
  a clean cmd via `cargo test -- --ignored` (the 3 F16 live tests are
  `#[ignore]`d). Recorded as a known issue at the user's request — do not
  investigate or fix without being asked; the cwd/OSC 7 code in `src-tauri` is
  off-limits for this.
* **Pilot `ipc save_settings` / `save_shells` do not update the running app's
  React state** (settings load once on mount) — backend-side changes need an
  app restart before the UI path sees them.
* **Synthetic `` Alt+` `` does not trigger `RegisterHotKey`** in headless
  sessions (SendInput/keybd_event/enigo all fail) — F12's live hotkey-toggle
  check is impossible here; geometry is covered by unit tests instead.
* **Test residue in the user's app state**: `defaultShell` left as `"wps"`
  (user can reset in Settings → Shell); a few test terminals remain in the
  saved layout; font size restored to 14. The stored layout still carries the
  pre-P6 `"global": {}` (future app saves rewrite it with the full block).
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
* F23 rebinds the component-focus cycle to alt+arrowleft/right (tab navigation
  took ctrl+tab/ctrl+shift+tab). `useFocusManager` intercepts those with
  preventDefault+stopPropagation in capture phase, so they never reach a
  terminal. Worth a live check that alt+left/right don't collide with shell
  word-movement or other bindings (bash readline uses M-f/M-b, PSReadLine
  ctrl+arrows — alt+arrows are likely free, but confirm); rebind if they do.