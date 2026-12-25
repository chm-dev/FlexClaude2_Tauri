# Handoff

Last updated: 2026-12-25. Health snapshot only — the board (https://github.com/users/chm-dev/projects/3) is the source of truth; see `AGENTS.md` § Board workflow for how to pick up work.

- **Branch `feature/linux-port`** — #16 + #30 accepted, committed as
  `2723ef8` / `211ad30` (pushed; not merged to `main`; board Done).
  Also Done here: #25–#29, #36 (instant Linux quake toggle), WebGL dev
  opt-in (`e42c264`). Umbrella #23 "Linux port: full implementation" is
  In progress.
- **User test task [#43](https://github.com/chm-dev/FlexTerm/issues/43)**
  (In progress, assigned to chm-dev) holds the acceptance checklist.
  CI is green on both OSes in three consecutive runs (`51791206245`,
  `51792581043`, `51820703726`; HEAD `08827cf`). **Lead-verified
  2026-12-25 (non-sudo/non-visual):** CI artifacts in
  `/tmp/flexterm-ci-43/` (sha256 in PROGRESS.md) — deb control/deps,
  desktop entry (`desktop-file-validate` OK, Toggle action, Keywords,
  512px icon), AppImage bundles WebKitGTK/GTK/libsoup (`ldd` resolves
  inside the AppDir), NSIS `FlexTerm_1.0.0_x64-setup.exe` (only
  `flexterm.exe`, no updater); both CI Linux binaries cap at
  `GLIBC_2.39`; Wayland refusal PASS on the CI binary (exit 1, `FATAL`
  in `app.log`); live CI-binary launch also PASS after the user quit
  the local instance: window/tray, `--toggle` hide+show, `--toggle`
  with no instance starts visible, clean quit, config restored.
**§A deb PASS** (user-confirmed; `dpkg -V` clean, installed binary `GLIBC_2.39`); **§B clean-startup PASS** (fresh-dir migration verified: log lines, `migratedFrom`, 6 history files, old dirs untouched; fresh-install defaults also PASS (no old dirs, defaults,
  bounds-only `config.json`, no migration lines); backups in
`~/flexterm-backups/`). **Remaining — user only:** clean-machine check (Ubuntu 24.04/Mint 22.3 — no container runtime here), Windows
build (§G; required before merging to `main`). Fresh-install default-config change → **#53** (Backlog, minor).
  **#42** root cause found 2026-12-25 (async read before drag-start
  race in `App.jsx`); fix deferred to its own task (PROGRESS.md).
  `docs/ci.md` edit uncommitted (this push).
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
  previous Tauri config is absent/corrupt; never overwrites an existing
  new config. Internal ids deliberately kept: `flexclaude.editor.*`
  command ids and the `flexclaudeFileBacked` context key. Live-verified:
  title `FlexTerm`, `WM_CLASS` `flexterm`/`Flexterm`, D-Bus
  `com.flexterm.app.SingleInstance`, fresh `~/.config/com.flexterm.app`
  received the old config + 6 history files, old dir byte-identical,
  `--toggle` hides/shows one process. Old config state is disposable.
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
  `--appimage-extract-and-run`. Local artifacts: deb ≈9.42 MiB,
  AppImage ≈91.65 MiB, plain binary `src-tauri/target/release/flexterm`;
  CI run `51791206245` artifacts: `flexterm-linux-ubuntu-24.04`
  (97,803,821 bytes) and `flexterm-windows-nsis` (6,055,447 bytes).
- **Evidence totals:** `cargo test` **141 passed** (132 → +9 migration),
  also 141 under Rust 1.95.0; `npm test` **358 passed, 25 files**;
  `cargo check --all-targets` clean; `npm run build` exit 0 (both bundles).
- **Next step:** finish **#43**'s remaining user items (CI `.deb`
  install + visual checks, AppImage, clean-machine/glibc check,
  Windows build from this branch — required before merging to `main`,
  only when the user asks), then #42, then #33/#35, then #34.
  Research umbrella **#44** (Blocked, sub-issues #45–#51) is filed;
  pick up #46 first. Web research via harness search tools
  (`AGENTS.md` § Research); no app launches until the user clears the
  current instance.
- **Environment:** Linux Mint 27 (Ubuntu 26.04), glibc 2.43, X11/Cinnamon,
  NVIDIA 620.73.04; only bash/sh/dash — no zsh/fish. Live config:
  `~/.config/com.flexterm.app/config.json` (Windows:
  `%APPDATA%\com.flexterm.app\config.json`); previous-Tauri and Electron
  dirs are read-only migration sources. Global ``Alt+` `` is held by
  whichever `flexterm` instance runs — quit it before launching another,
  or the new one exits 1. `xdotool 3.20160805.1` installed (dev-only
  verification). **Never select/close windows by title** — Nemo/velocitty
  windows are also titled "FlexTerm"; identify by PID (`xdotool search
  --pid` / `_NET_WM_PID`). **Caveat (2026-12-25):** `pgrep -a flexterm`
  misses an instance launched via a long-named symlink (`~/Desktop/Link
  to flexterm` — `comm` truncated to 15 chars); use `pgrep -f flexterm`
  or a `/proc/*/exe` scan. `WM_CLASS` follows the launch name.
- **Dev profile:** `[profile.dev] debug = 0` — first debug build is cold; backtraces/`gdb` lose file:line — use `--config profile.dev.debug=1` for a one-off native session; tauri-pilot unaffected.
- **Windows status:** no Windows toolchain here (scratch-copy `cargo check --target x86_64-pc-windows-msvc --all-targets` exit 0; cross-check stops at `tauri-winres` `llvm-rc` on Linux). **CI has since
  built + tested Windows** (tests + NSIS); a local Windows run/install
  is still a #43 item.
- **Build prerequisites (reinstall if a dist-upgrade removes them):**
  `build-essential pkg-config libwebkit2gtk-4.1-dev libxkbcommon-dev
  libsoup-3.0-dev libayatana-appindicator3-dev libxdo-dev libssl-dev
  librsvg2-dev patchelf`. A missing `ayatana-appindicator3-0.1` aborts
  `npm run build` ("Can't detect any appindicator library"); the
  AppImage build downloads `linuxdeploy`/`AppRun` (network needed).
- **Known edges / risks:** CI is green after two Windows-only test fixes
  (`f0b7d1c`, `60d5786`); NSIS path assumption held. First run under the
  new identifier: `startup:`/`job:` log lines in `setup()` run before
  `Config::load` creates the config dir, so a genuinely fresh dir fails
  with `app.log unwritable … No such file or directory` on stderr;
  migration still works, log starts at `config: loaded from defaults`
  (candidate cleanup, not a regression). Wayland refused (exit 1, no
  window) by design; GNOME needs an AppIndicator/KStatusNotifier tray
  extension (non-fatal). Quake instant by design; heights below ~42%
  floor at 600 px. Powerline glyph boxes are font settings, not a bug.
  Clipboard timeout can queue a quick second read; reveal without
  FileManager1 opens the parent folder. Native file drag-and-drop from
  Nemo is flaky (#42; root cause known — async read before drag-start
  race — fix deferred to its own task).
  Updater parked (`docs/ci.md`, `docs/linux.md`).
