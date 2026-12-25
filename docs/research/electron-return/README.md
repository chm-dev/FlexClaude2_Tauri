# Electron-return research — #44 working record

Research branch: `research/electron-return-44` (created from `feature/linux-port` @
`970b7b0`). Holds experiments, raw evidence, per-issue drafts and working notes.
**Not merged anywhere without user approval.** The final report and decision
documents are produced after switching back to `feature/linux-port`; raw
evidence stays on the research branch and on the GitHub issues.

Scope: #44 umbrella, subtasks #45–#52. Research only — no production/migration
code. Ask the user first before any big out-of-scope build (e.g. preparing
Electron release builds); lightweight checks and the existing Tauri release
artifacts are fine with the live-test go-ahead.

## Pre-registered decision thresholds

Recorded 2026-12-25 **before any measurement** (lead). Changes require a note
here and on #44. All comparisons are like-for-like on this machine, same
session, release/production builds, medians of ≥3 runs unless stated; WebGL
state is recorded. Frame interval = CDP/`requestAnimationFrame` interval during
a scripted layout; 60 Hz ≈ 16.7 ms, 30 Hz ≈ 33 ms.

**Default: stay on Tauri (approach 3).** Recommend an Electron return only if
the effort test passes **and** at least two independent materiality triggers
fire. One trigger can at most produce a *conditional* go. #42's root cause is
already known to be a frontend race in `App.jsx`, so DnD alone cannot justify
migration.

