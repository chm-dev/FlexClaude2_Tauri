# #52 — Tauri release-build performance profile: component-heavy layouts, attribution, cheap fixes

> **Clean-GPU correction (2026-12-25, tauri-profiler).** The default-WebKitGTK
> **zero-rAF / no-paint** result and the "every number is with
> `WEBKIT_DISABLE_DMABUF_RENDERER=1`" requirement recorded below were a
> **GPU-contention confound**: the local llama-server was loaded (17.7 GiB VRAM,
> ~5.9 GiB free). With the GPU free (23.4 GiB free, no llama-server, 22:39–22:44)
> the same release binary, layouts, launch path and focus render under the
> **default** env at **~62 fps idle** (4T basic: 248 frames / 4.0 s = 61.98 fps,
> p95 17 ms, full paint, WebGL on; 8T+3E+1S idle 62.2 fps, p95 17 ms), with
> **active p95 18 ms** (default stressed burst+typing: p99 55 ms, max 374 ms) and
> **stressed fine-burst p95 17 ms** (p99 67 ms, max 287 ms). The zero-rAF /
> no-paint finding is **withdrawn as a shipped-app defect**; the DMABUF
> workaround is **not required** and did not change the conclusion (DMABUF-off
> check: idle 62.2 fps, p95 17 ms). Historical numbers below are kept, but every
> GPU-loaded run (including the old p95 26 ms 8 s burst) is **confounded** and
> provisional — use the clean-GPU rows. Evidence:
> [48-tauri-clean-gpu.md](48-tauri-clean-gpu.md), raw
> `experiments/tauri-profile/logs/clean-gpu/` (task-10).

Status: measured 2026-12-25 on the existing release binary
(`src-tauri/target/release/flexterm`, built 14:50 from current source) with
`electron-lab`'s shared layouts (parity for #45/#48/#52):
`experiments/electron-return/layouts/basic.config.json` (4 terminals + 3
file-backed Monaco editors + 1 spreadsheet + status bar) and
`stressed.config.json` (8 terminals + 3 editors + 1 spreadsheet + status bar),
every pane in its own tabset so all are mounted/live. Raw data:
`experiments/tauri-profile/logs/shared-basic-f/run1/`,
`logs/shared-stressed-a/run1/`, `logs/env-default/`; runner
`tools/session_profile.py`, fine burst `tools/burst_fine.py`, CPU/RSS
`tools/sample_cpu.py`, page snapshots via the WebKit inspector.

**Rendering-environment caveat (read first).** In this launch session the
release binary with *default* WebKitGTK settings delivered **zero
`requestAnimationFrame` callbacks** and painted no terminal/Monaco content;
`WEBKIT_DISABLE_DMABUF_RENDERER=1` restored 60–62 fps and full content with WebGL
still on. MiniBrowser (same WebKitGTK 2.52.6) ran rAF at 62 fps in the same
session. Every performance number below is with `WEBKIT_DISABLE_DMABUF_RENDERER=1`;
see § "Attribution" and 48-tauri-inputs.md. This is not a settled
shipped-app property — it needs a check in the user's normal session.
**SUPERSEDED (2026-12-25):** the zero-rAF result was a GPU-contention confound;
with a clean GPU the default env renders at ~62 fps — see the clean-GPU
correction at the top. The DMABUF-off labelling of the historical numbers below
is retained for provenance only.

Workload for every "active/burst" number: shared with `electron-lab` — every
terminal gets `yes flexterm-study-line | head -n 200000` via `writeTerminal`
(≈4.6 MB PTY output/terminal, bounded) plus real `xdotool type` text (~18 ms/key)
into terminal-1. One machine, other agents told to stay off pointer/CPU during
these runs; the DSH browser and llama-server were still running on the box
(only the FlexTerm process tree is counted).

## Frame time and CPU

Frame interval = in-page `requestAnimationFrame` deltas (same definition as the
pre-registered threshold); CPU = mean % of one core over the phase, FlexTerm
UI process + WebKitWebProcess + WebKitNetworkProcess, sampled from `/proc`.

