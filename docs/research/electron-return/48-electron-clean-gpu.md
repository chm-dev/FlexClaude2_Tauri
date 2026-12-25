# Electron clean-GPU repeat — the ~1 Hz rAF collapse does not reproduce (task-11)

Status: 2026-12-25 22:45–22:52 (Europe/Warsaw). Electron **45.8.2** (Chromium
156.0.8078.159) unpackaged spike, current frontend, `--no-quake`, isolated
`/tmp/flexterm-electron-spike/cg-*` configs, same shared layouts
(`layouts/basic.config.json`, `stressed.config.json`) and 2560x720 window as
before. Run by electron-lab after tauri-profiler's clean-GPU Tauri runs
(task-10) finished and the lead released task-11. Only Electron ran; no
`flexterm`/`electron` process was present before or after (verified by
`pgrep`). Raw data: `experiments/electron-return/logs/clean-gpu/**`.

**Bottom line: on a free GPU the Electron rAF collapse is gone.** 1T+1E,
basic 4T+3E+1S and stressed 8T+3E+1S all run at **~144 fps (p95 7 ms)** idle
and **139 / 131 fps** during the shared 200k-line active burst. The earlier
~1 Hz (p50/p95 1000 ms) result from `48-electron-inputs.md` / the #45 cells is
**not reproduced** and must be treated as an environment/GPU-contention
confound, not a Chromium/xterm property. This is the same verdict tauri-profiler
reached for the Tauri zero-rAF finding: the GPU was loaded by llama-server
(17.7 GiB VRAM, 5.9 GiB free) during all earlier live measurements; it is now
unloaded (**~23.4 GiB free**, ~0.67 GiB used by the desktop/browser).

## GPU and display state (raw: `logs/clean-gpu/gpu.txt`)

| when | used / free (MiB) | util | llama-server |
|---|---|---|---|
| all earlier live runs (README 22:28 note) | 17.7 GiB held, **5.9 GiB free** | 0 % at idle sample | loaded |
| 22:47 default run before/after | 667–709 / **23 434–23 476** | 33–51 % | none |
| 22:48 basic run before/after | 674–677 / **23 465–23 469** | 23–30 % | none |
| 22:49 stressed run before/after | 677–597 / **23 546–23 465** | 21–54 % | none |
| 22:50–22:52 memory reruns (after) | 664 / **23 479** | 27 % | none |
| process check | no `flexterm`, no `electron` | | |

Display mode (`xrandr`): `DP-0 2560x1440 144.00*` — the panel runs at **144 Hz**.
That explains the clean-GPU idle rAF interval (6.9 ms ≈ 144 Hz) and shows the
earlier 60 fps default-layout readings were also throttle-limited by the
loaded GPU (a 144 Hz panel does not normally cap at 60).

## Focus / visibility / WebGL (verified before each measurement)

For every layout the 2560x720 window was raised/activated (`xdotool
windowraise` + `windowactivate`, `wmctrl -i -a`), the window was `Map State:
IsViewable`, and the page reported `document.hidden=false`,
`visibilityState="visible"`, `document.hasFocus()=true`,
`innerWidth/innerHeight=[2560,720]`, `devicePixelRatio=1`. Component mounts:
1T+1E → 1 xterm / 1 Monaco / 2 xterm canvases; basic → 4 xterm / 3 Monaco /
1 sheet / 8 xterm canvases; stressed → 8 / 3 / 1 / 16 canvases. Scratch WebGL
context in every run: `WEBGL_debug_renderer_info` = **"ANGLE (NVIDIA
Corporation, NVIDIA GeForce RTX 3090/PCIe/SSE2, OpenGL 4.5.0)"**; UA
`Chrome/156.0.8078.159 Electron/45.8.2`. So the WebGL/xterm state is the same
as the earlier 1 Hz runs; the GPU was the changed variable.

## rAF results (CDP `requestAnimationFrame` intervals; `scripts/frame_stats.mjs`)

Idle = 6 s sample. Active = 8 s sample while `logs/clean-gpu/active_200k.mjs`
sends the shared 200,000-line burst (~4.6 MB/terminal) to terminals 2..N via
`writeTerminal` (terminals 1 idle). Raw JSONL per layout in
`logs/clean-gpu/*-{idle,active}-frames.jsonl`; combined log
`logs/clean-gpu/clean-gpu.log`.

| layout / state | frames | span | p50 | p95 | p99 | max | approx fps |
|---|---|---|---|---|---|---|---|
| default 1T+1E idle | 865 | 6 s | 6.9 ms | **7.0 ms** | 7.1 ms | 7.1 ms | **144** |
| basic 4T+3E+1S idle | 865 | 6 s | 6.9 ms | **7.0 ms** | 7.1 ms | 7.1 ms | **144** |
| basic 4T+3E+1S active (200k burst ×3) | 1113 | 8 s | 6.9 ms | **7.0 ms** | 7.1 ms | 62.5 ms | **139** |
| stressed 8T+3E+1S idle | 865 | 6 s | 6.9 ms | **7.0 ms** | 7.1 ms | 7.1 ms | **144** |
| stressed 8T+3E+1S active (200k burst ×7) | 1051 | 8 s | 6.9 ms | **7.0 ms** | 20.9 ms | 111.2 ms | **131** |

Comparison with the earlier contended Electron readings (`48-electron-inputs.md`,
`logs/frames-*`): basic/stressed idle and active were p50 = p95 = 1000 ms
(~1 fps), default 1T+1E was 60 fps (p95 17 ms), and the A/B on the basic
layout showed hiding Monaco/spreadsheet did not help while removing the 8
xterm canvases restored 60 fps. **None of that reproduces now** — there was no
A/B trigger (`FPS ≥ 10`, so the script skipped the hide/remove probes) and the
same canvases run at 144 fps. Under the contention hypothesis those probes
were releasing GPU/VRAM pressure, not fixing an Electron defect; that mechanism
is plausible but unproven (the only documented changed variable is the GPU
load).

