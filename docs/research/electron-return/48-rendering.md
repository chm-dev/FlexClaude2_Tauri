# #48 — Rendering discrepancies and sluggishness: clean-GPU synthesis and verdict

Synthesis for #48 (task-5, tauri-profiler, DeepSeek; 2026-12-25 22:53). Inputs:
`48-tauri-clean-gpu.md`, `48-electron-clean-gpu.md`, `48-tauri-inputs.md`
(+ its clean-GPU correction), `48-electron-inputs.md` (+ correction),
`52-performance.md` (+ clean-GPU correction), `47-ipc.md`, `45-ram-bundle.md`,
the pre-registered thresholds in `README.md`. Evidence only — no app launches
or code changes in this synthesis. **Verdict against the #48 triggers is at the
bottom.**

## Bottom line

1. **The earlier dramatic rendering results are withdrawn confounds.** The
   Tauri default-WebKitGTK **zero-rAF/no-paint** and the Electron multi-WebGL
   **~1 Hz rAF collapse** both occurred while the local llama-server held
   17.7 GiB of VRAM (5.9 GiB free). On a clean GPU the same builds, layouts,
   launch paths and focus state **render normally**: Tauri default env
   **61.98 fps** idle (basic) / **62.24 fps** (stressed idle), p95 **17 ms**;
   Electron **144 fps** idle (p95 **7 ms**), **139 fps** basic active,
   **131 fps** stressed active (p95 **7 ms**). Neither is a Chromium/WebKitGTK
   property, an Electron downside, or a Tauri defect. See "Withdrawn evidence".
2. **The user's "sluggish with more components" is not reproduced in the
   clean-GPU harness** on the shared layouts with the shared workload: stressed
   8T+3E+1S idle is 62 fps (p95 17 ms) and the 4.6 MB/terminal burst only
   produces brief hitches (active p95 18 ms, fine-burst p95 17 ms; the frame
   max is 287–374 ms on a few frames). That is a *measured absence of a
   reproducible slowdown*, not proof the user's symptom is imaginary — see
   "What remains to verify".
3. **The pre-registered engine-bound trigger does NOT fire.** Its first
   condition is Tauri release stressed-layout p95 > 33 ms; Tauri measures
   **17–18 ms**. Electron's ≤ 20 ms condition *is* met (7 ms), but the trigger
   is conjunctive. The engine/compositor ≥ 50 % condition is **not
   established** (clean-GPU Tauri tree CPU: WebProcess 21.96 % vs UI process
   14.49 % of one core during the fine burst → the UI process, which hosts the
   WebKitGTK compositor plus the Rust PTY/IPC, is only ~40 % of the tree; the
   web-content process is ~60 %). Cheap-fix recovery is not meaningful with a
   *negative* gap; no cheap Tauri fix with a large measured gain remains.
4. **The correctness trigger does NOT fire.** The old Tauri §A "discrepancy" is
   withdrawn; the clean-GPU runs found **no new concrete, user-visible,
   reproducible WebKitGTK discrepancy**; the pre-existing workarounds were not
   re-measured under both engines. **Count of concrete qualifying discrepancies
   = 0** (threshold needs ≥ 3). Nothing is counted in either "Chromium differs"
   or "Chromium is correct".
5. **#48 therefore provides no materiality trigger for an Electron return.**
   Performance/rendering is not a migration driver under the pre-registered
   rule. Electron's higher refresh/fps (144 Hz panel vs Tauri's ~62 Hz rAF) is
   recorded as an **observation**, not a hidden extra goalpost.

## Withdrawn evidence (do not use)

| earlier observation | status | why |
|---|---|---|
| Tauri default WebKitGTK: zero rAF, no terminal/Monaco paint | **withdrawn** — GPU-contention confound | same binary/layout/launch/focus with free GPU: 61.98 fps basic, 62.24 fps stressed idle, full paint, WebGL on. `48-tauri-clean-gpu.md`, `experiments/tauri-profile/logs/clean-gpu/` |
| Electron shared layouts: rAF ~1 Hz (p50/p95 1000 ms), A/B "remove xterm canvases restores 60 fps" | **withdrawn** — GPU-contention confound | free GPU: 144 fps idle / 139 basic active / 131 stressed active, p95 7 ms; A/B probes not needed/reproduced. `48-electron-clean-gpu.md`, `experiments/electron-return/logs/clean-gpu/` |
| GPU-loaded performance numbers in 52-performance.md / 48-tauri-inputs.md / 45-ram-bundle.md | **confounded/provisional** | README 22:28 GPU-contention note; clean-GPU replacements where measured. Memory medians changed ≤ ~4 % (Electron clean n=1 PSS 438.3/644.6 basic, 466.0/597.8 stressed vs contended 446.0/661.7, 475.2/621.6); memory is #45's, not part of this verdict. |
| Tauri "DMABUF-off is required for rendering" | **withdrawn** | default env renders with a clean GPU; DMABUF-off check was idle 62.2 fps / p95 17 ms (no material difference). |
| "Electron active CPU/memory low because it was not painting" | **withdrawn** | it paints at display refresh on a clean GPU; clean-GPU n=1 Electron tree CPU is higher (basic active 74.6 % vs 50.5 %; idle 4.2–4.4 % vs 1.4 %). Memory within ~4 %. |

