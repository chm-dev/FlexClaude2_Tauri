# Handoff

Last updated: 2026-12-26 (later). Health snapshot only — the board (https://github.com/users/chm-dev/projects/3) is the source of truth; see `AGENTS.md` § Board workflow for how to pick up work.

- **#23 Linux port is In Review, assigned chm-dev.** All #23 subtasks are Done
  (#33 and #35 accepted; #42 accepted after the follow-up below). Code
  commits `9a4a5dd` and `bc3af6c` on `feature/linux-port`. **The only open
  #23 exit criterion is the Windows build from this branch** (#43 §G; #43 is
  In Review).
- **Final fix batch:**
  - #33: dark `color-scheme` + select/option styling — closed selects are
    readable on WebKitGTK; the open list follows the desktop GTK theme
    (dark with a dark GTK theme, readable otherwise). No custom dropdown.
  - #35: Settings font-size field is `type="text"` + `inputMode="numeric"` —
    no native number spinners; typed values still clamp on commit.
  - #42: native file drop now mirrors the FlexLayout drag synchronously on
    `tauri://drag-enter`, validates the read in parallel, primes the drop,
    and guards `_onDragCancel` (new `src/platform/fileDrag.js` + tests). The
    first pass still let WebKitGTK's DOM `dragleave` cancel the mirror
    (FlexLayout's glass kept its HTML5 drag listeners and `_dragDepth` was
    unseeded); `bc3af6c` removes those listeners and installs a
    default-preventing guard. **User-verified in Xephyr: slow and fast drops
    everywhere work every time, no placement timeout.**
- **Verification:** `cargo test` 141 passed; `npm test` 384 passed / 26 files;
  `npm run build` OK; live checks in nested Xephyr/metacity with isolated
  `/tmp` configs. Windows build not run here; Windows parity is still the
  open acceptance item.
- **Board:** #33, #35, #42 **Done**; #23 In Review (assigned `chm-dev`);
  #43 In Review (Windows build §G); #44–#52 Done; #55, #53 Backlog;
  #6/#17 Blocked. `In review` stays (awaiting user test); `Parked` is
  temporary reordering only.
- **Next after Windows acceptance:** #55 (Backlog, M, P1) — Tauri perf push-based cwd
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
  or clipboard. Test files remain in `/tmp/flexterm-dnd-test` and
  `/tmp/flexterm-x77` (safe to delete).
- **Open user decisions elsewhere:** Wayland stance (refused), updater/signing
  (parked), fresh-install defaults (#53), Windows build/run acceptance (#43).
  Windows x64 parity remains in scope.