| layout / phase | window | rAF p50 / p95 / p99 / max (ms) | frames >33 ms | eff. fps | CPU UI / WebProc / total |
|---|---|---|---|---|---|
| 4T+3E+1S idle | 20 s | 16 / 17 / 17 / 17 | 0 | 61.9 | 0.71 / 3.23 / **3.9 %** |
| 4T+3E+1S active | 30.6 s | 16 / 17 / 34 / **214** | 21 of 2 005 | 65.5 | 7.6 / 38.1 / **45.9 %** ¹ |
| 4T+3E+1S settle | 20 s | 16 / 17 / 17 / 21 | 0 | 62.1 | 0.52 / 2.95 / **3.5 %** |
| 8T+3E+1S idle | 20 s | 16 / 17 / 17 / 19 | 0 | 62.1 | 0.52 / 2.90 / **3.4 %** |
| 8T+3E+1S active | 30.8 s | 16 / 17 / 29 / **340** | 7 of 1 997 | 64.8 | 7.1 / 20.2 / **27.4 %** ¹ |
| 8T+3E+1S settle | 20 s | 16 / 17 / 17 / 17 | 0 | 61.7 | 0.81 / 3.90 / **4.7 %** |
| 8T+3E+1S **fine burst** | 8 s, 0.25 s CPU sampling | 16 / 26 / 44 / **232** | 6 of 444 | 55.4 | 13.0 / 20.9 / **34.1 %** |

¹ The 1 s CPU sampler can miss the burst if it finishes inside the first
interval (the 8T "active" row is visibly under-counted: WebProc 20.2 % < the 4T
run's 38.1 % for twice the output). The **fine burst** row (0.25 s sampling,
8 s, all 8 terminals) is the trustworthy burst attribution; the active rows are
useful only for the rAF distribution over a longer mixed window.

Readings:

- **No sustained slowdown is reproduced at 8 terminals + 3 editors + spreadsheet
  with the shared workload.** Idle is a flat 62 fps (p95 17 ms, max 19 ms).
  During the 8-terminal 4.6 MB/terminal burst, p95 rises to 26 ms and p99 to
  44 ms, with 6/444 frames over 33 ms (1.4 %) and three hitches >100 ms
  (max 232 ms); the app is back to 62 fps within seconds of the burst ending.
  The 4-terminal run shows the same shape (p95 17, p99 34, max 214).
- **Idle cost is ~3.4–3.9 % of one core total** (UI 0.5–0.7 %, WebProcess
  2.9–3.2 %). The IPC poll traffic (171–180 req/min; see 47-ipc.md) costs
  < 1 % of that: `get_terminal_cwd`/`get_file_mtime` resolve in 0.28/0.72 ms,
  and StatusBar only calls `setState` on a change, so the 500 ms tick does not
  re-render React.
