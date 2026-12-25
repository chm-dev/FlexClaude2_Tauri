# Handoff

Last updated: 2026-12-25. Health snapshot only — the board
(https://github.com/users/chm-dev/projects/3) is the source of truth for task
state; see `AGENTS.md` § Board workflow for how to pick up work.

- **Branch `feature/linux-port`** — the whole Linux port lives on this branch;
  `main` stays free of Linux work (`main` at `f6545db`). **#28** was evaluated
  on `feature/linux-port-muse-glimmer` (small model muse-glimmer, effort
  xhigh), accepted by the user and merged back (fast-forward); the evaluation
  branch was deleted. Board: umbrella **#23** "Linux port: full implementation"
  (In progress), sub-issues #25–#30, research **#32** (Done), Linux bugs
  #33/#35 (Backlog), #34 feature (Backlog), **#36** slide clamp (Backlog).
- **#25, #26, #27 and #28 are Done** — accepted and committed on
  `feature/linux-port` (`be450a2`, `91e0f6d`, `8381baa`, `920d5c6`; not merged
  to `main` per the branch rule). #28 delivered: Linux-only Wayland session
  refusal (`XDG_SESSION_TYPE=wayland` → exit 1, stderr + `FATAL:` in `app.log`,
  no window), `linux-ksni` tray backend (target-gated Linux `tauri` feature;
  `ksni 0.3.9`), with panel icon, physical left-click toggle/focus and
  Show/Hide, Settings, Quit menu; plus verified hidden start, `--toggle`,
  bounds persistence and frameless/skip-taskbar. More detail in PROGRESS
  (user acceptance 2026-12-25). Tests: `cargo check --all-targets` clean,
  `cargo test` **123 passed** (121 + 2 Wayland), `npm run build` → release
  binary + `FlexClaude Terminal_1.0.0_amd64.deb` (9.33 MiB).
- **Slide animation deferred to #36** (user decision, minor/mid priority):
  `quake::slide`'s 9× `set_position` over 150 ms is clamped by Muffin's
  work-area clamping on X11 — Y stayed 0 on show and hide (control tests:
  only override-redirect windows move off-screen). #28 exit criteria no longer
  block on the slide; the toggle itself works. **Do not claim the slide
  animates on Muffin.** #36: Backlog, enhancement + linux, Size M, sub-issue
  of umbrella #23.
- **Next step:** **#29** clipboard + file-manager commands → **#30**
  packaging/CI (also needs rebrand #16). #33 (dropdown contrast) and #35
  (font-size spinners) with the Linux UI work; #34 priority TBD; #36 is the
  deferred slide animation (Backlog).
- **Environment:** Linux Mint 27 (Ubuntu 26.04), kernel 7.0.0-56, X11/Cinnamon,
  NVIDIA driver 620.73.04 running and matching. Only bash/sh/dash installed —
  no zsh/fish. The user's Tauri config is migrated (`migratedFrom:
  flexclaude-terminal`); `~/.config/flexclaude-terminal/config.json` is only
  the migration source and is untouched. The global ``Alt+` `` quake hotkey is held by
  whichever instance of this project is running — quit any running instance
  before launching another, or the new one exits 1.
- **Windows pre-check (no Windows toolchain here):** the
  `x86_64-pc-windows-msvc` Rust target is installed. `cargo check --target
  x86_64-pc-windows-msvc` compiles all Windows dependencies, then stops in
  the app build script because `tauri-winres` needs `llvm-rc` (not installed).
  In a scratch copy with only that resource step skipped, `--all-targets`
  (tests included) passed cleanly. No link/resource embedding exercised; a
  real Windows build + test is still pending. `linux-ksni` is target-gated,
  so the Windows dependency graph is unchanged by #28.
- **Build prerequisites (reinstall if the dist-upgrade removes them):**
  `build-essential pkg-config libwebkit2gtk-4.1-dev libxkbcommon-dev
  libsoup-3.0-dev libayatana-appindicator3-dev libxdo-dev libssl-dev
  librsvg2-dev patchelf`. A missing `ayatana-appindicator3-0.1` aborts
  `npm run build` with "Can't detect any appindicator library".
- **Known edges:** Powerline prompt glyphs render as missing-font boxes in
  xterm — **expected**, the user's own prompt/default font settings (user
  confirmed 2026-12-25), not a bug. Muffin clamps the quake slide → #36.
  GNOME needs an AppIndicator/KStatusNotifier extension for the tray (non-fatal
  by design). "Open current path in Explorer" / reveal-in-file-manager still
  returns the Windows-only stub error until #29 (folder icon and path already
  show for POSIX cwds; visible label still says Explorer). zsh/fish are not
  installed here; `/etc/shells` extras are dash/rbash. Shells are interactive
  non-login. Unix reaper limits: no `setsid`/daemonized children, no
  other-user (`sudo`) children, no sweep on crash/force-kill (#31). Cinnamon's
  `<Alt>Above_Tab` switch-group is displaced while the app runs (the app grabs
  Alt+` as the quake hotkey; it returns when the app exits). Windows not
  built here (cfg-audited only).
