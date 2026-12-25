# Handoff

Last updated: 2026-12-25. Health snapshot only — the board
(https://github.com/users/chm-dev/projects/3) is the source of truth for task
state; see `AGENTS.md` § Board workflow for how to pick up work.

- **Branch: `feature/linux-port`** — the whole Linux port lives on this branch;
  `main` stays free of Linux work so Windows sessions on `main` stay on the
  Windows backlog (`main` is still at `f6545db`). The board has **#23 "Linux
  port: full implementation"** as the umbrella (In progress) with sub-issues
  #25–#30; the research deliverable is **#32 (Done)** — audit, decisions and
  Alt+` findings. #25 code + docs are committed up to `75b1e04`.
- **#25 (compile gate + shortcut reachability) is Done** — user accepted the
  post-reboot retest ("All works", 2026-12-25). Code is on `feature/linux-port`
  as `9f649a3` (not merged to `main`, per the branch rule). On Mint 27 /
  Ubuntu 26.04: `cargo check --all-targets` clean, `cargo test` **84 passed**,
  `npm run build` → release binary + `FlexClaude Terminal_1.0.0_amd64.deb`; app
  starts and renders (Monaco + flexlayout). Terminal panes still show "No valid
  shell configuration found" — expected until #27.
- **Alt+` fix is committed on `feature/linux-port` as `9f649a3`** (accepted
  after retest). Two layers:
  1. **Focusing** — tao's `set_focus` is denied by Muffin's focus-stealing
     prevention after the upgrade (window maps unfocused, gets
     `_NET_WM_STATE_DEMANDS_ATTENTION`). New Linux-only
     `src-tauri/src/window/activate.rs` sends EWMH `_NET_ACTIVE_WINDOW`
     (target XID in the event window field, source 2, CurrentTime) with a
     round-trip after flush (fire-and-forget lost it). Wired into the toggle
     show/visible-unfocused/plain paths, single-instance restore and startup
     show (worker thread).
  2. **Hiding (post-reboot user report: "hotkey only shows or focuses, never
     hides")** — after an EWMH activation the GTK `WindowEvent::Focused(true)`
     can lag seconds behind the WM or be missed while the main loop is busy;
     `state.focused` stayed stale-false, so every press re-took the "visible
     but unfocused → focus" branch. The toggle now decides from the WM's own
     `_NET_ACTIVE_WINDOW` (`activate::is_active`; event state is the fallback),
     skips the redundant end-of-slide activation when already active (it made
     Muffin bounce focus), and the end of the slide re-checks the generation
     before clearing `animating`/activating/hiding so a stale show thread can
     neither re-show nor clear a newer slide's flag.
  - Verified live (release + debug, X11): hidden→show+focus, next press hides;
    visible/unfocused→focus, next press hides (`state_focused=false` with
    `x_active=true` → hide); `--toggle` and normal startup focus. 84 tests,
    `cargo check --all-targets`, `npm run build` (binary + deb) all pass.
  - Files: `Cargo.toml`, `Cargo.lock`, `lib.rs`, `window/mod.rs`,
    `window/quake.rs`, new `window/activate.rs` (Linux-only deps
    `gtk`/`gdkx11` 0.19, `x11rb` 0.13, already locked via
    wry/global-hotkey). Windows paths unchanged; Windows build not run here.
- **Environment:** Linux Mint 27 (Ubuntu 26.04), kernel 7.0.0-56, X11/Cinnamon,
  NVIDIA driver **620.73.04** running and matching after the reboot. The earlier
  "Could not create GBM EGL display: EGL_NOT_INITIALIZED" was the pending
  NVIDIA driver update (loaded module 595.112.07 vs userspace 620.73.04), not
  the app; after reboot no `WEBKIT_DISABLE_DMABUF_RENDERER` is needed.
- **Next step:** pick up **#26** (Unix PTY lifecycle + SessionReaper). Order:
  #26 → #27 → (#28, #29) → #30; #30 also needs rebrand #16. Do not merge Linux
  work to `main` until the user asks.
- **Build prerequisites (Mint 27 / Ubuntu 26.04):** the dist-upgrade removed all
  C `-dev` packages. Installed now: `build-essential pkg-config
  libwebkit2gtk-4.1-dev libxkbcommon-dev libsoup-3.0-dev
  libayatana-appindicator3-dev libxdo-dev libssl-dev librsvg2-dev patchelf`.
  If they disappear again, reinstall that list first — `npm run build` aborts
  with "Can't detect any appindicator library" when `ayatana-appindicator3-0.1`
  is missing.
- Known edges: Linux shell detection / `/proc` cwd / config migration are #27;
  Unix PTY exit trigger + process reaping are #26 (the Unix `Job` is an inert
  stub); tray click (`linux-ksni`) and Wayland refusal are #28; clipboard +
  file-manager commands are #29; packaging/CI are #30. Cinnamon's
  `<Alt>Above_Tab` switch-group is displaced while the app runs (the app grabs
  Alt+` as the quake hotkey; it returns when the app exits).
- No app instance is running; the test config was restored after verification.
