# FlexClaude2_RUST

Port of the Electron app **flexclaude-terminal** (`C:\dev\AI\FlexClaude2`) to **Tauri v2 / Rust**, Windows x64.

## Workflow

1. **Read `HANDOFF.md` first.** Small by design (keep it under 100–120 lines): current state, next steps, known edges — only what the next session needs. It is forward-looking, not an archive.
2. **Log progress in `PROGRESS.md`** — the big chronological record (newest first): evidence, implementation mechanics, verified records, findings. This is the only place history is written. Sessions read it only when they need the why or the proof.
3. **Update both when you finish a step**, before ending a session: write the detail of what was done into `PROGRESS.md`, then rewrite `HANDOFF.md` to reflect the new current state and next steps. Superseded or redundant information is simply removed from HANDOFF — PROGRESS.md already holds the history, so nothing has to be carried over.
4. Keep this file for information that stays true across sessions. Progress and status do not belong here.

## Documents

| File | Use |
|---|---|
| `HANDOFF.md` | Small: current state + next steps only. Keep ≤ ~120 lines |
| `PROGRESS.md` | Full chronological log — evidence, mechanics, findings, decision records. Read on demand |
| `BACKLOG.md` | Bugs + feature-request backlog captured from the user. Raw list, not prioritised. |
| `archive/PORTING_PLAN.md` | Archived porting plan (port complete; app moved beyond the Electron source). Reference only — decision log D1–D26, design rationale, risk register. |

## Rules

- Treat `C:\dev\AI\FlexClaude2` as **read-only**. Where a document disagrees with its source, the source wins.
- A `flexclaude-terminal` process is most likely a running instance of **this project** (dev or a built/release exe); the user no longer runs the old Electron app, and the process name is shared by both. Stop only processes you started, by process id.
- **Commit workflow (changed 2026-12-23):** the AI performs the commit, but only *after* handover and the user's test acceptance of that handover. Never commit before the user has accepted. Before handover, run `npm run build` (the full Tauri build — frontend + Rust release binary + bundle) and confirm it succeeds; a failing build blocks handover.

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

### Tauri IPC performance

- `tauri::ipc::Channel` with raw bytes (`Channel<Response>`) is the **slow**
  path for byte streaming: payloads travel as JSON arrays of byte literals —
  inline via `eval` under 1 KiB, through a fetch round-trip above it
  (`MAX_RAW_DIRECT_EXECUTE_THRESHOLD`; the fetch response re-serializes the
  same way, tauri 2.13 `ipc/channel.rs` + `ipc/protocol.rs`). For
  high-frequency byte streams (PTY output) use base64 in a `Channel<String>`
  and decode with `Uint8Array.fromBase64`.
- Never gate a flush on "idle" for interactive streams: flush as soon as the
  backlog drains. A 50 ms idle wait made typing echo visibly laggy.

### Tauri build / assets