Tauri's clean-GPU numbers for comparison (`48-tauri-clean-gpu.md`): default
WebKitGTK env now also renders — 62 fps idle (p95 17 ms), stressed active p95
18 ms / p99 55 / max 374 ms, default 8 s fine burst p95 17 ms; the earlier
zero-rAF/no-paint is withdrawn there too. Note the rAF refresh differs:
Electron follows the 144 Hz panel (7 ms intervals), WebKitGTK's rAF is ~62 Hz
(17 ms intervals). Both are far below the pre-registered 33 ms p95 threshold.

**Pre-registered engine-bound trigger:** Tauri clean-GPU p95 is 17–18 ms
(< 33 ms) and Electron's is 7 ms (≤ 20 ms). The trigger's first condition
(Tauri p95 > 33 ms) is **not met**, on either engine's clean-GPU numbers. The
#48 rAF finding does not argue for migration; the earlier Electron ~1 fps
result must not be used as an Electron downside.

## Optional clean-GPU memory rerun (n = 1 per layout; label `n1`)

Same `measure_mem.py` (`/proc/*/smaps_rollup` PSS), same 30 s settle? — **20 s**
settle here (shorter than the #45 cells' 30 s), idle 5 s, active 10 s with
`yes flexterm-study-line | head -n 2000000` on terminals 2..N (~40–42 MB/
terminal) and real xdotool typing in terminal-1 (echo proof
`TYPED_ECHO_OK_clean_{basic,stressed}` in `logs/clean-gpu/mem-clean.log`).
Raw: `logs/clean-gpu/mem-clean-{basic,stressed}.jsonl`.

| layout / state | PSS | RSS | tree CPU | #45 3-rep median PSS (contended) |
|---|---|---|---|---|
| basic idle | **438.3 MB** | 901.0 MB | 4.2 % | 446.0 MB |
| basic active | **644.6 MB** | 1113.6 MB | 74.6 % | 661.7 MB (CPU 50.5 %) |
| stressed idle | **466.0 MB** | 947.6 MB | 4.4 % | 475.2 MB |
| stressed active | **597.8 MB** | 1086.1 MB | 138.5 % | 621.6 MB (CPU 111.4 %) |

Reading: memory is within ~2–4% of the contended medians (slightly lower, well
inside run-to-run spread), so the #45 memory conclusion is unchanged by the
clean GPU. **CPU is higher** (basic active 74.6 % vs 50.5 % of one core;
stressed active 138.5 % vs 111.4 %) because the app now actually renders at
144 fps; idle CPU is also higher (4.2–4.4 % vs 1.4–1.2 % at 1 fps). The active
memory comparison against Tauri (1.3–1.7 GB PSS in its runs) still holds, but
note Tauri's own clean-GPU CPU was 55 % over its 12.59 s default active window
(different burst size — 200k lines vs my 2M lines — and typing counts), so do
not rank active CPU across engines from these numbers. These are n=1
cross-checks, not replacements for the 3-rep medians.

## What changed / what this means

- **Changed variable:** the local llama-server (17.7 GiB VRAM) was unloaded
  before tauri-profiler's task-10 and remained unloaded throughout task-11.
  GPU before/after each run: ~0.6–0.7 GiB used, 23.4 GiB free, no compute app.
- **Not the cause:** focus/visibility/occlusion (verified true/visible/topmost
  in both the old and new runs), the component set (same shared layouts), WebGL
  (same ANGLE/NVIDIA path, same xterm canvases), the Electron version, the
  frontend build, or the window options.
- **Withdrawn:** the Electron "shared layouts collapse to ~1 fps rAF with
  xterm WebGL canvases" observation as an Electron/Chromium property, and the
  #45 caveat that Electron's active CPU/memory might be low because it was not
  painting. Under clean GPU the app paints at display refresh with normal
  memory.
- **Residual uncertainty:** the mechanism is not proven — this is a repeat with
  the GPU-load variable changed, correlational like the Tauri repeat. The DSH
  browser still uses the GPU (20–54 % util) during the runs, so "free" means
  no llama-server / ~23.4 GiB free, not zero GPU use. One 6–8 s sample per
  layout (not 3 reps); all runs stayed ~144 fps so the conclusion is not
  marginal. The host X11 pointer-grab issue from earlier DnD automation did
  not affect these runs (window lookup now uses WM_CLASS + geometry, guarded
  `xwininfo`); no pointer-drag work was done.

## Evidence files

- `experiments/electron-return/logs/clean-gpu/clean-gpu.log` — GPU before/after,
  window/map/focus/visibility/WebGL/UA state, all rAF lines.
- `logs/clean-gpu/{default,basic,stressed}-{idle,active}-frames.jsonl`
- `logs/clean-gpu/{default,basic,stressed}.stdout` (app structured log)
- `logs/clean-gpu/gpu.txt` (nvidia-smi samples)
- `logs/clean-gpu/active_200k.mjs`, `run_clean_gpu.sh`, `mem_clean_cell.sh`
- `logs/clean-gpu/mem-clean-{basic,stressed}.jsonl`, `mem-clean.log`,
  `mem-{basic,stressed}-workload.json`
- Tauri counterpart: `docs/research/electron-return/48-tauri-clean-gpu.md`,
  `experiments/tauri-profile/logs/clean-gpu/**`
- Superseded (contended-GPU) Electron inputs: `48-electron-inputs.md`;
  memory medians in `45-ram-bundle.md`. The rAF/A-B and "no paint" caveats in
  those files are superseded by this repeat; the PSS medians stand within ~4%.
