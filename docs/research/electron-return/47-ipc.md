# #47 — PTY + IPC design: measured Tauri IPC volume, push-based cwd/file tracking, Electron vs Tauri

Status: measured on the existing release binary `src-tauri/target/release/flexterm`
(2026-12-25, `research/electron-return-44`), with `electron-lab`'s shared layout
`experiments/electron-return/layouts/basic.config.json` (4 terminals + 3
file-backed Monaco editors + 1 spreadsheet + status bar, every pane mounted).
Raw data: `experiments/tauri-profile/logs/shared-basic-f/run1/summary.json`,
`cpu-*.json`, `shot-*.png`; runner `experiments/tauri-profile/tools/session_profile.py`.
Target for the #44 IPC threshold: requests/min on this layout; Tauri push ≤ 3
dev-days and ≥ 90 % fewer requests ⇒ **not a trigger**.

## TL;DR

- Idle, focused on a terminal: **171 requests/min** total — `get_terminal_cwd`
  **117/min** (one focused terminal, 2/s) and `get_file_mtime` **54/min**
  (3 file-backed editors, 1 per 3 s each). Not thousands/min, and **not per
  terminal**: `StatusBar` asks only the active tabset's selected tab.
  Confirmation on the 8-terminal stressed layout: idle **180/min**
  (`get_terminal_cwd` 117, `get_file_mtime` 63) — doubling the terminals did
  **not** increase cwd polling; the difference is editor-mtime jitter.
- While typing at ~32 cps, `write_terminal` adds **~1 900 requests/min** (one
  IPC round-trip per keystroke). That is the only high-rate IPC, it is
  event-driven in both stacks, and it is not what the issue's premise is about.
- With PTY output flowing (shared 4.6 MB/terminal burst): `save_terminal_history`
  13.7/min (dirty-gated 5 s flush × 4 terminals); the 171/min poll base is unchanged.
- IPC round-trip median-ish (promise-resolve time of the `ipc://` fetch):
  `get_terminal_cwd` 0.28 ms, `get_file_mtime` 0.72 ms idle; under the burst/typing
  load they rose to 7.4 ms avg / 341 ms max and 5.2 ms / 29 ms max — queued behind
  a busy web process, not costing CPU themselves.
- **Verdict: IPC is not a migration trigger.** A Tauri-side push refactor (emit
  only on change; same cadence of the underlying `/proc`/`stat` reads, zero
  steady-state renderer requests) is estimated at ~1.5–2.5 dev-days (≤ 3) and removes ~97 %
  of the 171/min poll traffic; Electron's equivalent is not materially cheaper
  (same design in Node, plus OS-watcher hazards). The threshold's "Tauri push
  ≤ 3 dev-days and ≥ 90 % fewer ⇒ not a trigger" condition is met.

## Method (so the lead can re-run)

- Launch the release binary with `XDG_CONFIG_HOME=/tmp/flexterm-prof-<run>`,
  seeded `com.flexterm.app/config.json` = the shared layout, and
  `WEBKIT_INSPECTOR_SERVER=127.0.0.1:2999`. Isolated config only; the live
  config was never written. Clean quit via the app's own
  `windowControl('close')` (`scripts/quit_app.sh`).