- `custom-protocol` is **not** a default feature of `tauri` 2.x. Without it,
  `tauri-macros` treats every build as dev (`cfg!(not(feature = "custom-protocol"))`),
  embeds **no** frontend, and navigates to `build.devUrl` → blank window
  (`chrome-error://chromewebdata/`) when Vite is not running. Build shippable
  binaries with `npm run build` (`tauri build`) or
  `cargo build --release --features tauri/custom-protocol` — the bare
  `--features custom-protocol` fails ("the package does not contain this
  feature"): the feature lives on the `tauri` package, and cargo only
  accepts `package/feature` syntax for direct dependencies (verified
  2026-12-13). Never hardcode the feature in Cargo.toml — it would break
  `tauri dev`/HMR.
- `tauri-codegen` caches embedded assets as brotli under content-hash names
  and never rewrites an existing cache file; an interrupted build can leave a
  0-byte entry that later builds reuse, so the chunk fails to decompress at
  runtime and Tauri serves the index.html fallback for a .js URL
  (`SyntaxError: Unexpected token '<'`). `src-tauri/build.rs` self-heals by
  deleting 0-byte entries before codegen; if one still serves HTML, delete
  `target/release/build/<pkg>/*/out/tauri-codegen-assets` and rebuild.
- An interrupted build can likewise leave a **0-byte cargo artifact**
  (`.rmeta`/`.rlib`) with a "fresh" fingerprint; a later crate that depends on
  it fails with `E0463: can't find crate for <name>` (hit via `cookie`'s
  `pub use time;`, 2026-12-14). Fix: `cargo clean -p <pkg> --profile release`
  for the package in the error — plain `cargo clean -p` only cleans debug.

### Vite dev server

- Its in-memory transform cache can hold a *parseable but runtime-broken*
  intermediate transform from rapid successive edits; the page then keeps
  re-fetching the stale `?t=<mtime>` module URL and every PTY chunk throws
  (`ReferenceError` against a `Component.jsx?t=…` URL) while the file on disk
  is provably clean — terminal looks dead (no echo, stranded cursor). If the
  app misbehaves in a way the source cannot explain: restart the dev server.
- Pilot log timestamps are UTC; local time is UTC+1.

### Tauri window

- `dragDropEnabled: false`, or HTML5 drag-and-drop (the layout UI) silently dies.
- Set `zoomHotkeysEnabled: false` and `browserAcceleratorKeys: false`.
- CSS `-webkit-app-region: drag` may not work; fallback is `data-tauri-drag-region` + `core:window:allow-start-dragging`.

## Debugging with tauri-pilot

`tauri-pilot` is a UI-automation bridge wired into debug builds so you can inspect
and drive the running app instead of guessing. The plugin (`tauri-plugin-pilot`
0.8.2) is registered behind `cfg(debug_assertions)` in `lib.rs` and opens a named
pipe; `pilot:default` is in `capabilities/default.json`. Release builds compile it
to a no-op.

- **CLI**: `tauri-pilot.exe` in `%USERPROFILE%\.cargo\bin`
  (`cargo install tauri-pilot-cli`). Prepend that dir to `PATH` in a non-interactive
  shell, same as `cargo`.
- **Use it**: run the app with `npm run dev`, then in a second shell run
  `tauri-pilot <command>`. The CLI auto-discovers the running debug instance via
  `%LOCALAPPDATA%\tauri-pilot\instances\com.example.flexclaude-terminal.json`; no
  flags needed while exactly one debug instance runs.
- **Inspect / act**: `ping`, `state`, `snapshot -i` (accessibility tree with `@ref`s),
  `click`/`fill`/`press`/`drag`, `eval "<js>"`, `assert`, `logs --level error`,
  `screenshot`; `diff -i` shows only what changed.
- **`ipc <command>` is the standout**: it calls a Tauri command directly, so you can
  verify the IPC contract (`{success,...}`, layout as an object, shell order,
  `existed:true`) with no clicking. e.g. `tauri-pilot ipc get_available_shells`.
  Use `ipc --json` for raw output: the text mode renders a command's own
  `error` key (`{success:false, error}`) as "✗ unknown error".
- FlexLayout's tab drag is mouse-event based (`DragDrop.ts`), and pilot's
  `drag` emits both the mouse and HTML5 DnD families — it reorders tabs for
  real. A bare `MouseEvent('click')` via `eval` does *not* switch tabs; use
  pilot's `click` (full pointer/mouse sequence).
- **MCP**: `tauri-pilot mcp` serves the same tools over stdio (namespaced `pilot.*`)
  for agents with native MCP support.
- **Limitation**: terminal *content* is ConPTY, not DOM — `snapshot`/`eval` see
  the xterm DOM, not the buffer. Verify a shell end-to-end by typing a command
  with a filesystem side effect (`echo hi>...`) and checking the file.
  `press` drops standalone shifted characters (enigo 0.6.1 bug): use
  `press "shift+x"` for `X`; unshifted keys and combos are fine.
- `press`/`type` need **OS window focus**: `SetForegroundWindow` P/Invoke on
  the app window (and a short sleep) before sending. Key names are literal
  (`.` works; `period`/`dot`/`fullstop` are rejected). With multiple tabs the
  `Terminal input` snapshot refs are ambiguous — confirm which terminal you
  are typing into vs reading (buffer content, `cursorY`) before drawing
  conclusions.
- `type` can transpose adjacent characters (`LIVENESS-B` arrived as
  `LIENESS-B`). For liveness/capture checks prefer
  `ipc write_terminal --args '{"terminalId":…,"data":"echo MARK\r\n"}'`
  (bypasses enigo), or accept transposition variants when matching.
- Full command reference: `tauri-pilot --help` or the
  [README](https://github.com/mpiton/tauri-pilot).

## Debugging release builds

Release builds compile `tauri-plugin-pilot` to a no-op and have no devtools,
so inspect them with WebView2's CDP: launch with
`WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS='--remote-debugging-port=9222
--remote-allow-origins=*'` and talk to `http://127.0.0.1:9222/json` over a
WebSocket (Node 24 global `WebSocket`). Type into terminals with CDP `char`
key events plus a final `char '\r'` for Enter — `keyDown` events drop the
space key and mangle shifted chars. `window.__TAURI__` is not exposed in
release, so renderer-side `invoke` is unreachable from eval.

## Toolchain (installed; do not reinstall or repair)

- Rust 1.100.1 `x86_64-pc-windows-msvc`; cargo is in `%USERPROFILE%\.cargo\bin` (add to `PATH` in a new shell).
- VS Build Tools 2022 (MSVC 14.44), Windows SDK 10.0.26100.0, WebView2 158, Node 24.22, Git 2.42.

## Machine notes

- `git` may refuse to run in `C:\dev\AI\FlexClaude2` ("dubious ownership": different Windows user). Read the files directly; ask before changing git config.
- `cmd.exe` autoruns Clink here, so its startup output is noisy.
- Run PTY test programs with a time limit and redirect output to a file; a hung one piped to `Out-String` shows nothing.
- The user's existing Electron settings and layout are in `%APPDATA%\flexclaude-terminal\config.json`.
- The global ``Alt+` `` quake hotkey is held by whichever instance of **this project** is running (dev or a built/release exe — both are named `flexclaude-terminal`; the user no longer runs the old Electron app). Quake-shortcut registration failure is **fatal** (alert + exit 1 before the window is built, deliberate 2026-12-13 decision — a skip-taskbar quake with a dead shortcut is unreachable), so quit any running instance before launching another, or the new one exits with code 1.
