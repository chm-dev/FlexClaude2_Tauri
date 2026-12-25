# Clean-GPU Tauri memory check — the active WebKit PSS spike reproduces (task-13)

Status: 2026-12-25 22:58–23:02 (Europe/Warsaw). Existing Tauri release binary
`src-tauri/target/release/flexterm` (WebKitGTK 2.52.6), **default WebKit
environment** (no `WEBKIT_DISABLE_DMABUF_RENDERER` / `WEBKIT_DISABLE_COMPOSITING_MODE`
overrides), shared basic 4T+3E+1S and stressed 8T+3E+1S configs
(`experiments/electron-return/layouts/{basic,stressed}.config.json`), isolated
`XDG_CONFIG_HOME=/tmp/flexterm-tauri-clean/<layout>`, 2560x720 window,
`WEBKIT_INSPECTOR_SERVER=127.0.0.1:2999`, one rep per layout (n=1). No
Electron or other `flexterm` running before/after (verified `pgrep`); GPU free
(no llama-server). Raw data: `experiments/electron-return/logs/clean-gpu/tauri-mem-*`.

**Bottom line: yes, the earlier Tauri active PSS spike reproduces on a clean
GPU — and is larger.** Basic active PSS **1346.6 MB** (old 3-rep median
1303.7), stressed active **2393.8 MB** (old median 1705.2) with WebKitWebProcess
at **1859.4 MB** + UI `flexterm` at 481.1 MB. This is not a GPU-contention
artifact. Electron clean-GPU (n=1) is 644.6 / 597.8 MB → Tauri is 2.1× / 4.0×
the Electron PSS under the same 2,000,000-line-per-terminal burst.

## GPU state (raw: `logs/clean-gpu/gpu.txt`)

| when | used / free (MiB) | util |
|---|---|---|
| before basic | 656 / 23 487 | 26 % |
| after basic | 927 / 23 216 | 28 % |
| before stressed | 1 013 / 23 130 | 28 % |
| after stressed | 993 / 23 150 | 23 % |
| after both runs quit | ~0.66–0.99 GiB used, **23.1–23.5 GiB free**, no compute app | |

The earlier Tauri 3-rep memory runs (22:15–22:21) and the Electron cells ran
while llama-server held 17.7 GiB (5.9 GiB free). This repeat is clean-GPU and
uses the default renderer path; `48-tauri-clean-gpu.md` showed default env now
renders at 62 fps (the zero-rAF was contention).

## Method (same harness as #45)

`scripts/measure_mem.py` (PSS from `/proc/*/smaps_rollup`; RSS reported but not
additive; swap from VmSwap; CPU ticks from `/proc/<pid>/stat`), 30 s settle,
idle sample 5 s, active sample 10 s. Active: `yes flexterm-study-line | head
-n 2000000` (~40–42 MB/terminal) via `window.electronAPI.writeTerminal` to
terminals 2..N; terminal-1 receives real `xdotool` keystrokes (echo proof to
`/tmp/flexterm-tauri-clean/echo-<layout>.txt`). Window verified before
measuring: `Map State: IsViewable`, page `document.hasFocus()=true`,
`visibilityState="visible"`, `hidden=false`, inner 2560x720; mounts
`x:4,m:3,s:1,c:8` (basic) and `x:8,m:3,s:1,c:16` (stressed) — i.e. terminals,
Monaco, spreadsheet and xterm WebGL canvases present.

**Typed-echo status: `MISSING` on both layouts** — xdotool typing into the
focused Tauri window still does not land even with a clean GPU and
`hasFocus()=true`. The fallback (`tauri_echo.py`, an IPC `writeTerminal`
`printf` into terminal-1) succeeded (`INSPECTOR_ECHO_OK`). So, again, **Tauri
active = output-only**; Electron's clean-GPU cells had typing land. This is the
same asymmetry as the 3-rep medians and is the main like-for-like caveat.

## Results (n=1 per layout, clean GPU, default WebKit env)

| layout / state | n procs | **total PSS** | total RSS | swap | tree CPU | per-process PSS |
|---|---|---|---|---|---|---|
| basic idle | 7 | **462.1 MB** | 767.2 MB | 0 | 0.0 % | flexterm 105.0; WebKitWebProcess 321.6; Network 17.3; 4×bash 18.2 |
| basic active | 7 | **1346.6 MB** | 1651.8 MB | 0 | 163.2 % | flexterm 298.3; WebKitWebProcess 1012.8; Network 17.3; bash 18.2 |
| stressed idle | 11 | **503.6 MB** | 826.0 MB | 0 | 2.2 % | flexterm 106.2; WebKitWebProcess 344.2; Network 17.2; 8×bash 36.0 |
| stressed active | 11 | **2393.8 MB** | 2720.8 MB | 0 | 228.1 % | flexterm 481.1; WebKitWebProcess 1859.4; Network 17.2; bash 36.0 |

