# Handoff

Last updated: 2026-12-26. Health snapshot only — the board (https://github.com/users/chm-dev/projects/3) is the source of truth; see `AGENTS.md` § Board workflow for how to pick up work.

- **Linux port complete, accepted, and merged.** #23 (Linux port: full
  implementation) and #43 (user acceptance tests) are **Done/closed** — the
  user accepted the handover, closing the last #23 exit criterion (the Windows
  build from `feature/linux-port`, #43 §G). All #23 subtasks Done (#25–#30,
  #32–#36, #42). `feature/linux-port` is merged into `main` and pushed.
- **Next (board):** **#55** — Tauri perf: push-based cwd + file-mtime tracking
  (M, P1, Backlog). Baseline idle 171–180 req/min; target ≥90% fewer; 1.5–2.5
  dev-days. Design on research branch `47-ipc.md` / `52-performance.md`; cwd
  mechanism not pre-selected (watcher vs OSC 7 vs hybrid). Then **#53**
  (fresh-install defaults, S, Backlog).
- **#44 decision context:** stay on Tauri (accepted 2026-12-25; docs in
  `docs/research/electron-return/`, research branch `research/electron-return-44`
  unmerged); GTK 3 WebKitGTK ~60 fps cap (WebKit 199376/330539) is known and
  accepted; Wayland remains out of scope (#28 refuses it).
- **Environment:** Linux Mint 27 / Ubuntu 26.04, glibc 2.43, X11/Cinnamon,
  RTX 3090, 2560×1440 @144 Hz; bash/sh/dash. Live config
  `~/.config/com.flexterm.app/config.json`; old Tauri/Electron dirs are
  read-only migration sources. Alt+` belongs to the running `flexterm` —
  quit it before launching another; identify windows by PID, never by title.
  Build deps: build-essential pkg-config libwebkit2gtk-4.1-dev
  libxkbcommon-dev libsoup-3.0-dev libayatana-appindicator3-dev libxdo-dev
  libssl-dev librsvg2-dev patchelf.
- **Cleanup state:** no flexterm/Xephyr/metacity/Nemo test processes left; all
  verification used isolated `/tmp` configs and did not touch the live config
  or clipboard. Test files remain in `/tmp/flexterm-dnd-test` and
  `/tmp/flexterm-x77` (safe to delete).
- **Open user decisions elsewhere:** Wayland stance (refused), updater/signing
  (parked), fresh-install defaults (#53). Windows x64 parity is now accepted.