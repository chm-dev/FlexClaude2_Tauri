# #48 Electron-side inputs — Chromium/Electron profile and rendering observations

Status: 2026-12-25. Electron-side half only; the synthesis (#48 verdict) is the
#48 owner's. Tauri-side numbers are in
`docs/research/electron-return/48-tauri-inputs.md` (tauri-profiler). Machine:
Mint 27 / Cinnamon, X11, 2560x1440, NVIDIA; 12 cores, 31 GiB RAM. Window
2560x720. Shared layouts: `experiments/electron-return/layouts/{basic,stressed}.config.json`
(4T+3E+1S and 8T+3E+1S, every pane mounted, the same files Tauri used).

**Electron 45.8.2** (Chromium **156.0.8078.159**, Node 24.24.0), unpackaged
spike, production Vite build of the CURRENT frontend (no source changes).
WebGL state: the production build takes `ENABLE_WEBGL = !import.meta.env.DEV`
→ **xterm WebGL addon on**; `window.__FLEXTERM_WEBGL__` is undefined in
Electron (it is a Tauri-only init script), so this is the release-equivalent
path. Evidence: `logs/mem-*-webgl.json` — 8/16 `.xterm canvas` elements at
basic/stressed (WebGL + link-layer canvases), `.xterm-rows` absent (WebGL
renderer), and a scratch WebGL context reports
`WEBGL_debug_renderer_info` = **"ANGLE (NVIDIA Corporation, NVIDIA GeForce
RTX 3090/PCIe/SSE2, OpenGL 4.5.0)"**. No GPU-process crash was logged.

## Frame intervals (same metric as the Tauri side)

`scripts/frame_stats.mjs` samples `requestAnimationFrame` intervals over CDP
for 6 s (Tauri used 2.5–8 s windows; p95 comparison is like-for-like, not the
window length). Raw: `logs/frames-*-{idle,active}.jsonl`.

| Electron layout / state | samples | p50 | p95 | approx fps |
|---|---|---|---|---|
| default layout (1 terminal + 1 editor) idle | 2 | 16.7 ms | 16.8 ms | **60** |
| **basic 4T+3E+1S idle** | 3/3 reps | **1000 ms** | **1000 ms** | **1** |
| **basic 4T+3E+1S active** (burst+typing) | 3/3 reps | **1000 ms** | **1000 ms** | **1** |
| **stressed 8T+3E+1S idle** | 3/3 reps | **1000 ms** | **1000 ms** | **1** |
| **stressed 8T+3E+1S active** | 3/3 reps | **1000 ms** | **1000 ms** | **1** |

For comparison, the Tauri side on the same layouts (with
`WEBKIT_DISABLE_DMABUF_RENDERER=1`, see their file): basic idle 62 fps
(p95 17 ms), active p95 17 ms; stressed idle 62 fps, active p95 26 / p99
44 / max 232 ms.

### The Electron rAF collapse: what the A/B does and does not show

While validating the harness, Electron's frame sampler collapsed from 60 fps
(default layout) to ~1 Hz on the shared basic layout. This is not the state I
expected, so I ran A/B probes on a dedicated basic-layout instance
(`logs/frametest*`, `shots/`; the ad-hoc probes are not part of the 3-rep
memory cells):

| condition (basic 4T+3E+1S unless noted) | rAF result |
|---|---|
| default 1T+1E (two runs, same binary; one on an empty workspace, focused) | 60 fps, p50 16.7 / p95 16.8 |
| basic layout, as mounted (8 xterm canvases; 18 canvases total) | 1 fps (p50/p95 1000 ms), 4/4 probes; one earlier probe mixed: p50 16.7 ms, p95 966.7 ms |
| stressed layout, as mounted (16 xterm canvases), 3 cell reps idle + active | 1 fps in all six samples |
| same page, hide the 3 Monaco editors (`display:none`) | 1 fps |
| same page, also hide the spreadsheet | 1 fps |
| same page, remove the 8 xterm `<canvas>` elements | **60 fps** (p50 16.7 / p95 16.7; one 999.9 ms outlier at the removal) |
| control: minimal Electron window with the same options, 2 WebGL canvases | 60 fps (181 frames / 3.0 s) |
| control: minimal Electron window with the same options, 8 WebGL canvases | 60 fps (173 frames / 3.0 s) |

Environment checks in the same probes: `document.hidden=false`,
`visibilityState="visible"`, `document.hasFocus()=true`; window `Map State:
IsViewable`, `_NET_WM_STATE_FOCUSED`; moving the window to an empty
workspace and raising/activating it did not change the result. The window used
`backgroundThrottling:false` (added to the spike's BrowserWindow, matching a
quake terminal that keeps streaming while hidden); Chromium flags
`--disable-renderer-backgrounding --disable-backgrounding-occluded-windows
--disable-background-timer-throttling` also made no difference.

**What this supports:** under this harness, with the current frontend and
`ENABLE_WEBGL` on, having the shared basic layout's xterm WebGL canvases
present correlates with rAF dropping to ~1 Hz; hiding the other heavy
components does not restore it, removing those canvases does. The default
1-terminal layout renders at 60 fps in the same binary/session. The minimal
window control (8 plain WebGL canvases, same window options) also runs at
60 fps, so **the bare number of WebGL contexts is not sufficient** — the
association is with the app's xterm WebGL addon/canvases (or their interplay
with the rest of the app), not Chromium dropping frames for N contexts.

