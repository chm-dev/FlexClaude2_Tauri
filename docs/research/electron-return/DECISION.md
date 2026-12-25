# #44 decision record — do not return to Electron

Date: **2026-12-25**. Owner: tauri-profiler (research synthesis). **Accepted
by the user on 2026-12-25 — stay on Tauri; no Electron migration.** Full
evidence and reasoning: `FINAL_REPORT.md` (this
branch) and the sub-docs on research branch `research/electron-return-44`
(tree `dd530c9`, **not merged**). Raw evidence stays on the research branch and
on the GitHub issues (#45–#52, closed Done).

## Decision

**NO-GO on the Electron return. Stay on Tauri (approach 3) and do the
scheduled Tauri work:** #42 DnD race fix, IPC push refactor, and the
user-session GPU-contention check. No Electron implementation is proposed
unless the user overrides the recommendation; in that case a **fresh Electron
shell** (not revive-`manyTerm2`) is the only variant worth considering, and the
Windows/ConPTY + packaged/`asarUnpack` gate must be closed first.

## Acceptance and post-decision note

**Accepted 2026-12-25.** After handover the user reviewed the GTK 3 WebKitGTK
~60 fps cap (WebKit bugs 199376 / 330539; Tauri measured 62 fps vs Electron
144 fps on the 144 Hz panel) and Electron's Wayland-native support, and chose
to keep the no-go recommendation — high-refresh/Wayland was not judged worth
reopening. #44–#52 close Done; #23 and #43 resume (Windows build from
`feature/linux-port` first), then Tauri performance: push-based cwd and
file-mtime tracking (#55), then the #42 DnD race fix. The research branch stays
unmerged as evidence.

**Plan update (2026-12-25, later).** The user changed the order: **finish the
Linux port first** (minor Linux bugs remain; #42 is one of them); #55 (cwd and
file-mtime push) is back in **Backlog** and comes after the port. #43
(acceptance tests) is temporarily **Parked**. A new **Parked** board column
sits alongside `In review` and is only for short-term reordering — not a gate;
`In review` remains the handover/awaiting-test stage. The #44 decision itself
is unchanged and stays accepted.

## Criteria — pre-registered thresholds and result

Thresholds were recorded before measurement (`README.md`, 2026-12-25). The
only change is the memory **erratum** (22:55): the "Tauri > 1.5 GiB while
Electron < 1.0 GiB" clause is an Electron-*advantage* condition, not a
downside; memory stays a tie-breaker only.

| Area | Threshold (summary) | Result | Verdict |
|---|---|---|---|
| Effort | fresh Electron ≤ **6 dev-weeks** **and** ≤ **1.5×** Tauri fix path; Windows x64 + Linux X11 included; revive must beat fresh | fresh **21–30 dev-days** (4–6 wks, 3.5–5k LOC); revive **23–32**; Tauri path ≈ **4–5 dev-days** → 1.5× = 6–7.5 days | **FAILS** (ratio ~3–4×) |
| Performance | engine-bound: Tauri stressed p95 > **33 ms** while Electron ≤ **20 ms**, engine/compositor ≥ **50 %**, cheap fixes recover < **33 %** of gap | clean GPU: Tauri **17–18 ms**, Electron **7 ms**; UI process 14.49 % vs WebProcess 21.96 % (compositor < 40 %); no cheap fix with large gain | **NOT FIRED** (p95 condition fails) |
| Rendering correctness | ≥ **3** reproducible user-visible WebKitGTK discrepancies, no cheap workaround, fixed under Chromium | **0** qualifying; old zero-rAF withdrawn (GPU confound); clean-GPU renders normally; pre-existing workarounds un-remeasured | **NOT FIRED** |
| Memory | Electron advantage iff stressed PSS ≥ **25 %** and ≥ **150 MiB** lower; material downside iff ≥ **1.5×** Tauri and ≥ **250 MiB** higher; **tie-breaker only, never sole trigger** | 3-rep medians: Electron +7.5 % idle, −63.5 % extreme active; clean n=1: −5–8 % idle, −52–75 % active; Tauri active WebKit spike reproduces clean | no downside trigger; advantage only under extreme active flood; **no trigger** |
| Bundle/install | material downside if installer/AppImage ≥ **2×** (~183 MiB) or installed footprint ≥ **2×**; never a migration trigger | Electron no installer built; AppImage est. 125–140 MiB (+36–53 %, < 2×); installed vs `.deb` payload ~**12.7×**; vs AppDir +5.8 % | material downside on `.deb`; **not a trigger** |
| Native DnD | Electron ≥ **95 %** over ≥ **20** real Nemo drops **while** Tauri fix > **2 dev-days** | Electron **25/25** valid (nested Xephyr + 1/1 host); Tauri fix **1.5–2 dev-days** (2.5 worst) | **NOT FIRED** (Tauri half ≤ 2 days) |
| IPC | trigger iff Tauri push > **2×** Electron's cost or cannot reach ≥ **90 %** fewer; ≤ **3 days** and ≥ 90 % fewer ⇒ not a trigger | **171–180 req/min** idle (focused-terminal cwd only); Tauri push **1.5–2.5 days**, ≥ 94 % fewer; Electron same | **NOT FIRED** |
| Hotkeys/system | only a concrete current Tauri defect with no cheap workaround; Electron X11 parity ≥ **95 %** | Electron live parity (Alt+`, `--toggle`, `--hidden`, conflict, bounds/height, clipboard, opener); tray menu not clicked; Wayland untested; no Tauri defect | **NOT FIRED** |
| Target/toolchain | current supported stable, not 28; Linux X11 + Windows achievable within effort | **electron@45.8.2** pinned; upgrade **2–4 dev-days**; node-pty Linux x64 prebuild verified (4/8 bash); **Windows/ConPTY + packaged/`asarUnpack` unverified** | target met; Windows/packaged gate open |

Decision rule: no materiality triggers ⇒ stay on Tauri. Two triggers + effort
pass ⇒ go; one trigger ⇒ conditional. Here **zero triggers fire and the effort
test fails**, so the recommendation is a plain no-go, not conditional.

## Evidence summary

- **No trigger:** performance/rendering (`48-rendering.md`, `48-*-clean-gpu.md`),
  correctness (0 qualifying), DnD (Tauri fix ≤ 2 days; `49-tauri-fix-scope.md`),
  IPC (`47-ipc.md`), system (`50-system-integration.md`), memory/bundle
  (`45-ram-bundle.md`, `45-tauri-clean-gpu.md`), target (`51-upgrade-path.md`).
- **Effort:** `46-feature-parity.md` (fresh 21–30 vs revive 23–32 dev-days;
  3.5–5k LOC) and the Tauri path (#42 ≤ 2 days + IPC push 1.5–2.5 days +
  check) fail the ≤ 1.5× test.
- **Withdrawn confounds:** GPU-loaded Tauri zero-rAF/no-paint and Electron
  ~1 Hz rAF collapse were llama-server (17.7 GiB VRAM) artefacts; clean-GPU
  repeat: Tauri 62 fps (p95 17–18 ms), Electron 144 fps (p95 7 ms). The user's
  "sluggish with more components" was not reproduced in the clean harness;
  GPU contention during normal use is the leading suspect.
- **User-facing memory fact:** Tauri's active memory spikes under a
  2,000,000-line/terminal flood (clean stressed 2393.8 MB PSS, WebKitWebProcess
  1859.4 MB vs Electron 597.8 MB); it is real, not a GPU artefact, but memory
  is a tie-breaker only and the workload is extreme. Worth a separate Tauri
  memory issue if output-heavy use matters.

## Conditions / next steps

1. **User accepted this recommendation** on 2026-12-25 — done.
2. **Keep `research/electron-return-44` unmerged**; raw evidence and sub-docs
   stay there. These three docs (`FINAL_REPORT.md`, `DECISION.md`,
   `comments/44.md`) are the durable record on `feature/linux-port`.
3. **User-session GPU-contention check first** (normal launch, with/without
   the local LLM loaded); if the sluggishness reproduces, capture rAF/IPC/CPU
   before any engine conclusion.
4. **Current order (changed 2026-12-25, later):** finish the Linux port first
   — remaining minor Linux bugs, including #42 DnD race fix (≤ 2 days; re-trial
   Nemo drops); #43 acceptance is Parked temporarily. Then Tauri performance:
   #55 IPC push refactor (1.5–2.5 days; removes 171–180 req/min), cwd approach
   to investigate/decide at task start. Fix stale `docs/linux.md` sentence
   (shortcut failure fatal only on Windows); Windows-only #6 only if custom
   shells matter; then stop (no further perf/rendering work).
5. **#44–#52 are closed Done** on acceptance; synthesis comment posted
   (`comments/44.md`); no code migration.

## Open user decisions

- **#44 is decided:** accepted — stay on Tauri. No open decision here.
- **Windows x64 parity** stays in scope by default; a **Linux-only** return
  would be an explicit user scope decision (not priced here).
- **Wayland** stance (app refuses native Wayland; Electron would need
  portal/identity work) and **updater/signing** remain open from before; this
  research does not change them.
- If Electron is chosen later: fresh shell only, electron@45.8.2, close the
  Windows/ConPTY + packaged/`asarUnpack` gate, budget ~4–6 dev-weeks and the
  `.deb` footprint (~12.7×) as accepted costs.

## What would re-open the decision

- A normal-session capture showing Tauri stressed p95 > 33 ms while Electron
  ≤ 20 ms on the same workload, with engine/compositor ≥ 50 % and cheap Tauri
  fixes recovering < 33 % of the gap; or
- **≥ 3** reproducible user-visible WebKitGTK rendering discrepancies with no
  cheap workaround, fixed under Chromium; or
- the #42 DnD fix turning out > 2 dev-days **and** a second materiality
  trigger firing (still needs the effort test to pass — currently ~3–4× off).
