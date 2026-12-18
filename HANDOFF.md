# Handoff

Last updated: 2026-12-18. This file is small on purpose — only what the next
session needs. All history, evidence and implementation detail lives in
`PROGRESS.md` (chronological, newest first); consult it when you need the why
or the proof. The plan, design and decision log live in `PORTING_PLAN.md`.

## Current state

**Branch `main`** (HEAD `4e6e263`); the dirty-buffer feature, the earlier
close/tab-click/launch-focus fixes and the **top-bar focus restore** are
**uncommitted** on top (committing is left to the user). The post-M6 roadmap is
**complete** (F1–F12, P1–P10, user-added features, dependency-upgrade pass,
post-roadmap fixes, Batch 2 F13–F23). The latest work is the **top-bar focus
restore** (mechanics + evidence in PROGRESS.md):

- **Top-bar focus restore** — closing the top bar (Ctrl+T or the palette's
  "Toggle top bar") now returns focus to the component that was in use when the
  toggle was invoked, instead of dropping it to the body. A document-level
  `focusin` listener in `useFocusManager` remembers the last focused component
  (`src/platform/topBarFocus.js`, pure + unit-tested); `restoreLastFocus`
  re-focuses it via `focusComponent` (already-focused no-op + rAF retry). The
  chord path (Bug B) deliberately does not restore — its own actions place
  focus. Key subtlety: the terminal/editor registration effects re-run on their
  ready flip (`isReady`/`isEditorReady`), and the unregister/re-register cycle
  wiped the memory — `registerFocusable` now re-remembers a component that
  registers while it already holds focus.
- **Editor context menu (F22)** — the fab (⋮) menu's options are also in
  Monaco's right-click menu (Open File location / Open / Save / Save As on top,
  Minimap before Command Palette; "Open File location" file-backed tabs only).
  Registry `src/platform/editorContextMenu.js`, items via
  `monaco.editor.addEditorAction`. Details in PROGRESS.md.
- **Dirty-buffer star + close prompt** — file-backed editor tabs show a blue ●
  when unsaved and prompt on close (combined ● + ★ prompt when also changed on
  disk). Pure decisions in `src/platform/dirtyBuffer.js`. Details in PROGRESS.md.
- Earlier focus fixes (close/tab-click/launch-focus, Bug A/B) and the dirty
  buffer are all in PROGRESS.md.

| Piece | State |
|---|---|
| Renderer (`src/`) | M6 + all F/P features + Batch 2 + post-roadmap fixes + Bug A/B + focus fixes + dirty-buffer + editor context menu (F22) + top-bar focus restore; vitest suite (**178 tests**, `npm run test`) |
| `src-tauri` | M6 + F1 cwd hook, clipboard, presets, history store, log rotation, F15 reveal, F14 `get_file_mtime`, F16 pwd tracing (cmd/WSL OSC 7 hooks), F23 shortcut keys (`tab_next`/`tab_previous` + migration); 78 cargo tests |
| Vendored PTY | unchanged: `portable-pty` 0.9.0 + P1/P2, `PATCHES.md` |
| Deps | tauri 2.13.1, monaco 0.58.0; skips documented in PROGRESS.md |

## Feature backlog

F13–F23 are **done** (details in PROGRESS.md). Only **F17 — status bar** remains,
**GATED by the user** (more specifics needed) — do not start it unprompted.

## Next steps

1. **Live-verify the editor context menu (F22) + dirty buffer** (prior session,
   unit tests + build green): right-click an editor tab — Open File location /
   Open / Save / Save As on top, Minimap before Command Palette, "Open File
   location" file-backed only; open+edit a file → blue ●, close → unsaved prompt
   (● + ★ + combined prompt when also changed on disk). Blocked while a
   Tauri/Electron instance holds the global `` Alt+` `` hotkey (app exits 1 if
   quake registration fails) — quit it first.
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
* **The user's `openCommandPalette` binding is `f1`**, not the default
  `ctrl+shift+p` (settings load from the backend; the on-disk `config.json`
  carries no `shortcuts` key — the backend stores them separately). Live tests
  of the palette must press **F1**.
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