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
  #33/#35 (Backlog), #34 feature (Backlog), **#36** Linux instant quake
  toggle (Done).
- **#25, #26, #27 and #28 are Done** — accepted and committed on
  `feature/linux-port` (`be450a2`, `91e0f6d`, `8381baa`, `920d5c6`; not merged
  to `main` per the branch rule). #28 delivered: Linux-only Wayland session
  refusal (`XDG_SESSION_TYPE=wayland` → exit 1, stderr + `FATAL:` in `app.log`,
  no window), `linux-ksni` tray backend (target-gated Linux `tauri` feature;
  `ksni 0.3.9`), with panel icon, physical left-click toggle/focus and
  Show/Hide, Settings, Quit menu; plus verified hidden start, `--toggle`,
  bounds persistence and frameless/skip-taskbar. More detail in PROGRESS
  (user acceptance 2026-12-25).
- **#36 Linux instant quake toggle** — accepted and committed on
  `feature/linux-port` as `570bcd3` (`src-tauri/src/window/quake.rs`; board
  **Done**). The old `slide()` (9 frames × 16.667 ms, hide only after the
  loop) is gone on Linux: `instant()` sets size/position, shows, focuses,
  and defers EWMH activation to a `quake-activate` worker (synchronous
  retries blocked the main loop); hide is immediate. Hide latency fell from
  ~163 ms to ~10–27 ms (show ~19–26 ms unchanged); first-show focus works
  with no WARN lines. Windows keeps the original 9-frame slide
  (`slide_animated()`, cfg-gated, not built here).
- **#29 Linux clipboard + file-manager commands** — accepted and committed
  on `feature/linux-port` as `3bc4106` (not merged to `main` per the branch
  rule; board **Done**). Delivered in 3 delegated pieces, each verified by
  the lead: (P1) Linux clipboard read/write via arboard (X11,
  process-wide handle, 3 s detached-worker bound; renderer copy native-first
  with `navigator.clipboard` fallback); (P2) FileManager1 `ShowItems`/
  `ShowFolders` over D-Bus with `xdg-open` fallback (5 s bound;
  `FLEXTERM_FILEMANAGER_FORCE_XDG_OPEN` forces the fallback); (P3)
  platform-appropriate labels (`Open in File Manager` / `Reveal … in File
  Manager` on Linux; Windows strings unchanged). Final totals: `cargo test`
  **132 passed**, `npm test` **358 passed**, `cargo check --all-targets`
  clean, `npm run build` exit 0 → release binary +
  `FlexClaude Terminal_1.0.0_amd64.deb` (9.41 MiB). Live X11 checks passed
  (xsel ↔ IPC, in-app copy/paste, dead-owner timeout 3.012 s, Nemo open/reveal
  incl. non-ASCII/space path and fallback). Full detail in PROGRESS.
- **WebGL dev opt-in — accepted and committed as `e42c264`** (no
  board issue). Linux WebGL was never broken: WebKitGTK 2.52 gives WebGL2
  and wry enables it; dev used the DOM renderer only by the deliberate
  `!import.meta.env.DEV` gate (pilot screenshots). Dev now accepts
  `--webgl` / `FLEXTERM_WEBGL=1` (Rust forwards `window.__FLEXTERM_WEBGL__`
  via an initialization script); release always uses WebGL. Verified live
  both ways + `npm test` 358 + `npm run build` exit 0. See PROGRESS.
- **Next step:** **#30** packaging/CI
  (also needs rebrand **#16**), then the Linux bugs **#33** (dropdown
  contrast) and **#35** (font-size spinners), then **#34** (priority TBD).
- **Environment:** Linux Mint 27 (Ubuntu 26.04), kernel 7.0.0-56, X11/Cinnamon,
  NVIDIA driver 620.73.04 running and matching. Only bash/sh/dash installed —
  no zsh/fish. The user's Tauri config is migrated (`migratedFrom:
  flexclaude-terminal`); `~/.config/flexclaude-terminal/config.json` is only
  the migration source and is untouched. The global ``Alt+` `` quake hotkey is held by
  whichever instance of this project is running — quit any running instance
  before launching another, or the new one exits 1.
- **Dev profile:** `[profile.dev] debug = 0` (2026-12-25 storage cleanup;
  see PROGRESS). First debug build is cold; backtraces/`gdb` lose file:line
  — use `--config profile.dev.debug=1` for a one-off native session.
  tauri-pilot is unaffected (gated on `debug_assertions`).
- **Windows pre-check (no Windows toolchain here):** the
  `x86_64-pc-windows-msvc` Rust target is installed. `cargo check --target
  x86_64-pc-windows-msvc` compiles all Windows dependencies, then stops in
  the app build script because `tauri-winres` needs `llvm-rc` (not installed).
  In a scratch copy with only that resource step skipped, `--all-targets`
  (tests included) passed cleanly after P1. No link/resource embedding
  exercised; a real Windows build + test is still pending. Linux-only deps
  (`arboard`, `zbus`, `linux-ksni`) are target-gated, so the Windows
  dependency graph is unchanged. #29's Windows diff: read path untouched,
  copy is now native-first via a new Win32 write command with web fallback
  — compile-audited only (no Windows run here); P2's Windows diff is
  comments/stub gating only.
- **Build prerequisites (reinstall if the dist-upgrade removes them):**
  `build-essential pkg-config libwebkit2gtk-4.1-dev libxkbcommon-dev
  libsoup-3.0-dev libayatana-appindicator3-dev libxdo-dev libssl-dev
  librsvg2-dev patchelf`. A missing `ayatana-appindicator3-0.1` aborts
  `npm run build` with "Can't detect any appindicator library".
- **Known edges:** Powerline prompt glyphs render as missing-font boxes in
  xterm — **expected**, the user's own prompt/default font settings (user
  confirmed 2026-12-25), not a bug. Linux quake toggle is instant (no
  slide) by design: Muffin clamps managed windows to the work area, so
  re-enabling a slide would need a bigger change (deferred). Quake heights
  below ~42% floor at 600 px (pre-existing, not fixed by #36: 30/40% → 600,
  50% → 720, 60% → 864). GNOME needs an AppIndicator/KStatusNotifier
  extension for the tray (non-fatal by design). zsh/fish are not installed
  here; `/etc/shells` extras are dash/rbash. Shells are interactive
  non-login. Unix reaper limits: no `setsid`/daemonized children, no
  other-user (`sudo`) children, no sweep on crash/force-kill (#31). Cinnamon's
  `<Alt>Above_Tab` switch-group is displaced while the app runs (the app grabs
  Alt+` as the quake hotkey; it returns when the app exits). Windows not
  built here (cfg-audited only). #29 edges: clipboard timeout leaves the
  detached worker holding the clipboard mutex until arboard finishes (~4 s),
  so a quick second read can queue; clipboard contents are owned by the app
  while it runs (no manager fallback on quit). Without FileManager1/no session
  bus, reveal silently degrades to opening the parent folder; `xdg-open` is
  spawn-only (missing handler not detected) and a late D-Bus completion can
  open a second window after the fallback. `run_with_timeout` is duplicated in
  `files.rs`/`clipboard.rs` (small cleanup candidate).
