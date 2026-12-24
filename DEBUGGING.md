# Debugging

On-demand reference for driving and debugging the app — not auto-loaded. Read
this when you need tauri-pilot, release-build CDP, or live app checks. Project
rules and the toolchain live in `AGENTS.md`.

## tauri-pilot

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
