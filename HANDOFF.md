# Handoff

Last updated: 2026-12-25 (late). Health snapshot only — the board (https://github.com/users/chm-dev/projects/3) is the source of truth; see `AGENTS.md` § Board workflow for how to pick up work.

- **Branch `feature/linux-port`** — HEAD `c273890` = the #44 final docs:
  `docs/research/electron-return/{FINAL_REPORT.md,DECISION.md}` + `comments/44.md`.
  **Research branch `research/electron-return-44`** (tree `dd530c9`) is pushed and
  **UNMERGED** — keep it until the user accepts; do not merge. Raw evidence
  (`experiments/electron-return/**`, `experiments/tauri-profile/**`) and the
  #45–#52 sub-docs live there only.
- **#44 recommendation: NO-GO on an Electron return — stay on Tauri
  (approach 3).** Zero materiality triggers fire and the effort test fails.
  Fresh Electron shell 21–30 dev-days (4–6 wks) vs Tauri fix path ≈ 4–5
  dev-days (~3–4× over the ≤1.5× bar); revive-`manyTerm2` 23–32; Electron
  DnD 25/25 but Tauri fix ≤ 2 dev-days; IPC push Tauri 1.5–2.5 dev-days;
  memory is a tie-breaker only. **README memory-threshold erratum:** the
  "Tauri > 1.5 GiB while Electron < 1.0 GiB" clause is an Electron-*advantage*
  condition, not a downside; memory stays tie-breaker only.
  Final report + decision: `docs/research/electron-return/FINAL_REPORT.md`,
  `DECISION.md`; synthesis comment posted:
  https://github.com/chm-dev/FlexTerm/issues/44#issuecomment-8077487147.
  **Awaiting user acceptance.**
- **Board:** #44 and #45–#52 **In review**; #23 (Linux port umbrella) and
  #43 (user acceptance; Windows build §G) **Blocked** pending the #44
  decision; #16/#30 Done; #53 Backlog; other tasks unchanged.
- **Next steps (in order):**
  1. User reviews the #44 recommendation and accepts (or overrides). On
     acceptance: mark #44/#45–#52 Done, unblock #23/#43, do **not** merge the
     research branch.
  2. **GPU-contention check in a normal user session (first Tauri step):**
     try to reproduce "sluggish with more components" with and without the
     local LLM/llama-server loaded. It held 17.7 GiB VRAM during all early
     measurements and caused the withdrawn collapses (Tauri default-WebKitGTK
     zero-rAF/no-paint; Electron shared-layout ~1 Hz rAF). On a clean GPU
     (~23.4 GiB free) Tauri renders at 62 fps (p95 17–18 ms) and Electron at
     144 fps (p95 7 ms); the user's sluggishness was not reproduced in the
     harness. If it recurs, capture rAF/IPC/CPU in the real session.
  3. **Tauri work after acceptance:** #42 DnD race fix (`App.jsx` async
     read-before-drag-start + drop/layout race; scoped 1.5–2 dev-days; re-run
     real Nemo trials, update #49); IPC push refactor (cwd watcher + file-mtime
     registry; 1.5–2.5 dev-days; removes 171–180 req/min idle polling); then
     stop performance/rendering work. Windows-only #6 only if custom shells
     matter.
  4. **Housekeeping:** fix the stale `docs/linux.md` sentence ("the new one
     exits with code 1") — Tauri shortcut registration failure is fatal only
     on Windows; on Linux it logs WARN and force-shows the window. Keep #53
     in Backlog.
- **Clean-GPU reruns (approved + completed 2026-12-25, lead-verified):**
  Tauri (default WebKit env) and Electron, both on a clean GPU. Tauri clean
  memory n=1: basic 462.1/1346.6 MB PSS idle/active, stressed 503.6/2393.8 MB
  (WebKitWebProcess 1859.4 + UI 481.1); Electron clean n=1: 438.3/644.6 and
  466.0/597.8. Typing landed on Electron, **not** on Tauri (Tauri active =
  output-only). **Tauri's active WebKit PSS spike reproduces clean and is
  larger — not a GPU artifact.** Old GPU-loaded collapses/performance numbers
  (0 Hz Tauri, ~1 Hz Electron, old p95 26 ms, etc.) are **withdrawn**; see
  `48-tauri-clean-gpu.md`, `48-electron-clean-gpu.md`, `45-tauri-clean-gpu.md`,
  `48-rendering.md`, and the corrections in `45-ram-bundle.md`,
  `48-tauri-inputs.md`, `48-electron-inputs.md`, `52-performance.md`.
- **Verification evidence (lead-verified):** raw PSS recomputation (3-rep
  medians: Electron 446.0/475.2 idle, 621.6 active; Tauri 415.8/442.1 idle,
  1303.7/1705.2 active; clean n=1 above); DnD ledger 25 valid/25 success
  (nested Xephyr) + 1/1 host; 8-terminal spawn/exit stdout + typed-echo +
  screenshot; hotkey logs; clean-GPU frames Tauri 61.98 fps / 62.24 fps
  p95 17 ms, Electron 144 fps p95 7 ms; Tauri default env now 62 fps.
- **Remaining risks / known edges:** clean-GPU frames are one run per
  layout/env (no medians); clean memory n=1 vs 3-rep medians; Tauri active
  typing did not land (output-only) while Electron's did; active workload is
  an extreme 2,000,000-line/terminal flood, sampled at window end, no
  post-settle measurement; DnD 25 trials on nested Xephyr (+1 host), Windows/
  WebView2 DnD untested; Electron is an unpackaged spike (no installer built);
  Windows x64/ConPTY + packaged/`asarUnpack` and Wayland untested; tray menu
  not clicked (creation verified); new-shortcut map state blocked by the then-
  stuck pointer grab; decision awaits user acceptance; research branch
  unmerged. Wayland refused by design; GNOME needs a tray extension; updater
  parked.
- **Cleanup state:** the stuck X11 pointer grab from DnD automation is
  cleared (pointer buttons up). The clipboard was overwritten by the #50
  clipboard round-trip test (its last test value was `restored-by-test`; later
  user copies replaced it). No user config was touched — all runs used
  isolated `/tmp` configs; live `~/.config/com.flexterm.app` untouched.
  Experiments/evidence are only on the research branch.
- **Current app facts (unchanged):** #16 + #30 accepted (`2723ef8` /
  `211ad30`, not merged to `main`); `cargo test` 141 passed, `npm test` 358
  passed / 25 files, `npm run build` OK; Linux artifacts deb ≈9.42 MiB,
  AppImage ≈91.65 MiB. #42 root cause known (App.jsx race), fix scheduled
  above. Fresh-install default-config change = #53. CI green on both OSes at
  HEAD `08827cf` (run IDs/sha256 in PROGRESS.md).
- **Open user decisions:** accept the NO-GO/stay-on-Tauri recommendation or
  override in favour of Electron (then: fresh shell only, electron@45.8.2,
  close the Windows/ConPTY + packaged/`asarUnpack` gate first, budget 4–6
  dev-weeks, accept the `.deb` footprint ~12.7×). Windows x64 parity stays in
  scope by default — a Linux-only return would be an explicit user scope
  decision. Wayland stance and updater/signing remain open as before.
- **Environment:** Linux Mint 27 (Ubuntu 26.04), glibc 2.43, X11/Cinnamon,
  NVIDIA RTX 3090 (driver 620.73.04), panel 2560×1440 @144 Hz; only
  bash/sh/dash — no zsh/fish. Live config `~/.config/com.flexterm.app/config.json`;
  previous-Tauri and Electron dirs are read-only migration sources. Alt+`
  is held by whichever `flexterm` runs — quit it before launching another;
  identify windows by PID, never by title. Build prerequisites (reinstall if a
  dist-upgrade removes them): `build-essential pkg-config
  libwebkit2gtk-4.1-dev libxkbcommon-dev libsoup-3.0-dev
  libayatana-appindicator3-dev libxdo-dev libssl-dev librsvg2-dev patchelf`.
