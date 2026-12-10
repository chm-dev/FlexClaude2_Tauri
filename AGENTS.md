# FlexClaude2_RUST

Port of the Electron app **flexclaude-terminal** (`C:\dev\AI\FlexClaude2`) to **Tauri v2 / Rust**, Windows x64.

## Workflow

1. **Read `HANDOFF.md` first.** It holds the current state, progress and next steps.
2. **Update `HANDOFF.md`** when you finish a step and before ending a session.
3. Keep this file for information that stays true across sessions. Progress and status do not belong here.

## Documents

| File | Use |
|---|---|
| `HANDOFF.md` | Current state and next steps |
| `PORTING_PLAN.md` | **The plan. Follow it.** Design: §2, §3; milestones: §7; risks: §8; layout: §9 |


## Rules

- Treat `C:\dev\AI\FlexClaude2` as **read-only**. Where a document disagrees with its source, the source wins.
- The user's packaged Electron app (`FlexClaude Terminal.exe`) may be running, with its own `cmd.exe`/`conhost.exe` children. Stop only processes you started, by process id.
- Ask before committing.
- `_orphan_backup\` holds system-repair backups: keep, never commit.

## Decisions

- Tauri v2; reuse the React renderer. IPC goes through a shim that recreates `window.electronAPI` (plan §3.2).
- **Opaque window, no acrylic or Mica** (user decision). The Electron app's `acrylic: true` never did anything.
- PTY: `portable-pty` 0.9.0, **vendored and patched** (below).

## Pitfalls

### PTY

- Vendor into `src-tauri/vendor/portable-pty`, wire with `[patch.crates-io]`, record in `PATCHES.md`:
  - P1 `src/win/psuedocon.rs`: remove `PSUEDOCONSOLE_INHERIT_CURSOR` from the `CreatePseudoConsole` flags. Otherwise ConPTY sends `ESC[6n` and stalls until answered.
  - P2 `src/win/mod.rs`, `WinChildKiller::kill`: branches are inverted; `res != 0` is success.
- The reader gets **no EOF when the shell exits**. Sequence: waiter thread `wait()` → drop master → drain reader to EOF → then send exit. Last output can arrive after `wait()` returns.
- Take `clone_killer()` before moving the child into the waiter. Never hold a lock on the child across `wait()`.
- Close = drop the master, `kill()` as backup.

### IPC contract (from the Electron source)

- Commands always resolve to `{success, ...}` / `{success:false, error}`; never reject (`saveLayout` has no `.catch`).
- Layout is a **JSON object**, not a string: `save_layout(layoutJson)`; `load_layout` returns it as `layoutJson`, and omits the key when nothing is stored.
- `get_available_shells` returns `shells` as an **ordered array**; the fallback shell depends on order. Ids: `cmd`, `powershell` (pwsh), `wps` (Windows PowerShell), `wsl`.
- `create_terminal` on an existing id returns `existed: true` and must not spawn again.

### Tauri build / assets

- `custom-protocol` is **not** a default feature of `tauri` 2.x. Without it,
  `tauri-macros` treats every build as dev (`cfg!(not(feature = "custom-protocol"))`),
  embeds **no** frontend, and navigates to `build.devUrl` → blank window
  (`chrome-error://chromewebdata/`) when Vite is not running. Build shippable
  binaries with `npm run build` (`tauri build`) or
  `cargo build --release --features custom-protocol`. Never hardcode the
  feature in Cargo.toml — it would break `tauri dev`/HMR.

### Tauri window

- `dragDropEnabled: false`, or HTML5 drag-and-drop (the layout UI) silently dies.
- Set `zoomHotkeysEnabled: false` and `browserAcceleratorKeys: false`.
- CSS `-webkit-app-region: drag` may not work; fallback is `data-tauri-drag-region` + `core:window:allow-start-dragging`.

## Toolchain (installed; do not reinstall or repair)

- Rust 1.100.1 `x86_64-pc-windows-msvc`; cargo is in `%USERPROFILE%\.cargo\bin` (add to `PATH` in a new shell).
- VS Build Tools 2022 (MSVC 14.44), Windows SDK 10.0.26100.0, WebView2 158, Node 24.22, Git 2.42.

## Machine notes

- `git` may refuse to run in `C:\dev\AI\FlexClaude2` ("dubious ownership": different Windows user). Read the files directly; ask before changing git config.
- `cmd.exe` autoruns Clink here, so its startup output is noisy.
- Run PTY test programs with a time limit and redirect output to a file; a hung one piped to `Out-String` shows nothing.
- The user's existing Electron settings and layout are in `%APPDATA%\flexclaude-terminal\config.json`.
