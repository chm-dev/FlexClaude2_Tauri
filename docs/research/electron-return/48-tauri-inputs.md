# #48 Tauri-side inputs — release profile, WebGL matrix, WebKitGTK rendering discrepancies

> **Clean-GPU correction (2026-12-25, tauri-profiler).** The default-WebKitGTK
> **zero-rAF / no-paint** finding (section A below) and the requirement for
> `WEBKIT_DISABLE_DMABUF_RENDERER=1` were a **GPU-contention confound**: the
> local llama-server was loaded (17.7 GiB VRAM, ~5.9 GiB free). With the GPU
> free (23.4 GiB free, no llama-server) the same release binary, layouts,
> launch path and focus render under the **default** env at **~62 fps idle**
> (4T basic 61.98 fps, p95 17 ms, full paint, WebGL on; 8T+3E+1S idle 62.2 fps,
> p95 17 ms), **active p95 18 ms** (stressed burst+typing; p99 55 ms, max
> 374 ms) and **stressed fine-burst p95 17 ms** (p99 67 ms, max 287 ms).
> Section A is **withdrawn as a shipped-app defect / #48 discrepancy**; the
> DMABUF workaround is **not needed** and did not materially change the
> idle/frame-time conclusion (DMABUF-off check: idle 62.2 fps, p95 17 ms).
> Historical numbers below are kept, but the GPU-loaded runs (including the old
> p95 26 ms burst) are **confounded** — use the clean-GPU numbers. Evidence:
> [48-tauri-clean-gpu.md](48-tauri-clean-gpu.md), raw
> `experiments/tauri-profile/logs/clean-gpu/` (task-10).

Status: 2026-12-25, existing release binary `src-tauri/target/release/flexterm`
(no rebuild), `electron-lab`'s shared layouts
(`experiments/electron-return/layouts/{basic,stressed}.config.json`,
4T+3E+1S and 8T+3E+1S, every pane mounted), isolated config
`/tmp/flexterm-prof-*`, page driven through WebKitGTK's remote inspector
(`WEBKIT_INSPECTOR_SERVER=127.0.0.1:2999`). This is the Tauri half only;
`48-electron-inputs.md` is the Chromium/Electron half; the synthesis (#48)
belongs to the lead/next owner — this file does not declare a verdict.

Machine/session: Linux Mint 27 (Ubuntu 26.04 base), Cinnamon X11, screen
2560×1440, window 2560×720, NVIDIA 620.73.04 (per project notes),
**WebKitGTK 2.52.6** (`libwebkit2gtk-4.1`), no GPU process observed in any run.
Release binary built 2026-12-25 14:50, source = current HEAD code.

## WebGL state and matrix

Code: `src/components/TerminalComponent.jsx:189-200, 638-652`:

```
const ENABLE_WEBGL = !import.meta.env.DEV
  || (typeof window !== 'undefined' && window.__FLEXTERM_WEBGL__ === true);
```

`lib.rs:299-313, 433-436` forwards `--webgl` / `FLEXTERM_WEBGL=1` into
`window.__FLEXTERM_WEBGL__` before app scripts; dev defaults to the DOM renderer
for screenshots/accessibility.

| build | renderer | evidence |
|---|---|---|
| **release (shipped)** | **xterm WebGL addon always** (no env to turn it off in release) | live: 4/4 (basic) and 8/8 (stressed) terminals have a `.xterm-screen > canvas` with a live `webgl2` context; WebGL 2.0, `WEBGL_debug_renderer_info` = "Apple Inc." / "Apple GPU" (WebKit's generic string on this Linux build; the box's GPU is NVIDIA). The second canvas per terminal (`xterm-link-layer`) is 2D. |
| dev | DOM renderer by default; `--webgl` or `FLEXTERM_WEBGL=1` opt-in | from code; not launched (only the release binary was in scope) |
| release, WebGL off | **not available without a rebuild** | not measured |

So the issue's "(WebGL addon, dev opt-in only on Tauri)" is stale: shipped
builds run WebGL; the dev-only opt-in is the *reverse* override. A WebGL-on vs
WebGL-off performance comparison in release could not be done without a rebuild
(not requested / not allowed here); the matrix above is the state, not a
performance comparison.

## Tauri release profile (with the environment caveat below)

**SUPERSEDED (2026-12-25):** the env caveat and the DMABUF-off labelling below
are confounded by GPU contention; with a clean GPU the default env renders at
~62 fps (stressed idle p95 17 ms, active p95 18 ms, fine-burst p95 17 ms). Use
[48-tauri-clean-gpu.md](48-tauri-clean-gpu.md) for the clean-GPU numbers.

Full numbers and attribution: 52-performance.md. Summary, `WEBKIT_DISABLE_DMABUF_RENDERER=1` (confounded; see top correction):

- 4T+3E+1S: idle 62 fps (p95 17 ms), active burst+typing p95 17 / p99 34 / max 214 ms, settle 62 fps; idle CPU 3.9 % of one core.
- 8T+3E+1S: idle 62 fps (p95 17 ms, max 19 ms); 8 s shared burst (4.6 MB/terminal) p95 26 / p99 44 / max 232 ms, 6/444 frames > 33 ms; UI process 13.0 % + WebProcess 20.9 %; settle 62 fps.
- All six OPTIMIZATIONS.md candidates except Windows-only #6 are already fixed in current code (details in 52-performance.md); no remaining cheap frontend fix was found.

Under the pre-registered engine-bound trigger's first condition (stressed-layout
Tauri p95 > 33 ms while current-frontend Electron ≤ 20 ms): **Tauri's measured
p95 is 17 ms idle and 26 ms during the shared burst** (with the DMABUF renderer
disabled), so the trigger's p95 condition is **not met by these Tauri numbers**.
~~Whether the default-rendering stall below reproduces in the user's normal
session is the one thing that could change that reading, and it is a
correctness/availability failure rather than a frame-time number.~~
**RESOLVED (2026-12-25):** with a clean GPU the default env renders; the stall
was a GPU-contention confound and is withdrawn (top correction).