- WebKitGTK has no CDP. `tools/wk_inspector.py` speaks the GLib SocketConnection
  inspector protocol (GVariant handshake; same as the `mjx-webkit-debugger`
  notes) and reaches the page through WebKitGTK 2.52's `Target.sendMessageToTarget`
  relay. `Runtime.evaluate` gives synchronous JS probes; `Page.snapshotRect`
  captures the painted page (used for the screenshots; X11 `import` cannot see
  WebKitGTK's GL surface).
- **Important probe detail:** `window.__TAURI_INTERNALS__.invoke` is defined
  `writable:false, configurable:false` (Tauri 2.13), so it cannot be wrapped.
  The IPC transport is a `fetch(window.__TAURI_INTERNALS__.convertFileSrc(cmd, 'ipc'))`
  = `ipc://localhost/<cmd>`; `tools/js/install_ipc.js` wraps `window.fetch` and
  counts/commands by URL. Channel payloads that go through the fetch fallback
  are counted separately (`plugin:__TAURI_CHANNEL__|fetch`) and are not included
  in the command counts (small channel messages go via `runCallback` eval and
  are not counted at all — they are not command requests).
- A full `Session` is: wait for 4+3+1 components, install the probe, activate
  terminal-1 with the same DOM `mousedown` a click sends (a restored layout has
  **no active tabset** until a tab is clicked, so the status bar polls nothing
  before that — verified: 0 `get_terminal_cwd` in 8 s on a fresh restore), then
  per phase sample rAF intervals in-page, sample `/proc` CPU/RSS of the
  flexterm tree every 1 s, snapshot IPC counters, and capture
  `Page.snapshotRect`.
- **Rendering environment caveat (affects every number here):** in this launch
  session the release binary with default WebKitGTK settings produced **zero
  rAF callbacks** (`requestAnimationFrame` never fired) and the page painted no
  terminal/Monaco content; `WEBKIT_DISABLE_DMABUF_RENDERER=1` restored 60–62 fps
  and full content (WebGL still on: 4 `.xterm-screen` canvases with a live
  `webgl2` context). `WEBKIT_DISABLE_COMPOSITING_MODE=1` also restored 62 fps.
  MiniBrowser (same WebKitGTK 2.52.6, default settings) ran rAF at 62 fps in the
  same session, so this is specific to the Tauri window/stack here, not the
  machine/engine generally. All measurements below were taken with
  `WEBKIT_DISABLE_DMABUF_RENDERER=1`; see 48-tauri-inputs.md for the matrix and
  open this with the user before treating it as a shipped-app property.
- Shared workload (`electron-lab`'s, for parity): every terminal receives
  `yes flexterm-study-line | head -n 200000` via `writeTerminal` (~4.6 MB
  output/terminal) plus real `xdotool type` text (18 ms delay) into terminal-1.
  The "active" window below is 30.6 s (burst + ~970 typed chars); "idle" 20 s;
  "settle" 20 s after the burst. Rates use the in-page rAF span as denominator
  (the same window in which the IPC counters were bracketed).
- Other agents were told to stay off the pointer during typing but the machine
  also runs the DSH browser/llama-server; CPU is "% of one core" of the flexterm
  tree only, summed over its UI process + WebKitWebProcess/NetworkProcess
  (no GPU process was spawned in these runs).
- Layout note: 4T+3E+1S vs the issue's 4T+3E — the spreadsheet adds no polling
  (only initial load), so the per-minute poll figures are the same for 4T+3E.

## Measured current volume — basic layout (4 terminals + 3 file-backed editors + 1 spreadsheet + status bar)

`logs/shared-basic-f/run1/summary.json`; focus on terminal-1. (Stressed 8T+3E+1S,
same probe: idle 180/min — cwd 117, mtime 63; active 2 091/min with
`write_terminal` 974; `logs/shared-stressed-a/run1/summary.json`.)

| phase (window) | get_terminal_cwd | get_file_mtime | write_terminal | save_terminal_history | total req/min |
|---|---|---|---|---|---|
| idle, 20.0 s | 39 → **117/min** | 18 → **54/min** | 0 | 0 | **171/min** |
| active (burst + typing), 30.6 s | 60 → 118/min | 30 → 59/min | 970 → **1 901/min** | 7 → 14/min | **2 091/min** |
| settle, 20.0 s | 40 → **120/min** | 21 → **63/min** | 0 | 0 | **183/min** |

Per-call IPC latency (fetch promise resolve; `summary.json` → `ipc_avg_ms`):

| command | idle avg / max | active avg / max |
|---|---|---|
| get_terminal_cwd | 0.28 ms / — | 7.4 ms / 341 ms |
| get_file_mtime | 0.72 ms / — | 5.2 ms / 29 ms |
| write_terminal | — | 1.75 ms / 16 ms |
| save_terminal_history | — | 3.0 ms / 17 ms |

CPU of the FlexTerm tree (% of one core, mean over the phase): idle UI 0.71 +
web 3.23 = **3.9 %**; active UI 7.6 + web 38.1 (+ bash 0.2) = **45.9 %**; settle
UI 0.52 + web 2.95 = **3.5 %**. Frame intervals: idle p50 16 ms / p95 17 ms /
max 17 ms; active p50 16 / p95 17 / p99 34 / **max 214 ms**, 21 frames > 33 ms
of 2 005; settle p95 17 / max 21 ms.

What this says about the issue's premise:

- **`get_terminal_cwd` is once per 500 ms for the *focused* terminal only.**
  `StatusBar.jsx:101` runs a single 500 ms timer; `refresh()` returns without IPC
  when the active tabset's selected component is not a terminal, and the
  `inFlightRef` guard skips ticks while a request is pending. Measured 117–120/min
  with a terminal focused, **0/min** before any tab was activated (fresh restore
  has no active tabset: 0 `get_terminal_cwd` in an 8 s window). So the 4-terminal
  layout does **not** make 4 × 120/min: the "per-terminal 500 ms" figure is
  wrong (hypothetical would have been 480/min + 60/min mtime = 540/min; actual
  is 171/min, i.e. 3.2× lower).
- **`get_file_mtime` is per mounted *file-backed* editor, every 3 s**
  (`EditorComponent.jsx:300-328`, `fileChangeDetection.js:37`), including
  editors in background tabsets once mounted (flexlayout keeps mounted tabs
  alive). 3 tabs → 54–63/min. In-memory editors poll nothing.
- **Scrollback** (`TerminalComponent.jsx:856-866`) flushes every 5 s only when
  the buffer changed, so 0/min idle and ~14/min during a 4-terminal burst.
- **Typing is the one high-rate stream**: one `write_terminal` per input chunk
  (`TerminalComponent.jsx:828`), 970 in ~30 s at ~32 cps ⇒ ~1 900/min. It is
  the same per-keystroke shape in Electron (xterm `onData` → `ipcRenderer` →
  `ipcMain` → `node-pty.write`), so it is not a Tauri defect or migration
  argument; batching input was already judged not worth it in OPTIMIZATIONS.md
  and this run gives no reason to reconsider (1.75 ms avg round-trip includes
  the busy-period queueing; the command itself is not the cost).

## Push-based cwd / file tracking: status quo vs Tauri push vs Electron push

### Status quo (measured)

Tauri: renderer timer → `invoke('get_terminal_cwd')` → Rust reads `/proc/<pid>/cwd`
(Unix) or the PEB/OSC 7 state (Windows); timer → `invoke('get_file_mtime')` →
`std::fs::metadata`. 171/min steady state, 3.9 % of a core in the web process,
sub-millisecond round trips. Electron today: same polling shape in the renderer
over `ipcRenderer.invoke`; structured clone instead of JSON, so the ~0.3 ms
per call shrinks but the request count is identical.

### Tauri push (recommended if this is ever done)

- cwd: a per-terminal watcher thread in `pty/session.rs` (the PTY owner already
  knows the shell pid) polls `/proc/<pid>/cwd` at 500 ms **in Rust** and emits a
  Tauri event only when the value changes (`terminal-cwd-changed {terminalId, cwd}`);
  StatusBar subscribes with `listen()` and drops the interval. Residual *read*
  rate is unchanged (2/s/terminal) but renderer IPC drops from 117/min to
  change-only (≈0 when the user is not `cd`-ing). If the thread is considered
  too much, a single 500 ms ticker over all terminals is equivalent; do not jump
  to OSC 7 on Unix for this: Unix cwd is `/proc` for every shell incl. custom
  profiles (AGENTS.md § Linux shells/cwd), and injecting `PROMPT_COMMAND` would
  change shell startup and miss non-injectable shells.
- file mtime: a backend registry of watched paths (subscribe/unsubscribe from
  EditorComponent) + one thread polling `metadata` at 3 s and emitting
  `file-mtime-changed {path, mtimeMs}` only on change. Same comparison semantics
  stay in `fileChangeDetection.js` (frontend compares to its baseline, so the
  own-save re-baseline race is unchanged). Cheaper variant if push is not
  wanted: batch `get_file_mtimes(paths)` once per 3 s → 20/min instead of 60
  (67 % cut, not 90 %). An inotify (`notify`) implementation is *not* the cheap
  option: inotify gives no "changed" semantics for atomic-save editors without
  watching the parent dir, has `max_user_watches` limits, and does not map to
  network filesystems; the existing poll already has the exact semantics.
- Cost estimate: cwd ~1 dev-day (Rust watcher + emit, frontend listener,
  focused/closed-terminal guards, tests); mtime ~1–1.5 dev-days (registry,
  thread, subscribe command, EditorComponent effect, tests). Combined **1.5–2.5
  dev-days** (≤ 3), steady-state poll requests 171/min → ~0–10/min on change
  (**≥ 94 % fewer**, typ. 97 %+), and the `max 341 ms` queueing under load
  disappears because no request is issued at all. Typing stays ~1 900/min.
- Ordering/backpressure hazards to handle: events for a terminal that was
  closed/recreated (key by terminalId + generation; drop unknown ids); an event
  arriving while the StatusBar focus is another component (store per-id map or
  ignore non-focused, and the existing stale-response drop becomes an
  ignore-stale-event rule); file watcher event racing the app's own
  `write_text_file` + `get_file_mtime` re-baseline (keep the current
  compare-to-baseline in the renderer; optionally suppress events between the
  write and the baseline update); burst coalescing (emit at most one cwd event
  per 500 ms tick per terminal; `cd` loops cannot flood the renderer); never
  hold the PTY `sinks`/manager locks while emitting; emit from the watcher
  thread via `AppHandle`, not from the reader/coalescer (do not add work to the
  PTY hot path).

### Electron push

- `node-pty` `onData` already pushes terminal bytes; cwd has **no** `node-pty`
  event. Main must read `/proc/<pid>/cwd` (Linux) / OSC 7 or PEB (Windows) and
  `webContents.send` only on change — the same dedupe design as Tauri, in Node;
  or parse OSC 7 from `onData` (needs shell hooks, same limitations).
- File changes: `fs.watch` / `chokidar` in main. `fs.watch` has the atomic-save,
  fd/inotify-limit, network-fs and duplicate-event problems above; chokidar adds
  a dependency and its own watch semantics. "Keep the 3 s poll but do it in
  main and push only on change" is the semantically safest and the same cost
  shape as Tauri's mtime watcher.
- Cost estimate: ~1.5–2.5 dev-days too (main-process watchers + preload/IPC
  events + renderer subscription; test the ordering/suppression hazards).
- So the fix is **equally cheap on both sides** and does not favour migration.
  On Tauri it is also a direct product improvement regardless of the Electron
  decision.

## PTY data path — node-pty vs current Rust path (issue #47 asks)

Current Tauri path (`src-tauri/src/pty/session.rs`): reader thread reads ≤ 8 KiB
(`READ_BUF`) from the master, scans OSC 7, sends `Vec<u8>` over
`sync_channel(64)`; the coalescer takes the first chunk **by ownership**, appends
`try_recv()` chunks up to `MAX_BATCH` 64 KiB, base64-encodes into a
`Channel<String>` and sends immediately (no idle gate; `flush` at :945-965);
every batch is also copied into the replay buffer (`ReplayBuf`, for the
`sinceMs` reattach handshake). Backpressure is real: a slow webview fills the
64-slot sync channel → reader blocks → PTY master buffer fills → shell blocks on
write; nothing is queued unboundedly. Ordering: a single coalescer per terminal;
`flush` holds the sinks lock across send so a reattach cannot interleave; exit
is emitted after the final flush. Cost per byte: base64 + decode in the
renderer (`Uint8Array.fromBase64`), one channel message per ≤ 64 KiB batch.

Electron/`node-pty`: `@lydell/node-pty` (fork of node-pty; prebuilds) reads the
PTY on a thread and emits `data` on the Node event loop; `onData` gives
string or `Buffer`; `pause()`/`resume()` exist for flow control. The old app
sent `terminal-data` per `onData` chunk via `webContents.send`; Electron IPC
structured-clone carries a `Buffer`/`Uint8Array` without base64. **Backpressure
is not free in Electron:** `webContents.send` is fire-and-forget and queues in
the main process with no flow control; a slow renderer means unbounded main
memory unless the app acks and calls `pty.pause()` or coalesces with a bounded
queue. Exit-event suppression on explicit close and the `sinceMs` replay
handshake must be reimplemented in the main process (no `node-pty` equivalent).
Net: Electron removes the base64 and the Tauri IPC-channel indirection and has
true byte arrays, but it must add the batching/backpressure and the
close/exit/replay ordering that the Rust path already has. That is an
implementation difference, not evidence that Electron makes the data path
"naturally" better; the issue's cwd/file premise is answered by the numbers
above.

## Verdict against the pre-registered threshold

Measured baseline 171 requests/min (idle, focused terminal, 4T+3E+1S). Tauri
push: ≤ 3 dev-days and ≥ 90 % fewer requests ⇒ threshold explicitly says "IPC is
not a trigger". Electron push is not cheaper (same design, same hazards;
`fs.watch` is riskier than the poll the app already has). The remaining IPC is
cheap (sub-ms, < 4 % of one core in the web process idle; the 171/min traffic
is fully explained and removable in ≤ 3 days). **Recommendation: stay on Tauri;
file the push refactor as a normal optimisation issue, not a migration driver.

## Caveats / what is thin

- One run per phase (not 3 medians) on one machine; counts are exact (probe) but
  rates drift with timer jitter and the number of mounted editors. The shared
  layout's 3 editors are file-backed; in-memory editors would remove 54–63/min.
- The rendering-environment issue above (default DMA-BUF path gave zero rAF in
  this launch session) is separate from IPC and is documented in
  48-tauri-inputs.md; measurements were taken with the DMABUF renderer disabled.
- Latency deltas under load are queued behind the busy web process; the 341 ms
  max is a symptom of the active-burst congestion, not the poll's own cost.
