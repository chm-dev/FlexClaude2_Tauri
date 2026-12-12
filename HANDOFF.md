# Handoff

Last updated: 2026-12-12

## Current state

**M1 code is complete, compiles clean, and has been smoke-tested.** `cargo check`
and `cargo test` (5 tests) pass with no warnings; `npm run build:react`
succeeds; icons are generated. `npm run dev` was run and the app came up:
frameless window at 2560×720 (the resolved default bounds), a live
`cmd.exe /k` + `conhost.exe` pair, and the config written to
`%APPDATA%\com.example.flexclaude-terminal\config.json` with the Electron
`layout` migrated and `bounds` deliberately left at the default.

**Self-contained builds now exist and were verified by the user**
("working fine"): `npm run build` produces
`src-tauri\target\release\flexclaude-terminal.exe` (~12.5 MB, frontend
embedded) and the NSIS installer
`src-tauri\target\release\bundle\nsis\FlexClaude Terminal_1.0.0_x64-setup.exe`
(~5.3 MB). The blank-window problem that prompted this was the missing
`custom-protocol` feature — see the pitfall below and in `AGENTS.md`. The
graceful close path was also verified programmatically: `WM_CLOSE` on the
window ends the app and its `cmd.exe /k` child together, no orphans.

What exists:

| Piece | State |
|---|---|
| Renderer (`src/`) | copied verbatim from the Electron app; differs in `main.jsx` (+2 imports), `src/platform/`, and `TopBar.jsx`/`App.jsx`/`app.scss` where the window drag regions were removed (see "Window made immovable & unresizable" below) |
| `src/platform/electronAPICompat.js` | `window.electronAPI` over `invoke()`/`Channel`; `saveLayout`/`loadLayout` resolve locally until M2 |
| `src/platform/dragDropGuard.js` | file-drop navigation guard |
| `src-tauri` | `lib.rs`, `state.rs`, `commands/`, `pty/`, `shells.rs`, `config.rs`, `window/` |
| Vendored PTY | `portable-pty` 0.9.0 + P1/P2, documented in `PATCHES.md` |

## Window made immovable & unresizable — 2026-12-12

User request: the main window must not be movable or resizable by any *system*
default method. In-app resize/move may be added later, so the programmatic
window APIs are deliberately left working.

**What changed**

- `lib.rs`: `.resizable(true)` → `.resizable(false)`. This drops
  `WS_SIZEBOX`/`WS_THICKFRAME` from the HWND (tao `window_state.rs`
  `to_window_styles`), which (a) removes the drag-to-resize borders and
  (b) makes Windows refuse to Aero-Snap the window — Win+Arrow tiling and
  drag-to-edge both stop working, because snap keys off `WS_THICKFRAME`.
  Programmatic sizing is untouched: `set_inner_size`→`SetWindowPos` and
  `maximize()`→`ShowWindow(SW_MAXIMIZE)` never consult the resizable flag, so
  the setup-time bounds restore and the top-bar maximize button still work.
- Renderer: removed every `data-tauri-drag-region` — `TopBar.jsx` (`.top-bar`)
  and the `.drag-strip` element in `App.jsx` (it existed only as the
  hidden-top-bar drag region, plan §6.5), plus the now-dead `.drag-strip` SCSS
  and the inert `-webkit-app-region: drag` on `.top-bar` (`-webkit-app-region`
  is an Electron-only property and was already a no-op under WebView2; Tauri
  initiates drags solely via the attribute).
