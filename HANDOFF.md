# Handoff

Last updated: 2026-12-25 (late). Health snapshot only — the board (https://github.com/users/chm-dev/projects/3) is the source of truth; see `AGENTS.md` § Board workflow for how to pick up work.

- **#44 ACCEPTED — stay on Tauri (no Electron return).** User accepted
  2026-12-25; final docs on `feature/linux-port`:
  `docs/research/electron-return/{FINAL_REPORT.md,DECISION.md}`; synthesis:
  https://github.com/chm-dev/FlexTerm/issues/44#issuecomment-8077487147.
  **#44 and #45–#52 are closed Done.** Research branch
  `research/electron-return-44` (tree `dd530c9`) is pushed and **UNMERGED** —
  raw evidence and sub-docs stay there; do not merge.
- **Current focus — finish the Linux port first (#23 In progress).** User
  changed course on 2026-12-25: remaining minor Linux bugs come before any
  performance work; **CWD/perf (#55) comes after the port**. #43 acceptance
  tests are temporarily **Parked** (the Windows build/run check is still open
  under #43). Known Backlog loose ends: #42 DnD race, #33 Linux dropdowns,
  #35 native spinners; #53 fresh-install defaults. The board is authoritative
  for the exact remaining set.
- **After the port — #55 (Backlog, M, P1):** Tauri perf — push-based cwd and
  file-mtime tracking. Baseline idle **171–180 req/min** (cwd 117/min, one
  focused terminal at 500 ms; mtime 54–63/min, three file-backed editors at
  3 s). Refactor **1.5–2.5 dev-days**; target ≥90% fewer steady-state requests.
  **cwd mechanism is not pre-selected:** investigate/decide at task start
  between backend watcher for all shells (user's lean, if measured clean/free)
  vs OSC 7 hooks for bash/zsh/fish with watcher fallback vs hybrid. File-mtime
  uses a backend registry / change-only push. Design/evidence on research
  branch: `47-ipc.md`, `52-performance.md`; profile runner
  `experiments/tauri-profile/tools/session_profile.py`. Watch stale/closed
  terminal ids, the own-save vs external-change race, and event coalescing.
- **Board:** #23 In progress; #43 Parked; #44–#52 Done; #55, #42, #33, #35,
  #53 in Backlog; #6/#17 Blocked; other tasks unchanged. **`In review` stays**
  (handed over, awaiting user test). **New `Parked` column:** temporary
  short-term reordering only, not a gate — return items to Backlog/In progress
  when resumed; `Blocked` remains the gate column. `AGENTS.md` § Board workflow
  updated.
- **#44 decision context:** GTK 3 WebKitGTK ~60 fps cap (WebKit bugs 199376 /
  330539; Tauri 62 fps vs Electron 144 fps on the 144 Hz panel); Electron is
  Wayland-native since 38.2. User chose not to reopen; Wayland remains out of
  scope (app refuses it; #28). Earlier zero-rAF/1 Hz collapses were a local
  llama-server GPU-contention confound and are withdrawn; memory is a
  tie-breaker only. Full detail in DECISION.md / research branch.
- **Housekeeping for later:** fix stale `docs/linux.md` "the new one exits with
  code 1" — shortcut registration failure is fatal only on Windows; keep #6
  Windows-only `where` in backlog; optional normal-session GPU-contention
  check if sluggishness recurs.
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
  in #53), Windows build/run acceptance (#43, parked for now). Windows x64
  parity remains in scope.