## Rendering discrepancy catalogue (Tauri side)

### A. Default WebKitGTK DMA-BUF/compositing path: zero animation frames, no terminal/Monaco paint — **WITHDRAWN (clean-GPU confound, 2026-12-25)**

> **This section is withdrawn (2026-12-25).** It reproduced only while the GPU
> was loaded by llama-server; with a clean GPU the default env renders at
> ~62 fps with full paint (see [48-tauri-clean-gpu.md](48-tauri-clean-gpu.md)).
> Kept for provenance; do not count it as a #48 discrepancy.

Reproduced in this launch session with the release binary and default
environment (no `WEBKIT_*` overrides):

- `requestAnimationFrame` callback registered from the page never fires:
  **0 frames in 3.03 s** (and 0 in 2–4 s across shared-basic-a, -b, env-default
  launches). `setTimeout` still fires; `document.visibilityState` = "visible",
  `document.hasFocus()` = true, the window is mapped (Map State IsViewable),
  focused, topmost (`_NET_CLIENT_LIST_STACKING`), and its class is
  `flexterm`/`Flexterm` with window type NORMAL.
- Consequence in-page: xterm's WebGL terminals and Monaco never paint text
  (the WebGL renderer / Monaco need animation frames), while the DOM chrome
  (tabs, tabset splitters, status bar, spreadsheet grid) renders. `Page.snapshotRect`
  of the full basic layout shows terminal and editor areas blank; the freshly
  restored app looks the same. See
  `experiments/tauri-profile/screenshots/full-default-comp.png`.
- The PTY pipeline and IPC are fine: a command sent through
  `electronAPI.writeTerminal` reaches the shell, the status bar cwd updates,
  and the 5 s scrollback flush writes the marker to
  `terminal-history/terminal-1.json`. So this is a *rendering/presentation*
  stall, not a JS/PTY failure.
- **Isolation (same app, same layout, same session, only the env var changed):**

  | environment | rAF over 2–4 s | terminal content |
  |---|---|---|
  | default (AC on, DMA-BUF renderer on) | 0 frames | not painted |
  | `WEBKIT_DISABLE_DMABUF_RENDERER=1` | 152 frames / 2.50 s ≈ **60.8 fps** | painted; WebGL still on (shared-basic-d, 4 xterm canvases with live webgl2) |
  | `WEBKIT_DISABLE_COMPOSITING_MODE=1` | 155 / 2.50 s ≈ **62.0 fps** | painted (`screenshots/ac-off-terminal.png` shows the shell prompt) |
  | MiniBrowser (WebKitGTK 2.52.6, default settings) | 155 / 2.50 s ≈ **62.0 fps** | painted (about:blank probe) |

- Raw: `logs/env-default/raf-and-snapshot.log`,
  `logs/env-default/page-snapshot-default.png`,
  `screenshots/full-default-comp.png`, `screenshots/ac-off-terminal.png`,
  `screenshots/probe-mark.png`; launches `scripts/launch_app.sh`.
- Reading: the failure is specific to the **Tauri-created window + WebKitGTK's
  DMA-BUF renderer on this machine** — not WebKitGTK in general (MiniBrowser
  works with defaults), not the compositor as a whole (disabling AC also fixes
  it), and not the app's JS. It is a *categorical* failure (0 fps, invisible
  content), not "WebKitGTK is slow". The obvious cheap workaround is the env
  var; whether it is acceptable as a launcher default needs verification on
  other GPUs/setups.