The only documented variable that changed between the contended and clean sets
is the GPU load (llama-server unloaded; ~5.9 → ~23.4 GiB free). Focus,
visibility, window mapping/topmost, component set, WebGL renderer and app
version were verified identical in both sets. The exact mechanism (VRAM
pressure vs another GPU/session state reset) is not proven; the repeat is
controlled on the documented variable but correlational. The DSH/Vivaldi
browser still uses the GPU (20–54 % util) in the clean runs, so "free" means
no llama-server / ~23.4 GiB free, not zero GPU use.

## Clean-GPU frame-time comparison (primary evidence)

Both engines: release/production builds (Tauri release binary built 14:50 from
current source; Electron 45.8.2, Chromium 156.0.8078.159, unpackaged spike with
a production Vite build of the **current** frontend, no source changes), same
shared layout files, 2560×720 window, focus/visibility verified before each
sample (`hasFocus=true`, `visibilityState=visible`, `hidden=false`,
`Map State: IsViewable`, active window = the app, topmost). Frame interval =
in-page/CDP `requestAnimationFrame` deltas. Tauri = **default** WebKitGTK env
(no `WEBKIT_*` overrides). One run per layout/env; sample windows differ (Tauri
12 s, Electron 6 s idle / 8 s active; Tauri also has a 4 s basic sample and an
8 s fine burst) — p95 is compared like-for-like, not the window length.

| engine / layout / state | frames / span | p50 | p95 | p99 | max | >33 ms | ~fps | CPU (tree % of 1 core) |
|---|---|---|---|---|---|---|---|---|
| **Tauri** basic 4T+3E+1S idle | 248 / 4.0 s | 16 | **17** | 17 | 17 | 0 | **61.98** | not sampled for the 4 s basic sample |
| **Tauri** stressed 8T+3E+1S idle | 747 / 12.0 s | 16 | **17** | 17 | 17 | 0 | **62.24** | UI 0.54 + Web 2.15 = **2.69 %** |
| **Tauri** stressed active (shared burst + typing) | 696 / 12.59 s | 16 | **18** | 55 | 374 | 20 | 55.28 | UI 12.2 + Web 42.74 (+bash 0.15) = **55.1 %** |
| **Tauri** stressed 8 s fine burst (0.25 s sampling) | 436 / 8.05 s | 16 | **17** | 67 | 287 | 15 | 54.16 | UI 14.49 + Web 21.96 = **36.45 %** |
| **Tauri** stressed settle | 747 / 12.0 s | 16 | 17 | 17 | 23 | 0 | 62.24 | UI 0.54 + Web 2.76 = 3.30 % |
| **Electron** default 1T+1E idle | 865 / 6 s | 6.9 | **7.0** | 7.1 | 7.1 | 0 | **144** | — |
| **Electron** basic 4T+3E+1S idle | 865 / 6 s | 6.9 | **7.0** | 7.1 | 7.1 | 0 | **144** | — |
| **Electron** basic active (200k burst ×3) | 1113 / 8 s | 6.9 | **7.0** | 7.1 | 62.5 | 0 | **139** | — |
| **Electron** stressed 8T+3E+1S idle | 865 / 6 s | 6.9 | **7.0** | 7.1 | 7.1 | 0 | **144** | — |
| **Electron** stressed active (200k burst ×7) | 1051 / 8 s | 6.9 | **7.0** | 20.9 | 111.2 | 0 | **131** | — |

Tauri clean-GPU, DMABUF-off comparison (not required; same session): idle
62.16 fps (p95 17), active (27.69 s window — the script's typing wait, not
comparable in length) 64.71 fps p95 17 / p99 30 / max 264, settle 62.24 fps,
CPU active UI 8.9 + Web 24.71 = 33.8 %. Not ranked against default.

