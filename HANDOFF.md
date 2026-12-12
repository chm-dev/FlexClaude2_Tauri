# Handoff

Last updated: 2026-12-12. This file is small on purpose — only what the next
session needs. All history, evidence and implementation detail lives in
`PROGRESS.md` (chronological, newest first); consult it when you need the why
or the proof.

## Current state

**M2 (IPC completeness) is complete and accepted**: all 8 commands over Tauri
IPC, wire contract verified live, every renderer flow driven with tauri-pilot
(add terminal/editor/spreadsheet, type in the editor, edit a spreadsheet cell,
drag a tab, restart-restore). `cargo test` 8/8, `npm run build:react` OK.
**M1 is complete and accepted** too. The app runs via `npm run dev`;
self-contained builds (`npm run build`) were verified by the user.

| Piece | State |
|---|---|
| Renderer (`src/`) | copied verbatim from the Electron app; differs in `main.jsx` (+2 imports), `src/platform/`, and drag-region removal in `TopBar.jsx`/`App.jsx`/`app.scss` |
| `src/platform/electronAPICompat.js` | `window.electronAPI` over `invoke()`/`Channel`; all 8 commands incl. real `saveLayout`/`loadLayout` |
| `src-tauri` | `lib.rs`, `state.rs`, `commands/`, `pty/`, `shells.rs`, `config.rs`, `window/` |
| Vendored PTY | `portable-pty` 0.9.0 + P1/P2, documented in `PATCHES.md` |

## Next steps

1. **Next up: terminal scrollback persistence across restarts** (user,
   2026-12-12). Renderer-only — no Rust changes, nothing touches config.json.
   Keep the scrollback of *alive* terminals through restarts; the entry
   vanishes when the tab closes. History, not session resumption (no
   cwd/cursor/job state). Design:
   - `localStorage`, key `scrollback:<terminalId>`; capture by walking
     `terminal.buffer.active` (`getLine(i).translateToString(true)`), cap
     ~100–150 KB per terminal, multi-second timer + `pagehide` flush
     (localStorage is synchronous — never write per keystroke).
   - Restore on mount *before* PTY output, prefixed with a
     `--- previous session ---` marker (keep for now; drop later if it
     annoys). Clear on unmount (FlexLayout keeps inactive tabs mounted, so
     unmount = tab close).
   - Caveats: ~5 MB per-origin quota → cap + evict on `QuotaExceededError`;
     dev and release share one WebView2 profile; a stale entry after a crash
     + id reuse is cosmetic (timestamp fixes it if it ever shows).
   - ~half a day, all in `src/components/TerminalComponent.jsx`.
2. Then **M3 — Quake hardening and lifecycle** (plan §7). Build:
   monitor-aware bounds with scale factor, `--hidden` start,
   shortcut-failure fallback, teardown kill, hidden-window test.
   Pass criteria:
   - 100 % → 150 % display scaling between runs: apparent window size
     unchanged (a `scaleFactor` is already saved in `bounds` — verify the
     correction works).
   - Unplug the window's monitor, restart → it appears on the primary
     monitor, full width × half height.
   - Bounds rect whose centre is off-screen → rejected, defaults used
     (stricter than Electron's top-left-only check). *Already implemented —
     verify against the criterion.*
   - `--hidden` start → nothing visible, no taskbar entry; Alt+` reveals.
   - Alt+` occupied by another app → window still visible, log contains the
     registration failure. *R4 fallback believed already working — verify.*
   - Hide 10 min under ~50 MB of output (`for /L` job) → on show, Ctrl+End
     shows the tail, terminal responsive < 500 ms (the R2 WebView2
     throttling test).
   - `taskkill /F` leaves no orphan shell or conhost (add a Job Object if it
     does). *A hard Stop-Process already left no orphans — verify.*
3. Then M4 (perf + platform parity) – M6 (cutover) as in plan §7.

## Known rough edges, expected and not bugs

* Top bar hidden by default (Ctrl+T shows it); the window is immovable by
  design (mechanics in PROGRESS.md → "Window made immovable").
* `pwsh`, `powershell` and `wsl` have never been run under this code (only
  `cmd` verified).
* Minimizing persists the *minimized* rect as `bounds`; `resolve` rejects an
  off-screen centre → defaults on restart. Parity with Electron; an
  `is_minimized()` guard is a one-liner if it ever bothers anyone.
* Terminal scrollback does not survive restarts (same as Electron) — that is
  Next step 1.
* `npm run dev` prints Dart Sass deprecation warnings. Cosmetic, inherited.
* The in-flight spawn race is fixed (M2 `SinksHolder`, regression test).

## Decisions (full versions in PROGRESS.md)

User: quake toggle has no slide animation; Alt+Shift+` dropped; opaque window
(no acrylic/Mica); Alt+Space system menu stays working; terminal scrollback
persists via localStorage, alive-terminals only, with marker line.
Implementation (mine): `create_terminal` synchronous; window built in setup.

## Testing notes

* `tauri-pilot` drives debug builds (`npm run dev` + a second shell). Traps:
  `press "X"` is silently dropped — use `press "shift+x"` (enigo 0.6.1 bug);
  `ipc --json` for raw envelopes (text mode mangles `error` keys); pilot
  `click`/`drag` dispatch the full pointer sequence (eval-synthetic clicks do
  not switch FlexLayout tabs); FlexLayout drag is mouse-event based.
* Terminal content is ConPTY, not DOM: verify a shell end-to-end by typing a
  command with a filesystem side effect (`echo hi>...`) and checking the file.
* The user's Electron app may hold the global ``Alt+` `` hotkey — quit it
  before testing the toggle.
* `npm run dev` needs `%USERPROFILE%\.cargo\bin` on `PATH`.

## Git state

M2 work is **uncommitted** (commits are the user's): modified `HANDOFF.md`,
`src/platform/electronAPICompat.js`, `src-tauri/src/{config.rs, lib.rs,
commands/mod.rs, commands/terminal.rs, pty/manager.rs, pty/session.rs}`; new
`src-tauri/src/commands/layout.rs`. HEAD `6327150`.

## Open questions

* Whether programs started inside a shell survive closing it (plan R5,
  criterion 9).
* WebView2 throttling of the hidden quake window (R2) — M3 concern.
* The revised plan has not had a start-to-finish consistency read.
