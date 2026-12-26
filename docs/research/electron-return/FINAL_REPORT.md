# #44 — Return to Electron? Final research report and recommendation

Date: **2026-12-25**. Scope: #44 umbrella and subtasks #45–#52. Research only —
no production/migration code was written. Evidence, raw logs, experiments and
per-issue drafts live on research branch **`research/electron-return-44`**
(tree `dd530c9`, **not merged**); this report, `DECISION.md` and
`comments/44.md` are the final documents on `feature/linux-port`. Sub-issue
findings comments are posted on GitHub (#45–#52, all "In review").

Machine/session: Mint 27 / Cinnamon X11, 2560×1440 panel at 144 Hz, NVIDIA
RTX 3090, 12 cores, 31 GiB RAM. Tauri release binary from the current source
(WebKitGTK 2.52.6); Electron **45.8.2** (Chromium 156.0.8078.159, Node
24.24.0) unpackaged spike with a production Vite build of the current frontend.
Shared layouts: `basic` = 4 terminals + 3 file-backed Monaco editors + 1
spreadsheet + status bar; `stressed` = 8 + 3 + 1; every pane mounted.

> **GPU-contention erratum (read first).** Every earlier live measurement was
> taken while the local llama-server (Glimmer) held 17.7 GiB VRAM (5.9 GiB
> free). That period produced two dramatic *false* results: Tauri's default
> WebKitGTK zero-rAF/no-paint and Electron's shared-layout ~1 Hz rAF collapse.
> Both were **re-run with a free GPU (~23.4 GiB free, no compute app,
> `nvidia-smi` logged)** and **do not reproduce**: Tauri default renders at
> 62 fps, Electron at 144 fps. The collapses and all GPU-loaded performance
> numbers are **withdrawn as confounded**; the clean-GPU repeat is primary in
> this report. The memory/static evidence is much less GPU-sensitive; where it
> was re-checked clean it is labelled. The full record is in `README.md`
> (thresholds + erratum), `48-tauri-clean-gpu.md`, `48-electron-clean-gpu.md`,
> `48-rendering.md`, `45-tauri-clean-gpu.md` and the clean-GPU corrections in
> `45-ram-bundle.md`, `52-performance.md`, `48-tauri-inputs.md`,
> `48-electron-inputs.md`.

## 1. Recommendation

**NO-GO on the Electron return — stay on Tauri (approach 3) and do the
scheduled Tauri work.** Against the thresholds pre-registered in
`README.md` before any measurement:

- **No materiality trigger fires.** Performance/rendering, rendering
  correctness, DnD, IPC, hotkeys/system and memory all fail their trigger
  conditions; bundle/install is not a migration trigger by design.
- **The effort test fails independently.** Fresh Electron shell ≈ 21–30
  dev-days (4–6 dev-weeks; 3.5–5k LOC of new main-process code) vs the Tauri
  fix path ≈ 4–5 dev-days. The threshold requires ≤ 6 dev-weeks **and** ≤ 1.5×
  the Tauri path; 1.5 × 4–5 days = 6–7.5 days, so the ratio fails by ~3–4×.
- **Electron is not the cheaper shell.** Revive-`manyTerm2` (≈ 23–32 dev-days)
  is 2–3 days *more* expensive than a fresh shell despite its 929-LOC head
  start; it covers only 8/28 commands (4 contract-compatible) and pays the
  same 28→45 upgrade and a second frontend transplant.
- **Memory is a tie-breaker only, never a sole trigger**, and the clean-GPU
  data shows Electron lower only at idle by 5–8 % (24–38 MB) and much lower
  under an extreme 2,000,000-line/terminal flood (52–75 %) — see §4.6 and the
  memory erratum.
- **The user's "sluggish with more components" was not reproduced** in the
  clean-GPU harness on the shared stressed layout (62 fps idle, p95 17–18 ms
  during a 4.6 MB/terminal burst). GPU contention from a loaded local LLM is
  the leading real-world suspect (it produced the withdrawn collapses) and is
  the first thing to check in the user's normal session before any engine
  change. This is a user-session verification item, not a migration argument.

The decision rule: no materiality triggers ⇒ stay on Tauri (approach 3). Two
triggers + effort pass ⇒ go; one trigger ⇒ conditional. Here there are **zero
triggers and the effort test fails**, so the recommendation is not conditional.

## 2. Judgement against the pre-registered thresholds

Thresholds were recorded before measurement (`README.md`); the only change is
the memory **erratum** (22:55, after measurement) recorded there and on #44.

| Area | Threshold | Clean-GPU result | Verdict |
|---|---|---|---|
| **Effort** | fresh shell + current frontend + tests + parity (Windows x64 + Linux X11) ≤ **6 dev-weeks** **and** ≤ **1.5×** the Tauri fix path; revive must beat fresh | fresh **21–30 dev-days** (4–6 weeks, 3.5–5k LOC); revive **23–32**; Tauri path ≈ **4–5 dev-days** (#42 DnD ≤2 + IPC push 1.5–2.5 + GPU-contention check). 1.5× Tauri = 6–7.5 days | **FAILS** (ratio); absolute bar met across the range (4.2–6 weeks) |
| **Performance (#48/#52)** | engine-bound trigger: Tauri stressed p95 > **33 ms** while current-frontend Electron ≤ **20 ms**, engine/compositor ≥ **50 %** of Tauri profile, cheap Tauri fixes recover < **33 %** of gap | Tauri default env **62 fps, p95 17–18 ms** (basic 61.98; stressed idle 62.24, active p95 18, fine burst 17); Electron **144 fps, p95 7.0 ms** (basic active 139, stressed active 131; p99 20.9, max 111 ms). Tauri burst CPU: UI process 14.49 % vs WebProcess 21.96 % → compositor < 40 %; no cheap fix with large gain | **NOT FIRED** — first condition fails by ~2×; compositor condition not established |
| **Rendering correctness (#48)** | ≥ **3** reproducible current-frontend WebKitGTK discrepancies, user-visible, no cheap workaround, fixed under Chromium | old Tauri zero-rAF withdrawn (GPU confound); clean-GPU Tauri renders normally (terminals/Monaco/spreadsheet painted); no new discrepancy found; pre-existing workarounds not re-measured → **0 qualifying** | **NOT FIRED** |
| **Memory (#45)** | Electron advantage iff stressed PSS ≥ **25 %** and ≥ **150 MiB** lower (median); material Electron downside iff PSS ≥ **1.5×** Tauri and ≥ **250 MiB** higher; tie-breaker only, never a sole trigger | 3-rep medians: idle Electron 446.0/475.2 vs Tauri 415.8/442.1 MB (Electron +7.5 %); active flood Electron 621.6 vs Tauri 1705.2 MB (−63.5 %). Clean n=1: idle Electron 438.3/466.0 vs Tauri 462.1/503.6 (−5.2/−7.5 %); active Electron 644.6/597.8 vs Tauri 1346.6/2393.8 MB (−52/−75 %). Tauri active spike reproduces clean | **No downside trigger; advantage met only in the extreme active flood; tie-breaker only → no trigger** |
| **Bundle/install (#45)** | material downside if installer/AppImage ≥ **2×** Tauri (~92 MiB → ~183 MiB) or installed footprint ≥ **2×**; within +25 % neutral; never a trigger for migration | Tauri AppImage 91.66 MiB / deb 9.42 MiB / deb payload 24.32 MiB / AppDir 292 MiB; Electron **no installer built**; runtime zip 118.5 MiB, unpackaged ~309 MiB; estimate AppImage 125–140 MiB (+36–53 %, < 2×) vs deb payload **~12.7×**, vs AppDir +5.8 % | **Material downside on the `.deb` basis** (installed); AppImage basis below 2×; not a migration trigger |
| **Native DnD (#49)** | Electron ≥ **95 %** over ≥ **20** real Nemo trials **while** Tauri stays < 95 % after the `App.jsx` race fix is scoped at **> 2 dev-days** | Electron **25/25 valid** (nested Xephyr; +1/1 host), correct paths/position, layout DnD intact; Tauri fix scoped **1.5–2 dev-days** typical (2.5 worst) — ≤ 2 | **NOT FIRED** — second half fails |
| **IPC (#47)** | trigger iff Tauri push > **2×** Electron's cost or cannot reach ≥ **90 %** fewer requests; Tauri push ≤ **3 dev-days** and ≥ 90 % fewer ⇒ not a trigger | idle **171–180 req/min** (get_terminal_cwd 117/min = one *focused* terminal at 2/s, not per-terminal; get_file_mtime 54–63/min for 3 file-backed editors); typing ~1,900 write_terminal/min; Tauri push **1.5–2.5 dev-days**, ≥ 94 % fewer; Electron same design/cost | **NOT FIRED** |
| **Hotkeys/system (#50)** | only a concrete current Tauri defect with no cheap workaround; Electron must reach X11 parity at ≥ 95 % | Electron live parity for Alt+` hide/show/focus/debounce, `--toggle`, `--hidden`, conflict WARN+force-visible, bounds/height, clipboard (Promise API), opener; tray created (menu not clicked); Wayland untested; no Tauri defect found (Linux failure degrades to force-visible; fatal only on Windows) | **NOT FIRED** |
| **Target/toolchain (#51)** | target a current supported stable, **not 28**; packaging/running/tests on Linux X11 + Windows achievable within effort | **electron@45.8.2** pinned (Chromium 156.0.8078.159, Node 24.24.0); upgrade alone **2–4 dev-days**; Linux x64 `@lydell/node-pty@1.1.0` prebuild verified spawning 4/8 bash terminals; **Windows/ConPTY and packaged/`asarUnpack` still unverified** | Target condition met; Windows/packaged gate open — a go would have to close it first |

## 3. Effort comparison (approaches 1/2/3)

| Approach | Estimate | Main-process size / notes |
|---|---|---|
| **(1) Fresh Electron shell + current frontend** | **21–30 dev-days ≈ 4–6 dev-weeks** | 3,500–5,000 LOC (prod ~2,500–3,500 + JS tests). Preload bridge 32 methods → 2–3 d; config writer (debounce/atomic/`.bak`/flush) + migration 2–3 d; terminal manager (node-pty spawn, batching, closing suppression, replay, drain bound, Unix SessionReaper, cwd PEB/OSC7/`/proc`, spawn env/cwd) 5–8 d; shells 2–3 d; settings/presets/history/files/clipboard 3–4 d; quake/bounds/tray/single-instance/fatal-shortcut policy 3–4 d; 5-file frontend edits + builder 26 packaging 2–3 d. Add the #51 upgrade-only **2–4 d** if counted separately. |
| **(2) Revive `manyTerm2` + graft current frontend** | **23–32 dev-days ≈ 4.5–6.5 dev-weeks** | 3,000–4,500 LOC. Saves only the stale 4 terminal + 2 layout handlers (≈ 3–4 d); pays the same 20-command gap, the same 28→45 upgrade, `electron-store` → plain JSON rewrite, the second frontend transplant (+2–4 d) and shell-table rewrite. Covers **8/28** Tauri commands, only **4** contract-compatible; no settings, presets, history, custom shells, file I/O, clipboard, mtime, cwd, replay, quake-height, tray. **Fresh is cheaper by ~2–3 days.** |
| **(3) Stay on Tauri + optimise** | **≈ 4–5 dev-days ≈ 0.8–1 week** (plus user-session check) | #42 DnD race fix (scoped 1.5–2 d typical, 2.5 worst) + IPC push refactor (cwd watcher + file-mtime registry, 1.5–2.5 d) + user-session GPU-contention check (hours) + `docs/linux.md` stale-sentence fix. Optional/cold: Windows-only `where` per custom shell (#6); scrollback-capture trim only if a real output-heavy session shows a problem. |

The pre-registered effort test is conjunctive: ≤ 6 dev-weeks **and** ≤ 1.5×
the Tauri fix path. Even at the optimistic 21 days the fresh shell is ~3–4×
the Tauri path (Tauri 4–5 days; 1.5× = 6–7.5 days), so it **fails**. The
estimate also assumes the still-open Windows/ConPTY + packaged gate passes and
includes Windows x64 parity; a Linux-only return would be a user scope
decision and is not priced here.

## 4. Per-subtask findings

### 4.1 #51 — Upgrade path and toolchain risk ([comment](https://github.com/chm-dev/FlexTerm/issues/51#issuecomment-8076137750), [doc on research branch](https://github.com/chm-dev/FlexTerm/blob/research/electron-return-44/docs/research/electron-return/51-upgrade-path.md))

- **Target `electron@45.8.2` exactly** (pin; `latest` stable on 2026-12-25;
  Chromium 156.0.8078.159, Node 24.24.0; EOL tentative 2027-04-27; 8-week
  major cadence). Not 28 — 28.3.3 is a stale baseline only.
- Upgrade alone **~2–4 dev-days**: bump + smoke ½–1 d; node-pty gate (Linux
  done); electron-builder 26 + explicit deb/AppImage/NSIS config +
  `toolsets.appimage 1.0.3` + `asarUnpack` ½–1 d; Vite 5 → 8 (stepped) ½–1 d;
  `electron-store` 12 bump hours. 28→45 breakage in *this* app's code is small
  (the feared `File.path`/`remote`/bridge breaks do not hit `manyTerm2`); the
  real cost is toolchain + new main-process scope, not upgrade breakage.
- **`@lydell/node-pty@1.1.0` Linux x64 prebuild verified** under Electron
  45.8.2 / Node 24.24.0 with no source rebuild, spawning **4/8 real bash
  terminals** (live spike). **Windows x64/ConPTY and packaged/`asarUnpack` use
  are unverified** — a binary gate for any 45-based plan (add `asarUnpack:
  ["**/@lydell/node-pty-*/**"]`, verify on Windows). Do not use the 1.2.0-beta
  line for a release.
- `electron-store@12` is maintained; a plain JSON writer with the current
  debounce/atomic/`.bak`/migration semantics is still the recommendation for a
  fresh shell (~150–250 LOC with tests) and the store is not reusable for the
  `com.flexterm.app` config. `electron-updater` + `latest.yml` can cover
  AppImage/deb/NSIS, but signing/publish infrastructure is not free.
- CI/toolchain notes: Electron 45 fetches its binary on first `npx electron`
  instead of `postinstall` (verify `npm ci` + first run in CI); Vite 8 step
  needs the `esbuild.pure` conversion; 32-bit builds are gone (irrelevant to
  this scope).

### 4.2 #46 — Feature-parity and backend-gap inventory ([comment](https://github.com/chm-dev/FlexTerm/issues/46#issuecomment-8075992660), [doc](https://github.com/chm-dev/FlexTerm/blob/research/electron-return-44/docs/research/electron-return/46-feature-parity.md))

- Authoritative surface: **28 Tauri commands**, **32 shim methods** in
  `electronAPICompat.js` (**31 used**), **55 production call sites**; the
  issues' "31 invoke sites" was a stale pre-shim count.
- `manyTerm2` covers **8/28 commands** (terminal CRUD,
  `get_available_shells`, layout, window-control), only **4** contract-
  compatible; **no** settings, presets, terminal history, custom shells, file
  I/O, clipboard, mtime, cwd, scrollback replay, quake-height or tray. Its
  `main.js` is 929 LOC / 12 preload methods vs the current 11,722-LOC Rust
  backend (~7,460 production + 4,277 tests). A JS reimplementation is
  **3,500–5,000 LOC**, not a 929-LOC port.
- **Fresh shell is cheaper than revive by ~2–3 days** (see §3).
- **5 frontend files** need edits: `main.jsx`, `electronAPICompat.js` (+ its
  test, which does not transplant), `App.jsx` (dialog/event/drag sections),
  `TerminalComponent.jsx` (opener), `explorerPath.js` (verification only);
  plus one design decision — how to replace the Tauri-native drag events
  (#49). All other `src/` is shell-neutral.
- PTY lifecycle parity is the largest new chunk: Unix SessionReaper
  (`/proc` session scan + pid-reuse guard; node-pty's `kill()` only signals the
  child), cwd (PEB/OSC 7/`/proc` + prompt hooks), `sinceMs` replay, close
  suppression, and the config writer. Config is plain JSON with a
  write-lock/atomic/`.bak`/migration chain — not `electron-store`.

### 4.3 #47 — IPC and cwd/file tracking ([comment](https://github.com/chm-dev/FlexTerm/issues/47#issuecomment-8076272234), [doc](https://github.com/chm-dev/FlexTerm/blob/research/electron-return-44/docs/research/electron-return/47-ipc.md))

- Measured (4T+3E+1S, focused terminal, idle): **171 req/min** —
  `get_terminal_cwd` **117/min** and `get_file_mtime` **54/min**; the
  8-terminal layout is **180/min** (`get_terminal_cwd` unchanged), confirming
  the issue's "per terminal" premise is wrong: `StatusBar` has one 500 ms
  timer and queries only the active tabset's selected terminal (0 calls before
  any tab is activated). mtime is 1/3 s per mounted *file-backed* editor.
- Typing at ~32 cps adds **~1,900 `write_terminal`/min** — one IPC per
  keystroke, the same shape in Electron; not a migration issue.
- **A Tauri push refactor** (Rust cwd watcher + file-mtime registry, emit only
  on change; renderer subscribes) is **1.5–2.5 dev-days**, cuts steady-state
  requests **≥ 94 %**; Electron's equivalent (`node-pty` + main-side
  watchers/`fs.watch`) is the same design and cost, with more OS-watcher
  hazards (atomic saves, watch limits, network fs).
- **Threshold: not a trigger.**

### 4.4 #48/#52 — Rendering and sluggishness ([#48 comment](https://github.com/chm-dev/FlexTerm/issues/48#issuecomment-8077397154), [#52 profile](https://github.com/chm-dev/FlexTerm/issues/52#issuecomment-8076272536), [#52 correction](https://github.com/chm-dev/FlexTerm/issues/52#issuecomment-8077396906), [synthesis](https://github.com/chm-dev/FlexTerm/blob/research/electron-return-44/docs/research/electron-return/48-rendering.md), [52 doc](https://github.com/chm-dev/FlexTerm/blob/research/electron-return-44/docs/research/electron-return/52-performance.md))

- **Withdrawn confounds:** Tauri default-WebKitGTK zero-rAF/no-paint and
  Electron shared-layout ~1 Hz rAF collapse, plus all GPU-loaded performance
  numbers. With the GPU free the same builds/layouts/focus render normally;
  the only changed variable was GPU load. This was the single most important
  correction of the research (the two "catastrophic engine" results were
  environment artefacts).
- **Clean-GPU frames (primary):** Tauri default env **61.98 fps** basic idle
  (p95 17 ms), **62.24 fps** stressed idle (p95 17 ms), stressed active
  (4.6 MB/terminal burst + typing) **p95 18 ms** (p99 55, max 374; 20/696
  frames > 33 ms), 8 s fine burst **p95 17 ms** (p99 67, max 287), 62 fps
  after settle. Electron **144 fps** idle (p95 7.0 ms), **139 fps** basic
  active, **131 fps** stressed active (p95 7.0, p99 20.9, max 111 ms).
  Tauri's rAF is ~62 Hz vs the 144 Hz panel; its 17 ms p95 is smooth 60 fps —
  an observation, not a trigger redefinition.
- **Engine-bound trigger: NOT FIRED.** Tauri p95 17–18 ms fails the > 33 ms
  condition; the only process-level attribution puts the UI process (compositor
  + GTK + Rust PTY/IPC) at 14.49 % vs WebKitWebProcess 21.96 % of one core
  during the fine burst, so the engine/compositor is < 40 % (not ≥ 50 %); no
  cheap Tauri fix with a large measured gain remains, and the gap is negative.
  All six `OPTIMIZATIONS.md` candidates except Windows-only #6 are already
  fixed in current code; a JS-vs-paint split inside the WebProcess was not
  obtained (ScriptProfiler too intrusive), so the frontend-bound label is not
  formally established either — but no hard engine wall was found and the
  trigger needed to justify migration does not fire.
- **Correctness: 0 qualifying discrepancies** (needs ≥ 3). No new discrepancy
  found in the clean-GPU runs; pre-existing workarounds not re-measured.
- **Symptom:** "sluggish with more components" **not reproduced** in the
  clean-GPU harness. GPU contention while a local LLM runs is the leading
  real-world suspect and must be checked in the user's normal session.
- **WebGL:** both release builds run the xterm WebGL addon — Tauri release
  always (4/4 basic, 8/8 stressed `webgl2` canvases); Electron production
  build (`!DEV`, 8/16 xterm canvases, ANGLE/NVIDIA). Dev opt-in is the
  *override* on Tauri (dev defaults to the DOM renderer; `--webgl` /
  `FLEXTERM_WEBGL=1`); **Tauri dev-mode WebGL-off is not what was measured**.
  No release WebGL-off comparison (would need rebuilds).

### 4.5 #49 — Native file drag-and-drop ([findings](https://github.com/chm-dev/FlexTerm/issues/49#issuecomment-8077397989), [addendum](https://github.com/chm-dev/FlexTerm/issues/49#issuecomment-8077398253), [doc](https://github.com/chm-dev/FlexTerm/blob/research/electron-return-44/docs/research/electron-return/49-drag-drop.md), [Tauri fix scope](https://github.com/chm-dev/FlexTerm/blob/research/electron-return-44/docs/research/electron-return/49-tauri-fix-scope.md))

- Electron **25/25 valid real Nemo drops** on a nested Xephyr display (+ 1/1
  on the host display before an X11 pointer grab broke automation), with the
  **correct path**, the editor loading content and the drop position correct;
  multi-file drops open only the first path (same as Tauri today); layout DnD
  intact. Trial validity required an XdndSelection owner with `nemo` WM_CLASS
  (invalid trials excluded). This clears Electron's ≥ 95 % bar.
- Cost is a small frontend change, not reliability: Chromium's protected mode
  hides file paths during `dragenter`/`dragover` (`dataTransfer.files` empty
  until drop), so the current drag-enter preview needs a hover-preview
  redesign or replay.
- **The Tauri #42 `App.jsx` race fix is scoped at 1.5–2 dev-days typical (2.5
  worst) — ≤ 2 days.** The #49 trigger requires Electron ≥ 95 % **and** Tauri
  fix > 2 days, so **the trigger does NOT fire**. Caveat: the estimate is a
  scope judgment, not a measured fix; if live trials force a flexlayout patch/
  vendor, a Monaco content-sync rework or a Rust change, the estimate breaks
  and the trigger would fire on the pair (still only one trigger → conditional
  at most, and the effort test still fails). Scope of the claim: single-file
  Nemo drops on Linux X11; Windows/WebView2 untested here.

### 4.6 #50 — Quake, hotkey and system integration ([comment](https://github.com/chm-dev/FlexTerm/issues/50#issuecomment-8077397422), [doc](https://github.com/chm-dev/FlexTerm/blob/research/electron-return-44/docs/research/electron-return/50-system-integration.md))

- Electron live parity: Alt+` hide/show/focus, 250 ms debounce, focus-only
  when another window is active, `--toggle`, `--hidden`, conflict → WARN +
  force-visible, bounds/height persistence (`adjustQuakeHeight`), clipboard
  round-trip (after adopting Electron 45's Promise API), opener/file-manager.
  Tray **created**; its menu was not clicked (pointer-grab limitation) — items
  and the `open-settings` path are source-verified only. Wayland untested.
- No concrete current Tauri defect found; the port is parity work, not a
  capability win (Electron's globalShortcut needs portal/identity handling on
  Wayland). **No trigger.**
- Correction to the working assumption: Tauri's global-shortcut failure is
  **fatal only on Windows**; on Linux it logs a WARN and force-shows the
  window. `docs/linux.md`'s "the new one exits with code 1" is stale for Linux
  — follow-up doc fix, not edited in this research.

### 4.7 #45 — RAM and bundle ([comment](https://github.com/chm-dev/FlexTerm/issues/45#issuecomment-8077397703), [doc](https://github.com/chm-dev/FlexTerm/blob/research/electron-return-44/docs/research/electron-return/45-ram-bundle.md), [clean-GPU Tauri check](https://github.com/chm-dev/FlexTerm/blob/research/electron-return-44/docs/research/electron-return/45-tauri-clean-gpu.md))

- **Idle PSS** (3-rep medians, GPU-loaded, DMABUF-off): Electron 446.0 basic /
  475.2 stressed vs Tauri 415.8 / 442.1 MB → Electron **~7.5 % higher**.
  Clean-GPU n=1 (default env): Electron 438.3 / 466.0 vs Tauri 462.1 /
  503.6 MB → Electron **5–8 % lower** (24–38 MB). Idle is not decisive.
- **Active under a 2,000,000-line/terminal flood** (≈ 40–42 MB/terminal, 10 s
  window, sample at window end, not a peak, no post-settle): Electron
  644.6 / 597.8 MB vs Tauri **1346.6 / 2393.8 MB** clean n=1 (Tauri's
  WebKitWebProcess spike 1.0–1.9 GB reproduces clean; 3-rep medians were
  621.6 vs 1705.2). Tauri active cells are **output-only** (xdotool typing did
  not land; Electron's did) and the workload is extreme — reported, not used
  as a clean same-load comparison.
- **Memory thresholds:** no material Electron downside (idle not 1.5× /
  +250 MB; active Electron is lower); the Electron-advantage condition is
  met only under the extreme active flood, not at idle; **memory is a
  tie-breaker only and never a sole trigger**. The memory **erratum**
  (22:55): the "Tauri > 1.5 GiB while Electron < 1.0 GiB" clause is an
  Electron-*advantage* condition, not a downside — it must not be used to
  flip the rule on the clean-GPU Tauri > 2 GiB / Electron ~0.6 GiB active
  result.
- **Bundle:** Tauri AppImage 91.66 MiB / `.deb` 9.42 MiB / deb payload
  24.32 MiB / AppDir 292 MiB. Electron has **no installer built** (scope):
  runtime zip 118.5 MiB, unpackaged ~309 MiB. Estimate AppImage 125–140 MiB
  (**+36–53 %**, below the 2× downside), but installed footprint vs the `.deb`
  payload is **~12.7×**; vs the AppDir +5.8 %. AppImage is neutral-ish,
  `.deb` is a real downside; **bundle is never a migration trigger**.

### 4.8 Cross-cutting: the clean-GPU finding

The GPU-contention confound is itself a finding: with a local 17.7 GiB
llama-server loaded, this Tauri release build stopped delivering animation
frames and Electron's multi-xterm layouts collapsed to ~1 Hz; with the GPU free
both run at their normal rates. That is a *shared local-LLM/GPU-pressure*
failure mode, not a Tauri/WebKitGTK vs Electron/Chromium difference. It is the
first hypothesis to test for the user's sluggishness and is not a migration
argument in either direction.

## 5. Dependency-ordered plan for the recommendation (stay on Tauri)

1. **User-session GPU-contention check (first; hours).** Ask the user to
   reproduce the sluggishness in a normal launch, with and without the local
   LLM loaded; if still reproducible, capture rAF/IPC/CPU in that session. If
   the local LLM is implicated, that is a workflow/GPU-pressure issue, not an
   engine change. (Clean-GPU harness evidence says the shared layouts run at
   62 fps.)
2. **#42 DnD race fix (1.5–2 dev-days; ≤ 2).** Fix the two `App.jsx` races
   (read gates drag; drop/layout race), re-run the Nemo trials, update #49. If
   live work exceeds 2 days, re-open the DnD trigger (still one trigger →
   conditional; effort still fails).
3. **IPC push refactor (1.5–2.5 dev-days).** Cwd watcher in Rust + file-mtime
   registry, emit only on change; replace the StatusBar 500 ms poll and
   EditorComponent 3 s polls with subscriptions; guard stale/closed-terminal
   events and the own-save race (design in 47-ipc.md). Cuts 171–180 req/min to
   change-only; removes the 341 ms queueing under load; tests + re-run
   `session_profile.py`.
4. **Housekeeping (minutes).** Fix the stale `docs/linux.md` sentence
   (Tauri shortcut failure is fatal only on Windows); Windows-only #6 (`where`
   per custom shell) only if custom shells become an annoyance; do not
   resurrect `[profile.release]` LTO/strip (packaging parked).
5. **Stop rule.** After steps 1–3, stop performance/rendering work. Anything
   further (xterm/WebGL tuning, compositor behaviour, scrollback trim, React
   micro-optimisation) is not "cheap and obviously safe" and goes to the
   backlog as new issues. Do not re-litigate the Electron choice without new
   evidence meeting the pre-registered triggers.
6. **Keep the research branch unmerged** (`research/electron-return-44`) and
   the raw evidence there; this report and `DECISION.md` are the durable
   record on `feature/linux-port`.

## 6. Risk register

| # | Risk | Likelihood / impact | Evidence | Mitigation / condition |
|---|---|---|---|---|
| R1 | User's sluggishness persists in normal use (not reproduced in harness) | Medium / high for trust | Clean-GPU shared layouts 62 fps, p95 17–18 ms; harness scripted, one run/env, 4.6 MB/terminal burst | Normal-session capture; check GPU contention first (R2); if a WebKitGTK-only defect reproduces (≥3 qualifying, fixed under Chromium), the correctness trigger would need re-assessment |
| R2 | Local LLM/GPU contention causes rendering stalls in normal use | Medium (the earlier collapses prove it can happen) / high if it hits the user | With 17.7 GiB held: Tauri 0 fps, Electron ~1 Hz; clean: 62 / 144 fps | Workflow/GPU-pressure guidance, check before blaming the engine; not a Tauri-vs-Electron difference |
| R3 | #42 DnD fix estimate breaks (> 2 days) | Medium / low | Scope 1.5–2 d typical, 2.5 worst; not a measured fix | Do the fix in step 2; if > 2 d, DnD trigger fires — one trigger ⇒ conditional, effort still fails; re-evaluate with #44 |
| R4 | Tauri active-memory spike under extreme output | Medium if the user floods terminals / high user-visible risk? | Clean stressed active 2393.8 MB PSS (WebKitWebProcess 1859.4 MB) vs Electron 597.8; 2M-line/terminal workload; post-settle not measured | Real Tauri behaviour; tie-breaker only; consider a separate Tauri memory/backlog issue if output-heavy use matters; not an Electron trigger |
| R5 | Evidence thin spots change a close call | Low–medium | Clean frames one run; clean memory n=1; DnD 25/25 on Xephyr, 1/1 host; Electron unpackaged; no Electron installer; Windows/ConPTY + `asarUnpack` unverified; tray menu not clicked; Wayland untested; JS-vs-paint split missing | None of these flips a trigger (margins are large: 17–18 vs 33 ms; 0 vs 3 discrepancies; effort 3–4×); close them only before any future go |
| R6 | If the user overrides and chooses Electron | n/a / high effort risk | Fresh shell 21–30 dev-days; 3.5–5k LOC; Windows + packaged node-pty gate open; `.deb` footprint ~12.7×; tray/Wayland gaps | Fresh shell only, not revive; target electron@45.8.2; close Windows/ConPTY + `asarUnpack` gate; add signing/updater infra; accept 4–6 weeks; Linux-only would be an explicit scope decision |
| R7 | Stay-on-Tauri regressions/quality | Low–medium | Windows-only #6 cold; `docs/linux.md` stale; Tauri rAF ~62 Hz vs 144 Hz panel; Windows shortcut fatal policy | Fix docs; keep #6 in backlog; 60 vs 144 Hz is an observation (p95 17 ms is smooth); no cheap fix with large gain exists |
| R8 | Decision-process drift (goalpost moves, memory misreading) | Low | Thresholds pre-registered; memory erratum recorded 22:55; GPU confound note 22:28 | Judge strictly against README; memory tie-breaker only; no threshold changes beyond the recorded erratum |

## 7. Evidence quality and caveats

**Solid:** static counts verified by grep and by running `npm test` (358 tests
/ 25 files); release artifacts and measured PSS/RSS (3-rep medians; clean-GPU
n=1); Electron 45.8.2 and node-pty Linux x64 verified live; real Nemo XTest
drops with XdndSelection-owner validity; live hotkey/system tests; clean-GPU
repeat that resolved the GPU confound; both engines measured with WebGL on.

**Thin / not like-for-like (all stated in the sub-docs):**
- GPU-loaded frames and A/B probes are withdrawn; clean-GPU frames are one run
  per layout/env, not 3-rep medians; Tauri windows 4–12 s vs Electron 6/8 s.
- Tauri active memory typing did not land (output-only) while Electron's did;
  memory active is a 2M-line/terminal flood, sampled at the window end (not a
  peak), post-settle not measured; clean-GPU memory is n=1 against 3-rep
  medians.
- Electron is an **unpackaged** spike (production frontend build); no
  installer/AppImage was built; no packaged `asarUnpack` run; Windows was not
  tested at all. Tauri is the existing release binary.
- DnD's 25-trial denominator is a nested Xephyr display (+1/1 on the host);
  the host pointer had a stuck X11 grab; Windows/WebView2 DnD untested; the
  Tauri #42 fix is a scope judgment, not a measured fix.
- Tray menu not clicked; Wayland untested; `ScriptProfiler` JS splitting failed
  under load; no release WebGL-off or dev-mode performance comparison; Tauri
  dev-mode WebGL-off is not what was measured.
- DSH/Vivaldi used the GPU (20–54 % util) even in the clean runs; "clean GPU"
  means no llama-server, ~23.4 GiB free.
- The harness launched apps from a shell with isolated configs and inspector,
  not from the user's desktop entry; the user's real layout/workload was not
  reproduced.

## 8. What would change the verdict

- **User-session performance:** stressed-layout Tauri p95 > 33 ms **while**
  current-frontend Electron ≤ 20 ms on the same workload, with engine/
  compositor ≥ 50 % of the Tauri profile and cheap Tauri fixes recovering
  < 33 % of the gap → engine-bound trigger. (Clean-GPU harness: 17–18 ms vs
  7 ms; not close.)
- **Correctness:** ≥ 3 reproducible current-frontend WebKitGTK discrepancies
  with user-visible impact, no cheap workaround, fixed under Chromium.
  (Current count 0; the pre-existing workarounds would need re-measurement.)
- **DnD:** live implementation showing the #42 fix needs > 2 dev-days **and**
  a second materiality trigger → at most conditional; effort still fails
  unless the Electron estimate collapses.
- **Effort:** fresh shell ≤ 6 dev-weeks **and** ≤ 1.5× the Tauri fix path;
  at 21–30 days vs a 4–5-day Tauri path, the second condition would need the
  Tauri path to grow to ≥ 14–20 days or the Electron estimate to fall to
  ≤ 7 days. Not supported by #46/#51.
- **If the user overrides** and wants Electron anyway: fresh shell only,
  electron@45.8.2, close Windows/ConPTY + packaged/`asarUnpack` first; Linux-only
  would be a scope decision.
- **A cheap Tauri fix recovering ≥ 50 %** of the performance gap would be a
  frontend-bound verdict (not justified by performance) — it already is not
  justified.

## 9. Open user decisions

1. Accept the **NO-GO / stay on Tauri** recommendation (default).
2. **Windows x64 parity** remains in scope by default; a Linux-only return
   would be an explicit user scope decision (not costed here).
3. **Wayland** stance (app refuses native Wayland; Electron would need portal/
   identity handling) — unchanged by this research.
4. **Updater/signing** (Tauri updater parked; Electron `electron-updater` would
   need signing + publish infra) — unchanged; not a migration reason.
5. Proceed with the Tauri plan (#42 DnD fix, IPC push, GPU-contention check)
   and the `docs/linux.md` correction; keep the research branch unmerged.
6. If an Electron return is later desired, confirm the fresh-shell variant
   (not revive) and the Windows/packaged gate budget.

## 10. Evidence index

- **Research branch `research/electron-return-44`** (not merged): `README.md`
  (thresholds, memory erratum, GPU-contention note, progress), `45-ram-bundle.md`
  + `45-tauri-clean-gpu.md`, `46-feature-parity.md`, `47-ipc.md`,
  `48-tauri-inputs.md` / `48-tauri-clean-gpu.md` / `48-electron-inputs.md` /
  `48-electron-clean-gpu.md` / `48-rendering.md`, `49-drag-drop.md` /
  `49-tauri-fix-scope.md`, `50-system-integration.md`, `51-upgrade-path.md`,
  `52-performance.md` (+ corrections), plus `comments/*.md` drafts. Raw
  evidence under `experiments/tauri-profile/**` and
  `experiments/electron-return/**` on the same branch.
- **Posted issue comments:** [#45](https://github.com/chm-dev/FlexTerm/issues/45#issuecomment-8077397703) ·
  [#46](https://github.com/chm-dev/FlexTerm/issues/46#issuecomment-8075992660) ·
  [#47](https://github.com/chm-dev/FlexTerm/issues/47#issuecomment-8076272234) ·
  [#48](https://github.com/chm-dev/FlexTerm/issues/48#issuecomment-8077397154) ·
  [#49 findings](https://github.com/chm-dev/FlexTerm/issues/49#issuecomment-8077397989) /
  [addendum](https://github.com/chm-dev/FlexTerm/issues/49#issuecomment-8077398253) ·
  [#50](https://github.com/chm-dev/FlexTerm/issues/50#issuecomment-8077397422) ·
  [#51](https://github.com/chm-dev/FlexTerm/issues/51#issuecomment-8076137750) ·
  [#52 profile](https://github.com/chm-dev/FlexTerm/issues/52#issuecomment-8076272536) /
  [correction](https://github.com/chm-dev/FlexTerm/issues/52#issuecomment-8077396906).
- External primary sources for version/toolchain claims are cited with dates
  in `51-upgrade-path.md` (Electron 45.8.2 release/support docs, electron-store
  12, electron-builder 26, Vite 8, `@lydell/node-pty` registry/prebuilds).
