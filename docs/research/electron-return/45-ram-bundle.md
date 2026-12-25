# #45 — RAM and bundle size: Tauri release vs Electron spike

Research date: 2026-12-25. Electron 45.8.2 (Chromium 156.0.8078.159,
Node 24.24.0, V8 15.6.75.113) unpackaged spike with the CURRENT frontend
(production Vite build, no source changes) vs the existing Tauri release
binary (`src-tauri/target/release/flexterm`, built 2026-12-25 14:50, WebKitGTK
2.52.6). Same machine/session: Mint 27 Cinnamon, X11, 2560x1440, NVIDIA, 12
cores, 31 GiB RAM. Same shared layouts, window 2560x720, isolated configs;
one app at a time. WebGL: both on (xterm WebGL addon; Electron `ANGLE (NVIDIA
GeForce RTX 3090, OpenGL 4.5.0)`).

## Method

- **Layouts** (`experiments/electron-return/layouts/{basic,stressed}.config.json`,
  used verbatim by both engines): basic = 4 terminals + 3 file-backed Monaco
  editors + 1 spreadsheet + status bar (all panes mounted); stressed = 8
  terminals + 3 editors + 1 spreadsheet. Same files, same fixtures.
- **Per cell**: launch isolated → wait until all panes mounted (4/8 xterms,
  3 Monaco, 1 sheet) → **30 s settle** → idle sample → active sample (10 s
  window) → screenshot → clean quit. 3 reps per engine/layout; medians below.
- **Sampling**: `scripts/measure_mem.py` walks the app's process tree and reads
  `/proc/<pid>/smaps_rollup` (**PSS**, additive across shared pages; the
  primary number), `/proc/<pid>/status` VmSwap, `/proc/<pid>/stat` CPU ticks
  (tree CPU % over the window). RSS is the sum of `/proc/<pid>/status`
  VmRSS/`ps` RSS and **is not additive** (shared libraries/memory counted per
  process); cross-checked with the user's `utils/sum_proc_tree_mem.sh`.
