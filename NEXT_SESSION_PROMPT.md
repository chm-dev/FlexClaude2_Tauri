# Next Session Prompt — FlexClaude2 Rust/Tauri Port

Copy everything below the line into the new session.

---

You are starting a new project: porting an existing Electron desktop app to Rust using Tauri v2. All development environment prerequisites are ALREADY installed and verified — do not reinstall or repair anything; just build.

## Context from previous session (already done — do not redo)

- **Source app**: `C:\dev\AI\FlexClaude2` — a git repo for **flexclaude-terminal v1.0.0**, an Electron 28.2 desktop app (a terminal/Claude-code manager). Key facts:
  - Main process: `src/main.js`; renderer is React 18.2 + Vite 5 (entry `index.html`, `vite.config.js`)
  - Notable dependencies: `@lydell/node-pty` (native PTY — the main porting challenge), `@xterm/xterm` + addon-fit + addon-webgl (terminal UI), `monaco-editor` + `@monaco-editor/react`, `@fortune-sheet/react` (spreadsheets), `flexlayout-react` (layout manager), `electron-store` (settings persistence), `ws` (devDependency), `sass`
  - Packaging: electron-builder; docs already in repo: `README.md`, `AGENTS.md`, `ARCHITECTURE_SUMMARY.md`, `project-prompt.md`
- **Target workspace**: `C:\dev\AI\FlexClaude2_RUST` — exists but has no git repo yet. It contains a `_orphan_backup\` folder (system-repair backups, keep but gitignore it — not project code).
- **Toolchain (verified working end-to-end with a test cargo build)**:
  - Rust 1.100.1 stable, target `x86_64-pc-windows-msvc` (cargo/rustc live in `%USERPROFILE%\.cargo\bin`; open a NEW shell for PATH, or call them by full path)
  - VS Build Tools 2022 (17.14) + VCTools workload: MSVC 14.44 (`cl.exe`, `link.exe`), `vcvars64.bat` at `C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat`
  - Windows SDK 10.0.26100.0 at `C:\Program Files (x86)\Windows Kits\10` (kernel32.lib, UCRT)
  - CMake + Ninja bundled with VS (`...\BuildTools\Common7\IDE\CommonExtensions\Microsoft\CMake\...`)
  - WebView2 Runtime 158 installed (required by Tauri)
  - Git 2.42, Node.js 24.22 available
- **Framework decision (already made)**: Tauri v2. Rationale: the existing React/xterm.js/Monaco frontend can be reused almost verbatim inside the Tauri WebView; only the Node/Electron backend logic gets rewritten in Rust.
- A previous session also repaired ~25 dead Windows Installer registrations from an old VS install that blocked the toolchain install; all backups are in `_orphan_backup\`. Nothing more is needed there.

## Your tasks, in order

1. **Create the workspace/repo**: `git init` in `C:\dev\AI\FlexClaude2_RUST`, add a sensible `.gitignore` (Rust `target/`, node_modules, and `_orphan_backup/`), make an initial commit.

2. **Primary analysis of the Electron app** (read-only; do not modify `C:\dev\AI\FlexClaude2`): analyze `src/main.js`, any `preload` scripts, the renderer structure under `src/`, the full IPC surface (ipcMain.handle / ipcRenderer.invoke / webContents.send usage), native module usage (node-pty, ws servers, file system access), electron-store keys/settings, build/packaging config (electron-builder), and the existing docs (`ARCHITECTURE_SUMMARY.md`, `README.md`, `AGENTS.md`). Produce a structured analysis: feature list, IPC channel inventory, native-dependency inventory, data/settings inventory, window/lifecycle behavior.

3. **Spawn a subagent to produce the porting plan.** Use the subagent tool with `agent: general` and model `opencode/deepseek-v4.1-flash-free` (DeepSeek V4 Flash Free). The subagent starts with fresh context — include the ENTIRE analysis from step 2, the toolchain facts above, and the Tauri v2 decision in its prompt. Ask it to deliver a detailed porting plan covering:
   - Architecture mapping (Electron main process → Rust/Tauri core; IPC → Tauri commands/events)
   - Per-feature migration table (feature → Electron mechanism → Tauri/Rust equivalent → effort/risk)
   - Crate choices for the hard parts: PTY (`portable-pty` or similar), settings store (`tauri-plugin-store` or serde/JSON in Rust), WebSocket if needed (`tokio-tungstenite`), filesystem/dialog/tray/single-instance plugins
   - Frontend reuse strategy (what stays as-is: xterm.js, Monaco, React; what changes: IPC bridge layer, build tooling from electron-builder to Tauri bundling)
   - Phased milestones (walking skeleton first: window + one PTY terminal streaming to xterm.js, then incrementally more features)
   - Risks and mitigations (node-pty API differences, Windows console/ConPTY quirks, xterm addon compatibility in WebView2)

4. **Save the plan**: write the final plan to `PORTING_PLAN.md` in the repo root (`C:\dev\AI\FlexClaude2_RUST`). Review it yourself for accuracy before saving; fix anything the subagent got wrong (e.g., outdated Tauri v2 APIs — verify against current Tauri v2 docs with websearch/webfetch if unsure). Commit the plan.

Do NOT scaffold the Tauri app yet — that happens after the plan is approved by the user. End your response by presenting a short summary of the plan and asking the user to review `PORTING_PLAN.md`.