Observations, stated as observations:

- Tauri's rAF is **~62 Hz** (16.16 ms mean) while Electron follows the **144 Hz
  panel** (`xrandr`: DP-0 2560×1440 144.00*) at ~6.9 ms; this is a WebKitGTK
  display-link/compositor-rate difference in this harness (whether it is a cap
  or a vsync path was not investigated). Tauri's p95 17 ms is **smooth 60 fps**,
  not jank; both are far under the 33 ms threshold (60 Hz ≈ 16.7 ms, 30 Hz ≈
  33 ms per README).
- Electron's active samples: basic max 62.5 ms, stressed max 111.2 ms (p99
  20.9 ms); Tauri's burst max is higher (287–374 ms) with p95 17–18 ms and
  15–20 frames > 33 ms per run. Neither is a sustained slowdown; the Tauri
  burst has a few longer hitches. No claim of "Electron is smoother in every
  window" is made from single 8 s samples.
- The user's symptom is **not reproduced** here (8 terminals + 3 editors +
  spreadsheet, 4.6 MB/terminal burst, p95 17–18 ms, 62 fps idle). The earlier
  GPU-loaded sessions did show collapses (Tauri 0 fps; Electron 1 Hz) — that
  is consistent with GPU contention being a real user-visible failure mode when
  a local LLM is running, and is the leading thing to verify in the user's
  normal session.
- Active CPU/window lengths differ between engines (Electron 200k ×3/×7 in an
  8 s window; Tauri 200k ×8 + typing over 12.6 s active / 8 s fine burst), and
  Tauri's UI-process share includes the Rust PTY/base64/IPC; **do not rank
  active CPU across engines** from these numbers.

## Pre-registered trigger judgement

### Engine-bound trigger (performance)

Requires **all** of: (a) stressed layout Tauri release p95 > **33 ms**;
(b) current-frontend Electron on the target version ≤ **20 ms**;
(c) engine/compositor ≥ **50 %** of the Tauri main-thread profile;
(d) cheap Tauri frontend fixes recover < **33 %** of the gap.

