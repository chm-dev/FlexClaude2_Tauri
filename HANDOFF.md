# Handoff

Last updated: 2026-12-25. Health snapshot only — the board
(https://github.com/users/chm-dev/projects/3) is the source of truth for task
state; see `AGENTS.md` § Board workflow for how to pick up work.

- **Branch: `feature/linux-port`** — the whole Linux port lives on this branch;
  `main` stays free of Linux work (`main` is at `f6545db`). Board: umbrella **#23**
  "Linux port: full implementation" (In progress), sub-issues #25–#30, research
  **#32** (Done).
- **#25 (compile gate + shortcut reachability) is Done** — accepted after the
  post-reboot retest; committed on `feature/linux-port` at `be450a2` (not merged
  to `main`). On Mint 27 / Ubuntu 26.04: `cargo check --all-targets` clean,
  tests green, `npm run build` → release binary + `FlexClaude Terminal_1.0.0_amd64.deb`;
  app starts and renders (Monaco + flexlayout). Terminal panes still show
  "No valid shell configuration found" — expected until **#27**.
- **#26 (Unix PTY lifecycle + SessionReaper) is Done** — accepted by the user
  (no separate test needed: Rust-side only, verified by suite + review), committed
  and pushed on `feature/linux-port` as `91e0f6d` (not merged to `main` per the
  branch rule; issue closed). Files: `src-tauri/src/job.rs`, `lib.rs`, `state.rs`,
  `pty/session.rs`, `Cargo.toml`, `Cargo.lock` (+ docs). What it does:
  - Unix `Job` is a cooperative **SessionReaper** (`job.rs`): registry of shell
    session id (setsid → pid) + `/proc/<pid>/stat` starttime; `kill_session`
    SIGKILLs every process in the session (scans `/proc/[0-9]*/stat` field 6,
    up to 4 rescan passes, pid-reuse guard re-checked each pass); entries are
    removed only by `kill_all` at app exit.
  - App exit paths (`WindowEvent::Destroyed` with no windows,
    `ExitRequested`, `Exit`) now do cwd capture → `terminals.close_all()` →
    `Job::kill_all()` → config flush; startup logs
    `job: Unix session reaper ready (cooperative /proc SIGKILL)`.
  - Unix PTY reader polls a dup of the master fd + a wakeup socket; the owner
    wakes it when the waiter reports shell exit (`ChildExited`, sent after
    `exit_code` is stored) or on `Close`. Master EOF/EIO only stops reading
    the master — the **wake is the exit trigger**, so the exit event carries the
    real code. On wake with the master still open, a bounded drain (75 ms /
    256 KiB) delivers buffered final output, then the reader stops; a flooding
    background survivor cannot block the exit, and survivors are not killed
    when the shell exits.
  - Unix `Terminal::close` kills its own session via the reaper (portable-pty
    killer only as fallback when registration failed / no job);
    `TERM=xterm-256color`, `COLORTERM=truecolor`; shells are interactive
    non-login (no `-l`; Linux shell list is #27).
  - **Verified:** `cargo check --all-targets` clean; `cargo test` **99 passed**
    (84 baseline + 15 new; repeated 3+ times by implementers, reviewer and
    lead; targeted reruns); no leaked test processes; `npm run build` →
    release binary + deb (8.57 MiB); release binary `--hidden` smoke-test
    starts alive, logs the reaper line and creates the tray (config restored).
    Adversarial review in two read-only rounds: no blockers; the Major
    (exit_code lost via the EIO race) and Minor findings (fork between scan and
    kill; `Exit` arm skipped `close_all`) were fixed and re-reviewed. Windows
    is cfg-audited only — no Windows target on this machine.
  - **Cooperative limits (documented in `job.rs`):** cannot kill
    setsid/daemonized children, cannot signal another user's process (`sudo`
    child; EPERM ignored), no sweep on crash/force-kill (post-v1 #31). A tree
    forking through all 4 passes can leave a child for the next sweep; output
    beyond the 75 ms / 256 KiB drain budget is dropped when a survivor floods
    the tty.
  - **Not yet live-tested in the app UI** because terminal panes cannot spawn
    until #27. End-to-end terminal test comes with #27.
- **#27 (shell detection, `/proc` cwd, POSIX path gates, Electron config
  migration) is the next item — picked up in the same session as #26.**
  Terminal panes still show "No valid shell configuration found" until it lands.
- **Environment:** Linux Mint 27 (Ubuntu 26.04), kernel 7.0.0-56, X11/Cinnamon,
  NVIDIA driver 620.73.04 running and matching. Only bash/sh/dash installed —
  no zsh/fish on this machine (tests use bash; skip or add zsh/fish when
  available).
- **Build prerequisites (reinstall if the dist-upgrade removes them):**
  `build-essential pkg-config libwebkit2gtk-4.1-dev libxkbcommon-dev
  libsoup-3.0-dev libayatana-appindicator3-dev libxdo-dev libssl-dev
  librsvg2-dev patchelf`. A missing `ayatana-appindicator3-0.1` aborts
  `npm run build` with "Can't detect any appindicator library".
- **Next step:** implement **#27** (shell detection, `/proc` cwd, POSIX path
  gates, Electron config migration) — that is what makes Linux terminals spawn
  in the app and gives the user the first end-to-end testable handover. Then
  #28/#29 → #30 (#30 also needs rebrand #16). Order: #27 → (#28, #29) → #30. Do
  not merge Linux work to `main` until the user asks.
- **Known edges:** tray click (`linux-ksni`), Wayland refusal and bounds
  verification are #28; clipboard + file-manager commands are #29;
  packaging/CI is #30. Cinnamon's `<Alt>Above_Tab` switch-group is displaced
  while the app runs (the app grabs Alt+` as the quake hotkey; it returns
  when the app exits).
- No app instance is running; the test config was restored after verification.
