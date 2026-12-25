# Handoff

Last updated: 2026-12-25 (late). Health snapshot only — the board (https://github.com/users/chm-dev/projects/3) is the source of truth; see `AGENTS.md` § Board workflow for how to pick up work.

- **#44 ACCEPTED — stay on Tauri (no Electron return).** User accepted
  2026-12-25 after also reviewing the GTK 3 WebKitGTK ~60 fps cap and
  Electron's Wayland angle; not reopening. Final docs on `feature/linux-port`:
  `docs/research/electron-return/{FINAL_REPORT.md,DECISION.md}`; synthesis:
  https://github.com/chm-dev/FlexTerm/issues/44#issuecomment-8077487147.
  **#44 and #45–#52 are closed Done.** Research branch
  `research/electron-return-44` (tree `dd530c9`) is pushed and **UNMERGED** —
  raw evidence and sub-docs stay there; do not merge.
- **Next task — Windows build check (#43 §G / #23 exit criteria).** User will
  build Windows from `feature/linux-port` to confirm the app remains usable.
  #23 and #43 are **In progress**; do not start Linux performance work until
  that is settled. (CI already builds/tests Windows; local Windows build/run
  is the open item.)
- **Then — Tauri performance, issue #55 (Backlog, M, P1):** replace polling
  with push-based cwd and file-mtime tracking. Baseline idle **171–180
  req/min** (cwd 117/min — one focused terminal at 500 ms, not per terminal;
  mtime 54–63/min — 3 file-backed editors at 3 s). Refactor **1.5–2.5
  dev-days**; target ≥90% fewer steady-state requests. Design/evidence on the
  research branch: `47-ipc.md`, `52-performance.md`; profile runner
  `experiments/tauri-profile/tools/session_profile.py`. Watch stale/closed
  terminal ids, the own-save vs external-change race, and event coalescing.
- **After #55 — #42 DnD race fix:** `App.jsx` async read-before-drag-start and
  drop/layout race; scoped 1.5–2 dev-days; re-run real Nemo drops. Housekeeping:
  stale `docs/linux.md` "the new one exits with code 1" is wrong — shortcut
  registration failure is fatal only on Windows.
- **Board:** #44–#52 Done/closed; #23/#43 In progress; #55 Backlog; #42
  Backlog; #53 Backlog; #6/#17 Blocked; other tasks unchanged.
- **Post-decision note:** GTK 3 WebKitGTK is capped at ~60 fps (WebKit bugs
  199376 / 330539; NVIDIA vblank fallback is a fixed 60 Hz timer), so Tauri
  measured 62 fps vs Electron 144 fps on the 144 Hz panel. Electron is
  Wayland-native since 38.2. User chose not to reopen; Wayland remains out of
  scope (app refuses it; #28). Earlier zero-rAF/1 Hz collapses were a local
  llama-server GPU-contention confound and are withdrawn; memory is a
  tie-breaker only. See DECISION.md.
- **Optional first check from the decision:** user-session GPU-contention
  check (normal launch, with/without the local LLM loaded) if sluggishness
  recurs; not required before #55.
- **Current app facts (unchanged):** #16 + #30 accepted (`2723ef8` /
  `211ad30`, not merged to `main`); `cargo test` 141 passed, `npm test` 358
  passed / 25 files; `npm run build` OK; CI green on both OSes at `08827cf`;
  Linux artifacts deb ≈9.42 MiB, AppImage ≈91.65 MiB. Fresh-install default
  config change is #53.
- **Environment:** Linux Mint 27 (Ubuntu 26.04), glibc 2.43, X11/Cinnamon,
  NVIDIA RTX 3090, panel 2560×1440 @144 Hz; only bash/sh/dash. Live config
  `~/.config/com.flexterm.app/config.json`; old Tauri/Electron dirs are
  read-only migration sources. Alt+` is held by whichever `flexterm` runs —
  quit it before launching another; identify windows by PID, never by title.
  Build deps: `build-essential pkg-config libwebkit2gtk-4.1-dev
  libxkbcommon-dev libsoup-3.0-dev libayatana-appindicator3-dev libxdo-dev
  libssl-dev librsvg2-dev patchelf`.
- **Cleanup state:** no app/Electron/llama processes running; stuck X11
  pointer grab cleared. The clipboard was overwritten by a research test
  (last test value `restored-by-test`; later user copies replaced it). No user
  config touched (all research runs used isolated `/tmp` configs). Research
  evidence lives only on `research/electron-return-44`.
- **Open user decisions elsewhere:** Wayland stance (refused; native Wayland
  would be new scope), updater/signing (parked), fresh-install defaults (TBD
  in #53). Windows x64 parity remains in scope.