| condition | measured clean-GPU | met? |
|---|---|---|
| (a) Tauri p95 > 33 ms | stressed idle 17 ms, active 18 ms, fine burst 17 ms (basic 17 ms) | **NO** — fails by ~2× |
| (b) Electron ≤ 20 ms | p95 7.0 ms idle/active; stressed p99 20.9 ms, max 111 ms | yes |
| (c) engine/compositor ≥ 50 % of Tauri profile | process-level: UI process (WebKitGTK compositor + GTK + Rust PTY/IPC) 14.49 % vs WebProcess (JS/React/xterm/Monaco + WebKit layout/paint) 21.96 % → UI ≈ 40 %, web-content ≈ 60 %; compositor alone < 40 %; JS-vs-paint split not measured | **NOT established / failed** |
| (d) cheap fixes recover < 33 % of gap | gap is negative (Tauri already below Electron's 33 ms bar and well under; Tauri p95 17–18 vs Electron 7). No cheap Tauri fix with a large measured gain exists: all six `OPTIMIZATIONS.md` candidates except Windows-only #6 are already fixed; the one "cheap fix" from #52 (DMA-BUF workaround) is withdrawn as a confound. | not meaningful; no cheap fix found |

**Verdict: the engine-bound trigger does NOT fire** — condition (a) fails and
(c) is not established. Electron's higher refresh is an observation, not a
redefinition of the 33 ms threshold. The failure is large (17–18 ms vs 33 ms),
not marginal, and consistent across idle/active/fine-burst and across the
DMABUF-off check.

**Frontend-bound clause (as a cross-check, not a trigger):** README says a
frontend-bound verdict applies if ≥60 % of cost is JS/React/layout/xterm/Monaco
or cheap fixes recover ≥50 %. Process-level, the web-content process is ~60 %
(21.96/36.45) and the UI process ~40 %, so the cost does not sit majority in
WebKitGTK's compositor; but a JS-vs-paint split inside the WebProcess was
**not** obtained (ScriptProfiler was too intrusive and timed out during the
GPU-loaded runs; not repeated clean), and no cheap fix recovers ≥50 %. So the
frontend-bound label is **not formally established** either; the defensible
statement is: **no hard engine wall was found, and the engine-bound trigger
needed to justify migration does not fire.**

### Rendering-correctness trigger

Requires ≥ **3** reproducible current-frontend WebKitGTK discrepancies with
user-visible impact, no cheap workaround, fixed under Chromium on the target
version.

| candidate | status | count? |
|---|---|---|
| Old Tauri §A: default DMA-BUF zero-rAF / no paint | **withdrawn** (GPU-contention confound; clean GPU renders at ~62 fps, full paint) | no |
| Old Electron ~1 Hz rAF collapse | **withdrawn** (same confound; clean GPU 131–144 fps) | no |
| Clean-GPU Tauri runs (basic/stressed, default env) | no rendering fault observed: page snapshots show terminal text, 3 Monaco editors with code, spreadsheet grid, status bar (`experiments/tauri-profile/logs/clean-gpu/default-basic-page.png`, `.../logs/clean-gpu/stressed-default/shot-*.png`); full paint, WebGL on | no |
| Electron clean run | CDP screenshots show the current UI normally (terminal text, Monaco colouring, status bar, spreadsheet); no discrepancy identified by the Electron side; no side-by-side discrepancy found in this synthesis | no |
| Pre-existing workarounds (§C): `zoomHotkeysEnabled`/`browserAcceleratorKeys`, `data-tauri-drag-region` fallback, WebView2 `clipboard.readText` (Windows), native number spinners #35, Wayland #28 | **not re-measured** under both engines here; still uncounted — would need a fresh reproduction + Chromium comparison | no |
| X11 `import` cannot capture the WebKitGTK GL surface; inspector stalls across hide/show; unload-time `save_layout` fetch error | tooling/debug artefacts, not user-visible rendering discrepancies | no |
| 144 Hz vs ~62 Hz rAF rate | a refresh-rate observation, not a rendering correctness defect (and p95 is smooth at 60 fps) | no |

**Verdict: count of concrete qualifying discrepancies = 0** (needs ≥3).
Nothing is classified "Chromium differs"; nothing is certified "Chromium
correct". The correctness trigger does **NOT fire**. This is a thin catalogue,
not because WebKitGTK was proven defect-free, but because the one concrete
finding was a GPU confound and the pre-existing workarounds were not
re-tested; that is stated plainly rather than padded.

## WebGL matrix (both release builds)

| build | xterm renderer | evidence |
|---|---|---|
| **Tauri release (shipped)** | **WebGL addon always on** — `ENABLE_WEBGL = !import.meta.env.DEV \|\| window.__FLEXTERM_WEBGL__ === true` (`TerminalComponent.jsx:199-200`); no env to disable it in release | live clean-GPU: 4/4 (basic) and 8/8 (stressed) terminals have a `.xterm-screen` canvas with a live `webgl2` context (`logs/clean-gpu/stressed-default/app-state.json`, `default-basic-raf.log`). WebGL 2.0; WebKit's generic `WEBGL_debug_renderer_info` says "Apple Inc. / Apple GPU" (NVIDIA RTX 3090 per the box). |
| Tauri dev | **DOM renderer by default**; `--webgl` / `FLEXTERM_WEBGL=1` opt-in via the `window.__FLEXTERM_WEBGL__` init script (`lib.rs:299-313, 433-436`) | from code; dev-mode was **not** what was measured |
| **Electron production build (spike)** | **WebGL on** — `ENABLE_WEBGL = !import.meta.env.DEV`; `__FLEXTERM_WEBGL__` is Tauri-only/undefined | live: 8 basic / 16 stressed xterm canvases; `.xterm-rows` absent; ANGLE renderer "ANGLE (NVIDIA Corporation, NVIDIA GeForce RTX 3090/PCIe/SSE2, OpenGL 4.5.0)" (`mem-*-webgl.json`, `clean-gpu.log`). |
| release WebGL off (either engine) | **not measured** — would need a rebuild of each | — |

So **both release builds run WebGL**; the issue's "dev opt-in only on Tauri" is
stale — the dev opt-in is the *override*, not the shipped state. No release
WebGL-on-vs-off performance comparison exists; none was needed for the
verdict because the engine-bound trigger fails on the p95 condition alone.

## Attribution (clean-GPU Tauri profile)

- Stressed 8T+3E+1S, default env, 8 s fine burst (4.6 MB/terminal): tree CPU
  36.45 % of one core = **UI process 14.49 % + WebKitWebProcess 21.96 %**
  (no network/GPU process cost; a 0.11 % shell). The **WebProcess is the larger
  half (~60 %)**, the UI process ~40 %. The WebProcess hosts JS/React/xterm/
  Monaco and WebKit's layout/style/paint; the UI process hosts WebKitGTK's
  compositor/GTK and the Rust PTY reader/coalescer/base64/IPC. **JS vs
  layout/paint inside the WebProcess is not measured** (ScriptProfiler attempt
  failed under load; not repeated). What this does show: the engine/compositor
  is **not** a ≥50 % majority; if anything the web-content side carries more.
- Idle: 2.69 % of one core (UI 0.54 + Web 2.15) for 8T+3E+1S; basic idle frame
  rate 61.98 fps. IPC polling is <1 % of that (47-ipc.md: 171–180 req/min,
  0.28/0.72 ms per call).
- All six `OPTIMIZATIONS.md` candidates except Windows-only #6 remain fixed in
  current code (52-performance.md re-check); no remaining cheap frontend fix
  with a large measured gain (the only cheap-fix item with a categorical gain,
  the DMA-BUF workaround, is withdrawn). Burst hitches are xterm/WebGL parse +
  paint + a few long frames; no React/flexlayout/Monaco hot spot was
  identifiable at idle, and no full component-level breakdown was obtained.
- Clean-GPU Tauri memory: a clean-GPU Tauri memory spot-check is running
  separately under #45 / task-13 (electron-lab; output `45-tauri-clean-gpu.md`,
  in progress); it is #45 evidence, not part of this verdict.