Compare with the committed Tauri 3-rep medians (GPU-loaded, DMABUF-off):

| layout / state | 3-rep median PSS | clean-GPU n=1 PSS | change |
|---|---|---|---|
| basic idle | 415.8 MB | 462.1 MB | +11 % |
| basic active | 1303.7 MB | 1346.6 MB | +3 % |
| stressed idle | 442.1 MB | 503.6 MB | +14 % |
| stressed active | 1705.2 MB | 2393.8 MB | **+40 %** |

Reading: the **active WebKit PSS spike reproduces** (WebKitWebProcess alone is
1.0–1.9 GB after the flood) and is *larger* on a clean GPU; the 3-rep median
understated rather than overstated it. Idle PSS is also ~11–14 % higher than
the earlier medians — this run uses the default WebKit env (the medians used
`WEBKIT_DISABLE_DMABUF_RENDERER=1`) and a clean GPU, n=1; the direction is
consistent on both layouts but not decomposed. The earlier PSS medians remain
valid for the loaded-GPU/DMABUF-off conditions; this n=1 is the clean-GPU
comparison. Post-settle recovery was not measured; Tauri's WebKit process had
retained high memory after its earlier 200k bursts, and the 10 s active sample
is the end of the window, not a peak (the fine-burst peak in the old RSS data
was a bit higher still).

## Clean-GPU head-to-head (n=1 each; Electron from `48-electron-clean-gpu.md`)

| layout / state | Electron PSS | Tauri PSS | Tauri/Electron | Electron lower by |
|---|---|---|---|---|
| basic idle | 438.3 MB | 462.1 MB | 1.05× | 23.8 MB (5.2 %) |
| basic active | 644.6 MB | 1346.6 MB | 2.09× | 702.0 MB (52.1 %) |
| stressed idle | 466.0 MB | 503.6 MB | 1.08× | 37.6 MB (7.5 %) |
| stressed active | 597.8 MB | 2393.8 MB | 4.00× | 1796.0 MB (75.0 %) |

So on a clean GPU the memory picture is: **Electron slightly lower at idle
(5–8 %, 24–38 MB) and much lower under the flood (52–75 %).** The README
"Electron is a real advantage" condition (stressed total PSS ≥25 % **and**
≥150 MiB lower) is numerically met for the active stressed state (75 %,
1796 MiB) — and was already met in the 3-rep medians (63.5 %, 1084 MiB) — but
is **not** met at idle (7.5 %, 37.6 MiB). Remember the README rule: **memory
is only a tie-breaker, never a sole trigger**. And the active state is an
extreme 2,000,000-line-per-terminal flood; the Tauri active cell is
output-only (typing failed) while Electron's typed; the sample is taken at the
10 s window end with no post-settle measurement. Those caveats and the n=1 /
3-rep mismatch mean the active spike is evidence of a real Tauri behaviour
under this workload, not a general "Tauri uses 4× the RAM" claim.

## What this means for #45

- The earlier Electron-side "not painting" caveat is withdrawn (clean GPU,
  Electron 144 fps); the Electron PSS medians stand within 2–4 % at n=1.
- The Tauri active spike is **not** a GPU-contention artifact: it reproduces
  (and grows) on a clean GPU with the default WebKit env.
- Typing parity under the active workload remains uneven: Electron lands
  xdotool typing, Tauri does not (both clean and loaded GPU) — Tauri active is
  output-only. This does not change the PSS direction.
- The whole memory comparison remains a tie-breaker; no memory threshold
  alone changes the #44 decision.

## Evidence

- `experiments/electron-return/logs/clean-gpu/tauri-mem-{basic,stressed}.jsonl`
  (per-process PSS/RSS/CPU), `tauri-mem-*-stdout.log`, `tauri-mem-*-stderr.log`
  (Tauri app log), `tauri-mem-*.log` (mounted/focus/echo), `tauri-mem-*-workload.json`
- `logs/clean-gpu/run_tauri_clean_mem.sh`, `gpu.txt`
- Electron clean-GPU comparison: `logs/clean-gpu/mem-clean-{basic,stressed}.jsonl`,
  `docs/research/electron-return/48-electron-clean-gpu.md`
- Tauri clean-GPU rendering/focus: `48-tauri-clean-gpu.md`,
  `experiments/tauri-profile/logs/clean-gpu/**`
