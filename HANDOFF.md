# Handoff

Last updated: 2026-12-25. Health snapshot only — the board
(https://github.com/users/chm-dev/projects/3) is the source of truth for task
state; see `AGENTS.md` § Board workflow for how to pick up work.

- **Branch `feature/linux-port`** — #16 + #30 accepted and committed on
  this branch as `2723ef8` / `211ad30` (pushed; not merged to `main`
  per the branch rule; board Done). Prior work is committed here and
  Done: #25–#29, #36 (instant Linux quake toggle) and the WebGL dev
  opt-in (`e42c264`). Umbrella #23 "Linux port: full implementation" is
  In progress.
- **User test task [#43](https://github.com/chm-dev/FlexTerm/issues/43)**
  (In progress, assigned to chm-dev) holds the acceptance checklist;
  #16/#30 were accepted on 2026-12-25 ("Ok commit and push everything")
  and committed. **CI is green on both OSes in run 51791206245** (Linux
  `.deb`+AppImage, Windows NSIS; two Windows-only test fixes `f0b7d1c`,
  `60d5786`). Remaining #43 items: CI artifacts, clean-machine check
  (Ubuntu 24.04/Mint 22.3, glibc 2.39), local Windows build — **next
  session remind the user and point to #43.** Bug **#42** (native file
  drop flaky, ~1 in 10–15; logs attached) is filed under #23 and
  independent of #16/#30, not yet investigated.
- **#16 FlexTerm rebrand (committed `2723ef8`).** Full cross-platform rename — this
  changed Windows identity too, it is not Windows-unchanged: `productName`
  FlexTerm, identifier `com.flexterm.app`, Cargo/`package.json` name
  `flexterm`, window title / tray tooltip / startup-error text / Wayland
  refusal → FlexTerm; `tauri.conf.json` targets stay `["nsis"]`.
  First-run migration in `config.rs` (9 new tests): on a genuine first run
  (no readable new `config.json`/`.bak`; an `app.log` alone counts) it
  copies the whole previous-Tauri document + `terminal-history/*.json`
  (only into an absent/empty history dir, never overwriting) from
  `com.example.flexclaude-terminal`, sets
  `migratedFrom: "com.example.flexclaude-terminal"`, and falls back to the
  Electron migration (`flexclaude-terminal`, layout/shells only) if the
  previous Tauri config is absent/corrupt. Never overwrites an existing
  new config. Internal ids deliberately kept: `flexclaude.editor.*`
  command ids and the `flexclaudeFileBacked` context key. Live-verified:
  title `FlexTerm`, `WM_CLASS` `flexterm`/`Flexterm`, process `flexterm`,
  D-Bus `com.flexterm.app.SingleInstance`, fresh
  `~/.config/com.flexterm.app` received the old config + 6 history files,
  old dir byte-identical, `--toggle` hides/shows one process. Old config
  state is disposable per the user — migration is a convenience.
- **#30 Linux packaging + CI (committed `211ad30`).** `tauri.linux.conf.json`
  now builds `["deb", "appimage"]` (Linux-only icon list incl. new
  `icons/512x512.png`, `bundle.linux.deb.desktopTemplate:
  "linux/flexterm.desktop"`); main `tauri.conf.json` untouched by
  packaging. New `.desktop` template (Handlebars; `StartupWMClass=
  flexterm`, `Actions=Toggle`, `Exec={{exec}} --toggle`),
  `docs/linux.md`, `docs/ci.md`, and `.github/workflows/ci.yml`
  (push/PR/manual; `windows-latest` + pinned `ubuntu-24.04`; Node 24,
  Rust 1.95.0, `rust-cache` on `src-tauri -> target`; `npm ci`, `npm
  test`, `cargo test --locked`, `cargo check --all-targets --locked`,
  `npm run build`; per-OS `upload-artifact@v7`). Cargo gains
  `rust-version = "1.95"`. Verified: `desktop-file-validate` exit 0;
  deb `Package: flex-term`, `Depends: libayatana-appindicator3-1,
  libwebkit2gtk-4.1-0, libgtk-3-0`; `gtk-launch FlexTerm` opened the
  2560×720 window and `--toggle` hid/showed it; AppImage runs directly.
  **Correction to #30's assumption:** the AppImage *does* bundle
  WebKitGTK/GTK (see `docs/linux.md`) — it still needs host base libs
  and FUSE 2 (`libfuse2`/`libfuse2t64`) to mount, or
  `--appimage-extract-and-run`. Artifacts: `FlexTerm_1.0.0_amd64.deb`
  ≈9.42 MiB, `FlexTerm_1.0.0_amd64.AppImage` ≈91.65 MiB, plain binary
  `src-tauri/target/release/flexterm`. CI run 51791206245 is green on both
  OSes; artifacts `flexterm-linux-ubuntu-24.04` (deb+AppImage) and
  `flexterm-windows-nsis`.
- **Evidence totals:** `cargo test` **141 passed** (132 → +9 migration),
  also 141 under Rust 1.95.0; `npm test` **358 passed, 25 files**;
  `cargo check --all-targets` clean; `npm run build` exit 0 (both
  bundles). Windows compile audit only (below).
- **Next step:** finish **#43**'s remaining items (CI artifacts,
  clean-machine/glibc check, Windows build from this branch — required
  before merging to `main`, only when the user asks), then #42, then
  #33/#35, then #34. Electron-return research umbrella **#44** (Blocked,
  sub-issues #45–#51) is filed; pick up #46 first. Web research via
  harness search tools (`AGENTS.md` § Research); no app launches until
  the user clears the current instance. `AGENTS.md` edit uncommitted.