## What remains to verify (and what would change this verdict)

1. **User's normal session and workload** — the harness used a scripted shared
   layout + 4.6 MB/terminal burst; the user's real layout/editor files/
   spreadsheet data/session length/scrollback are not covered. If the
   sluggishness persists, a normal-session capture (same rAF/CPU/IPC probes)
   is the next step, not an engine switch.
2. **GPU contention in the user's normal use** — llama-server (17.7 GiB) loaded
   was the only changed variable that reproduced Tauri zero-rAF and Electron
   ~1 Hz rAF. If the user runs a local LLM while using FlexTerm, that is a
   plausible real cause of user-visible stalls; the repeat showed clean-GPU
   renders at full speed. This should be checked before blaming the webview
   engine (and it is not a Tauri-vs-Electron difference).
3. **Tauri ~62 Hz vs Electron 144 Hz** — Tauri's rAF does not follow the 144 Hz
   panel here; whether this is a WebKitGTK/compositor cap (and whether cursor/
   animation smoothness is perceptibly different to the user) is not measured.
   It is not a trigger under the pre-registered 33 ms threshold, but it is a
   real observation worth recording.
4. **Pre-existing rendering workarounds (§C)** — not re-tested; a fresh
   reproduction on both engines would be needed before any could count toward
   the correctness trigger.
5. **JS-vs-paint split and 3-rep medians** — no formal frontend-bound verdict;
   one run per layout/env; Tauri windows 4–12 s, Electron 6/8 s; DSH/Vivaldi
   GPU 20–54 % util; harness launch path (`launch_app.sh`/isolated
   `XDG_CONFIG_HOME`/inspector), not the user's desktop entry; Electron
   unpackaged spike, Tauri release binary (both production frontend builds).
6. **Release WebGL-off and dev-mode comparisons** — not measured (would need
   rebuilds); Tauri dev-mode WebGL-off is not what these numbers represent.

If none of 1–4 produces a reproducible user-visible regression in normal use,
the honest reading of the clean-GPU evidence is that the performance/rendering
area does not justify an Electron return.

## Evidence index

- Tauri clean-GPU: `48-tauri-clean-gpu.md`; `experiments/tauri-profile/logs/clean-gpu/`
  (`nvidia-smi.log`, `default-basic-raf.log`, `default-basic-page.png`,
  `stressed-default/summary.json` + fine burst, `stressed-dmabuf-off/summary.json`,
  `runs/`); page snapshots `experiments/tauri-profile/logs/clean-gpu/stressed-default/shot-*.png`.
- Electron clean-GPU: `48-electron-clean-gpu.md`;
  `experiments/electron-return/logs/clean-gpu/` (`clean-gpu.log`, `gpu.txt`,
  `*-frames.jsonl`, `mem-clean-*`), screenshots `experiments/electron-return/shots/`.
- Withdrawn/confounded originals: `48-tauri-inputs.md` (+ top correction),
  `48-electron-inputs.md` (+ correction), `52-performance.md` (+ top
  correction), `45-ram-bundle.md` (+ clean-GPU correction). README thresholds
  and the 22:28 GPU-contention note (`README.md`).
- Related but not part of the #48 verdict: `47-ipc.md` (IPC), `45-ram-bundle.md`
  (memory/bundle), `49-drag-drop.md`/`49-tauri-fix-scope.md` (DnD),
  `50-system-integration.md` (hotkeys/integration).
