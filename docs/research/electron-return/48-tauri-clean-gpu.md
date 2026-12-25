# Tauri clean-GPU repeat — default WebKitGTK now renders (task-10)

Status: 2026-12-25 22:39–22:44, existing release binary
`src-tauri/target/release/flexterm`, `electron-lab`'s shared layouts
(`configs/shared-basic.config.json`, `configs/shared-stressed.config.json`),
isolated configs `/tmp/flexterm-prof-clean-gpu-*`. GPU was free: the local
llama-server (Glimmer, 17.7 GiB VRAM) was unloaded; see the README's 22:28
GPU-contention note. Only Tauri was run; Electron lab held. Raw data:
`experiments/tauri-profile/logs/clean-gpu/**`.

**Bottom line: with a clean GPU the *default* environment (no `WEBKIT_*`
overrides) renders normally — 62 fps, full paint, WebGL on. The earlier
default-env zero-rAF/no-paint observation is withdrawn as a shipped-app
property / #48 rendering discrepancy: it reproduced only while the GPU was
loaded by llama-server. All Tauri runs here were clean-quit through
`window_control('close')`; no flexterm/WebKit/generator processes remain.**

## GPU state (raw: `logs/clean-gpu/nvidia-smi.log`)

| when | used / free (MiB) | util | temp / power | compute apps |
|---|---|---|---|---|
| earlier zero-rAF runs (README note, 22:28) | 17.7 GiB held by llama-server, **5.9 GiB free** | 0 % at idle sample | — | llama-server (Glimmer) |
| 22:39:39 before default run | 672 / **23 471** | 20 % | 45.6 °C / 83 W | none |
| 22:40:18 during default-basic | 1 023 / 23 120 | 24 % | 46.1 °C | none |
| 22:41:52 before DMABUF-off run | 647 / 23 496 | 25 % | — | none |
| 22:42–43 during DMABUF-off runs | 645 / 23 498 | 34–37 % | — | none |
| 22:44:15 after all runs quit | 723 / 23 420 | 28 % | 46.6 °C / 86 W | none |

GPU was never above ~37 % utilization and no compute app was present in any
run. The ~20–37 % baseline is the DSH/Vivaldi browser on the same box, not the
app (Tauri adds ~350–450 MiB VRAM while running). Exact mechanism of the
earlier failure is not proven; the GPU state is the only variable that changed
between the zero-rAF runs and this repeat (see "What changed").

## Focus / window state (verified before measuring)

- Default basic: window `0x580000c` (pid 376211), geometry 2560×720 at 0,0,
  `Map State: IsViewable`, `_NET_WM_STATE = SKIP_PAGER, SKIP_TASKBAR, FOCUSED`,
  `WM_STATE: Normal`; `xdotool windowactivate --sync` made the active window
  "FlexTerm"; the window was topmost in `_NET_CLIENT_LIST_STACKING`; in-page
  `document.hasFocus() = true`, `visibilityState = "visible"`, `hidden = false`;
  `xterm 4 / monaco 3 / fortune 1 / statusBar 1`; `setTimeout` fired.
- Default stressed (pid 377710) and DMABUF-off stressed (pid 380691): same
  focus/active/Map-State verification; 8 terminals + 3 editors + 1 spreadsheet.
- Clean-GPU default **rAF**: `n=248`, span 4001 ms, mean 16.07, p50 16, p90 16,
  p95 17, p99 17, max 17 ms, 0 frames > 33 ms → **61.98 fps** (4 s).
- `Page.snapshotRect` (`logs/clean-gpu/default-basic-page.png`): terminal-1 shows
  `echo CLEAN_GPU_DEFAULT_MARK` + output, all 3 Monaco editors show their code,
  the spreadsheet grid and status bar render. `xterm gl canvases: 4` (WebGL 2).
  PTY marker also present in `terminal-history/terminal-1.json`.

## Clean-GPU stressed comparison — default vs `WEBKIT_DISABLE_DMABUF_RENDERER=1`

8T+3E+1S, shared workload (`yes flexterm-study-line | head -n 200000` per
terminal via `writeTerminal` + real `xdotool type`), one run per env.
"active" is the mixed burst+typing window; its length differs between the two
runs (see caveats). CPU = % of one core, FlexTerm tree (UI + WebKitWebProcess).

| env / phase | rAF span | rAF p50 / p95 / p99 / max (ms) | >33 ms | eff. fps | CPU UI + WebProc (total) |
|---|---|---|---|---|---|
| **default** idle | 12.0 s | 16 / 17 / 17 / 17 | 0 | 62.24 | 0.54 + 2.15 (2.69 %) |
| **default** active | 12.59 s | 16 / 18 / 55 / **374** | 20 | 55.28 | 12.2 + 42.74 (55.1 %) |
| **default** settle | 12.0 s | 16 / 17 / 17 / 23 | 0 | 62.24 | 0.54 + 2.76 (3.30 %) |
| **default** 8 s fine burst | 8.05 s | 16 / 17 / 67 / **287** | 15 | 54.16 | 14.5 + 21.96 (36.5 %) |
| DMABUF-off idle | 12.0 s | 16 / 17 / 17 / 18 | 0 | 62.16 | 0.61 + 2.23 (2.84 %) |
| DMABUF-off active | 27.69 s | 16 / 17 / 30 / **264** | 10 | 64.71 | 8.9 + 24.71 (33.8 %) |
| DMABUF-off settle | 12.0 s | 16 / 17 / 17 / 19 | 0 | 62.24 | 0.54 + 2.07 (2.61 %) |