- **Burst cost is mixed, with the web process the larger half**: 8T fine burst
  34.1 % total = UI 13.0 % (WebKitGTK's UI-process compositor/GTK + the Rust
  PTY reader/coalescer/base64 + IPC) + WebProcess 20.9 % (xterm parse + WebKit
  layout/paint + scrollback capture; the Rust side's share cannot be separated
  from the compositor inside the UI process, so "engine/compositor ≥ 50 % of
  the main-thread profile" is **not** established: the web process is ~61 %).
- Few long tasks: the page has no `longtask` PerformanceEntry in this WebKit
  (`PerformanceObserver.supportedEntryTypes` lacks it), so long tasks are the
  rAF gaps above (>100 ms: 2–3 per burst run).

## Attribution by component

- **React / flexlayout / IPC polling:** no measurable hot spot at idle. The
  per-chunk O(N) dispatch and the per-keystroke whole-App re-render that
  OPTIMIZATIONS.md flagged are already fixed (below), and the status bar's poll
  only writes state when the path/dirty flag changes. During typing, 970–974
  `write_terminal` invokes per ~30 s are the largest *count* but each resolves
  in ~1.75 ms avg (16 ms max) — not a frame-time problem.
- **xterm (WebGL renderer) + scrollback:** xterm parsing and painting the 8 ×
  4.6 MB streams is the biggest part of the 20.9 % WebProcess burst cost; the
  dirty-gated 5 s scrollback flush (`captureScrollbackLines` → JSON →
  `save_terminal_history`) fired 13 times in the 8 s burst (1.6/s) and is part
  of that. xterm already uses WebGL in release (`TerminalComponent.jsx:199`,
  verified live: every terminal has a `webgl2` canvas).
- **Monaco (0.58):** three file-backed editors are mounted and painted (the
  active snapshot shows their code and minimaps). I did not get a clean
  editor-typing attribution (see "What is thin"); no CPU spike attributable to
  Monaco appears in the idle or burst phases (it is idle while terminals
  stream; whether it re-renders on unrelated App state changes was not
  isolated).
- **Rust hot paths:** OSC 7 scanning fast path, coalescer ownership, 64 KiB
  batches and the base64 `Channel<String>` are already in place
  (session.rs:146-160, 872-878, 945-965); the PTY data path did not show up as a
  problem. At 8 × 4.6 MB the UI process rises to 13 % — that includes the Rust
  writer/coalescer side but is dominated by WebKitGTK's UI-process compositor.
- **Compositor / WebKitGTK:** two observations, neither supporting "WebKitGTK
  is the bottleneck" as a blanket claim:
  1. Under the shared workload the frames are delivered and the app holds
     60 fps outside the burst; the engine contributes a minority of the CPU.
  2. ~~Under the **default DMA-BUF path** in this launch session, no frames were
     delivered at all (rAF 0); disabling the DMA-BUF renderer (or AC) fixes it.
     That is a categorical rendering defect, not a "slow" engine, and it
     dominates everything else if it reproduces in normal use.~~
     **WITHDRAWN (2026-12-25, clean GPU):** this was GPU contention from the
     loaded llama-server; with a clean GPU the default path delivers ~62 fps
     (see the clean-GPU correction at the top and 48-tauri-clean-gpu.md).
- **Extreme (not shared) load, for the record:** an earlier accidental
  unbounded 4-terminal printf flood (far above the shared 4.6 MB/terminal;
  `logs/INVALID-unbounded-flood-run/`) drove rAF to ~1 fps (p50 > 1 s), with the
  **UI process** at 365 % and the WebProcess at 122 % of one core (generators at
  352 %); the app recovered to 62 fps once the flood stopped. So at extreme
  output the compositor/UI process, not JS, dominates — but that workload is
  ~100× the shared one and is not the comparison basis.

## Re-check of the six OPTIMIZATIONS.md candidates against current code

| # | candidate (2026-12-19 audit) | current code | status |
|---|---|---|---|
| 1 | O(N) terminal-data dispatch | `electronAPICompat.js` keys `terminal-data` listeners by terminal id (`terminalDataListeners` Map, `onTerminalData(terminalId, cb)`, pruning in `removeListener`) | **fixed** |
| 2 | every in-memory-editor keystroke re-renders App | `App.jsx` `handleEditorContentChange` (~1823-1842) updates `editorStatesRef` only + `scheduleSave()`; no `setEditorStates` in the keystroke path | **fixed** |
| 3 | OSC 7 scanner byte-loops every chunk | `session.rs` `Osc7Scanner::scan` fast path `Idle && !chunk.contains(&0x1b)` + lazy `Vec` (146-160) | **fixed** |
| 4 | spreadsheet dedupe stringifies twice | `App.jsx` `spreadsheetJsonRef` caches last-persisted JSON; `handleSpreadsheetDataChange` (~1867-1900) compares only the new JSON | **fixed** |
| 5 | coalescer copies the first chunk | `session.rs` (~872-878) `if batch.is_empty() { batch = chunk } else extend_from_slice` | **fixed** |
| 6 | `where` subprocess per custom shell | Windows-only: `shells.rs` still spawns `where` for custom profiles; Unix uses the PATH/executable-bit scan | **open on Windows, cold path** (not reachable on Linux; `get_available_shells`/`create_terminal` only) |

So the static-audit list is effectively exhausted on Linux; nothing in it
explains the user's "sluggish with more components" today.

## Gain ÷ effort — cheap-fix candidates (honest ranking)

The profile found no remaining cheap *frontend* fix with a large measured gain
under the shared workload. The items below are ordered by expected value; the
first is an environment/render-path investigation, not app code.

| # | fix | files / lines | expected gain | effort | risk | proof |
|---|---|---|---|---|---|---|
| 1 | Establish whether the default DMA-BUF render path stalls for the user; if yes, apply the env workaround or a WebKit setting | launcher (`.desktop` `Exec=env WEBKIT_DISABLE_DMABUF_RENDERER=1 flexterm`) / `lib.rs` before build; no production change in this research | categorical: 0 fps → 60 fps if it reproduces for the user | investigation ~0.5 day + verify | changes the rendering path; could affect WebGL/compositing; must be verified on NVIDIA/AMD/Intel and Wayland-refused setups | `logs/env-default/`, `logs/shared-basic-{c,d}` (rAF 0 vs 60–62 fps); re-run in the user's session |
| 2 | Make cwd + file-mtime tracking push-based on Tauri (removes 171–180 IPC req/min; removes the 341 ms queue delay under load) | `src-tauri/src/pty/session.rs` (cwd watcher), `commands/files.rs` / new watcher registry, `StatusBar.jsx` (listener instead of interval), `EditorComponent.jsx` (subscribe per file) | cuts ~171 req/min to change-only; ~0.1–0.5 % of a core idle; smoother focus changes; no big frame-time gain | 1.5–2.5 dev-days | medium (stale/ordering events, self-save race; design in 47-ipc.md) | `npm test` (358/25 baseline) + manual cd/save checks; re-run `session_profile.py` |
| 3 | Reduce scrollback capture work during output (e.g. skip capture for terminals whose output is still streaming, or lengthen the 5 s dirty flush during a burst) | `TerminalComponent.jsx:856-866, 900-926` | small: `save_terminal_history` 1.6/s during burst; part of the 21 % WebProcess burst; likely < 3 % total | 0.5–1 day | medium (loses up to the longer interval of scrollback on crash; must preserve the R12 `sinceMs` handshake) | not worth it unless the user's real workload is output-heavy |

**Correction (2026-12-25):** row 1 is **withdrawn** — with a clean GPU the
default DMA-BUF path renders at ~62 fps; no env workaround is needed (see the
top correction). The clean-GPU default profile (stressed idle p95 17 ms, active
p95 18 ms, fine-burst p95 17 ms) replaces the confounded GPU-loaded rows.

Not recommended (agrees with OPTIMIZATIONS.md): batching `write_terminal`
per keystroke (measured 1 900/min but 1.75 ms each; adds latency for no
measured gain); lowering the 500 ms cwd poll to e.g. 1 s (trivial CPU gain,
changes responsiveness); `[profile.release]` LTO/strip (build-time cost, size
only; packaging parked).

## Stop rule

**Item 1 is resolved (2026-12-25): it was a clean-GPU confound and is
withdrawn; no work is needed** (see the top correction). **Stop** otherwise.
Item 2 is an IPC/architecture cleanup that
already has its own issue and threshold verdict (47-ipc.md: not a migration
trigger); item 3 is speculative and only worth it if a real output-heavy
session reproduces a problem. Anything further — xterm/WebGL tuning, WebKitGTK
compositor behaviour, layout/React micro-optimisation — is not "cheap and
obviously safe" and goes back to the backlog as new issues, not into #52.

## What is thin / not measured

- One run per phase (not 3 medians); counts are exact, timings/machine CPU
  vary with load (other agents, DSH browser, llama-server were active).
- `ScriptProfiler` JS sampling was attempted but the instrumentation overhead
  made live sampling time out / stall the page; no reliable JS-function-level
  profile was obtained. The JS-vs-layout/paint split inside WebKitWebProcess is
  therefore **not** measured; "web process 20.9 %" is a ceiling on JS+xterm+
  layout+paint together.
- Editor typing, Monaco re-renders, flexlayout drag/drop and a spreadsheet
  with large data were not exercised; the layouts carry small fixture files.
- The active-phase CPU rows are under-sampled (see ¹); use the fine-burst row.
- All numbers are with `WEBKIT_DISABLE_DMABUF_RENDERER=1`; the default-path
  result (rAF 0) is reproduced in `logs/env-default/` but needs confirmation in
  the user's normal session before treating it as the app's shipped behaviour.