- **Caveat that keeps this from being a settled shipped-app claim:** the user
  reports "sluggish with more components", not blank content, and the live
  config's `app.log` shows a normal startup (2026-12-25 19:10 UTC). The stall
  was reproduced only from our launch path (harness shell, `XDG_CONFIG_HOME`
  isolated, `WEBKIT_INSPECTOR_SERVER` set). It must be re-tested in the user's
  normal launch (desktop entry / `--toggle`) before counting it for the #48
  threshold. With the DMABUF renderer on, all our performance numbers would be
  meaningless (no frames at all), which is why the DMABUF-off numbers are
  labelled throughout.
- Chromium classification: requires Electron-lab on the same machine/session
  (`48-electron-inputs.md`). If Electron 45.8.2 paints the same layouts
  normally, this is **"Chromium differs and Chromium is correct"** (a
  WebKitGTK/Tauri compositor defect). If Electron also fails, it is a machine/
  session problem, not an engine difference. We cannot tell from the Tauri side
  alone.

### B. X11 capture cannot see the WebKitGTK GL surface (tooling, not user-visible)

`import -window <app window>` returns only the window background (dark
#1a181a), and `import -window root` under Cinnamon returns a stale composited
image (it still showed windows from before they were closed). `xwd`/ImageMagick
are therefore unusable for evidence; `cinnamon-screenshot` timed out over DBus.
The WebKit inspector's `Page.snapshotRect` captures the *web process's* paint
(and did include the WebGL terminals once frames flowed: `logs/shared-basic-f/run1/shot-active.png`).
This is an automation limitation, not a user-visible rendering difference — do
not count it as a #48 discrepancy. It does mean Electron (CDP
`Page.captureScreenshot`) and Tauri (WebKit `Page.snapshotRect`) screenshots are
comparable as page paints, but Tauri cannot be verified at the X/compositor
level from this session.

### C. Previously recorded WebKitGTK/WebView workarounds in the tree (not re-measured now)

- `zoomHotkeysEnabled:false`, `browserAcceleratorKeys:false` (Tauri window config / AGENTS.md),
  `data-tauri-drag-region` fallback for `-webkit-app-region` (drag region),
  `navigator.clipboard.readText()` hanging **in WebView2** (Windows, not WebKitGTK),
  native number spinners on Linux (#35), Wayland refused by design (#28).
- These are evidence of past discrepancies, but this task did not reproduce or
  compare them against Chromium; they should not be counted toward #48's
  "≥ 3 reproducible current-frontend WebKitGTK discrepancies with user-visible
  impact, no cheap workaround, fixed under Chromium" without a fresh
  reproduction on both engines.

### D. Small observations, not counted

- Hotkey `Alt+`` hide/show via `xdotool key alt+grave` works (window mapped→
  unmapped→mapped). The remote-inspector connection stalls across a hide/show
  (the old connection's evaluate timed out; a fresh connection works) — a
  debug-tool artefact, not user-visible.
- During a `location.reload()` the unloading page's `save_layout` fetch logged
  `Fetch API cannot load ipc://localhost/save_layout due to access control checks.`
  (Console domain). It is an old-page unload fetch; reload is not a normal user
  action. Noted only as an observation; not investigated.
- xterm's `.xterm-rows` is absent in release (WebGL path) — expected; DOM
  renderer only in dev. Not a discrepancy.

## What is missing / what Electron inputs must supply

- Electron 45.8.2 paint/screenshot of the same shared layouts on this machine
  (and its WebGL state) to compare the rendering catalogue and the #48 trigger
  (section A itself is withdrawn; see the top correction).
- ~~A user-session reproduction (or non-reproduction) of the default DMA-BUF
  stall — this decides whether A counts at all.~~ **Resolved 2026-12-25:**
  clean-GPU repeat shows the default env renders; A is withdrawn.
- Any Chromium comparison of the pre-existing workarounds (C) if the lead wants
  to count them; not measured here.
- A WebGL-off release comparison (requires a rebuild; out of scope).

## Verdict contribution (facts only, not the #48 synthesis)

- ~~With the workaround environment, the Tauri release build is **not**
  frame-time-bound on the shared stressed layout (p95 17 ms idle, 26 ms during
  a 4.6 MB/terminal burst, 62 fps after).~~ **Clean GPU (2026-12-25):** default
  env, no workaround: stressed idle p95 17 ms, active p95 18 ms, fine-burst p95
  17 ms — still **not** frame-time-bound and **not** meeting the engine-bound
  trigger's Tauri p95 > 33 ms condition. (The old "p95 17 idle / 26 burst" rows
  are confounded by GPU load; kept for provenance.)
- **Section A is withdrawn** (GPU-contention confound: llama-server 17.7 GiB
  loaded). With a clean GPU, **no concrete reproducible user-visible WebKitGTK
  rendering discrepancy remains from these runs**.
- Therefore these Tauri inputs **do not fire either #48 trigger**; the decision
  rests on the Electron comparison (clean-GPU repeat of any GPU-loaded Electron
  numbers).
