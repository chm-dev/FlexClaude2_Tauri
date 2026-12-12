# Handoff

Last updated: 2026-12-12. This file is small on purpose — only what the next
session needs. All history, evidence and implementation detail lives in
`PROGRESS.md` (chronological, newest first); consult it when you need the why
or the proof.

## Current state

**M2 (IPC completeness) is complete and accepted**: all 8 commands over Tauri
IPC, wire contract verified live, every renderer flow driven with tauri-pilot.
**M1 is complete and accepted** too. `cargo test` 8/8, `npm run build:react`
OK. The app runs via `npm run dev`; self-contained builds were verified by the
user.

**Terminal scrollback persistence is complete, finalized and user-tested**
(2026-12-12, uncommitted). Renderer-only, `localStorage` `scrollback:<id>`;
storage is **v3 = plain text** (`{t, v:3, lines:[string]}`) — the v2 colored-run
design is retired (fragile: SGR fossils, marker stacking, escape-state desync;
the user opted for robustness over color); v2/v1 entries are still read and
upgraded on the next flush. Restore writes the history lines, then blank-line
filler (`rows` CRLFs) + cursor-up so the history sits **entirely above the
viewport**: shells redraw with absolute CUPs, which are viewport-relative in
xterm, so they must land on blank filler, never on history. A restored
terminal therefore shows a **blank viewport — by design; scroll up reveals the
history** (user-confirmed). No `--- previous session ---` marker (stripped
from old entries on read). **History is capped at 800 lines**
(`SCROLLBACK_LINES` ≈ 20 screens at the fixed 40 rows) — the xterm `scrollback`
option bounds live scrolling and persisted history together;
`SCROLLBACK_MAX_TEXT` (128 KB) remains as a quota safety net. Flush: 5 s
dirty-gated + `pagehide`/`visibilitychange`; the entry is dropped 1.5 s after
tab close (HMR-safe grace). All debug instrumentation is stripped;
`vite build` ✓; end-to-end verified (`ipc write_terminal` → shell →
filesystem). Mechanics + evidence: PROGRESS.md → "Scrollback: v3 plain-text
restore, 800-line cap, finalized".

| Piece | State |
|---|---|
| Renderer (`src/`) | copied verbatim from the Electron app; differs in `main.jsx` (+2 imports), `src/platform/`, and drag-region removal in `TopBar.jsx`/`App.jsx`/`app.scss` |
| `src/platform/electronAPICompat.js` | `window.electronAPI` over `invoke()`/`Channel`; all 8 commands incl. real `saveLayout`/`loadLayout` |
| `src-tauri` | `lib.rs`, `state.rs`, `commands/`, `pty/`, `shells.rs`, `config.rs`, `window/` |
| Vendored PTY | `portable-pty` 0.9.0 + P1/P2, documented in `PATCHES.md` |

## Next steps

1. **Next up: M3 — Quake hardening and lifecycle** (plan §7). Build:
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
2. Then M4 (perf + platform parity) – M6 (cutover) as in plan §7.

## Known rough edges, expected and not bugs

* Top bar hidden by default (Ctrl+T shows it); the window is immovable by
  design (mechanics in PROGRESS.md → "Window made immovable").
* **A restored terminal's viewport is blank — by design.** The history is
  above it; scroll up to reveal it.
* Output produced while the page is reloading is lost (the PTYs survive and
  re-attach, but there is no replay buffer for the gap yet).
* A ` > ` fragment was seen below the prompt in restored PowerShell history;
  the user reports all works — uninvestigated.
* Shells verified end-to-end under Tauri: `cmd` and `pwsh`
  (`shellId: "powershell"` — commands, output, scrollback restore). `wps` and
  `wsl` have never been run under this code.
* Minimizing persists the *minimized* rect as `bounds`; `resolve` rejects an
  off-screen centre → defaults on restart. Parity with Electron; an
  `is_minimized()` guard is a one-liner if it ever bothers anyone.
* `npm run dev` prints Dart Sass deprecation warnings. Cosmetic, inherited.
* If the app ever misbehaves in a way the source cannot explain (e.g. a
  `ReferenceError` against a `TerminalComponent.jsx?t=…` URL in the logs),
  restart the dev server: Vite's in-memory transform cache can hold a broken
  intermediate transform from rapid successive edits while disk is clean.
  Detail in PROGRESS.md → same-named section, pitfalls paragraph.

## Git state

HEAD `e434492` (M2 work is committed). Uncommitted:
`src/components/TerminalComponent.jsx` (scrollback v3 + 800-line cap +
WebGL dev-gating), `AGENTS.md` (Vite-cache + tauri-pilot notes), `HANDOFF.md`,
`PROGRESS.md`. Committing is left to the user.

## Open questions

* Whether programs started inside a shell survive closing it (plan R5,
  criterion 9).
* WebView2 throttling of the hidden quake window (R2) — M3 concern.
* The revised plan has not had a start-to-finish consistency read.