| Area | Threshold that changes the choice |
|---|---|
| Effort | Fresh Electron shell + current frontend + tests + parity ≤ **6 dev-weeks** (one experienced dev) **and** ≤ **1.5×** the Tauri fix path. Windows x64 + Linux X11 parity is included; a Linux-only return is a user scope decision, not a default. Revive-`manyTerm2` must beat fresh-shell effort to be considered at all. |
| Performance (#48/#52) | **Engine-bound trigger:** stressed layout (8 terminals + 3 editors) Tauri release p95 frame interval > **33 ms** while current-frontend Electron on the target version is ≤ **20 ms**, engine/compositor ≥ **50%** of the Tauri main-thread profile, and cheap Tauri frontend fixes recover < **33%** of the gap. **Frontend-bound verdict** if ≥ **60%** of cost is JS/React/layout/xterm/Monaco or cheap fixes recover ≥ **50%**; then migration is not justified by performance. |
| Memory (#45) | Electron is a real advantage only if stressed-layout total PSS is ≥ **25%** and ≥ **150 MiB** lower than Tauri (median). Memory is only a tie-breaker, never a sole trigger. Material Electron downside: total PSS ≥ **1.5×** Tauri and ≥ **250 MiB** higher, or Tauri > **1.5 GiB** while Electron < **1.0 GiB**. Idle numbers are reported but not decisive. |
| Bundle/install (#45) | Material Electron downside: AppImage/installer ≥ **2×** Tauri AppImage (~92 MiB, i.e. ≥ ~183 MiB) or installed footprint ≥ **2×** Tauri. Within +**25%** is neutral. Never a trigger for migration. |
| Native DnD (#49) | Trigger only if Electron (target version) gets ≥ **95%** successful real Nemo drops over ≥ **20 trials** (correct paths, multi-file, layout DnD intact) **while** Tauri stays < **95%** after the known `App.jsx` race fix is scoped at > **2 dev-days**. If a ≤2-day frontend fix raises Tauri to ≥95%, DnD is not a trigger. |
| IPC/cwd/file tracking (#47) | Trigger only if a Tauri push-based refactor costs > **2×** Electron's or cannot reach ≥ **90%** fewer requests. If Tauri push costs ≤ **3 dev-days** and cuts requests ≥ **90%**, IPC is not a trigger. Baseline: requests/min for 4 terminals + 3 editor tabs. |
| Hotkeys/system (#50) | Trigger only for a concrete current Tauri defect with no cheap workaround; solved #36 quake and the known GNOME tray-extension caveat do not count. Electron must reach X11 parity (Alt+` hide/show/focus, tray, `--toggle`, single instance, bounds) at ≥ **95%** reliability. |
| Rendering correctness (#48) | Trigger only if ≥ **3** reproducible current-frontend WebKitGTK discrepancies have user-visible impact, have no cheap workaround, and are fixed under Chromium on the target version. Cosmetic/visual-only differences do not count. |
| Target/toolchain (#51) | Target must be a current supported Electron stable, **not 28**. If packaging/running/tests on Linux X11 + Windows cannot be achieved within the effort budget, recommendation is no-go. Electron 28 is measured only as a stale baseline. |

> **Threshold erratum (2026-12-25 22:55, after measurement).** The Memory row's
> last clause, "or Tauri > 1.5 GiB while Electron < 1.0 GiB", was filed under
> "Material Electron downside" but describes Electron using *less* memory; it
> is an Electron-advantage condition, not a downside. The unambiguous downside
> test is the first clause (PSS ≥1.5× Tauri and ≥250 MiB higher); the
> Electron-advantage test is ≥25% and ≥150 MiB lower. Memory remains a
> tie-breaker only, never a sole trigger. Recorded here so the clean-GPU
> Tauri >2 GiB / Electron ~0.6 GiB active result is not used to flip the rule.

Decision rule: no materiality triggers ⇒ **stay on Tauri** (approach 3) and cost
the Tauri optimisation path. Two triggers + effort pass ⇒ **go** (fresh shell
preferred unless revive-`manyTerm2` is demonstrably cheaper). One trigger ⇒
**conditional**, spelling out what must be true to proceed.

## Workstreams and write scopes

| Owner | Issues | Write scope (branch) |
|---|---|---|
| Lead | #44 orchestration, verification, board | `docs/research/electron-return/README.md`, `utils/sum_proc*.sh` |
| Glimmer | #51 upgrade path, then #46 parity inventory | `docs/research/electron-return/51-*`, `46-*`, `comments/51*`, `comments/46*` |
| Electron lab | #45 RAM/bundle, #49 DnD, #50 system integration, #48 Electron inputs | `experiments/electron-return/**`, `docs/research/electron-return/45-*`, `49-*`, `50-*`, `48-electron-*`, matching `comments/*` |
| Tauri profiler | #47 IPC, #52 performance profile, #48 Tauri profile | `experiments/tauri-profile/**`, `docs/research/electron-return/47-*`, `52-*`, `48-tauri-*`, matching `comments/*` |
| Synthesis (later) | #48 synthesis, #44 dossier | `docs/research/electron-return/48-*`, `FINAL_REPORT.md`, `DECISION.md`, `comments/44*`, `comments/48*` |

Owners do **not** commit, switch branches, push or edit the board — the lead
verifies and commits/pushes each step. Do not edit the read-only migration
source `/home/chm/Dev/manyTerm2`; copy what is needed under
`experiments/electron-return/`. Do not modify the user's live config; use
isolated config dirs under `/tmp` or the experiment tree and clean up any
process you started. Ask the lead when unsure or blocked; record the question
and answer. No app launches or new builds until the lead confirms the user's
go-ahead.

Memory helper scripts provided by the user: `utils/sum_proc_mem.sh` (sum RSS of
all processes matching a pattern) and `utils/sum_proc_tree_mem.sh` (sum RSS of
one process and its descendants). They report RSS, not PSS — cite both; RSS is
not additive across shared pages. PSS via `smem` if available, otherwise report
RSS and say so.

## Progress

- 2026-12-25: branch + thresholds + user memory scripts added; awaiting
  go-ahead for live runs / experimental build before starting the workstreams.
- 2026-12-25 (user answer): **approved live scope 1** — existing Tauri release
  build may be launched with an isolated temp config, and a timeboxed
  unpackaged Electron spike with the current frontend may be built under
  `experiments/electron-return/`; no installer packaging without asking again.
  Caveat (clarified by user): they meant upgrading Electron from the working old
  28.3.3 to the latest stable, for a fair new-Tauri vs new-Electron comparison.
  Prefer the target latest stable; if that upgrade is non-trivial, do not spend
  big effort on it — use the working Electron 28.3.3 for the spike, record the
  upgrade breakage as migration cost, label the version, and treat results as
  provisional (we may return to measurement).
- 2026-12-25 22:28 (user note, **GPU-contention confound**): every live
  measurement above ran while the local llama-server serving Glimmer
  (Muse-Glimmer-1.5-30B-INT4, **17.7 GiB VRAM**; RTX 3090 24 GiB, only
  **5.9 GiB free**, 0 % GPU at idle sample) was loaded. Treat the Tauri
  default-env zero-rAF/no-paint, the Electron multi-WebGL rAF collapse (~1 Hz)
  and all performance numbers as **provisional/confounded** until the suite is
  repeated with the model unloaded. Memory/bundle/static evidence is far less
  GPU-sensitive but must still record the GPU state. The repeat will be run
  before the #48/#44 synthesis; do not cite the affected figures as settled
  engine behaviour.
- 2026-12-25 22:39–22:58 (**clean-GPU repeat resolved the confound**): with the
  llama-server unloaded (~23.4 GiB free, `nvidia-smi` logged) the same release
  Tauri binary runs at 62 fps in the **default** WebKitGTK env (p95 17–18 ms)
  and the Electron 45.8.2 production spike at 144 fps idle / p95 7 ms
  (basic 139, stressed 131 fps active). Both earlier collapse findings and
  GPU-loaded performance numbers are **withdrawn as confounded**; see
  `48-tauri-clean-gpu.md`, `48-electron-clean-gpu.md`,
  `48-rendering.md`. Clean-GPU Tauri memory still shows the active WebKit PSS
  spike (basic 1346.6 MB, stressed 2393.8 MB) vs Electron (644.6 / 597.8 MB,
  n=1 each; 3-rep medians stand) — #45 evidence, tie-breaker only.
