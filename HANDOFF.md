# Handoff

Last updated: 2026-12-24. Health snapshot only — the board
(https://github.com/users/chm-dev/projects/3) is the source of truth for task
state; see `AGENTS.md` § Board workflow for how to pick up work.

- On `main`. 341 vitest tests pass; `npm run build` passes (Windows release exe
  + NSIS bundle). **The crate does not yet compile on Linux** — that is issue
  #25, the first Linux step.
- Windows backlog: bugs 1–12 fixed/accepted; Bug 13 + Features 1–14 are board
  issues #1–#15 (Backlog; #6 Blocked on a user decision).
- **Rebrand #16 pending** — it changes the identifier → config dir, the
  single-instance D-Bus name, and the `.desktop` file. Land it **before** Linux
  packaging (#30).
- **Linux port (new direction):** the compatibility audit for #23 is **done and
  handed over** (#23 In review; audit comment on the issue). Sub-issues
  **#25–#30** (compile gate → PTY/reaper → shells/cwd/migration → X11 UX/tray →
  clipboard/files → packaging/CI) plus post-v1 follow-up **#31** are on the
  board (Backlog, sized). Full findings + decisions: the #23 audit comment.
- **Next step:** pick up **#25** (Linux compile gate + reachability invariant)
  in a dedicated clear session — M size, dedicated branch. Don't start Linux
  work outside a clear session. Windows backlog items (#1–#15) remain available
  if that order is preferred.
- Known edges: first-run `Alt+\`` grab vs the WM switcher is unverified (record
  the result in #23); Wayland sessions are refused (X11-only for now);
  clipboard write on WebKitGTK is unverified.
- Uncommitted: `PROGRESS.md`, `HANDOFF.md`, and a pre-existing `package.json`
  `allowScripts` change. Commit only after user acceptance.