- **Environment:** Linux Mint 27 (Ubuntu 26.04), glibc 2.43, X11/Cinnamon,
  NVIDIA 620.73.04; only bash/sh/dash — no zsh/fish. Live config now
  `~/.config/com.flexterm.app/config.json` (Windows:
  `%APPDATA%\com.flexterm.app\config.json`); previous-Tauri and Electron
  dirs are read-only migration sources. Process is now `flexterm` (old
  Electron name no longer used); global ``Alt+` `` is held by whichever
  `flexterm` instance runs — quit it before launching another, or the new
  one exits 1. `xdotool 3.20160805.1` is installed (dev-only verification
  tool). **Never select/close windows by title** — Nemo/velocitty windows
  on this machine are also titled "FlexTerm"; identify by PID
  (`xdotool search --pid` / `_NET_WM_PID`; main window is 2560×720).
  Default Rust 1.101.0; **1.95.0 is installed** for CI parity; Node
  v27.0.0-alpha locally (CI uses Node 24).
- **Dev profile:** `[profile.dev] debug = 0` — first debug build is cold;
  backtraces/`gdb` lose file:line — use `--config profile.dev.debug=1`
  for a one-off native session; tauri-pilot is unaffected.
- **Windows status:** no Windows toolchain here (pre-check was a scratch
  copy; `cargo check --target x86_64-pc-windows-msvc --all-targets` exit 0,
  direct cross-check stops at `tauri-winres` `llvm-rc` on Linux). **CI run
  51791206245 has since built + tested Windows** (tests + NSIS); a local
  Windows run/install is still a #43 item.
- **Build prerequisites (reinstall if a dist-upgrade removes them):**
  `build-essential pkg-config libwebkit2gtk-4.1-dev libxkbcommon-dev
  libsoup-3.0-dev libayatana-appindicator3-dev libxdo-dev libssl-dev
  librsvg2-dev patchelf`. A missing `ayatana-appindicator3-0.1` aborts
  `npm run build` with "Can't detect any appindicator library". The
  AppImage build downloads its `linuxdeploy`/`AppRun` tools (network needed).
- **Known edges / risks:** CI is green (run 51791206245) after two
  Windows-only test fixes (`f0b7d1c`, `60d5786`); the NSIS artifact path
  assumption held. First run under the new identifier: the
  `startup:`/`job:` log lines in `setup()` run before `Config::load`
  creates the config dir, so on a genuinely fresh dir they fail with
  `app.log unwritable (<dir>/app.log): No such file or directory` on
  stderr; migration and everything else still works, log starts at
  `config: loaded from defaults` (candidate cleanup, not a regression).
  Wayland sessions are refused (exit 1, no window) by design; GNOME
  needs an AppIndicator/KStatusNotifier extension for the tray
  (non-fatal). Quake is instant on Linux by design; heights below ~42%
  floor at 600 px. Powerline glyph boxes are the user's font settings,
  not a bug. Clipboard timeout can queue a quick second read; reveal
  without FileManager1 silently opens the parent folder. Native file
  drag-and-drop from Nemo is flaky (#42, found during acceptance testing,
  independent of #16/#30, not yet investigated). Updater is parked (see
  `docs/ci.md`, `docs/linux.md`).
