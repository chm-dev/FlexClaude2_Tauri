# Handoff

Last updated: 2026-12-25. Health snapshot only — the board
(https://github.com/users/chm-dev/projects/3) is the source of truth for task
state; see `AGENTS.md` § Board workflow for how to pick up work.

- **Branch: `feature/linux-port`** — the whole Linux port lives on this one
  branch; `main` is deliberately kept free of Linux work so Windows sessions
  on `main` stay on the Windows backlog. The #23 audit docs were committed here
  (`f288d1c`); `main` remains at `f6545db`.
- **#25 (Linux compile gate + shortcut reachability) is implemented, built,
  smoke-tested and committed on this branch** at the user's request before a
  reboot. #25 stays In review until the user's post-reboot test; do not merge
  to `main`.
  - `cargo check --all-targets` clean; `cargo test` 84 passed on Linux.
  - `npm run build` produces `src-tauri/target/release/flexclaude-terminal` and
    `src-tauri/target/release/bundle/deb/FlexClaude Terminal_1.0.0_amd64.deb`.
  - Live on X11/Cinnamon: app renders (Monaco + flexlayout). Terminal panes
    show "Terminal failed to start — No valid shell configuration found" —
    expected, Linux shells are #27.
  - Alt+`: with the key free the Tauri grab wins and toggles; while another
    client holds Alt+`, registration fails with "HotKey already registered"
    and the Linux build stays reachable (WARN + force-show, even with
    `--hidden`). `./flexclaude-terminal --toggle` as a second launch toggles
    the window via D-Bus (single-instance callback logs the args).
  - Windows paths are cfg-gated with identical semantics, but the Windows
    build was not run here — run `cargo build` + `cargo test` on Windows
    before merging.
- **Build prerequisite on this machine:** `npm run build` aborts at bundling
  with "Can't detect any appindicator library" unless `pkg-config` can see
  `ayatana-appindicator3-0.1`. `libayatana-appindicator3-dev` is not installed
  and this session has no sudo; the build was verified with the dev package's
  `.pc` files extracted under `/tmp/flexterm-deps` and
  `PKG_CONFIG_PATH=<root>/usr/lib/x86_64-linux-gnu/pkgconfig:<root>/usr/share/pkgconfig npm run build`.
  For plain `npm run build`, install `libayatana-appindicator3-dev` (apt pulls
  the three `.pc` deps). The rest of the audit's dep list was not needed for
  check/test/release or the deb bundle.
- **Next step:** after #25 acceptance, commit it on `feature/linux-port`, then
  pick up **#26** (Unix PTY lifecycle + SessionReaper). Order: #26 → #27 →
  (#28, #29) → #30; #30 also needs rebrand #16. Do not merge Linux work to
  `main` until the user asks.
- Known edges: Linux shell detection / `/proc` cwd / config migration are #27;
  Unix PTY exit trigger + process reaping are #26 (the current Unix `Job` is a
  no-op stub); tray click (`linux-ksni`) and Wayland refusal are #28;
  clipboard + file-manager commands are #29; packaging/CI are #30.
- Stop any running release instance before launching another (the verification
  instance will be gone after the reboot). `package.json`'s pre-existing
  `allowScripts` change is committed separately on this branch.