IPC deltas (clean-GPU): idle — `get_terminal_cwd` 23, `get_file_mtime` 12
(115 + 60 = 175/min); the default and DMABUF-off runs agree. Active default —
`write_terminal` 836 (3 984/min at ~66 cps), `save_terminal_history` 15,
`get_terminal_cwd` 24, `get_file_mtime` 12; DMABUF-off active — `write_terminal`
836, `save_terminal_history` 14, cwd 53, mtime 27 (longer window). 8 s fine
burst default — cwd 15, mtime 9, write 8, save_history 8. These agree with the
`#47` numbers; see raw `summary.json` / `burst-fine.json`.

Reading:

- **Both environments render and behave comparably with a clean GPU.** Idle is
  62 fps, p95 17 ms, max ≤ 19 ms in both; the active burst shows the same shape
  (a handful of >33 ms frames and 2–4 hitches >100 ms), then returns to 62 fps.
- **Neither run meets the #48 engine-bound trigger's Tauri p95 > 33 ms
  condition** (default active p95 18 ms, fine-burst p95 17 ms; DMABUF-off p95
  17 ms). The old `p95 26 ms` 8 s burst number from the GPU-loaded run was
  confounded upward; the clean-GPU default fine-burst p95 is 17 ms (p99 67 ms,
  max 287 ms).
- The default active row's higher CPU (55 % vs 34 %) is not a like-for-like
  comparison: that window is 12.59 s (burst + ~836 typings) while the DMABUF-off
  active window is 27.69 s (same burst + typing stretched by the script's
  typing wait), and the burst lands at the start of each window; one run each.
  Do not rank the two envs from this table. The defensible statement is:
  **default env is not worse than DMABUF-off; both are ~62 fps idle and both
  show transient burst hitches.**
- The earlier `52-performance.md` / `48-tauri-inputs.md` figures taken with
  DMABUF-off during the GPU-loaded period remain useful as a worst-case/old
  data set but are **provisional per the README GPU note**; the clean-GPU
  default rows above should replace them in the synthesis.
- DMABUF-off fine-burst retry is **discarded**: the first attempt timed out in
  `writeTerminal` (left a rAF loop running), and the retry's `start_raf.js`
  stop-flag aliasing allowed the old loop to keep pushing, yielding `n=874` in
  8.02 s = 109 fps (> display rate) — a double-loop artefact, not data. The
  session `active` row above is the valid DMABUF-off burst evidence.

## What changed — focus/overlap vs VRAM

- **Focus/overlap is ruled out as the cause of the earlier zero-rAF runs.**
  In those runs (`shared-basic-b`, `env-default`) the desktop had already been
  cleared by electron-lab, the window was raised/activated, `document.hasFocus()`
  was true and it was topmost; rAF was still 0. The clean-GPU run used the
  identical launch script/config/window/focus procedure and got 62 fps.
- **The changed variable is the GPU state**: llama-server was unloaded between
  the two sets of runs (17.7 GiB VRAM held, 5.9 GiB free → no compute app,
  23.4 GiB free; README 22:28 note). The earlier runs also ran while the
  Electron spike was active at times, but the zero-rAF result persisted in
  clears-desktop runs after that lab stopped.
- **Conclusion:** the default-WebKitGTK zero-rAF/no-paint finding was an
  environment/GPU-contention confound, not a Tauri/WebKitGTK defect and not a
  #48 rendering discrepancy. The corresponding caveat in `52-performance.md`
  and `48-tauri-inputs.md` must be qualified: default env works with a clean
  GPU; DMABUF-off is no longer required for rendering and does not change the
  idle/frame-time conclusion materially. The one "concrete WebKitGTK
  discrepancy" (A) in `48-tauri-inputs.md` is withdrawn. The pre-existing
  workarounds (C) remain un-remeasured and uncounted.
- **Residual uncertainty:** we cannot prove the exact mechanism (VRAM pressure
  vs another GPU/session state reset when the server was stopped); the repeat
  is correlational but controlled on the documented variable. The DSH browser
  still uses the GPU at 20–37 % during the clean runs, so "free" means no
  llama-server and ~23.4 GiB free, not zero GPU use.

## Caveats

- One run per env/phase, timeboxed (~5 min of measurements); not medians.
- Different active-window lengths default vs DMABUF-off (see above); the
  fine-burst runs are the cleanest burst comparison, and the DMABUF-off one is
  invalid this round.
- The Electron lab held during these runs, but the DSH/Vivaldi browser and the
  shell were active on the same machine (GPU 20–37 % util).
- Launch path = harness (`scripts/launch_app.sh`, isolated XDG config,
  `WEBKIT_INSPECTOR_SERVER`), not the user's desktop entry; both now render.
- Clean-GPU runs were clean-quit; the only cleanup needed was one orphaned
  `WebKitWebProcess` (pid 380715) left for ~2 s after the app exited — killed
  by PID; no flexterm, generator shells or other WebKit processes remain.
