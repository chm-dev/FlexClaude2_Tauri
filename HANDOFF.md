# Handoff

Last updated: 2026-12-13. This file is small on purpose — only what the next
session needs. All history, evidence and implementation detail lives in
`PROGRESS.md` (chronological, newest first); consult it when you need the why
or the proof.

## Current state

**M3 (Quake hardening and lifecycle) is complete** (uncommitted, on top of
HEAD `2f92c37`): monitor-aware bounds with scale factor + 9 unit tests,
`--hidden` start, file logging (`app.log`, new `log.rs`), shortcut-failure
**fail-fast** — error dialog + `exit(1)` before the window is created (user
decision 2026-12-13, supersedes "show window anyway"; plan §2.4/§7-M3.5/R4/
D14 updated to match), teardown kill verified. `cargo test` 20/20.
Verified live: B3 bogus-bounds rejection, B4 hidden start + toggle, B5
dialog + exit code 1, B7 no orphan shell/conhost after `taskkill /F` + tab
close kills console-attached grandchildren. Evidence: PROGRESS.md → "M3:
Quake hardening and lifecycle — complete".

Remaining M3 criteria are user-dependent or deferred: B1 (100 %→150 %
scaling), B2 (unplug monitor), B6 (10-min hidden soak, R2).

**M1 and M2 are complete and accepted**; scrollback persistence is complete,
finalized and user-tested (v3 plain text, 800-line cap, blank viewport by
design).

| Piece | State |
|---|---|
| Renderer (`src/`) | copied verbatim from the Electron app; differs in `main.jsx` (+2 imports), `src/platform/`, and drag-region removal in `TopBar.jsx`/`App.jsx`/`app.scss` |
| `src/platform/electronAPICompat.js` | `window.electronAPI` over `invoke()`/`Channel`; all 8 commands incl. real `saveLayout`/`loadLayout` |
| `src-tauri` | `lib.rs`, `state.rs`, `commands/`, `pty/`, `shells.rs`, `config.rs`, `window/` (+ new `log.rs`) |
| Vendored PTY | `portable-pty` 0.9.0 + P1/P2, documented in `PATCHES.md` |

## Next steps

1. **User-dependent M3 criteria**: B1 (switch 100 %→150 % scaling, relaunch —
   apparent window size unchanged), B2 (unplug the window's monitor, restart
   → primary monitor, full width × half height), B6 (hide 10 min under ~50 MB
   output → on show, tail visible and responsive < 500 ms; the R2 WebView2
   throttling test).
2. **Then M4 — Perf + platform parity** (plan §7): 20 MB type-in, 8
   concurrent emitters with checksum, drag/drop splits, WebGL renderer,
   Monaco languages, spreadsheet persist.
3. Optional hardening (not adopted for Electron parity): Job Object
   (`JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`) to reap detached grandchildren;
   R11 startup WebView2-version logging.

## Known rough edges, expected and not bugs

* Top bar hidden by default (Ctrl+T shows it); the window is immovable by
  design (mechanics in PROGRESS.md → "Window made immovable").
* **A restored terminal's viewport is blank — by design.** The history is
  above it; scroll up to reveal it.
* Output produced while the page is reloading is lost (the PTYs survive and
  re-attach, but there is no replay buffer for the gap yet).
* A ` > ` fragment was seen below the prompt in restored PowerShell history;
  the user reports all works — uninvestigated.
* Shells verified end-to-end under Tauri: `cmd`, `pwsh`
  (`shellId: "powershell"`) and `wps` (restored tab driven via IPC). `wsl`
  has never been run under this code.
* **Detached grandchildren survive app kill** (`Start-Process` with its own
  console). Parity with Electron's single-PID kill (C6); the Job Object was
  declined (D20/R5). Console-attached children die with the tab.
* Minimizing persists the *minimized* rect as `bounds`; `resolve` rejects an
  off-screen centre → defaults on restart. Parity with Electron; an
  `is_minimized()` guard is a one-liner if it ever bothers anyone.
* `npm run dev` prints Dart Sass deprecation warnings. Cosmetic, inherited.
* **Dev-loop hygiene**: launch the app only via `npm run dev` (`tauri dev`).
  A shadow `vite` on port 5173 makes `tauri dev`'s own vite die
  (`strictPort: true`) and aborts the loop. Killing the app exits `tauri dev`
  (code 1) — expected; restart per test run.
* If the app ever misbehaves in a way the source cannot explain (e.g. a
  `ReferenceError` against a `TerminalComponent.jsx?t=…` URL in the logs),
  restart the dev server: Vite's in-memory transform cache can hold a broken
  intermediate transform from rapid successive edits while disk is clean.
  Detail in PROGRESS.md → same-named section, pitfalls paragraph.
* `tauri-pilot ipc create_terminal` cannot be driven from the CLI (it needs a
  `Channel<String>` arg the CLI can't synthesize). Use restored-layout
  terminal ids with `write_terminal` / `close_terminal`.

## Git state

HEAD `2f92c37` (Docs update; scrollback at `7e5e9df`, M1/M2 at `e434492`).
Working tree: M3 changes uncommitted — `src-tauri/src/lib.rs` and
`src-tauri/src/window/bounds.rs` modified, `src-tauri/src/log.rs` new.
**Do not commit** (user instruction; committing is left to the user).

## Open questions

* B6 (WebView2 throttling of the hidden window, R2) — deferred, not run.
* Whether detached-grandchild survival (Job Object, D20) should be revisited
  for release builds.
* The revised plan has not had a start-to-finish consistency read.