- `lib.rs` + new `window/no_maximize.rs`: **Win+Up no longer maximizes** the
  window (parity with the Electron app, which blocks Win+Up but still allows
  Win+Down minimize). The shell sends `WM_SYSCOMMAND`/`SC_MAXIMIZE` for Win+Up
  and tao forwards it to `DefWindowProc` (`event_loop.rs`, `WM_SYSCOMMAND` arm).
  `.maximizable(false)` would **not** work — it only drops `WS_MAXIMIZEBOX`
  (hiding the already-absent caption button); the shell ignores that for Win+Up.
  So the top-level HWND is subclassed with comctl32 `SetWindowSubclass` to
  swallow `SC_MAXIMIZE` and forward everything else via `DefSubclassProc`.
  comctl32 (not `SetWindowLongPtrW(GWLP_WNDPROC)`) is required because wry
  already subclasses this same window (`webview2` `parent_subclass_proc` resizes
  the WebView2 on `WM_SIZE`, moves focus on `WM_SETFOCUS`); replacing the WndProc
  pointer would clobber that. The subclass is also immune to tao rewriting
  `GWL_STYLE` on flag changes. The top-bar maximize button is unaffected — it
  goes through `ShowWindow`, not `WM_SYSCOMMAND`. New `windows` 0.62 dependency
  (same version tauri/tao use, so `WebviewWindow::hwnd()`'s `HWND` type matches)
  provides `SetWindowSubclass`/`DefSubclassProc`. Subclass id `WM_USER+0x100`
  (wry uses `WM_USER+0x64`/`+0x66`).

**Verified** via tauri-pilot against `npm run dev`: clean start, no console
errors, `document.querySelectorAll('[data-tauri-drag-region]').length === 0`,
saved bounds restored to size, and the maximize button still toggles
(2560×696 → 2560×1392 → back, `{success:true}`). The user's Electron app was
running the whole time and was not touched; the dev instance was killed
afterwards — no orphans.

**Left as-is / known edges**

- `core:window:allow-start-dragging` capability kept (currently unused — no
  element calls `startDragging`) so a future in-app drag handle can use it.
- `src/App.css` still contains a dead `-webkit-app-region: drag`, but nothing
  imports that file (Vite bundles only JS-imported CSS), so it has no effect.
  Left as found.
- Alt+Space → system menu is **left working, by user decision (2026-12-12)**:
  the Electron app and every other window the user checked expose it, so
  blocking it was judged not worth pursuing. (For the record: tao sets
  `WS_SYSMENU` unconditionally and forwards `WM_SYSCHAR` to `DefWindowProc`
  for exactly this — `event_loop.rs` "Alt+Space for window menu" — and
  `apply_diff` re-adds `WS_SYSMENU` on every flag change, so even a one-time
  style strip would not be durable. Win+Up `SC_MAXIMIZE` interception, added
  above, does *not* touch the menu itself.)
- Win+Down (minimize) is deliberately **not** blocked — matches Electron.

## Terminal search (Monaco-style find widget) — added 2026-12-12

The terminal module now has in-buffer search, styled and behaving like the
Monaco / VS Code find widget: a compact panel in the **upper-right corner** of
the terminal, opened with **Ctrl+F**.

**Implementation**

- Official `@xterm/addon-search` **0.15.0** — the last line compatible with
  `@xterm/xterm` 5.5.0 (0.16.0 targets xterm 6 and is not installed).
  `SearchAddon` is loaded in `TerminalComponent` alongside the fit/WebGL addons.
- `src/components/TerminalSearch.jsx` is the presentational widget (input,
  "X of Y" counter, `Aa` / `ab|` / `.*` toggles, ↑ ↓ and × buttons); all state
  and the actual `findNext`/`findPrevious` calls live in `TerminalComponent`.
- **Live search:** typing is debounced 120 ms then runs `findNext` with
  `decorations` enabled, which highlights every match and drives
  `onDidChangeResults` → `resultIndex`/`resultCount` for the counter.
- **Colours** mirror the editor find widget: current match
  `editor.findMatchBackground` `#515C6A`; other matches `#EA5C00` @ 33 % alpha
  pre-blended over the `#1e1e1e` background → `#623314`, because xterm
  decorations only accept opaque `#RRGGBB`. The overview-ruler colours are
  required by the addon's typings but xterm.js never draws an overview ruler.
- **Ctrl+F** is a document-level capture listener gated on
  `container.contains(document.activeElement)`, so several terminal tabs never
  fight over it; it prefills from a single-line selection, like Monaco.
- **Keys:** Enter / ↓ = next, Shift+Enter / ↑ = previous, Escape / × = close
  (clears decorations, refocuses the shell). Every manual navigation cancels the
  pending debounced search so it can't fire late and skip a match.
- **Invalid regex:** the addon throws while building the `RegExp`; `performSearch`
  catches it, clears the decorations and shows "No results" instead of crashing.

**Verified live (tauri-pilot)** against a running `npm run dev`: open + prefill,
incremental count, Enter/Shift+Enter navigation, all three toggles, invalid
regex, Escape and × close, reopen state, and the upper-right visual. No console
errors. Note: the terminal canvas reads black in `tauri-pilot screenshot` — that
is the usual WebGL-capture limitation, not a rendering regression.

**Caveats**

- The match count is capped at the addon's `highlightLimit` (1000).
- Search covers the active buffer (scrollback), as the addon does.

## Performance: the PTY data path (fixed 2026-12-10, evening)

**Symptom (user):** the Tauri terminal is "very laggy and slow"; the Electron
original is "splendid".

**Diagnosis — two causes, both verified in the tauri 2.13.0 source:**

1. *Coalescer idle wait.* The coalescer flushed only after 50 ms of silence
   or a 64 KiB batch. While typing or while output streams, chunks arrive
   faster than 50 ms apart, so **nothing was sent until the stream paused** —
   echo appeared in delayed bursts. (The plan had an 8 ms drain window, §2.3;
   the implemented idle wait was worse still.)
2. *Raw-bytes channel transport.* `Channel<Response>` with `Vec<u8>` is
   Tauri's **slow** path, not its fast one: payloads under 1 KiB are eval'd
   as `new Uint8Array([b0,b1,…]).buffer` — a JSON array of byte literals —
   and larger ones go through a fetch round-trip whose response is serialized
   the same way (`ipc/channel.rs`, `MAX_RAW_DIRECT_EXECUTE_THRESHOLD = 1024`;
   `ipc/protocol.rs:338` — the fetch command's response cannot use the
   channel path, so it falls back to `responder_eval` →
   `serde_json::to_string(Vec<u8>)`). A 64 KiB batch became a ~320 KB
   numeric-literal script that V8 parses one number at a time. Electron's
   `webContents.send` structured-clones the Buffer and pays none of this.
   This invalidates the plan's D5/R1 transport choice.

**Fix (this session):**

* Coalescer: blocking `recv()`, drain everything the reader queued (up to
  `MAX_BATCH`), **flush immediately** — zero added latency, bursts still
  merged into one message (strictly better than node-pty's per-chunk sends).
  `IDLE_TIMEOUT` removed; the thread no longer wakes 20×/s when idle either.
* Transport: `Channel<String>` carrying **base64** (new dependency
  `base64 = "0.22"`). Under 8 KiB it is a direct eval of one string literal;
  above that it still costs one fetch round-trip per flush, but the payload
  is a string, not a 65K-element numeric array.
* Renderer: `electronAPICompat.js` decodes with `Uint8Array.fromBase64`
  (native), with an `atob` loop fallback for older runtimes.
* Contract pinned by a new test, `flush_sends_the_batch_as_a_base64_string`.
  `cargo check` clean, `cargo test` 5/5, `npm run build:react` succeeds.

**Verified by the user (2026-12-10):** the terminal is no longer laggy;
console confirms the WebGL renderer loaded. Remaining known costs: batches
over 8 KiB of base64 still pay one fetch round-trip per flush (amortised
over 64 KiB; plan R1's "plan B" localhost WebSocket stays in reserve if M4's
throughput test ever disagrees). Also silenced the dev-only
`/favicon.ico` 404 with `<link rel="icon" href="data:,">` in `index.html`.

## Next steps

1. **Manual testing of M1 (plan §7).** Everything below needs a human at the
keyboard; nothing is blocked on code. No app instance is running. For a
self-contained run use `target\release\flexclaude-terminal.exe` (or the NSIS
installer); for development use `npm run dev` (remember the
`custom-protocol` pitfall — never judge the app by the debug exe alone).

Criteria 7 and 10 are already covered by unit tests
(`config::tests::rename_overwrites_an_existing_file`,
`pty::session::tests::clone_killer_kill_succeeds_and_terminates_the_child`),
and criterion 1's geometry was confirmed programmatically (window visible at
2560×720, frameless, no console). What is left is all observational:

1. Criteria 1–5, 8, 9, 11 of plan §7 — window look (no white flash, no
   taskbar entry), echo/ANSI, resize refit, `exit` closes the tab, no orphan
   `cmd.exe`/`OpenConsole.exe`/`conhost.exe` on the *graceful* path, four
   shells across 20 opens, `start /b ping -t localhost`, dragging with the top
   bar shown and hidden.
2. Then M2–M6 as in plan §7.

### Git state

Nothing from M1 is committed. `git status` shows `.gitignore`,
`PORTING_PLAN.md` modified, `NEXT_SESSION_PROMPT.md` deleted, and `AGENTS.md`,
`HANDOFF.md`, `PATCHES.md`, `index.html`, `package*.json`, `src/`, `src-tauri/`,
`vite.config.js` untracked. Commits are left to the user (AGENTS.md).

`NEXT_SESSION_PROMPT.md` was the first session's bootstrap prompt; it is fully
superseded by `AGENTS.md` + `PORTING_PLAN.md` + this file, so its deletion
looks intentional — but it is a tracked file and I did not make that change,
so it is left as found. Restore it with
`git checkout -- NEXT_SESSION_PROMPT.md` if you would rather keep it.

## tauri-pilot (debug-only UI automation)

Wired up 2026-12-10. `tauri-plugin-pilot` 0.8.2 (crates.io) is registered in
`lib.rs` behind `cfg(debug_assertions)`; `pilot:default` is in
`capabilities/default.json`. A debug build then opens the named pipe
`\\.\pipe\tauri-pilot-com.example.flexclaude-terminal`, and the `tauri-pilot`
CLI (`cargo install tauri-pilot-cli`, binary in `%USERPROFILE%\.cargo\bin`)
connects to it, letting an agent inspect and drive the app: `snapshot`, `click`,
`fill`, `drag`, `eval`, `ipc`, `logs`, `assert`, and `tauri-pilot mcp` (stdio
MCP server, for wiring into the agent harness).

* `tauri-pilot ipc <command>` calls the app's Tauri commands directly — the
  fastest way to verify the IPC contract (`{success,...}` shapes, layout as a
  JSON object, shell order, `existed: true`) without clicking through the UI.
* The CLI auto-discovers the running debug app via
  `%LOCALAPPDATA%\tauri-pilot\instances\com.example.flexclaude-terminal.json`;
  no flags needed while exactly one debug instance runs.
* Debug builds only. In release the plugin compiles to a no-op init (0.8.x);
  the permission stays in the capability file, harmlessly.
* Terminal *content* is ConPTY, not DOM: `snapshot`/`eval` see the xterm DOM,
  but synthetic keystrokes (`press`) are not a reliable way to type into the
  shell. PTY behaviour still needs the timed-harness tests from M1.
* `cargo check` and `cargo test` (4 tests) pass with the wiring in place.
  Runtime smoke-tested against a live `npm run dev` instance (twice): `ping`
  connects (CLI + plugin both 0.8.2), `state` reports the window, `ipc
  get_available_shells` returns the exact ordered shell array with
  `success:true`, and `snapshot -i` renders the terminal/editor tree. The dev
  instance was killed after the test; no orphans.

## Before you test: one hotkey conflict

The Electron app is running and owns the ``Alt+` `` hotkey globally
(`globalShortcuts.js:17`). Only one process can hold a global hotkey, so the
Tauri app logs ``FATAL: could not register alt+`: HotKey already registered``
and the shortcut does nothing there. **Quit `FlexClaude Terminal.exe` before
testing the toggle.** The app itself is unaffected — it shows the window
anyway, which is the R4 mitigation working as designed.

## Known rough edges, expected and not bugs

* The top bar is **hidden by default** (Ctrl+T shows it). There is no window
  drag region any more — the window is immovable by design (see "Window made
  immovable & unresizable" above).
* `pwsh`, `powershell` and `wsl` have never been run under this code.
* M1 does not persist the layout, so every start shows the default tab.
* `npm run dev` prints a wall of Dart Sass `global-builtin` deprecation
  warnings from the copied SCSS (`scale_color`/`scale` in
  `src/scss/colors.module.scss`). Cosmetic, inherited from the Electron app,
  and not worth touching until a milestone that owns the styles.
* If `create_terminal` is called for an id whose spawn is still in flight, the
  new Channels are dropped and the remounted component gets no output. It
  cannot happen in M1 (one fixed default tab, no layout reload), but tab
  dragging in M2 can produce it — revisit then.

## Decisions taken since the plan was written

All three are the user's, all on 2026-12-10:

1. **Quake toggle has no slide animation.** `src/toggleAnimation.js` is not
   ported; Alt+` is a plain `hide()`/`show()`. This also removed the animation
   guard and the 250 ms debounce the plan proposed.
2. **Alt+Shift+` (reset bounds) is dropped from scope entirely.**
3. **Opaque window, no acrylic or Mica** — carried from before, so
   `transparent:false`, `shadow:false`, `backgroundColor:#1a181a`. If the
   missing drop shadow bothers you, `.shadow(false)` in `lib.rs` is the one line
   to delete.

Two implementation decisions I took, both recorded in the plan:

* `create_terminal` is **synchronous**, not `#[tauri::command(async)]` as
  plan §2.3 suggested. Electron resolves `create-terminal` only after the spawn
  (`main.js:218-255`) and `TerminalComponent.jsx:172-185` fires its first
  resize from that `.then()`; resolving earlier would make that resize hit
  "Terminal not found" and leave the terminal at the 80×30 spawn size.
* The window is built in `setup`, **not** in `tauri.conf.json`. Tauri creates
  config windows after the setup hook runs (`tauri-2.13.0/src/app.rs`), so
  bounds could not be applied before the first paint there.

## Findings worth keeping

* **Vite must not watch `src-tauri/target`.** Left to itself it watches the
  whole project root, and when `tauri dev` rebuilds after a Rust edit it
  overwrites `flexclaude_terminal.exe` while the old process still holds it;
  chokidar then dies on the locked file with `EBUSY` and takes the dev server
  down. Fixed with `server.watch.ignored` in `vite.config.js`.
* **`data-tauri-drag-region` needs no Rust code.** Tauri injects `drag.js` into
  every window; a bare attribute drags only when the event target *is* that
  element, so `.top-bar`'s children are excluded automatically — the same
  semantics the SCSS's `-webkit-app-region: no-drag` already expresses.
  Double-click on it maximizes.
* **Dropping the master is what gives the reader its EOF**, but only because
  `drop(pair.slave)` runs first: the pseudo console lives in the
  `Arc<Mutex<Inner>>` shared by master and slave, and `PsuedoCon::drop` calls
  `ClosePseudoConsole`, which releases the output pipe's write end. There is a
  regression test for this (`reader_sees_eof_only_after_the_master_is_dropped`).
* **Tauri does not end the process when the last window is destroyed on
  Windows**, so `WindowEvent::Destroyed` + `app.exit(0)` is required;
  `window_control("close")` depends on it.
* **A hard `Stop-Process` on the app leaves no orphans.** With the app killed
  outright, its `cmd.exe /k`, `conhost.exe` and `msedgewebview2.exe` children
  all went with it. That is encouraging for criterion 5, but it is *not* the
  criterion: the real test is the graceful path (close the window, or type
  `exit` in the shell) and the `start /b ping -t localhost` grandchild case.
* **The dev server only survives a crashed rebuild if Vite ignores
  `src-tauri/target`** (first bullet above). When the dev server did die, the
  app kept running as an orphan holding the exe lock, which then makes the
  *next* `cargo run` fail to overwrite it. Kill the app before restarting.
* **`custom-protocol` is not a default feature of `tauri` 2.13, and without it
  NO frontend is embedded — in any profile.** tauri-macros decides
  embed-vs-devurl with `dev: cfg!(not(feature = "custom-protocol"))`; the
  `custom-protocol` feature is absent from tauri's `default` feature list.
  The Tauri CLI (`tauri dev` / `tauri build`) enables it for release builds,
  but a bare `cargo build [--release]` does not — so the app thinks it is in
  dev mode, sees `build.devUrl`, embeds **zero** assets and navigates to
  `http://localhost:5173`. Without Vite that is `chrome-error://chromewebdata/`
  (blank window). Symptoms: window opens with the right title but renders
  nothing; no `cmd.exe` child is ever spawned. **Fix: build with
  `npm run build` (= `tauri build`), or manually
  `cargo build --release --features custom-protocol`.** Verified by searching
  the exe/rlib for the hashed dist filenames (`assets/index-*.js`): present
  only with the feature on. Do not put `custom-protocol` in Cargo.toml
  permanently — it would break `tauri dev` (devUrl/HMR).
* Command argument names are camelCase on the JS side by default
  (`tauri-macros` `ArgumentCase::Camel`), so `terminalId` → `terminal_id`.
* `app.windows` in `tauri.conf.json` is `#[serde(default)]`, i.e. omitting it
  creates no window — which is what we want here.

## Open questions

* Whether programs started inside a shell survive closing it. Plan R5's
  fallback is a Job Object with `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`; criterion
  9 (`start /b ping -t localhost`) is the test.
* WebView2 throttling of the hidden quake window (R2) — an M3 concern, but the
  toggle is plain `hide()` now, so it applies unchanged.
* The revised plan has not had a start-to-finish consistency read.
* `npm run dev` needs `%USERPROFILE%\.cargo\bin` on `PATH` (the Tauri CLI runs
  `cargo metadata`). It is not there in a non-interactive shell here; prepend
  it or open a new terminal.