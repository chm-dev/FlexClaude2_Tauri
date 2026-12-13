# Handoff

Last updated: 2026-12-13. This file is small on purpose — only what the next
session needs. All history, evidence and implementation detail lives in
`PROGRESS.md` (chronological, newest first); consult it when you need the why
or the proof. The plan, design and decision log live in `PORTING_PLAN.md`.

## Current state

**Parity with the Electron app is dropped (user decision, D22).** The Tauri
app carries new features/fixes and is the product going forward; focus is
general performance and robustness. The five parity-enabled improvements are
**complete and live-verified** (uncommitted, on top of HEAD `90d6286`):

1. **Renderer edits allowed** — debounced layout saves (250 ms trailing,
   `pagehide`/unmount flush, structural saves immediate), event-driven
   focus-manager re-traversal (1 s poll gone), `TestDragButton.jsx` deleted.
2. **Replay buffer** (R12 closed) — per-terminal `ReplayBuf` (256 KiB) records
   every flushed batch; `create_terminal` takes `since_ms` (persisted
   scrollback time) and replays only the missed gap on reattach.
3. **Job Object** (D20 reopened, adopted) — `job.rs`, `KILL_ON_JOB_CLOSE`,
   every spawned child assigned; detached grandchildren now die with the app.
4. **`is_minimized()` bounds guard** — minimizing never persists the
   minimized rect.
5. **M6 simplified** — no side-by-side parity soak.

`cargo test` **22/22**. Verified live this session: debounced save timing +
persisted `config.json`; reload mid-stream with zero missing/duplicate ticks;
detached `ping` killed by app `taskkill /F`; bounds untouched across minimize.
Evidence: PROGRESS.md → "Parity dropped (D22): five improvements". Plan
refreshed same day (D22 added; D2/D5/D20 revised; §2.3/§3/§4/§6/§7/§8/§9/§11
and A14 updated). M3 is committed (`90d6286`); M1/M2 were complete and
accepted before it.

| Piece | State |
|---|---|
| Renderer (`src/`) | copied verbatim, then edited under D22: `App.jsx` (debounced saves), `TerminalComponent.jsx` (replay `sinceMs`), `useFocusManager.js` (event-driven), `platform/`; `TestDragButton.jsx` deleted; drag-region removal from earlier milestones |
| `src/platform/electronAPICompat.js` | `window.electronAPI` over `invoke()`/`Channel`; all 8 commands incl. real `saveLayout`/`loadLayout`; `createTerminal` passes `sinceMs` |
| `src-tauri` | `lib.rs`, `state.rs`, `commands/`, `pty/`, `shells.rs`, `config.rs`, `window/`, `log.rs`, new `job.rs`; `windows` 0.62 dep gained `Win32_System_JobObjects` |
| Vendored PTY | `portable-pty` 0.9.0 + P1/P2, documented in `PATCHES.md` |

## Next steps

- **M4 perf battery deferred (user decision 2026-12-13)** — do not block on
  it; return when the app nears release. M3 B1/B2/B6 likewise deferred.
- **M5 packaging**: release build (`npm run build` — `custom-protocol` is
  required for embed, see AGENTS.md), icons, updater story if any.
- **M6 cutover**: delete Electron remnants from `package.json`
  (`electron`, `electron-builder`, `ws`, `@lydell/node-pty`,
  `electron-store`, `concurrently`, `wait-on`) per plan §7.

## Known rough edges, expected and not bugs

* Top bar hidden by default (Ctrl+T shows it); the window is immovable by
  design (mechanics in PROGRESS.md → "Window made immovable").
* **A restored terminal's viewport is blank — by design.** The history is
  above it; scroll up to reveal it.
* A ` > ` fragment was seen below the prompt in restored PowerShell history;
  the user reports all works — uninvestigated.
* Shells verified end-to-end under Tauri: `cmd`, `pwsh`
  (`shellId: "powershell"`) and `wps` (restored tab driven via IPC). `wsl`
  has never been run under this code.
* Debounced saves lose at most ~250 ms of content on an abrupt kill
  (accepted; `pagehide`/unmount flush covers graceful exits). Focus-order
  re-traversal is event-driven now; the old 1 s poll is gone.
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
* `pilot type`/`press` need OS window focus (blocked in this environment);
  `pilot select` and `ipc` work without it — use those to drive the UI.
* The debug app is currently **stopped** (killed by the Job Object test);
  restart via background `npm run dev` when live testing is needed.

## Git state

HEAD `90d6286` (feat: M3 quake hardening and lifecycle; scrollback at
`7e5e9df`, M1/M2 at `e434492`). Working tree — this session's parity-enabled
batch, **uncommitted**: modified `src/App.jsx`,
`src/components/TerminalComponent.jsx`, `src/hooks/useFocusManager.js`,
`src/platform/electronAPICompat.js`, `src-tauri/Cargo.toml`,
`src-tauri/src/{lib,state}.rs`, `src-tauri/src/commands/terminal.rs`,
`src-tauri/src/pty/session.rs`, `src-tauri/src/window/bounds.rs`, the three
docs; deleted `src/components/TestDragButton.jsx`; new
`src-tauri/src/job.rs`. **Do not commit** (user instruction; committing is
left to the user).

## Open questions

* M5 packaging specifics (icons, release-channel story) — not yet discussed.
* The plan has not had a start-to-finish consistency read since the D22
  revisions.