# Handoff

Last updated: 2026-12-26. Health snapshot only — the board (https://github.com/users/chm-dev/projects/3) is the source of truth; see `AGENTS.md` § Board workflow for how to pick up work.

- **#23 Linux port is handed over — In Review, assigned chm-dev.** All open
  #23 subtasks (#33, #35, #42) are fixed and handed over with it. Code
  commit `9a4a5dd` on `feature/linux-port` (docs update follows). **Before
  merge to `main`: user acceptance + the Windows build from this branch**
  (the #23 exit criterion; #43 §G is the check).
- **Handed-over fixes (commit `9a4a5dd`):**
  - #33: dark `color-scheme` + select/option styling — closed selects are
    readable on WebKitGTK; the open list follows the desktop GTK theme
    (dark with a dark GTK theme, readable otherwise). No custom dropdown.
  - #35: Settings font-size field is `type="text"` + `inputMode="numeric"` —
    no native number spinners; typed values still clamp on commit.
  - #42: native file drop now mirrors the FlexLayout drag synchronously on
    `tauri://drag-enter`, validates the read in parallel, primes the drop,
    and guards `_onDragCancel` (new `src/platform/fileDrag.js` + 23 tests).
    Verified live: 9/9 fast/slow Nemo→layout drops opened the right file.
- **Verification:** `cargo test` 141 passed; `npm test` 381 passed / 26 files;
  `npm run build` OK; live checks in nested Xephyr/metacity with isolated
  `/tmp` configs (Settings dropdowns/spinners, Nemo drops). Windows build not
  run here; Windows parity is still the open acceptance item.
- **Board:** #23, #33, #35, #42 **In Review** (#23 assigned `chm-dev`);
  #43 Parked (acceptance incl. Windows build §G); #44–#52 Done;
  #55, #53 Backlog; #6/#17 Blocked. `In review` stays (awaiting user test);
  `Parked` is temporary reordering only.
- **Next after acceptance:** #55 (Backlog, M, P1) — Tauri perf push-based cwd
  and file-mtime tracking (baseline idle 171–180 req/min; target ≥90% fewer;
  1.5–2.5 dev-days). Design on research branch `47-ipc.md` /
  `52-performance.md`; cwd mechanism not pre-selected (watcher vs OSC 7 vs
  hybrid). Then #53.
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
  or clipboard. Test files remain in `/tmp/flexterm-dnd-test` (safe to delete).
- **Open user decisions elsewhere:** Wayland stance (refused), updater/signing
  (parked), fresh-install defaults (#53), Windows build/run acceptance (#43).
  Windows x64 parity remains in scope.
