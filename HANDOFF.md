# Handoff

Last updated: 2026-12-25. Health snapshot only — the board
(https://github.com/users/chm-dev/projects/3) is the source of truth for task
state; see `AGENTS.md` § Board workflow for how to pick up work.

- **Branch `feature/linux-port`** — the whole Linux port lives on this branch;
  `main` stays free of Linux work (`main` is at `f6545db`). Board: umbrella **#23**
  "Linux port: full implementation" (In progress), sub-issues #25–#30, research
  **#32** (Done), plus the stand-alone general feature **#34**. New Linux bugs
  from the #27 retest, both Backlog and linked as sub-issues of #23: **#33**
  (dropdowns are white with white text) and **#35** (font-size setting draws
  native number spinners) — `bug` + `linux`.
- **#25, #26 and #27 are Done** — accepted and committed on `feature/linux-port`
  (`be450a2`, `91e0f6d`, `8381baa`; not merged to `main` per the branch rule).
  #27 delivered: Linux shells (bash/zsh/fish/sh defaults, `$SHELL` detected
  first, `/etc/shells` extras, pure PATH exec-bit scan), `/proc/<pid>/cwd` for
  every shell (no OSC 7 hooks on Unix), POSIX cwd gate, Electron config
  migration (`layout`/`shells` only, never bounds, `migratedFrom`), default
  layout no longer hardcodes `cmd`, platform-aware Explorer path gate via Vite
  `__APP_PLATFORM__` (build the renderer natively per OS), and `flush()`/writer
  lock ordering. Full detail in PROGRESS; user acceptance 2026-12-25 ("All
  tests passed": bash/sh/dash/rbash shells, status-bar cwd, split/new-tab cwd
  inheritance, restart retention, cleanup).
- **Next step:** **#28** (X11 tray `linux-ksni`, Wayland refusal, bounds) and
  **#29** (clipboard + file-manager commands; includes the Windows-only
  "Open current path in Explorer" / "Open File location" entry points and their
  label wording on Linux) → **#30** (packaging/CI; also needs rebrand #16).
  #33 (Linux dropdown contrast) and #35 (Linux font-size spinners) should be
  scheduled with the Linux UI work; #34 is cross-platform, priority TBD. Do not
  merge Linux work to `main` until the user asks.
- **Environment:** Linux Mint 27 (Ubuntu 26.04), kernel 7.0.0-56, X11/Cinnamon,
  NVIDIA driver 620.73.04 running and matching. Only bash/sh/dash installed —
  no zsh/fish. The user's Tauri config is migrated (`migratedFrom:
  flexclaude-terminal`); `~/.config/flexclaude-terminal/config.json` is only
  the migration source and is untouched.
- **Windows pre-check (no Windows toolchain here):** the `x86_64-pc-windows-msvc`
  Rust target is installed. Running `cargo check --target
  x86_64-pc-windows-msvc` from `src-tauri/` compiles all Windows dependencies,
  then stops in the app build script because `tauri-build` → `tauri-winres`
  needs `llvm-rc` (not installed; not in rustup `llvm-tools`). In a scratch copy
  with only that icon/manifest resource step skipped, `cargo check --target
  x86_64-pc-windows-msvc` and `--all-targets` (tests included) passed cleanly.
  No link/resource embedding was exercised; a real Windows build + test is
  still pending. Detail in PROGRESS.
- **Build prerequisites (reinstall if the dist-upgrade removes them):**
  `build-essential pkg-config libwebkit2gtk-4.1-dev libxkbcommon-dev
  libsoup-3.0-dev libayatana-appindicator3-dev libxdo-dev libssl-dev
  librsvg2-dev patchelf`. A missing `ayatana-appindicator3-0.1` aborts
  `npm run build` with "Can't detect any appindicator library".
- **Known edges:** "Open current path in Explorer" / reveal-in-file-manager
  still returns the Windows-only stub error until #29 (the folder icon and path
  already show for POSIX cwds; the visible label still says Explorer). Powerline
  prompt glyphs render as missing-font boxes in xterm (pre-existing font
  issue). zsh/fish are not installed here; `/etc/shells` extras are dash/rbash.
  Shells are interactive non-login. Unix reaper limits: no `setsid`/daemonized
  children, no other-user (`sudo`) children, no sweep on crash/force-kill
  (#31). Cinnamon's `<Alt>Above_Tab` switch-group is displaced while the app
  runs (the app grabs Alt+` as the quake hotkey; it returns when the app
  exits). Windows not built here (cfg-audited only).