- **Active workload**: `yes flexterm-study-line | head -n 2000000` via the
  app's own `writeTerminal` to terminals 2..N — **≈40–42 MB per terminal**
  (2,000,000 × 20 B, 21 B with PTY CRLF; the script's old "~4.6 MB" comment
  was for the 200,000-line form) — plus real `xdotool` keystrokes into
  terminal-1 writing `/tmp/flexterm-electron-spike/echo-<layout>-<rep>.txt`
  (proof: `logs/mem-*-typed-echo.txt`).
  - **Caveat 1 (typing):** typing landed on **all** Electron cells; on Tauri it
    landed in only 1 of 6 (stressed rep2) — the rest have
    `echo-file: MISSING`. The Tauri active cells are therefore **output-only**
    (terminal-1 does not receive the burst either, so it stayed idle there),
    Electron's output+typing. Typing is a small part of the burst but this is
    not a perfect like-for-like active workload.
  - **Caveat 2 (burst size vs #48):** the #48 frame runs and the Tauri
    profiler's earlier profile used `head -n 200000` (~4.6 MB/terminal) and an
    8 s window. These #45 active cells use 2,000,000 lines so output spans
    the whole 10 s window. Absolute active numbers are not comparable to the
    200,000-line numbers in 48-tauri-inputs.md / 52-performance.md.
  - **Caveat 3 (rendering):** Electron's rAF collapsed to ~1 Hz on both shared
    layouts in every cell (default 1T+1E was 60 fps); Tauri ran at 60–62 fps
    with `WEBKIT_DISABLE_DMABUF_RENDERER=1`. The lower Electron active CPU/
    renderer memory may partly be *because* it was not painting at 60 fps.
    The **idle** comparison has no such output/paint difference.
  - **Caveat 4 (Tauri env):** Tauri was run with `WEBKIT_DISABLE_DMABUF_RENDERER=1`
    (lead decision): the shipped default env produced **zero** rAF callbacks /
    unpainted terminals on this machine (see 48-tauri-inputs.md). This is the
    "Tauri that actually paints" comparison; default-env memory is not
    comparable (no paint) and was not measured.
- **Active sample timing**: memory is captured at the end of the 10 s window,
  not a true peak; Tauri's WebKit RSS stayed high after its bursts (per the
  profiler's 200 k runs), post-settle recovery was not measured here.

## Memory results (medians of 3 reps)

| engine | layout | state | n procs | **total PSS** | total RSS | swap | tree CPU |
|---|---|---|---|---|---|---|---|
| Electron | basic | idle | 12 | **446.0 MB** | 906.9 MB | 0 | 1.4 % |
| Electron | basic | active | 12 | **661.7 MB** | 1126.1 MB | 0 | 50.5 % of 1 core |
| Electron | stressed | idle | 16 | **475.2 MB** | 957.5 MB | 0 | 1.2 % |
| Electron | stressed | active | 16 | **621.6 MB** | 1108.6 MB | 0 | 111.4 % (sum) |
| Tauri | basic | idle | 7 | **415.8 MB** | 698.4 MB | 0 | 0.6 % |
| Tauri | basic | active | 7 | **1303.7 MB** | 1587.0 MB | 0 | 167.7 % (sum) |
| Tauri | stressed | idle | 11 | **442.1 MB** | 741.4 MB | 0 | 0.6 % |
| Tauri | stressed | active | 11 | **1705.2 MB** | 2004.7 MB | 0 | 163.3 % (sum) |

Per-process PSS (median; full per-process lists in the JSONL files):

| | Electron basic idle | Electron stressed idle | Tauri basic idle | Tauri stressed idle |
|---|---|---|---|---|
| main/UI | 77.3 MB (`electron` main) | 78.3 MB | 82.6 MB (`flexterm`) | 82.8 MB |
| renderer / WebKitWebProcess | 128.0 MB (renderer) | 133.4 MB | 297.6 MB | 306.1 MB |
| GPU process | 152.9 MB | 158.4 MB | — (no GPU process) | — |
| utility | 27.2 MB | 26.9 MB | — | — |
| WebKitNetworkProcess | — | — | 17.3 MB | 17.3 MB |
| zygote/broker | 11.1 + 14.8 MB | 11.2 + 14.9 MB | — | — |
| PTY shells (4 / 8) | 4.6 MB each | 4.5 MB each | 4.6 MB each | 4.5 MB each |

Active breakdown (PSS): Electron renderer rises to 341.2 MB (basic) /
278.1 MB (stressed); Tauri WebKitWebProcess to 954.6 / 1145.0 MB and `flexterm`
UI to 313.6 / 506.9 MB. Electron main stays ~80 MB; GPU process stays ~153 MB.

## Against the pre-registered thresholds

- **Electron "real advantage"** requires stressed-layout total PSS ≥25% and
  ≥150 MiB *lower*.
  - Stressed **idle**: Electron 475.2 vs Tauri 442.1 MB → Electron is **+33.1
    MB (+7.5%) higher**. No advantage.
  - Stressed **active**: Electron 621.6 vs Tauri 1705.2 MB → **−1083.6 MB
    (−63.5%) lower**. This meets the numerical condition, but it is the
    caveated active state (Tauri output-only, WebKit retaining ~1.1 GB under
    the 40 MB/terminal flood, Electron not painting at 60 fps). Tauri's
    active memory is a real behavior under this flood, not an artifact, but
    the comparison is not a clean same-rendering one. **Reported, not treated
    as an unambiguous advantage.**
- **Material Electron downside** (PSS ≥1.5× Tauri and ≥250 MiB higher):
  idle ratio 1.07× (+33 MB) → **not met**. (RSS idle is 1.29–1.30× and +209
  to +216 MB, still not 1.5×.)
- Therefore **memory is at most a tie-breaker** under README.md (it is
  explicitly never a sole trigger): slightly worse idle PSS, much lower
  active PSS under an extreme flood, with rendering/typing caveats. No
  memory trigger fires.

## Cross-check: Tauri profiler RSS (200,000-line burst, DMABUF off)

tauri-profiler's independent RSS (not PSS) medians: basic idle ≈728 MB,
active ≈1032 MB; stressed idle ≈766 MB, active ≈1265 MB, 8 s peak ≈1359 MB.
My Tauri runs (2M-line burst): RSS basic idle 698.4 active 1587.0; stressed
idle 741.4 active 2004.7. Idle agrees within ~4%; the active gap is the
longer burst (2,000,000 vs 200,000 lines/terminal) and its larger retained
buffers — so do not mix the two active figures. RSS is not additive; PSS above
is the primary number.

## Bundle / installed footprint

| artifact | Tauri | Electron (spike; **no installer built**) |
|---|---|---|
| installer/AppImage | **91.66 MiB** AppImage (`FlexTerm_1.0.0_amd64.AppImage`, 96,102,904 B); `.deb` **9.42 MiB** (9,881,026 B) | not built (scope: unpackaged only). Downloaded Electron runtime zip `electron-v45.8.2-linux-x64.zip` = **118.5 MiB** (124,257,934 B), runtime only |
| uncompressed installed files | `.deb` payload **24.32 MiB** (+ host WebKitGTK/GTK); AppImage AppDir **292 MiB** (bundles WebKitGTK/GTK) | unpackaged app dir **291 MiB** (Electron dist **275 MiB** + deps) + frontend build **18 MiB** = **~309 MiB** (bundles Chromium/Node) |
| what is not bundled | `.deb`: WebKitGTK, GTK, appindicator etc. from the host; AppImage bundles its own WebKitGTK/GTK | Chromium, Node, ANGLE/SwiftShader are always in the Electron distribution |

Reading against the README bundle/install threshold ("AppImage/installer ≥2×
Tauri AppImage (~92 MiB → ≥~183 MiB) or installed footprint ≥2× Tauri"):

- **AppImage/installer**: an Electron build would be ≥ ~118.5 MiB compressed
  runtime + app (estimate ~125–140 MiB; **not measured** — no installer may
  be built under the approved scope). That is ~+36–53% over Tauri's 91.66 MiB
  AppImage — above the "neutral (≤+25%)" band, **below the 2× material
  threshold** as far as can be estimated. Treat the exact figure as unknown.
- **Installed footprint** depends on the Tauri format: vs Tauri **`.deb`
  payload 24.32 MiB**, Electron's ~309 MiB is **~12.7× / +285 MiB → exceeds
  2×**. vs Tauri **AppImage AppDir 292 MiB**, Electron's ~309 MiB is **+5.8%
  → neutral**. Both readings are true; the `.deb` is the main Linux install
  path for most users, so bundling is a real downside on that path.
- The Electron app itself (current frontend) is the same 18 MiB build on both
  engines; the delta is the runtime (Chromium/Node vs the system WebKitGTK).

## Bottom line

Tauri idle memory is lower by ~30–33 MB PSS (~7%) on both layouts, and Tauri
RSS is lower by ~200 MB. Under the 2,000,000-line-per-terminal flood Tauri's
WebKit process balloons (~1.1 GB PSS) while Electron stays ~0.6 GB, but that
active comparison is caveated (Tauri output-only/typing failed; Electron
rAF ~1 Hz; sample at 10 s end, post-settle unknown). Bundle/install is neutral
on the AppImage basis and ~12× on the .deb basis; an Electron installer was
not built. Per README, memory is a tie-breaker only and no memory threshold
changes the choice.

## Evidence files

- Electron cells: `experiments/electron-return/logs/mem-{basic,stressed}-{1,2,3}.jsonl`,
  `mem-*-stdout.log` (structured log incl. 8T spawn/exit), `mem-*-sumtree-idle.txt`
  (user script), `mem-*-webgl.json`, `mem-*-typed-echo.txt`, screenshots
  `shots/electron-{basic,stressed}-*-{mounted,active}.png`
- Tauri cells: `logs/tauri-mem-{basic,stressed}-{1,2,3}.jsonl`,
  `tauri-mem-*-stdout.log` / `-stderr.log` (Tauri app log), `-sumtree-idle.txt`,
  `-typed-echo.txt` (MISSING except stressed rep2), `-mounted.txt`
- Scripts: `scripts/run_cell.sh`, `run_tauri_cell.sh`, `measure_mem.py`,
  `active_workload.mjs`, `tauri_workload.py`, `summarize_mem.py`
- Tauri profiler cross-check: `experiments/tauri-profile/logs/shared-*/run1/cpu-*.json`
  (RSS) and `docs/research/electron-return/52-performance.md`


## Clean-GPU correction (2026-12-25, task-11 — supersedes the rAF/paint caveats above)

The earlier live measurements ran while llama-server held 17.7 GiB of the GPU
(5.9 GiB free). On a free GPU (~23.4 GiB free, no compute app) Electron's rAF
no longer collapses: 1T+1E, basic 4T+3E+1S and stressed 8T+3E+1S run at
**~144 fps (p95 7 ms)** idle and 139/131 fps during the 200k-line active burst
(display runs at 144 Hz). **Caveat 3 above — "Electron's lower active CPU/
memory may partly be because it was not painting at 60 fps" — is withdrawn**:
the app paints at display refresh; the ~1 Hz result was a GPU-contention
confound (see `48-electron-clean-gpu.md`).

A clean-GPU n=1 memory rerun (20 s settle, same 2M-line active burst, typing
landed) gives PSS: basic idle 438.3 MB / active 644.6 MB; stressed idle
466.0 MB / active 597.8 MB — **within ~2–4% of the 3-rep medians above**, so
the PSS medians stand. CPU is higher now that it paints: idle 4.2–4.4 % (was
1.2–1.4 %) and active 74.6 % / 138.5 % (was 50.5 % / 111.4 %) of one core.
The Tauri side of the same clean-GPU check is `45-tauri-clean-gpu.md`: with a
clean GPU and the default WebKit env, n=1, the **active WebKit PSS spike
reproduces and is larger** (basic active 1346.6 MB, stressed active 2393.8 MB;
WebKitWebProcess 1859.4 MB + UI 481.1 MB on stressed), so it is not a
GPU-contention artifact; idle PSS was 462.1 / 503.6 MB (11–14% above these
medians, default env vs DMABUF-off). The Tauri 3-rep medians above were taken
under GPU load with DMABUF-off and rendered at ~62 fps. Memory remains a
tie-breaker only; no threshold changes.