**What it does not establish:** a precise Chromium/ANGLE root cause. The A/B
did not isolate whether it is the number of WebGL contexts, the xterm WebGL
addon's own animation work, the NVIDIA/ANGLE path with many contexts, or an
interaction with the CDP-attached probe. It was not reproduced in the
1T+1E layout. It is the **opposite direction** of the Tauri-side DMA-BUF
finding: there the *default* WebKitGTK path produced **zero** rAF callbacks
(no terminal/Monaco paint) until `WEBKIT_DISABLE_DMABUF_RENDERER=1`, while
Electron paints (the CDP screenshots show terminal/editor/spreadsheet content)
but reports ~1 Hz rAF with the multi-xterm layout. Both need a **user-session
reproduction** before they can drive a decision: this was a synthetic,
CDP-instrumented session, not a normal user session.

**Impact if it reproduces in a normal session:** the pre-registered
engine-bound trigger requires Electron ≤20 ms p95 where Tauri >33 ms. With
Electron at ~1000 ms p95 on this layout, Electron would fail that condition
and Tauri (62 fps here) would win — i.e. the rAF collapse is a strong
*Electron downside* on this box, not a Tauri one. It does **not** meet the
"Tauri p95 >33 ms while Electron ≤20 ms" condition by any reading. The
screenshots are still valid for visual comparison; the frame-rate comparison
should be re-run in a normal user session and, if the collapse reproduces,
with the xterm WebGL addon off (would need a rebuild of either app) to
separate "WebGL" from "xterm".

## Screenshots / rendering evidence

CDP `Page.captureScreenshot` (the page's own paint, independent of X
occlusion), 2560x720:

- `experiments/electron-return/shots/electron-basic-{1,2,3}-mounted.png` and
  `-active.png` — 4 terminals + 3 Monaco editors + spreadsheet + status bar.
- `shots/electron-stressed-{1,2,3}-mounted.png` / `-active.png` — 8T+3E+1S
  (16 xterm canvases).
- `shots/xephyr-*`, `shots/electron-drop-multifile.png` — DnD evidence (#49).

The CDP screenshots show the current UI rendered normally on Chromium with
the WebGL terminal renderer (terminal text, Monaco syntax colouring, status
bar path `/home/chm`, spreadsheet grid). I did **not** identify a
user-visible Chromium-vs-WebKitGTK discrepancy in these screenshots; a
side-by-side discrepancy catalogue is the #48 owner's job, and the Tauri side
already lists its concrete cases. For the trigger's "≥3 reproducible current
frontend WebKitGTK discrepancies fixed under Chromium" count, this Electron
set provides no candidates beyond what the Tauri side reports.

## CPU / memory (context for #48, full numbers in 45-ram-bundle.md)

Electron basic 4T+3E+1S, 3 reps median: idle tree CPU 1.4% of one core; active
burst+typing (~2,000,000-line `yes` bursts in terminals 2–4, keystrokes in
terminal 1) **50.5%** of one core over a 10 s window; system-wide CPU during
the active window 16.7%. Tauri's reported active burst attribution is UI 13.0%
+ WebProcess 20.9% of one core (stressed). The active-workload totals are not
directly comparable (my #45 bursts sent 2,000,000 lines per terminal vs the
Tauri profiler's 200,000-line frame bursts; see 45-ram-bundle.md), so use the
per-engine profiles rather than cross-engine CPU percentages.

## Raw files

- Frame samples: `experiments/electron-return/logs/frames-<layout>-<rep>-{idle,active}.jsonl`
- Ad-hoc A/B: `logs/frametest*.stdout`, `logs/frametest4` run (commands in
  the lab transcript; reproducible with `scripts/frame_stats.mjs` +
  `scripts/cdp.mjs eval` on a fresh basic-layout instance)
- WebGL/UA: `logs/mem-<layout>-<rep>-webgl.json`
- Screenshots: `shots/electron-*`


## Clean-GPU correction (2026-12-25, task-11 — the ~1 Hz rAF finding is withdrawn)

The Electron tests above ran while llama-server held 17.7 GiB of GPU VRAM
(5.9 GiB free). Re-run with a free GPU (~23.4 GiB free, no compute app,
otherwise identical spike/configs/layouts/WebGL renderer/focus state):
**1T+1E, basic 4T+3E+1S and stressed 8T+3E+1S all measure ~144 fps idle
(p50 6.9 / p95 7.0 ms; the panel is in 144 Hz mode) and 139 / 131 fps during
the shared 200k-line active burst** (p95 7.0 ms, p99 20.9 / max 111.2 ms on
stressed). The A/B's hide-Monaco/spreadsheet and remove-canvases probes were
not needed and not rerun. The default layout's earlier 60 fps was also
throttled by the loaded GPU.

**The "shared layouts collapse to ~1 Hz rAF with 8 xterm WebGL canvases"
observation is therefore withdrawn as an Electron/Chromium property** — it was
an environment/GPU-contention confound, matching the Tauri-side conclusion.
The exact mechanism is unproven (correlational; the only changed variable is
GPU load); the DSH/Vivaldi browser still uses the GPU at 20–54 % util. This
also withdraws the #45 caveat that Electron's active CPU/memory might be low
because it was not painting. Full data: `48-electron-clean-gpu.md` and
`experiments/electron-return/logs/clean-gpu/**`. The pre-registered
engine-bound trigger's first condition is not met on either engine's clean-GPU
numbers (Tauri p95 17–18 ms; Electron 7 ms).
