MODEL SELF-REPORT: openrouter/deepseek/deepseek-v4.1-flash-1017
Date: 2026-12-10
Independence: this run was produced independently — no other porting plan for this application was opened, read, diffed or consulted — and the supplied prior analysis was treated as an index only and verified line-by-line against the Electron source, which wins wherever the two disagree.

**Revised 2026-12-10** after review (by a different model) and tests of `portable-pty` 0.9.0 on this machine: PTY lifecycle (§2.3, §2.6), vendored crate patches (§2.6), process cleanup, window dragging and capabilities, opaque window confirmed by the user. Where §10–§11 or the appendices were affected they are updated too.

---

# FlexClaude Terminal → Tauri v2 (Windows x64) — Porting Plan

Target triple `x86_64-pc-windows-msvc`, Windows 11 26100, WebView2 Runtime 158, Rust 1.100.1.
Deliverable scope: plan only. No scaffolding, no `Cargo.toml`, no `package.json` edits, no builds.

**Verification legend** used throughout:

| Mark | Meaning |
|---|---|
| ✅ | Asserted *and* checked in this session (crates.io JSON, docs.rs item page, vendor doc page, or the source file at the cited line). |
| ⚠️ | Asserted from evidence but the exact detail must be re-confirmed at implementation; also listed in Appendix A. |
| ❌ | Checked and found **false** in the source. |

Version facts below were pulled live from `crates.io/api/v1/crates/<name>` and `docs.rs`; every version shown is the **max stable** at the time of writing (2026-12-10), no pre-releases.

---

## 0. Executive summary

The application is small at the process boundary and huge at the renderer boundary. The Electron main process is ~360 lines (`src/main.js`) plus four helper modules; it owns exactly one `BrowserWindow`, one `Map` of PTYs, eight `ipcMain.handle` channels, two `webContents.send` event names, and a JSON config file. Everything else — FlexLayout, xterm.js, Monaco, fortune-sheet, focus cycling, drag payloads, layout JSON shape — lives in the renderer and is portable **byte-for-byte**.

That asymmetry dictates the whole plan:

1. **Rewrite ~600 lines of Rust; reuse ~1,700 lines of renderer unchanged.**
2. The only renderer change that IPC requires is **one import line** plus a new file `src/platform/electronAPICompat.js`, which re-creates `window.electronAPI` on top of `invoke()` and `Channel`. Component edits are limited to window dragging (§6.5).
3. The risky part is not the IPC surface — it is **Windows-specific runtime behaviour**: WebView2 background throttling of a hidden quake window, Tauri replacing WebView2's drag-and-drop handler, ConPTY child-process reaping, and the cost of Tauri's per-message `eval`-based channel delivery.
4. Two of the app's advertised window features are **fiction in the shipped build**: `acrylic: true` is not an Electron `BrowserWindow` option (it is silently ignored) and the window is painted fully opaque, so `transparent: true` is invisible. The port should not spend risk budget reproducing a transparent/acrylic window; it ships an **opaque** frameless window (decided by the user, 2026-12-10). Acrylic and Mica are out of scope.

---

## 1. What the app actually is (source audit, evidence-first)

### 1.1 Process model

* One `BrowserWindow`, stored in a module-level `mainWindow` (`src/main.js:10`, created at `src/main.js:104-161`).
* One `Map` of PTY handles keyed by terminal id string (`src/main.js:11`, `terminals.set` at `src/main.js:236`, `delete` at `src/main.js:248`, `293`).
* A `ShellManager` instance holding the user's shell overrides (`src/main.js:18-102`, constructed at `src/main.js:169`).
* A single `electron-store` instance created **asynchronously after `app.whenReady()`** via dynamic `import()` (`src/main.js:163-169`), because electron-store v10 is ESM-only.
* No single-instance lock anywhere in `src/main.js`. Two launches are possible; the second fails to register the global shortcuts (`src/globalShortcuts.js:38-45`) and creates a second, invisible-ish window.
* Renderer is Vite-built, loaded from `http://localhost:5173` in dev and `build/index.html` in production (`src/main.js:144-160`). Dev mode always opens DevTools (`src/main.js:149`).

### 1.2 Window configuration — including what is not real

```
src/main.js:107-125
  width/height/x/y from getBounds(store)
  show: false
  frame: false
  transparent: true
  acrylic: true            <-- NOT a BrowserWindow option
  alwaysOnTop: false
  skipTaskbar: true
  resizable: true
  webPreferences: { nodeIntegration:false, contextIsolation:true,
                    enableRemoteModule:false, preload: ... }
```

Verified against Electron's own API docs:

* ❌ `acrylic` is **not** a `BrowserWindow` constructor option. The Windows option is **`backgroundMaterial`** with values `auto | none | mica | acrylic | tabbed` (Electron `BrowserWindow` / `BaseWindowOptions` docs, fetched 2026-12-10). The app even has the correct call commented out: `// mainWindow.setBackgroundMaterial('acrylic')` at `src/main.js:126`. **The shipped app has no acrylic/Mica effect.**
* `enableRemoteModule` was removed from Electron long before v28; it is a no-op here (`src/main.js:122`).
* `transparent: true` (`src/main.js:114`) combined with an opaque page background — `body { background-color: #1e1e1e }` (`index.html:13`) and `.app { background: var(--bg-primary) }` = `#1a181a` (`src/scss/app.scss:26-29`, `src/scss/colors.module.scss:2`) — produces **no visible transparency**. Only the 1px gap outside `.app` could show through, and there is none because `.app` is `100vw/100vh`.
* Installed Electron is **28.3.3** (`package-lock.json`), while `electron-store@10.0.1`'s own README states *"Requires Electron 30 or later."* The app runs a combination its own dependency does not support. This must not be carried forward as a design assumption.

### 1.3 IPC contract (the real one)

Eight `ipcMain.handle` channels (`src/main.js:218-357`), two main→renderer events (`src/main.js:242`, `250`), twelve methods on `window.electronAPI` (`src/preload.js:3-45`).

Envelope shape is uniform and load-bearing:

```
{ success: true, ...extra }   |   { success: false, error: string }
```

Call sites that depend on it:

* `loadLayout()` checks `result.success && result.layoutJson`, else logs `result.error` and falls back to the default layout (`src/App.jsx:92-168`).
* `getAvailableShells()` checks `result.success && result.shells` (`src/components/TopBar.jsx:13-16`).
* `createTerminal(...).then(...).catch(...)` (`src/components/TerminalComponent.jsx:172-188`).
* `saveLayout(...)` is called **without** `.catch()` in three places (`src/App.jsx:409`, `446`, `483`, `535`). If the Rust command rejected the promise, every layout save failure would become an unhandled rejection. **Therefore commands must return the envelope, not `Err`** (see §3.2).

Non-obvious contract details that must be preserved:

| Detail | Evidence |
|---|---|
| `create-terminal` is idempotent per id and reports it via `existed` | `src/main.js:222-225` |
| `create-terminal` returns `{success:true, existed:false}` on success | `src/main.js:254` |
| `write/resize/close` on an unknown id return `{success:false,error:'Terminal not found'}` — the renderer ignores the value | `src/main.js:274-297` |
| `save-layout` with no store returns `{success:false,error:'Store not initialized'}` | `src/main.js:311` |
| `load-layout` returns `{success:true}` with **no** `layoutJson` when nothing is stored (drives default-layout fallback) | `src/main.js:314-325` + `src/App.jsx:93` |
| `window-control` accepts only `minimize`/`maximize`/`close`; `maximize` is a *toggle* | `src/main.js:334-351` |

### 1.4 PTY lifecycle

* Spawn: `pty.spawn(executable, args, {name:'xterm-color', cols:80, rows:30, cwd, env})` (`src/main.js:83`, options built at `src/shellConfig.js:314-329`).
* Data: `terminal.onData(data => webContents.send('terminal-data', id, data))` — **and a `console.log` of every chunk** (`src/main.js:239-244`). That log is a throughput tax in the current app and must not be replicated.
* Exit: `terminal.onExit(() => { terminals.delete(id); send('terminal-exit', id) })` (`src/main.js:246-252`).
* Renderer deletes the tab on exit (`src/App.jsx:252-258`), which unmounts `TerminalComponent`, whose cleanup calls `closeTerminal(id)` (`src/components/TerminalComponent.jsx:212-223`).
* Quit: `killAllTerminals()` on `before-quit` and `window-all-closed`, then `app.exit(0)` on non-darwin (`src/main.js:179-209`).
* Windows "force-kill" is weaker than it sounds: `process.kill(terminal.pid)` (`src/main.js:184-190`) terminates **one** PID. A `node` process started inside the shell, or `conhost`/`OpenConsole`, is not necessarily reaped. See risk R5.

### 1.5 Shell discovery

| Behaviour | Evidence |
|---|---|
| Fixed default list, Windows branch: `cmd.exe /k`, `pwsh.exe -NoExit`, `powershell.exe -NoExit`, `wsl.exe` | `src/shellConfig.js:9-46`, `90-92` |
| Availability via `where <exe>` on Windows, `fs.existsSync` for absolute paths | `src/shellConfig.js:144-160` |
| `${VAR}` expansion, with the special case `${HOMEPATH}` → `os.homedir()` (not `%HOMEPATH%`!), unknown vars left literally as `${VAR}` | `src/shellConfig.js:167-176` |
| Merge order: system shell → platform defaults → `userConfig.available`; "first available" fallback depends on **insertion order** | `src/shellConfig.js:222-240`, `271-282` |
| `cwd` defaults to home; `env` = full `process.env` merged with per-shell env | `src/shellConfig.js:314-329` |
| Default shell id on Windows is `cmd` | `src/shellConfig.js:119-122` |

The insertion-order dependency matters: JS objects preserve it, `HashMap` in Rust does not. Use an ordered `Vec<ShellDef>`.

### 1.6 Persistence — measured, not assumed

`electron-store` writes `config.json` under `app.getPath('userData')` (electron-store README, verified). On this machine the file exists at:

```
%APPDATA%\flexclaude-terminal\config.json        35,833 bytes
top-level keys: layout (≈34,993 chars), bounds
bounds = {"x":0,"y":0,"width":2560,"height":720}     (2560x1440 monitor -> half height)
shells: ABSENT
```

Consequences:

* The `shells` override path (`src/main.js:21`, `95-101`, `src/shellConfig.js:235-237`) is **currently dead** — nothing has ever written it, and no code path writes it (`updateConfig` has no caller). Port it, but do not spend effort on it.
* Layout shape actually in use: `{global:{}, borders:[], layout:{type:'row',children:[tabsets]}}`; tabs carry `id`, `name`, `component`, and `config` that is `{}` for terminals created via the "add" button (`src/App.jsx:320-330`) or `{shellId}` for the default tab (`src/App.jsx:62-64`) and for shell-drag tabs (`src/App.jsx:268-276`); editor tabs carry `config.editorContent` + `config.editorLanguage` (`src/App.jsx:379-385`); spreadsheet tabs carry `config.spreadsheetData` (`src/App.jsx:386-392`).
* **Write amplification**: layout is saved on every model change (`src/App.jsx:371-413`), on **every editor keystroke** (`src/App.jsx:415-450`, called from `EditorComponent.jsx:79-85`), on every editor language change, and 50 ms after every spreadsheet op (`src/components/SpreadsheetComponent.jsx:69-80` → `src/App.jsx:489-537`). electron-store writes synchronously. With the observed 35 KB file this is already a hitch source; it grows with editor content.

### 1.7 Renderer structure (what is reused)

* `App.jsx` (573 lines): async layout load (`88-173`), Ctrl+T top-bar toggle (`176-190`), component factory (`192-245`), tab deletion on PTY exit (`252-258`), external drag handling (`259-304`), id counters (`305-369`), layout save paths (`371-537`).
* `TerminalComponent.jsx` (278 lines): xterm 5.5 + FitAddon + WebglAddon (no canvas renderer), 100 ms debounced fit (`64-120`), zero-size retry loop (`123-139`), listener registration **before** `createTerminal` (`168-181`), ResizeObserver (`192-194`), cleanup that closes the PTY (`196-247`).
* `EditorComponent.jsx` (183 lines): Monaco 0.55.1 bundled locally, `loader.config({monaco})` (`17`), **no-op blob worker** (`10-13`), custom `vs-dark-custom` theme (`50-64`), 16 languages (`132-135`).
* `SpreadsheetComponent.jsx` (178 lines): fortune-sheet `Workbook` (`168-173`), `onOp` → 50 ms `setTimeout` persist (`69-80`), synthetic `window.resize` to force relayout (`82-92`), `dataToCelldata` conversion (`9-21`).
* `TopBar.jsx` / `ShellButton.jsx`: draggable tiles using `text/plain` + `application/shellid` (`TopBar.jsx:50-86`, `102-112`; `ShellButton.jsx:9-17`).
* `useFocusManager.js`: Ctrl+Tab / Ctrl+Shift+Tab round-robin (`136-157`) plus a **1 s polling interval** rebuilding order (`160-166`).
* `TestDragButton.jsx` exists and is never imported (grep over `src/`: only its own definition and export). Dead file.
* `ws@^8.19.0` is declared as a devDependency (`package.json:30`) and is **not referenced anywhere in `src/`** (grep for `ws`, `WebSocket`, `require('ws')` returns nothing).

### 1.8 Defects that constrain the design

1. **No drag region when the top bar is hidden.** `-webkit-app-region: drag` exists only on `.top-bar` (`src/scss/app.scss:151`), and the top bar is hidden by default (`src/App.jsx:35`, rendered conditionally at `src/App.jsx:541`). With `frame:false` and `skipTaskbar:true`, a freshly started window can be neither moved nor found in the taskbar. Add a drag strip in the port (see §6.5).
2. **Lockout risk at startup.** `show:false` (`src/main.js:112`) + `skipTaskbar:true` (`src/main.js:117`) + `--hidden` (`src/main.js:174-176`) + a failed global-shortcut registration = an app the user cannot reach. The port must not inherit this silently.
3. **Terminal identity is tied to React mount.** Any unmount (tab move between tabsets, layout reload) runs cleanup → `closeTerminal` → the shell dies and is respawned on remount. Preserve this behaviour; do not "fix" it during the port, but budget for the race in Rust (§3.3).
4. **Layout `global` block is lost.** The persisted file has `"global": {}`, so `defaultJson.global` options (`src/App.jsx:39-47`) are not what the next session runs with. Do not try to repair this in Rust; store the JSON opaquely.

---

## 2. Architecture mapping

### 2.1 Process model

| Electron | Tauri v2 | Notes |
|---|---|---|
| `app` (main process) | Rust process, `tauri::Builder` | No separate main/utility process; one process owns everything ⚠️ (Tauri can spawn sidecars, unused here) |
| `BrowserWindow` | `WebviewWindow` label `"main"` | 1:1 |
| `preload.js` + `contextBridge` | **renderer compat module** (chosen) | §3.2; `WebviewWindowBuilder::initialization_script` is the literal analogue and is rejected |
| `ipcMain.handle(ch, fn)` | `#[tauri::command] fn` registered in `invoke_handler` | Returns JSON; same `ipcRenderer.invoke`→Promise ergonomics |
| `webContents.send(ch, ...args)` | `tauri::ipc::Channel<T>` handed to a command | Not `Emitter::emit` — see §6.3 |
| module-level `Map<id, pty>` | `AppState { terminals: Mutex<HashMap<String, TerminalHandle>> }` behind `State<'_, AppState>` | Handles are *mailboxes*, not raw PTY objects (§3.3) |
| `app.whenReady()` | `Builder::setup(|app| ...)` | Window creation + shortcut registration + config load |
| `before-quit` / `window-all-closed` | `App::run(|app, RunEvent::ExitRequested { api, .. }| ...)` and `RunEvent::Exit` | `ExitRequestApi::prevent_exit()` exists and is verified |
| `globalShortcut.register` | `tauri-plugin-global-shortcut` (Rust-side) | `Builder::with_handler` + `with_shortcuts` verified |
| `screen.getPrimaryDisplay()` / `display.bounds` | `WebviewWindow::primary_monitor()` / `Monitor::position()/size()/work_area()/scale_factor()` | All verified on `WebviewWindow` 2.13.0 |
| `store.get/set` | own JSON file via `app.path().app_config_dir()` | §2.5 |

**Run-loop shape** (verified API names): `Builder::default() … .build(tauri::generate_context!())?.run(|app, event| match event { RunEvent::ExitRequested { api, .. } => …, RunEvent::Exit => …, _ => {} })`. Note that `Builder::run()` also exists; use `build().run()` because the quake toggle and `prevent_exit` need the event loop callback.

### 2.2 State ownership

```
AppState {
  terminals: Manager,                                   // pty::Manager, see below
  config:    Config,                                    // bound/layout/shells, dirty flag
  focused:   AtomicBool,                                // mirrors WindowEvent::Focused
}
```

`pty::Manager` owns the slot map (`Mutex<HashMap<String, Slot>>` where `Slot` is
`Starting { generation, close_on_start }` or `Ready { generation, terminal }`),
plus a generation counter. Shell availability is a `OnceLock<Vec<ShellDef>>`
inside `shells.rs` rather than app state, and there is no `animating` flag —
the quake toggle has no animation (2026-12-10) — nor a `quitting` flag: the
config writer's dirty flag already makes teardown flushes idempotent.

Rules:

* **No long-lived lock across an `.await` or across a `Channel::send`.** `Channel::send` performs a JS `eval` internally (verified in tauri 2.13.0 source, §6.3); treat it as I/O.
* The PTY map is only ever touched by commands and the per-terminal watcher thread, always through short `lock()` scopes.
* `config` is the single writer for `bounds`; the renderer is the single writer for `layout`. Both mutate the same `serde_json::Map` so unknown keys survive.

### 2.3 PTY pipeline (the core design)

`portable-pty` objects (`MasterPty`, `Child`) are not obviously `Send`/`Sync` in all cases, and blocking reads must never run on the main thread. Therefore: **do not store the PTY in shared state. Give each terminal four threads and store a mailbox.**

**On Windows the reader does not reach EOF when the shell exits.** EOF arrives only after the master is dropped (tested, §2.6). A waiter thread is therefore mandatory, and the exit sequence is: `wait()` returns → owner drops the master → reader drains to EOF → coalescer flushes → exit is sent. In the test the last output arrived *after* `wait()` returned, so never send exit from the waiter.

```
TerminalHandle {
  tx:     std::sync::mpsc::Sender<PtyCmd>,   // Write(Vec<u8>) | Resize{cols,rows} | Close | ChildExited
  killer: Box<dyn ChildKiller + Send + Sync>,// child.clone_killer(), taken before the child moves to the waiter
  pid:    u32,                               // child.process_id()
  generation: u64,                           // ids can be reused; only remove the map entry you created
}
```

Per terminal, on spawn (all inside one `#[tauri::command(async)]` so the UI never blocks):

1. **Owner thread** — calls `openpty(PtySize{rows:30, cols:80, pixel_width:0, pixel_height:0})`, builds `CommandBuilder` (args, `cwd`, `env` incl. `TERM=xterm-color` — portable-pty has no `name` option, unlike node-pty ⚠️), `slave.spawn_command(cmd)`, drops the slave, keeps `master` alive in this thread, and serves `PtyCmd` from the mailbox:
   * `Write` → `writer.write_all(&bytes)` (writer obtained once via `master.take_writer()`).
   * `Resize` → `master.resize(PtySize{rows, cols, pixel_width:0, pixel_height:0})`.
   * `Close` or `ChildExited` → drop `master` and the writer, then end the thread. Dropping the master closes the ConPTY, which also ends a still-running shell.
2. **Waiter thread** — owns `child`, calls `child.wait()`, records the exit code for the coalescer, removes the map entry (matching `generation`), sends `ChildExited`.
3. **Reader thread** — `master.try_clone_reader()` → blocking `read()` loop into a 8 KiB buffer → forwards each chunk to the coalescer through `sync_channel(64)`. Exits on EOF/error. It must keep draining while the master is being dropped.
4. **Coalescer thread** — owns the `Channel<String>` (base64; see §6.3 — raw-byte `Channel<Response>` turned out to be the slow path). Blocks on `chunk_rx.recv()`; on a chunk, merges everything the reader already queued up to `MAX_BATCH` (64 KiB) with `try_recv`, then **flushes immediately**. There is deliberately **no idle gate**: the original design waited for 50 ms of silence before flushing, which held every keystroke echo and every streaming burst in the queue and made typing visibly laggy (verified live; HANDOFF/AGENTS pitfalls). Each flush is first recorded in the per-terminal **replay buffer** (`ReplayBuf`, §3.3 item 3/R12) and only then sent to the current sinks, so output produced while no renderer is attached (page reload, tab remount) can be replayed on reattach. When the reader disconnects it flushes and then sends the terminal-exit event, guaranteeing "last output, then exit" ordering.

**`close_terminal`** removes the map entry, sends `Close`, and calls `killer.kill()` as a backup. **Ignore the result of `kill()`**; never turn it into the command's `error` (§2.6).

Why threads instead of `tokio` tasks: the reader is a blocking Win32 pipe read; `spawn_blocking` would work but needs the tokio handle plumbed everywhere, and Tauri already gives us `std::thread` for free. No `tokio` dependency is added.

### 2.4 Window and lifecycle

Startup sequence in `setup` (as implemented):

1. Read config (with one-time migration, §2.5); parse `--hidden` from argv; log startup to `app.log`.
2. Register the Alt+` shortcut **before creating the window**. Registration failure is fatal:
   FATAL log line → modal error dialog (`MessageBoxW`) → config flush → `std::process::exit(1)`;
   the window is never created (user decision 2026-12-13, supersedes the earlier
   "log loudly and show the window anyway"; see R4, D14).
3. `WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))`
   `.decorations(false).transparent(false).shadow(false).skip_taskbar(true).visible(false).resizable(true).disable_drag_drop_handler()`
   `.background_color(#1a181a)` (verified config key `backgroundColor`; `set_background_color` also exists) to kill the white flash.
4. Resolve bounds (§2.5), `set_size(PhysicalSize)` then `set_position(PhysicalPosition)` (order matters: sizing first avoids a visible reflow); `show()` + `set_focus()` only when not `--hidden`.

Quake toggle logic (port of `src/globalShortcuts.js:17-36`):

```
on Alt+`: if !visible -> show() + focus(); else if focused -> hide() + flush config; else focus()
```

**Superseded 2026-12-10 by two user decisions** (recorded in `HANDOFF.md`):

* **No slide animation.** `src/toggleAnimation.js` (9 frames / 150 ms) is not
  ported; the toggle is a plain `hide()` / `show()`. This also removes the need
  for the `AtomicBool` animation guard originally proposed here — there is no
  frame loop to race — and the 250 ms `toggleTimeout` debounce goes with it.
  *Deferred, not abandoned* (user, 2026-12-12): a slide animation is a
  post-cutover backlog item — §7 "After M6". **Implemented 2026-12-13**
  (`window/quake.rs`, D21 superseded by D23-era work; evidence in PROGRESS.md):
  the Rust slide re-introduces both things this cut removed — the `animating`
  guard (D24: `Resized`/`Moved` bounds saves gated on `!animating`) and the
  250 ms debounce.
* **Alt+Shift+` (reset to full-width/half-height) is dropped from scope.**

The `WindowEvent::Resized` / `Moved` row below regains an "not animating"
condition (D24) now that the slide is implemented.

Lifecycle:

| Event | Action |
|---|---|
| `RunEvent::ExitRequested` | close all PTYs (`Close` + `killer.kill()`, §2.3), flush config, then allow exit. Do not join PTY threads or wait for the master drop here |
| `RunEvent::Exit` | final flush |
| `WindowEvent::Destroyed` | if no webview windows remain, close all PTYs, flush, `app.exit(0)`. **Built rather than `CloseRequested`**: Tauri does not end the process when the last window goes away on Windows, and `window_control("close")` depends on it |
| `WindowEvent::Resized` / `Moved` | if not maximized, update `bounds` in memory and mark dirty (debounced write) |
| `WindowEvent::Focused` | record in `AppState::focused` for the Alt+` toggle |

`window.hide()` (quake) does **not** destroy the webview, so PTYs keep running — same as Electron.

### 2.5 Persistence

File: `%APPDATA%\<identifier>\config.json` — `app.path().app_config_dir()` resolves to `config_dir/${bundle_identifier}` (verified on `PathResolver`). Use identifier `com.example.flexclaude-terminal` (the Electron `appId` at `package.json:46`) so the path is predictable: `%APPDATA%\com.example.flexclaude-terminal\config.json`.

Shape (identical to electron-store's, so the layout is drop-in):

```json
{ "bounds": {"x":0,"y":0,"width":2560,"height":720,"scaleFactor":1.0},
  "layout": { "global":{}, "borders":[], "layout":{...} },
  "shells": {} }
```

Decisions:

* **Opaque layout.** `save_layout(layout_json: serde_json::Value)` stores the tree verbatim. Do not model FlexLayout in Rust; do not re-serialise through typed structs (it would drop unknown keys and reorder arrays).
* **Forward-compatible container.** Load the file into `serde_json::Map<String, Value>` and mutate keys, so fields written by a future version survive a rewrite.
* **Debounced atomic writes.** Dirty flag + a writer that coalesces to at most one write per 250 ms, plus a forced flush on exit and on window hide. Temp file in the same directory + `std::fs::rename` (verified: maps to `MoveFileExW` on Windows; replace-existing semantics ⚠️ — assert in M1 with an overwrite test).
* **Bounds are physical pixels + the scale factor at save time.** Restore: if the current monitor's `scale_factor()` differs from the stored one, scale `width`/`height` by `current/stored` (round), keep `x`/`y` physical, then clamp into the monitor's rect. This is the fix for the "window enormous after switching to 150 % scaling" class of bug, which the Electron code does not handle (`src/windowUtils.js:20-35` validates only the top-left point).
* **One-time migration.** If our file is absent and `%APPDATA%\flexclaude-terminal\config.json` exists, copy `bounds` and `layout` into the new file (leaving the old one untouched). This preserves the user's 35 KB layout with zero renderer work. Guard with a `"migratedFrom"` marker key.
* **Reject `tauri-plugin-store`** (§4) and **reject `tauri-plugin-window-state`** (§4); both add a second source of truth for the same data.

### 2.6 Vendored `portable-pty` and test evidence

Copy `portable-pty` 0.9.0 to `src-tauri/vendor/portable-pty` (keep `LICENSE.md`), add to `src-tauri/Cargo.toml`:

```toml
[patch.crates-io]
portable-pty = { path = "vendor/portable-pty" }
```

Record both patches in `vendor/portable-pty/PATCHES.md`:

| # | File | Patch | Why | Tested |
|---|---|---|---|---|
| P1 | `src/win/psuedocon.rs` (`PsuedoCon::new`) | Remove `PSUEDOCONSOLE_INHERIT_CURSOR` from the `CreatePseudoConsole` flags; `#[allow(dead_code)]` on the constant | With the flag, ConPTY sends `ESC[6n` and emitted nothing more until answered. xterm.js would reply through `terminal.onData`, which `TerminalComponent.jsx:178` attaches only after `createTerminal` resolves, so the reply could be lost and the terminal stay blank. The Electron app's consoles run without it | ✅ output flows with no reply |
| P2 | `src/win/mod.rs` (`WinChildKiller::kill`) | Swap the branches: `res != 0` is success | The crate returns `Err` (with a stale OS error) when `TerminateProcess` succeeds, and `Ok` when it fails | ✅ `kill()` returns `Ok` and the shell dies |

Fallback if P1 ever has to be dropped: the compat shim holds Channel output until the `create_terminal` promise resolves, so the input listener is attached before xterm sees `ESC[6n`.

Observed with a scratch program (`cmd.exe`, P1 applied except where noted):

| Scenario | Result |
|---|---|
| Shell exits by itself | `wait()` at 35 ms; after dropping the master, last output at 44 ms, EOF at 45 ms |
| `kill()` on a running shell | Shell died and EOF followed; `kill()` returned `Err` without P2, `Ok` with it |
| Master dropped with the shell running | Shell exited (`0xC000013A`), EOF, drop returned, all within about 10 ms |
| Host process force-killed with the shell running | `cmd.exe` and its `conhost.exe` processes were gone within 5 s |
| Without P1, handshake never answered | Teardown did not complete in 30 s, and force-killing the host left `cmd.exe` and `conhost.exe` behind |

Not tested: grandchildren started from the shell, other shells (`pwsh`, `powershell`, `wsl`), and any run under Tauri.

---

## 3. Complete IPC surface mapping

### 3.1 Channel-by-channel

All Rust command names are the snake_case form of the Electron channel; the JS side keeps calling the Electron names, so the mapping lives entirely in the compat module.

| # | Electron channel | JS caller | Tauri command | Rust args | Return (unchanged) |
|---|---|---|---|---|---|
| 1 | `create-terminal` | `TerminalComponent.jsx:172` | `create_terminal` | `terminalId: String, shellId: Option<String>, onData: Channel<String>, onExit: Channel<ExitEvent>, sinceMs: Option<u64>` | `{success:true, existed:bool}` / `{success:false,error}` |
| 2 | `write-terminal` | `TerminalComponent.jsx:180`, `App.jsx:248` | `write_terminal` | `terminalId, data: String` | `{success:true}` / `{success:false,error}` |
| 3 | `resize-terminal` | `TerminalComponent.jsx:105`, `App.jsx:248` | `resize_terminal` | `terminalId, cols:u16, rows:u16` | same |
| 4 | `close-terminal` | `TerminalComponent.jsx:214` | `close_terminal` | `terminalId` | same |
| 5 | `get-available-shells` | `TopBar.jsx:13` | `get_available_shells` | – | `{success:true, shells:[ShellDef]}` / `{success:false,error}` |
| 6 | `save-layout` | `App.jsx:409,446,483,535` | `save_layout` | `layoutJson: Value` | `{success:true}` / `{success:false,error}` |
| 7 | `load-layout` | `App.jsx:92` | `load_layout` | – | `{success:true, layoutJson?: Value}` / `{success:false,error}` |
| 8 | `window-control` | `TopBar.jsx:46-49` | `window_control` | `action: String` | `{success:true}` / `{success:false,error}` (unknown action → `{success:false,error:"Unknown action"}`) |
| 9 | — (new, post-M6) | `SettingsModal.jsx`, `useSettings.jsx` | `get_settings` | – | `{success:true, settings}` / `{success:false,error}` |
| 10 | — (new, post-M6) | `SettingsModal.jsx`, `useSettings.jsx` | `save_settings` | `patch: Value` (strict object; unknown keys error) | `{success:true, settings}` / `{success:false,error}` |
| 11 | — (new, post-M6) | `SettingsModal.jsx` | `set_quake_shortcut` | `shortcut: String` | `{success:true, shortcut}` / `{success:false,error}` (old binding stays live on failure) |
| E1 | event `terminal-data` (id, data) | `TerminalComponent.jsx:168` | `Channel<String>` `onData` | base64 of the PTY batch (§6.3) | shim decodes with `Uint8Array.fromBase64` |
| E2 | event `terminal-exit` (id) | `TerminalComponent.jsx:169` | `Channel<ExitEvent>` `onExit` | `{exitCode?:i32}` | shim invokes callbacks with the id only |

**Why the batch is `Vec<u8>` in Rust but travels as base64 `String`:** `xterm.Terminal.write` accepts `string | Uint8Array` and treats bytes as UTF-8 (verified in `@xterm/xterm@5.5.0/typings/xterm.d.ts`), so the shim decodes each base64 batch to `Uint8Array` and xterm's decoder handles multi-byte characters split across reads. Rust keeps the batch as raw bytes (no lossy decoding, no JSON escaping of ANSI control sequences), but the wire form is base64 in a `Channel<String>` because raw-byte `Channel<Response>` is the slow transport (§6.3, verified live).

**Why channels instead of `emit`:** Tauri's own docs state the event system "directly evaluates JavaScript code so it might not be suitable to sending a large amount of data" and that channels are "designed to be fast and deliver ordered data… used internally for streaming operations such as … child process output" (verified, `v2.tauri.app/develop/calling-frontend/`). The JS `Channel` implementation buffers out-of-order messages by index and delivers in send order (verified in `@tauri-apps/api@2.13.0/core.js`).

### 3.2 Replacing `preload.js` / `window.electronAPI`

**Decision: a renderer-owned compat module** `src/platform/electronAPICompat.js`, imported once at the top of `src/main.jsx`, that assigns `window.electronAPI` with the same twelve methods and the same listener bookkeeping.

Why this wins over the alternatives:

| Option | Verdict |
|---|---|
| **A. Renderer compat module (chosen)** | Zero component edits; existing guards (`if (window.electronAPI)`) keep working; testable with Vite/HMR; no string-injected JS; the transport (`invoke`, `Channel`) is confined to one file. |
| B. `WebviewWindowBuilder::initialization_script` injecting the same API as a Rust string | Closest literal analogue to a preload, but the file must be `include_str!`-ed and shipped as a string: no bundler, no lint, no stack traces mapping to a file, and CSP/ordering interactions ⚠️. Rejected on debuggability. |
| C. Rewrite ~20 call sites in 5 components to `invoke()`/`listen()` | Most idiomatic Tauri, but violates the "verbatim renderer" constraint, creates churn in every future merge from the Electron app, and spreads transport knowledge into UI code. |
| D. `withGlobalTauri` + `window.__TAURI__.core.invoke` directly in components | Worse than C: no module boundary, no tree-shaking, global namespace pollution. |
| E. Own Tauri plugin exposing JS bindings | Adds permission/capability surface for zero benefit at this size. |

The shim, in full (this is the entire required renderer transport change):

```js
// src/platform/electronAPICompat.js
import { invoke, Channel } from '@tauri-apps/api/core';

const listeners = { 'terminal-data': new Set(), 'terminal-exit': new Set() };
const live = new Map(); // terminalId -> { data, exit } to keep refs alive

window.electronAPI = {
  createTerminal(terminalId, shellId) {
    const data = new Channel();
    data.onmessage = (buf) => {
      const bytes = new Uint8Array(buf);            // ArrayBuffer -> Uint8Array
      for (const cb of listeners['terminal-data']) cb(terminalId, bytes);
    };
    const exit = new Channel();
    exit.onmessage = () => {
      live.delete(terminalId);
      for (const cb of listeners['terminal-exit']) cb(terminalId);
    };
    live.set(terminalId, { data, exit });
    return invoke('create_terminal', { terminalId, shellId, onData: data, onExit: exit });
  },
  writeTerminal: (terminalId, data) => invoke('write_terminal', { terminalId, data }),
  resizeTerminal: (terminalId, cols, rows) => invoke('resize_terminal', { terminalId, cols, rows }),
  closeTerminal: (terminalId) => invoke('close_terminal', { terminalId }),
  getAvailableShells: () => invoke('get_available_shells'),
  onTerminalData(cb) { listeners['terminal-data'].add(cb); return cb; },
  onTerminalExit(cb) { listeners['terminal-exit'].add(cb); return cb; },
  removeListener(channel, listener) { listeners[channel]?.delete(listener); },
  removeAllListeners(channel) { listeners[channel]?.clear(); },
  windowControl: (action) => invoke('window_control', { action }),
  saveLayout: (layoutJson) => invoke('save_layout', { layoutJson }),
  loadLayout: () => invoke('load_layout'),
};
```

Notes that make this correct rather than merely plausible:

* `onTerminalData` returns the callback itself, because the caller passes the return value straight back into `removeListener('terminal-data', …)` (`TerminalComponent.jsx:168`, `218`). Returning a wrapper would still work (identity is preserved by the Set) but returning `cb` is simpler.
* The shim assigns `onmessage` **before** calling `invoke`. `Channel`'s own docs are explicit: *"messages that arrived before a handler was set are not replayed, so set it (or pass it to the constructor) before sending the channel to the backend"* (verified in `@tauri-apps/api@2.13.0/core.js`; the class exposes a real `set onmessage`).
* `writeTerminal` must accept a **string** (xterm `onData` emits strings, `TerminalComponent.jsx:178-181`). Declare `data: String` in Rust and convert with `.into_bytes()`; raw byte payloads are only for terminal *output*.
* `saveLayout` passes an object; Tauri serialises it as JSON. A 35 KB+ tree round-trips fine but is re-parsed per call — which is why the Rust side debounces the disk write (§2.5).
* The shim must be imported **before** `App` renders. One line at the top of `src/main.jsx` (before `import App`): `import './platform/electronAPICompat.js';`. ES module evaluation order guarantees the assignment happens before `ReactDOM.createRoot(...).render(...)`.
* Keep the `if (window.electronAPI)` guards in components. Do not delete them; they cost nothing and keep the file diff to one line.

### 3.3 Two races the Electron app never had to think about

1. **Spawn/close race.** `create_terminal` is `async` and a `close_terminal` can arrive before the spawn finishes (mount/unmount thrash, e.g. dragging a tab). Insert a `Starting` placeholder into the map *before* spawning; if `close_terminal` sees `Starting`, set `close_on_start` and let the spawn thread close immediately (§2.3). Without this, every thrash leaks a shell.
2. **Recreate on an existing id.** `create-terminal` returns `existed:true` in Electron (`src/main.js:222-225`) and the second `TerminalComponent` mount then attaches new listeners to the *same* PTY. In Rust, `create_terminal` on an existing handle must **swap the sink** (store the new `Channel`s in the coalescer via a `Mutex<Option<Sinks>>`) and return `{success:true, existed:true}` without spawning. This is what makes tab moves survivable.
3. **Output produced while no renderer is attached (R12, closed 2026-12-13).** The PTY survives a page reload or tab remount, but everything it emits during the gap used to be lost. Every flushed batch is now also recorded in a per-terminal **`ReplayBuf`** (`VecDeque<(timestamp_ms, bytes)>`, 256 KiB cap, oldest dropped). `create_terminal` takes `since_ms` — the renderer passes the capture time `t` of the persisted scrollback entry — and `reattach` replays only chunks with `ts > since_ms` into the fresh sinks. Ordering invariant: the Rust-side chunk timestamps (delivery time) are always ≤ the renderer's persist time for anything already in scrollback, so `ts > t` selects exactly the missed gap. Lock order: sinks → replay (flush releases replay before taking sinks; reattach holds sinks then reads replay), so no deadlock. Verified live: reload mid-stream left zero missing ticks.

---

## 4. Crate choices

| Need | Choice (verified stable version) | Rejected alternatives and why |
|---|---|---|
| App framework | **`tauri` 2.13.0**, **`tauri-build` 2.8.0** (build-dep) | `wry`/`tao` directly: re-implements the command/ACL/packaging layer for no gain. `electron` + Rust sidecar: keeps Chromium+Node weight. |
| JS API package | **`@tauri-apps/api` 2.13.0**, **`@tauri-apps/cli` 2.13.0** (npm, verified `dist-tags.latest`) | `withGlobalTauri`: global namespace, no bundler resolution. |
| PTY | **`portable-pty` 0.9.0, vendored with two patches** (§2.6) (`native_pty_system`, `openpty`, `CommandBuilder`, `MasterPty::{resize,try_clone_reader,take_writer}`, `Child::{wait,kill,process_id}` — all verified) | 1) `conpty` crate: Windows-only, thinner, but no `CommandBuilder`/env handling and no reader/writer cloning discipline — more code. 2) Win32 `CreatePseudoConsole` by hand: 300+ lines of unsafe for no benefit. 3) Keep Node and run `node-pty` as a sidecar: reintroduces Node, an IPC-of-IPC, and the exact process-leak problem in a second language. |
| Global shortcuts | **`tauri-plugin-global-shortcut` 2.4.1** | 1) `global-hotkey` 0.11.0 directly: it is what the plugin wraps; the plugin adds Tauri event-loop integration and registration cleanup. 2) `device_query` polling: burns CPU and misses fast taps. |
| Window effects | **None** — opaque window (user decision, 2026-12-10) | `windowEffects` and `window-vibrancy`: nothing in the shipped Electron app to reproduce. |
| Window geometry | **No crate** — `WebviewWindow::{primary_monitor, current_monitor, available_monitors, monitor_from_point, outer_position, inner_size, scale_factor, set_position, set_size}` (all verified present in 2.13.0) | `tauri-plugin-window-state` 2.5.1: "Save window positions and sizes and restore them when the app is reopened" — but it has no notion of the app's rules (validate against monitors, default = full width × half height, reset to the *current* monitor), stores its own file, and saves on close rather than continuously, so a kill via Task Manager loses bounds. |
| Persistence | **No crate** — `serde_json` 1.0.157 + `std::fs` + `std::fs::rename` | 1) `tauri-plugin-store` 2.5.1: async key-value API, own file, saves the whole store on `save()`; we need one debounced atomic write of one document and no JS permission surface. 2) `rusqlite`: schema/migration cost for a single opaque JSON document. 3) `sled`/`redb`: same objection, plus file-lock issues on Windows. |
| Serialisation | **`serde` 1.0.230** (derive), **`serde_json` 1.0.157** | `simd-json`: not worth the build complexity for 35 KB. |
| Errors | **No crate** — commands return `Result<Envelope, String>` where `Envelope` is always `Ok` | `thiserror`/`anyhow` add value inside Rust, but every command must serialise `{success:false,error}` rather than reject the promise (§3.1). Adopt `thiserror` later if internal error taxonomy grows. |
| Logging | **`tauri-plugin-log` 2.10.2** (optional, M5) or plain `eprintln!` + a `--console` build | `log`+`env_logger`: no file sink, useless in a `windows_subsystem = "windows"` build. Decide at M5; not a M1 dependency. |
| Process cleanup | closing the ConPTY (drop master) plus `killer.kill()` (§2.3) **and a Windows job object** (`src-tauri/src/job.rs`, `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`, assigned to every spawned child; D22) — reaps detached grandchildren on app kill | `windows` **0.62.2** Job Objects (`CreateJobObjectW`/`SetInformationJobObject`/`AssignProcessToJobObject`; `JobObjectExtendedLimitInformation` is a free const): previously declined *for parity* (D20/R5), adopted under D22 and verified live. `taskkill /T /F`: only works while the parent PID is still alive, so if ever used it must run *before* closing or killing. |
| Runtime | **No `tokio` dependency** — `std::thread` for PTY I/O, `tauri::async_runtime` if a timer is ever needed | `tokio` direct: adds a runtime decision to a program that only needs blocking pipe reads and one timer. |

Crate count for M1: `tauri`, `tauri-build`, `serde`, `serde_json`, `portable-pty`, `tauri-plugin-global-shortcut`. That is deliberately small.

---

## 5. Per-feature migration table

Effort: S ≤ half a day, M ≈ 1–2 days, L > 2 days. Risk is risk *of the port*, not of the original.

| Feature | Electron mechanism | Tauri/Rust mechanism | Effort | Risk |
|---|---|---|---|---|
| Frameless opaque window | `frame:false`, `transparent:true` (ineffective) | `decorations:false`, `transparent:false`, `shadow:false`, `backgroundColor:"#1a181a"` | S | L |
| Window position/size restore | `windowUtils.getBounds` + electron-store | `app_config_dir` JSON + monitor validation + scale-factor correction | M | M |
| Default bounds (primary monitor, full width, half height) | `screen.getPrimaryDisplay().bounds` | `primary_monitor().position()/size()` | S | L |
| Alt+` quake toggle | `globalShortcut` + 9-frame `setBounds` | plugin + animator thread + `set_position` | M | M |
| Alt+Shift+` reset | `globalShortcut` + `screen.getDisplayMatching` | plugin + `current_monitor` + `set_bounds` | S | L |
| Alt+` registration failure handling | silently logs (`globalShortcuts.js:38-45`) | **fail fast**: FATAL log + error dialog + `exit(1)` before the window (§2.4, R4, D14) | S | L |
| PTY spawn | `@lydell/node-pty` | vendored `portable-pty` (§2.6) `openpty`+`spawn_command`, `TERM=xterm-color` via env | M | **H** |
| Terminal output → renderer | `webContents.send` + `ipcRenderer.on` | base64 `Channel<String>` + coalescer thread (§6.3) | M | **H** |
| Terminal input → PTY | `ipcRenderer.invoke` per keystroke | sync command → mpsc mailbox → owner thread | S | M |
| Terminal resize | `invoke` cols/rows | `resize_terminal` → `master.resize` | S | L |
| Terminal exit → tab close | `onExit` → `terminal-exit` | waiter → drop master → coalescer sends exit after final flush | S | M |
| Close terminal on unmount | `terminal.kill()` | mailbox `Close` (drop master) + `killer.kill()` | S | M |
| Kill all on quit | `before-quit` / `window-all-closed` | `RunEvent::ExitRequested` + `Exit` | M | M |
| Shell discovery | `execSync('where …')` | `Command::new("where")` with `CREATE_NO_WINDOW`, ordered `Vec` | S | L |
| `shells` user overrides | electron-store key | same JSON key, unused in practice | S | L |
| Layout save | `ipcRenderer.invoke` → electron-store sync write | `save_layout` → opaque `Value` + 250 ms debounce | S | M |
| Layout load | `store.get('layout')` | `load_layout` with `Option<Value>` | S | L |
| Window controls (min/max/close) | `window-control` switch | `window_control` app command (no capability needed) | S | L |
| Dev/prod URL loading | `isDev` + `loadURL`/`loadFile` | `build.devUrl` / `build.frontendDist` | S | L |
| DevTools in dev | `webContents.openDevTools()` | right-click → Inspect (dev builds) ⚠️ | S | L |
| xterm + WebGL renderer | unchanged | unchanged (WebView2 WebGL) | S | M |
| Monaco + no-op worker | unchanged | unchanged; CSP must stay permissive for `blob:` workers | S | M |
| fortune-sheet | unchanged | unchanged | S | M |
| FlexLayout drag & drop | HTML5 DnD | HTML5 DnD **with `dragDropEnabled:false`** | S | **H** |
| Ctrl+T / Ctrl+Tab | document capture listeners | unchanged | S | L |
| Focus manager 1 s poll | `setInterval` | unchanged (interacts with hidden-window throttling) | – | M |
| Top bar drag region | `-webkit-app-region: drag` | try unchanged ⚠️, else `data-tauri-drag-region` (§6.5) + new drag strip | S | M |
| Packaging | electron-builder NSIS | `bundle.targets:["nsis"]`, `bundle.windows.nsis`, WebView2 install mode | M | M |
| Data migration | – | one-time read of `%APPDATA%\flexclaude-terminal\config.json` | S | L |

---

## 6. Frontend reuse strategy

### 6.1 Verbatim

`src/App.jsx`, `src/components/*.jsx`, `src/hooks/useFocusManager.js`, `src/scss/**`, `index.html` (minus the broken `/vite.svg` icon reference at `index.html:5` — there is no `public/` directory, so it 404s under `tauri.localhost`), `vite.config.js` except the two additions below.

### 6.2 Changed

| File | Change | Why |
|---|---|---|
| `src/main.jsx` | +1 line: `import './platform/electronAPICompat.js';` | installs `window.electronAPI` before render |
| `src/platform/electronAPICompat.js` | new, ~50 lines | §3.2 |
| `vite.config.js` | add `clearScreen:false`, `server: { port:5173, strictPort:true }` | Tauri owns the terminal; a silent port change breaks `devUrl` |
| `index.html` | drop the `/vite.svg` link or add the file | avoids a devtools 404 |
| `package.json` scripts | `dev: "tauri dev"`, `build: "tauri build"`, keep `dev:react` as the `beforeDevCommand` target | CLI-driven |

Do **not** change `base: './'` (`vite.config.js:6`) — relative asset URLs are exactly what `tauri://localhost`/`http://tauri.localhost` needs.

Do **not** lower `build.target`. The Electron renderer was built for a 2024-era Chromium; WebView2 158 is current, so the old Electron build target was the constraint, not WebView2.

### 6.3 How Tauri actually moves data to JS (verified, and why it changes the PTY design)

From `tauri 2.13.0`'s `ipc/channel.rs` (docs.rs source view):

* JSON payloads (`InvokeResponseBody::Json`) are delivered by **`webview.eval(...)`** — i.e. a JavaScript source string evaluated in the page.
* Raw payloads above a threshold go through a **fetch-based** path (`FETCH_CHANNEL_DATA_COMMAND`), with a source comment: *"8192 byte JSON payload runs roughly 2× faster through eval than through fetch on WebView2 v135"*.
* `Channel::send` is callable from any thread (the doc says the channel may be "stored in the app state or moved to another thread").

Consequences for this app:

1. Each message has a **fixed per-message cost** (an `eval` for small payloads). Therefore **batch**: the coalescer merges whatever the reader has queued (up to 64 KiB) and sends one message per drain — but flush as soon as the backlog drains, never gated on "idle" (§2.3). A 5,000-message/s firehose becomes ~125 messages/s.
2. Send **one batch per `Channel::send`**, never one per `read()`.
3. ~~Prefer `Response::new(bytes)` (`Channel<Response>`) over `Channel<String>`~~ — **overturned by live testing (2026-12-13)**. Raw-byte payloads travel as JSON arrays of byte literals — inline via `eval` under `MAX_RAW_DIRECT_EXECUTE_THRESHOLD` (~1 KiB), through a fetch round-trip above it — and the fetch response re-serializes the same way (`ipc/channel.rs` + `ipc/protocol.rs`, tauri 2.13). For high-frequency byte streams like PTY output this is the **slow** path. The shipped transport is **base64 in a `Channel<String>`**, decoded in JS with `Uint8Array.fromBase64` (single string payload, one eval, no fetch hop). Verified: base64 streaming is fast and lossless end-to-end.
4. Ordering is guaranteed by the JS `Channel` (index-based reordering buffer), so no sequence numbers are needed.

**Rejected transport: a localhost WebSocket server** (the unused `ws` dependency hints at this being considered before). It would move bytes outside the IPC layer and could be faster for very large floods, but it adds a listening socket (firewall prompt on first run), port allocation, an auth token, and a second lifecycle to clean up — for a workload that a 125 msg/s channel handles comfortably. Keep it as the **plan B** if M4's throughput test fails (R1).

### 6.4 Drag and drop

This is the single biggest WebView2-specific landmine.

Tauri's window config documents `dragDropEnabled`: *"Disabling it is required to use HTML5 drag and drop on the frontend on Windows since we replace the drag drop handler of WebView2"* (verified). The app's entire layout UX is HTML5 DnD — component tiles set `text/plain` (`TopBar.jsx:81-82`), shell buttons set `application/shellid` (`ShellButton.jsx:12`), and FlexLayout's `onExternalDrag` reads `dataTransfer.types` during `dragover` (`App.jsx:261`, `287`).

Actions:

1. Set `"dragDropEnabled": false` on the main window (config) / `disable_drag_drop_handler()` on the builder ⚠️.
2. Add a document-level guard so a file dropped from Explorer does not navigate the webview away from the app (Chromium's default). Two lines in `src/main.jsx`: `window.addEventListener('dragover', e => e.preventDefault())` and `window.addEventListener('drop', e => e.preventDefault())`, **after** checking the event target is not inside `.flexlayout__layout` — simpler and safer: register on `window` with `{capture:true}` and only `preventDefault()` when `e.dataTransfer.types` does not contain `text/plain` or `application/shellid`. Otherwise the guard would swallow FlexLayout's own drops.
3. Do not rely on `dataTransfer.getData()` during `dragover` — the existing code already works around this with refs (`App.jsx:29`, `264-266`); keep it.

### 6.5 Renderer behaviour that changes under Tauri/WebView2

| Behaviour | Reality | Mitigation |
|---|---|---|
| Hidden-window timer throttling | Tauri's `backgroundThrottling` config is **documented as unsupported on Windows** ("Linux / Windows / Android: Unsupported"), and the default browser policy "will throttle timers and even unload the whole tab … after roughly 5 minutes when a view became minimized or hidden". A quake window is hidden most of its life. | Treat as a first-class test (M3 acceptance): hide 10 minutes, run a 50 MB output job, show, compare buffer. Mitigations in order: (a) on show, `emit` a low-frequency `window-shown` event (events are only unsuitable for *high-frequency* data, §3.1) → `fit()` + `terminal.refresh(0, rows-1)`; (b) if output stalls, replace `window.hide()` with "move off-screen by one monitor height" so `visibilityState` stays `visible` (cost: appears in Alt+Tab); (c) avoid timer-based work in the hot path (the coalescer is Rust-side, so this is already true). ⚠️ severity to be measured |
| HTML5 DnD | Broken unless the Tauri drag-drop handler is disabled | §6.4 |
| Monaco workers | The no-op blob worker (`EditorComponent.jsx:10-13`) relies on `new Worker(blob:)` being allowed. With `csp: null` (Tauri default, verified) there is no policy to block it ⚠️. | Keep as-is; if workers fail, add `worker-src blob:` to a CSP rather than changing the workaround |
| xterm WebGL | WebView2 exposes WebGL2, but GPU blocklists/SwiftShader fallbacks exist; the source already try/catches (`TerminalComponent.jsx:52-61`) | Keep the fallback exactly as-is; test on a VM with no GPU |
| Ctrl+T / Ctrl+Tab | Document-level capture listeners are unaffected by Tauri | none |
| `-webkit-app-region: drag` | **Resolved in M1.** The CSS does nothing here. Tauri injects `drag.js` (`tauri-2.13.0/src/window/scripts/drag.js`) into every window, which listens for `mousedown` and calls `plugin:window\|start_dragging` (double-click → `internal_toggle_maximize`). A bare `data-tauri-drag-region` drags only when the event target *is* that element, so descendants of `.top-bar` are excluded automatically — exactly the `-webkit-app-region: no-drag` semantics the SCSS already asks for | `data-tauri-drag-region` on `.top-bar` in `TopBar.jsx`, plus a 4 px absolutely-positioned `.drag-strip` in `App.jsx` rendered only while the top bar is hidden. `core:window:allow-start-dragging` is in `capabilities/default.json` (verified present in the generated ACL manifests); the injected script's invokes go through `__TAURI_INTERNALS__` |
| Browser accelerator keys | F5 / Ctrl+R / Ctrl+P would reload or print the app | set `"browserAcceleratorKeys": false` (Windows; default `true`; key name read from a summary of the config reference ⚠️) |
| Window resize → xterm fit | ResizeObserver fires on WebView2 resizes | none (existing 100 ms debounce is fine) |
| DevTools | `openDevTools()` has no direct equivalent | dev builds: right-click → Inspect (enabled by default in debug) ⚠️ |
| Zoom | `zoomHotkeysEnabled` defaults off; Ctrl+wheel could still zoom the page and desync xterm's cell metrics | set `"zoomHotkeysEnabled": false` explicitly |

### 6.6 Keyboard/UX parity notes

* ~~`Alt+`` may be swallowed by some keyboard layouts/IME; the source logs a failure (`globalShortcuts.js:38-45`) and continues. Keep that, plus show the window.~~ **Superseded (user decision 2026-12-13):** registration failure is **fatal** — FATAL log + modal error dialog + `exit(1)` before the window is created (§2.4 step 2, R4, D14). Verified live (B5).
* The shortcut must fire on **press** only (`ShortcutState::Pressed`, verified enum), otherwise one keypress triggers show-then-hide.

---

## 7. Phased milestones

Each milestone is shippable on its own and has a pass/fail list. "Pass" means observed on Windows 11 26100 with WebView2 158.

### M1 — Walking skeleton (1 PTY, real window, no layout persistence)

Build: vendored `portable-pty` with patches P1 and P2 (§2.6) + Tauri app + Rust `create_terminal`/`write_terminal`/`resize_terminal`/`close_terminal` + compat shim + one hard-coded terminal tab.

Pass criteria:

1. `cargo tauri dev` opens a frameless, opaque, **taskbar-less** window at the saved-or-default bounds; no white flash; no console window.
2. The default tab spawns `cmd.exe /k` in `%USERPROFILE%`; typed characters echo; `dir` output renders; ANSI colours render.
3. Resizing the window refits the terminal within 250 ms and `stty`-visible dimensions in WSL match `cols`/`rows` (checked via `wsl stty size`).
4. Typing `exit` closes the tab and the tab does **not** reappear. A command that prints and exits at once loses none of its output.
5. Closing the window leaves **no** `cmd.exe`, `OpenConsole.exe`, or `conhost.exe` children (Task Manager + `Get-CimInstance Win32_Process | ? ParentProcessId`).
6. Alt+`` hides the window when it is focused and focused-but-hidden brings it back, with **no slide animation** (user decision 2026-12-10; `src/toggleAnimation.js` is not ported). Alt+Shift+`` is **not implemented** (user decision, same date).
7. `std::fs::rename` overwrite test passes (write temp, rename over existing config) ⚠️.
8. Each of `cmd`, `pwsh`, `powershell`, `wsl` shows a prompt with no keypress, every time across 20 opens.
9. In a terminal run `start /b ping -t localhost`, then close the tab: `ping.exe` is gone. If it survives, add the Job Object (R5).
10. A unit test of `clone_killer().kill()` on a running shell returns `Ok` (patch P2).
11. The window can be dragged, both with the top bar shown and hidden.

### M2 — IPC completeness, renderer untouched

Build: all 8 commands, both channels, `get_available_shells`, layout save/load, `window_control`; compat module finished.

Pass criteria:

1. `git diff` of `src/` shows only `main.jsx` (the shim import and drag guard), `src/platform/`, and the drag-region edits of §6.5.
2. Add terminal/editor/spreadsheet from the top bar; type in the editor; edit a spreadsheet cell; drag a tab; restart → layout, editor text, language, and cell data all restored.
3. The written `config.json` has the **same key names** as the Electron file (`layout`, `bounds`, `shells`) and an editor tab's `config` contains `editorContent` + `editorLanguage`.
4. Deleting `config.json` starts from the default layout (`App.jsx:166-170`).
5. `load_layout` with an empty store returns `{success:true}` with **no** `layoutJson` key (assert on the wire, not just in JS).
6. Unknown `window-control` action returns `{success:false,error:"Unknown action"}` (parity with `main.js:349-350`).
7. Rewriting 200 times in 10 s produces at most 40 disk writes (debounce works) and never a truncated file.

### M3 — Quake hardening and lifecycle

Build: monitor-aware bounds with scale factor, `--hidden`, shortcut-failure fail-fast (error dialog + exit), teardown kill, hidden-window test.

Pass criteria:

1. ~~100 % → 150 % display scaling between runs does not change the window's apparent size.~~ **Deferred (user decision 2026-12-13; B1).**
2. ~~Unplug the monitor the window is on, restart → window appears on the primary monitor at full width × half height.~~ **Deferred (user decision 2026-12-13; B2).**
3. Save a bounds rect whose centre is off-screen → rejected (default used). This is stricter than `windowUtils.js:25-30`, which only tests the top-left point.
4. Start with `--hidden` → nothing visible, no taskbar entry; `Alt+`` reveals it.
5. Occupy `Alt+`` with another app, start normally → modal error dialog, process exits (code 1), the window is never rendered (user decision 2026-12-13; supersedes the original "window visible" criterion).
6. ~~Hide for 10 minutes with a `for /L` job emitting ~50 MB → on show, `Ctrl+End` scrollback shows the tail and the terminal is responsive within 500 ms.~~ **Deferred (user decision 2026-12-13; B6, R2).**
7. `taskkill /F` on the app process leaves no orphan shell or `conhost.exe` (add the Job Object if it does).
8. Minimizing the window never persists the *minimized* rect as `bounds` (`is_minimized()`/`is_maximized()` guard in `window/bounds.rs::save`; verified live 2026-12-13 — minimize left the saved rect untouched).

### M4 — Perf + platform parity

**Deferred (user decision 2026-12-13): the whole M4 perf battery is parked**
until later — do not block on it. Per D22 (parity dropped), items 3–6 are
opportunistic only; items 1–2 (throughput) return when the app nears release.

Pass criteria (parked):

1. `type` a 20 MB text file (`Get-Content big.log -Raw`) into a terminal: no dropped/duplicated lines, UI stays interactive (measure input→echo latency < 100 ms), CPU reasonable.
2. 8 concurrent terminals, each running a 1 MB/s emitter: memory stable over 5 minutes (< 500 MB), no message coalescing corruption (verify with a checksum: `certutil -hashfile` output matches).
3. Drag a shell button onto a tabset → creates a split with the chosen shell; drag a top-bar tile → creates a tab. Dropping a `.txt` file from Explorer does not navigate away.
4. WebGL renderer loads (console log from `TerminalComponent.jsx:58`) or cleanly falls back on a GPU-less VM.
5. Monaco loads 16 languages without worker errors.
6. Spreadsheet edit → 50 ms persist → restart restores formulas and styles.

### M5 — Packaging

**Deferred in full (user decision 2026-12-13, after the After-M6 backlog
completed): packaging is parked; M6 is the next task.** The release binary
already builds and runs (`cargo build --release --features
tauri/custom-protocol`, smoke-tested 2026-12-13); what remains is the
installer/icon/updater story below.

Pass criteria (parked):

1. `tauri build` produces an NSIS installer with `productName` "FlexClaude Terminal", the same icon, and per-user install.
2. Fresh Windows 11 VM without WebView2 → installer bootstraps/installs the runtime (choose `webviewInstallMode` deliberately; default is a silent bootstrapper download ⚠️).
3. Installed app writes to `%APPDATA%\com.example.flexclaude-terminal\config.json`; first run imports an existing `%APPDATA%\flexclaude-terminal\config.json`.
4. Uninstall removes the binary and shortcut; user config is left in place (documented).

### M6 — Cutover

**Simplified (user decision 2026-12-13, D22): no side-by-side parity soak.**
Parity with the Electron app is dropped — the Tauri app carries new
features/fixes and is the product going forward.

1. ~~Run both apps side by side for a week~~ — cut. Config import
   (`%APPDATA%\flexclaude-terminal\config.json` → Tauri dir) is kept as-is.
2. Delete `src/main.js`, `src/preload.js`, `src/globalShortcuts.js`, `src/toggleAnimation.js`, `src/windowUtils.js`, `src/shellConfig.js`, remove `electron`, `electron-builder`, `ws`, `@lydell/node-pty`, `electron-store`, `concurrently`, `wait-on` from `package.json`.
   **Status 2026-12-13: only the six file deletions remain.** `package.json`
   and `package-lock.json` are already Electron-free (verified: no
   electron/electron-builder/node-pty/electron-store/ws/concurrently/
   wait-on entries); the six files reference only each other and nothing in
   the renderer imports them (`index.html` loads `src/main.jsx`; repo-wide
   grep clean). The Electron repo `C:\dev\AI\FlexClaude2` stays untouched
   (read-only rule) — the user's packaged app keeps working independently.
   After deletion: `npm run build:react` + `npm run dev` + `cargo test` as
   the verification pass.
3. ~~Keep `TestDragButton.jsx` deletion as a separate, clearly-labelled commit (it is unreferenced).~~ **Done 2026-12-13** — deleted with the parity-improvements batch (zero references; renderer edits are no longer forbidden).

### After M6 — roadmap (2026-12-14)

The three post-cutover backlog items (quake slide animation, application
preferences, shortcut settings) were implemented and live-verified 2026-12-13;
details and evidence in PROGRESS.md (decisions D23/D24, §11). That backlog is
closed. The roadmap below was agreed with the user 2026-12-14 on branch
`feature/post-m6-improvements`. Not milestones — additive work.

**Batch 1 (next, in this order): F2 → P1 → P3 → F6.**

Pre-release gates (already scheduled, deferred by user decision — unchanged):
M5 packaging/updater, M4 perf battery, M3 B1/B2/B6. Run them before any
roadmap item ships.

#### New features

| # | Feature | Notes / anchor |
|---|---|---|
| F1 | Per-tab working directory | New/split terminals always spawn in home. Track cwd per PTY (OSC 7 reporting or a shell hook at spawn), store in `pty/session.rs`, pass to `create_terminal` for new tabs in that cwd. |
| F2 | Split-pane UI | `App.jsx::addSplitTerminal` exists and `TopBar` receives the prop, but nothing ever calls it — dead wiring. Expose via tab context menu and/or a shortcut action. Nearly free. |
| F3 | More shortcut actions | Today only 5 (`shortcuts.js SHORTCUT_ACTIONS`): add close-tab (Ctrl+W), direct tab jump (Ctrl+1…9), copy/paste. Mirror in Rust `settings.rs Shortcuts::default()`; conflict detection comes for free. |
| F4 | Web links | xterm WebLinksAddon + Ctrl+click; load alongside SearchAddon in `TerminalComponent.jsx`. |
| F5 | Process-exit notification | Toast/notification when a PTY exits (tab currently just disappears); `terminal-exit` channel already exists. |
| F6 | System tray icon | Show/hide, settings, quit. Resolves the "settings gear unreachable with TopBar hidden" rough edge. |
| F7 | Single instance | `tauri-plugin-single-instance`; second launch focuses the existing window. D17 was never implemented: today a second launch either fails hotkey registration (fatal exit) or duplicates a windowless window. |
| F8 | Command palette | Ctrl+Shift+P: jump to tabs, toggle top bar, open settings; pairs with the existing shortcut surface. |
| F9 | File-backed editor tabs | Monaco content lives in the layout JSON (R10 write amplification). Open/Save via native dialogs, language from extension; keep in-memory as fallback. |
| F10 | Named layout presets | Save/switch workspace arrangements; FlexLayout model already serializes cleanly. |
| F11 | Custom shell profiles | Revive the dead `shells` config key (§1.6/C9): UI for name/executable/args. |
| F12 | Quake position/size settings | Edge (top/bottom/left/right) + height %, remembered per monitor; today fixed full-width × half-height. |

#### Polish

| # | Item | Notes / anchor |
|---|---|---|
| P1 | Gate `console.log` out of prod builds | `App.jsx`/`TopBar.jsx`/`TerminalComponent.jsx` log drag payloads and layout JSON in production. Vite `esbuild.drop` or `import.meta.env.DEV` gates. |
| P2 | Cap/rotate `app.log` | `log.rs` is append-only; a long-running quake app can grow it unbounded. |
| P3 | `config.json.bak` + fallback | R14 proposed it; not implemented (no `.bak` handling in `config.rs`). Cheap robustness for the file holding all layout state. |
| P4 | Terminal spawn failure state | `createTerminal` failure only `console.error`s → blank tab. In-tab error state + Retry. |
| P5 | Derive tab counters from ids | `App.jsx` re-derives counters by `parseInt` on tab *names*; renaming a tab can cause id collisions. Parse ids instead. |
| P6 | Persist the layout `global` block | §1.8.4 defect: saved file carries `"global": {}`, so `defaultJson.global` options silently stop applying after the first save. |
| P7 | Scrollback to a backend file store | localStorage (~5 MB quota, sync writes, oldest-first eviction) → backend files keyed by terminal id. Optional "history restored" watermark on restored tabs. |
| P8 | Dead-code sweep | `src/App.css` (app uses SCSS — verify unused); split wiring folds into F2. |
| P9 | JS tests (vitest) | 34 Rust tests, zero JS. Pure logic first: scrollback capture/trim, `parseBinding`/`matchesBinding`, settings merge. |
| P10 | Cosmetics | Sass deprecation warnings under Vite; `wsl` never run end-to-end under this code. |

#### Batch 2 — requested 2026-12-17 (docs-only session; not started)

Requested by the user for the next dev sessions; recorded docs-only (no code
touched). F17's first slice (pwd only) was implemented 2026-12-22 — further
status-bar content remains gated by the user.

| # | Feature | Notes / anchor |
|---|---|---|
| F13 | Disable tab rename for file-backed editor tabs | Tabs opened from disk (F9) are named after the file; disable rename for them. |
| F14 | Modified-file protection in the editor | Star on the tab title + alert before closing when a file opened from disk changes. User wording is ambiguous between dirty-buffer protection and external-change detection — confirm scope before implementing. |
| F15 | "Open File location" in the editor context menu | For tabs opened from disk; reveal the file in Explorer (e.g. `explorer /select,<path>` via a Tauri command). |
| F16 | pwd tracing across all known shells | **Implemented 2026-12-17/22** (D25). OSC 7 prompt hooks for pwsh/wps/wsl; PEB `CurrentDirectoryPath` read for `cmd` and `bash.exe` custom shells (Clink-proof, rc-proof). Known shell ids: `cmd`, `powershell`, `wps`, `wsl`. |
| F17 | Status bar | **First slice implemented 2026-12-22** (`feat/status-bar`): one-line bar showing only the focused terminal's pwd (500 ms poll of `get_terminal_cwd`); empty for non-terminal focus. Further content gated by the user. |
| F18 | Trim Monaco editor context menu (if possible) | Remove the first context-menu group: Go to Definition, Go to References, Go to Symbol, Peek. User said "if possible" — verify feasibility in Monaco 0.58.0 (candidate direction: filter context-menu actions via editor override / menu registry; unverified). |
| F19 | Remove SPLIT from the top bar | Drop the SPLIT control from the top bar; underlying split feature (F2) stays unless told otherwise. |
| F20 | Chord-style shortcuts after top bar shown | Ctrl+T opens + focuses the top bar; while focused, single-key chords apply (e.g. T = new terminal). Extends shortcuts.js SHORTCUT_ACTIONS / settings.rs Shortcuts; needs a top-bar-focused context + conflict detection. |
| F21 | Focus new module instance after init | Any newly created module (terminal, editor, …) is focused right after it is initiated. |
| F22 | Module instance numbering reflects current state | Name "Editor" if no other Editor is on the layout; counter must not increment per session-created instance (today: create → close → create = "Editor 2"). Related to P5 (derive counters from ids). |
| F23 | Tab navigation on currently focused layout part | Default Ctrl+Shift+Tab; cycles tabs within the focused layout part (tabset). Scoped to the focused part, not global. Extends the shortcut system. |

#### Batch 3 — requested 2026-12-23

| # | Feature | Notes / anchor |
|---|---|---|
| F24 | Terminal cwd retained across app restarts | **Implemented 2026-12-23** (D26). Backend captures each live terminal's cwd into a `terminalCwds` config key at shutdown (before `close_all`); `create_terminal` prefers the stored cwd over the renderer's (stale) `config.cwd`. Live-verified end-to-end. |

---

## 8. Risks and mitigations

Every boundary introduced by the port gets at least one entry.

**R1 — IPC throughput / latency at the Rust→JS boundary (H).**
Evidence: Tauri's event system evaluates JS per message; channels still `eval` small payloads (`ipc/channel.rs` source comment benchmarks WebView2 v135). A `cargo build` or `Get-Content` of a large file produces thousands of small PTY reads.
Mitigation: base64 in a `Channel<String>` (raw-byte `Channel<Response>` is the slow path — §6.3), drain-based coalescing up to 64 KiB, one send per batch, flush as soon as the backlog drains (no idle gate), no per-chunk logging (unlike `src/main.js:240`). Measure in M4 with a byte-exact checksum. Plan B: localhost WebSocket (§6.3).

**R2 — WebView2 throttling/suspension while the quake window is hidden (H).**
Evidence: Tauri documents the default suspend policy and states the `backgroundThrottling` config is unsupported on Windows.
Mitigation: keep the data path out of JS timers (done by design); refresh on show; if data stalls, switch to off-screen positioning instead of `hide()`. Acceptance test in M3.6. Also account for the 1 s `setInterval` in `useFocusManager.js:160-166` and the 100 ms fit debounce — both are allowed to be late while hidden.

**R3 — HTML5 drag-and-drop is dead until Tauri's handler is disabled (H).**
Evidence: verified config docs. Without it, FlexLayout's `onExternalDrag` never fires and the whole add/split UX disappears.
Mitigation: `dragDropEnabled:false`; add the file-drop navigation guard; M2.2 and M4.3 test both directions.

**R4 — Global shortcut failure creates an unreachable app (M).**
Evidence: `show:false` + `skipTaskbar:true` + TopBar hidden by default; source only logs the failure (`globalShortcuts.js:38-45`).
Mitigation (implemented, user decision 2026-12-13): **fail fast** — registration failure → FATAL log + modal error dialog naming the shortcut + config flush + `exit(1)`, before the window is created. The dialog makes the cause visible to the user, so no tray icon or `--show` escape hatch is needed; `--hidden` does not bypass the check. Supersedes the earlier "always show unless `--hidden`" design.

**R5 — Orphaned shell/conhost processes on Windows (M).**
Evidence: in tests, closing the ConPTY ended a running shell, and force-killing the host left nothing behind (§2.6). Grandchildren are untested. The Electron app's "force kill" only terminates one PID (`src/main.js:184-190`).
Mitigation: close the ConPTY + `killer.kill()` (§2.3). If M1.9 or M3.7 finds survivors, add a Job Object with `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE` ⚠️. **M3 result (2026-12-13)**: `taskkill /F` left no orphan shell/conhost; a console-attached grandchild died with its tab (`CTRL_CLOSE_EVENT`); a *detached* grandchild (own console, `Start-Process`) survived app kill — identical to Electron's single-PID kill (C6), so the Job Object condition was judged not met at the time. **Superseded (D22, 2026-12-13)**: parity is dropped and performance/robustness wins; the Job Object is now **implemented** (`src-tauri/src/job.rs`, assigned to every spawned child in `setup`) and verified live — `taskkill /F` on the app killed a detached `ping` grandchild via `KILL_ON_JOB_CLOSE`.

**R6 — `portable-pty` behavioural differences vs `node-pty` (H).**
Known differences (§2.6): no reader EOF on shell exit; a startup cursor handshake (patched, P1); inverted `kill()` result (patched, P2). Remaining unknowns: `TERM` must be set manually (no `name` option); Ctrl+C/`\x03` delivery to `cmd.exe` depends on ConPTY input mode; `wsl.exe` interop with a Windows `cwd`; `-NoExit` behaviour is shell-side and unchanged.
Mitigation: M1 exercises cmd, pwsh, powershell, wsl; add an explicit `TERM=xterm-color` env; test Ctrl+C in `cmd /k` and in `wsl`.

**R7 — Transparent/frameless window regressions on Windows (M).**
Evidence: the source's transparency is visually dead (§1.2); transparent Tauri windows on Windows lose shadows and can flash/artefact during resize.
Mitigation: ship opaque (`transparent:false`), `shadow:false`, explicit `backgroundColor`. No window effects (user decision).

**R8 — DPI / multi-monitor geometry (M).**
Evidence: source validates only the top-left point (`windowUtils.js:25-30`) and stores DIP bounds.
Mitigation: physical pixels + stored scale factor + rect-intersection validation + M3.1/3.2/3.3 tests.

**R9 — Monaco worker / CSP interaction (M).**
Evidence: the renderer already uses a no-op blob worker to dodge a Vite-dev issue (`EditorComponent.jsx:10-13`).
Mitigation: keep `csp: null` initially; if a CSP is ever added, include `worker-src blob:` and `style-src 'unsafe-inline'` (Monaco injects styles). Test in M4.5.

**R10 — Layout write amplification (M).**
Evidence: save on every keystroke (`App.jsx:415-450`) and every spreadsheet op (`SpreadsheetComponent.jsx:69-80`); 35 KB file today, grows with content.
Mitigation: ~~debounce in Rust (250 ms) + flush on hide/exit; no renderer change needed~~ **Implemented renderer-side (2026-12-13, D22 lifts the verbatim-renderer rule)**: `App.jsx` debounces content saves (editor/spreadsheet text) with a 250 ms trailing timer; the JSON is rebuilt from refs at flush time; `pagehide` + unmount flush pending saves; structural changes (add/move/close tabs, layout edits) still save immediately. Verified live: a language change produced exactly one debounced save ~250 ms later, persisted to `config.json`.

**R11 — WebView2 runtime drift (L/M).**
WebView2 auto-updates; behaviour (GPU, DnD, timers) can change under the app. Mitigation: pin nothing (runtime is Evergreen by design), keep the bootstrapper mode in the installer, and record the runtime version in the log at startup.

**R12 — PTY lifecycle tied to React mount (M, inherited).**
Evidence: cleanup calls `closeTerminal` (`TerminalComponent.jsx:212-223`); a tab move can unmount/remount; a page reload used to lose all output produced while the page was down (PTYs survive, but the gap was gone).
Mitigation: accept parity (do not redesign), but implement the `Starting` placeholder and sink-swap (§3.3) so thrash cannot leak or double-spawn. **Gap closed (2026-12-13, D22)**: every flushed batch is also recorded in a per-terminal `ReplayBuf` (256 KiB cap, timestamps at delivery); `create_terminal` takes `since_ms` (the renderer passes the persisted scrollback's capture time) and `reattach` replays only chunks newer than it. Verified live: a reload mid-stream left zero missing ticks in the terminal.

**R13 — `Channel` lifetime and GC (L).**
If the JS `Channel` is dropped, the callback registry entry can be collected and messages vanish. Mitigation: the shim keeps `live` refs until exit (§3.2); Rust drops the sender on kill.

**R14 — Config corruption on power loss (L).**
Mitigation: temp-file + rename, keep the previous file as `config.json.bak` on first successful write of a session; load falls back to `.bak` then to defaults.

**R15 — Carrying a patched dependency (L).**
`src-tauri/vendor/portable-pty` will not pick up upstream fixes by itself. Mitigation: `PATCHES.md` lists both changes; re-check them on any version bump and drop the vendored copy if upstream makes them unnecessary.

---

## 9. Proposed repo layout

```
C:\dev\AI\FlexClaude2_RUST\
├─ PORTING_PLAN_BLIND.md
├─ package.json                    # renderer deps + @tauri-apps/api, @tauri-apps/cli
├─ package-lock.json
├─ index.html                      # verbatim minus /vite.svg
├─ vite.config.js                  # verbatim + clearScreen/strictPort
├─ src\                            # RENDERER — reused verbatim
│  ├─ main.jsx                     # +1 import line
│  ├─ App.jsx
│  ├─ components\
│  │  ├─ TerminalComponent.jsx
│  │  ├─ EditorComponent.jsx
│  │  ├─ SpreadsheetComponent.jsx
│  │  ├─ TopBar.jsx
│  │  └─ ShellButton.jsx
│  ├─ hooks\useFocusManager.js
│  ├─ scss\{app,colors.module,flex_theme,shell-button,style}.scss
│  └─ platform\
│     ├─ electronAPICompat.js      # window.electronAPI over invoke/Channel
│     └─ dragDropGuard.js          # file-drop navigation guard
└─ src-tauri\
   ├─ Cargo.toml
   ├─ build.rs
   ├─ tauri.conf.json
   ├─ capabilities\default.json    # core:default + core:window:allow-start-dragging
   ├─ vendor\portable-pty\         # 0.9.0 + patches P1, P2 and PATCHES.md (§2.6)
   ├─ icons\
   └─ src\
      ├─ main.rs                   # windows_subsystem attr + calls lib::run()
      ├─ lib.rs                    # Builder, setup (fail-fast shortcut, job, logging), RunEvent loop
      ├─ state.rs                  # AppState (terminals, config, focus, job, log_dir)
      ├─ job.rs                    # Windows job object, KILL_ON_JOB_CLOSE (D22)
      ├─ log.rs                    # append-only app.log in the config dir
      ├─ commands\
      │  ├─ mod.rs
      │  ├─ terminal.rs            # create/write/resize/close; create takes since_ms for replay
      │  ├─ layout.rs              # save/load
      │  ├─ shells.rs              # get_available_shells
      │  └─ window.rs              # window_control
      ├─ pty\
      │  ├─ mod.rs
      │  ├─ manager.rs             # map, spawn, kill-all; Starting/Ready slots, sink swap
      │  └─ session.rs             # owner/waiter/reader/coalescer threads, ReplayBuf, close
      ├─ shells.rs                 # ShellDef, ${VAR}, `where`, ordered Vec
      ├─ config.rs                 # JSON doc, debounce, atomic write, migration
      ├─ window\
      │  ├─ mod.rs                 # creation, show/hide
      │  ├─ bounds.rs              # validation, scale factor, defaults, save guard
      │  ├─ no_maximize.rs         # blocks Win+Up via comctl32 subclass
      │  └─ quake.rs               # plain hide()/show() toggle, no animation
      └─ shortcuts.rs              # NOT BUILT: merged into lib.rs setup
```

Two deliberate deviations from the tree above:

* **No `shortcuts.rs`.** One shortcut does not justify a module; the Alt+`
  registration lives in `lib.rs`'s `setup` (fail-fast, §2.4).
* **`window/mod.rs` holds no creation code.** The window is built in `lib.rs`,
  because Tauri creates `tauri.conf.json` windows *after* the setup hook runs,
  so bounds could not be applied before the first paint there.

`src-tauri/capabilities/default.json` can be minimal — verified doc statement: *"By default, all commands that you registered in your app are allowed to be used by all the windows and webviews of the app."* Global shortcuts are registered Rust-side, so the one extra grant is `core:window:allow-start-dragging`, needed if window dragging uses `data-tauri-drag-region` or `startDragging()` (§6.5). Keep `core:default` as well ⚠️ (confirm the identifier against the schema generated by `tauri-build`).

---

## 10. Corrections to the supplied analysis

Each item is a claim from the prior analysis that the source contradicts or omits. Format: claim → reality → evidence.

| # | Supplied claim | Reality | Evidence |
|---|---|---|---|
| C1 | Window uses `acrylic: true` (treated as a real effect) | `acrylic` is **not** a `BrowserWindow` option; Electron's option is `backgroundMaterial`. The app never calls the commented-out `setBackgroundMaterial('acrylic')`, and the page is painted opaque, so there is **no** translucency in the shipped app. | `src/main.js:115`, `src/main.js:126`, `src/scss/app.scss:26-29`, `index.html:13`; Electron API docs (fetched) |
| C2 | TerminalComponent uses "WebglAddon with canvas fallback" | There is no canvas renderer path. On failure the addon is simply not loaded and xterm's default renderer stays. | `src/components/TerminalComponent.jsx:50-61` |
| C3 | "6 components" but only five are listed | `TestDragButton.jsx` exists and is unreferenced anywhere. | `src/components/TestDragButton.jsx:3,56`; grep over `src/` |
| C4 | Layout is saved "on every layout change" (large, written every change) | Also saved on **every editor keystroke** and on every language change, plus 50 ms after every spreadsheet op — the dominant write source. | `src/App.jsx:415-450`, `452-487`, `489-537`; `src/components/EditorComponent.jsx:79-85`; `SpreadsheetComponent.jsx:69-80` |
| C5 | Bounds "validated against connected displays" | Only the top-left point is tested; size is never validated, so an oversized/partially off-screen rect is accepted. | `src/windowUtils.js:25-35` |
| C6 | Kills PTYs "with Windows force-kill by PID so no orphan cmd/conhost" | It calls `process.kill(pid)`, i.e. terminate **one** PID; grandchildren are not reaped. The claim overstates the guarantee. | `src/main.js:184-190` |
| C7 | `terminal-data` described as the hot path | True, but the analysis omits that main logs **every** chunk with `console.log`, which is itself a throughput cap. | `src/main.js:240` |
| C8 | Global shortcuts: Alt+` and Alt+Shift+` | Omits the 250 ms debounce and focus/blur tracking that make the toggle behave. | `src/globalShortcuts.js:4-5`, `12-13`, `20-35` |
| C9 | "electron-store keys: bounds, layout, shells" | `shells` has never been written on this machine and `updateConfig` has no caller; the key is aspirational. | measured `%APPDATA%\flexclaude-terminal\config.json` (keys: `layout`, `bounds`); `src/main.js:95-101` |
| C10 | Eight channels, all returning `{success,…}` | Correct, but the idempotent `existed` flag is the contract that makes remount-attach work and was not mentioned. | `src/main.js:222-225`, `254` |
| C11 | `preload.js` methods enumerated without the listener-identity contract | `onTerminalData` returns the *wrapped* function specifically so `removeListener` can remove it; the compat layer must preserve callable identity. | `src/preload.js:14-20`, `30-37`; `TerminalComponent.jsx:168`, `217-222` |
| C12 | "toggleAnimation ~150 ms … ~60 fps setTimeout frames" | Accurate (9 frames) but omits that `show()`+`focus()` happen before frame 0 and `hide()` happens 10 ms after the last frame. | `src/toggleAnimation.js:20-25`, `52-56` |
| C13 | Window lifecycle summary (`show:false`, `--hidden`) | Omits the lockout combination: `show:false` + `skipTaskbar:true` + top bar hidden by default + a failed shortcut = unreachable app. | `src/main.js:112-117`, `174-176`; `src/App.jsx:35`, `541` |
| C14 | `ws@^8.19.0` claimed unused (to be checked) | Confirmed unused in `src/`; also not required by the build scripts. Remove at cutover. | `package.json:30`; grep of `src/` for `ws`/`WebSocket` |

Non-blocking nits also corrected in the plan but not counted above: the repo's own `ARCHITECTURE_SUMMARY.md` has stale line counts (it says `TerminalComponent.jsx` is 221 lines; it is 278) and claims the terminal exit path "displays `[Process completed]`" when the app actually deletes the tab (`src/App.jsx:252-258`).

---

## 11. Decision log

| # | Question | Answer | Evidence | Confidence |
|---|---|---|---|---|
| D1 | Framework | Tauri 2.13.0 | fixed by brief; version verified on crates.io | High |
| D2 | Renderer changes | ~~One import + one new compat module~~ — superseded by D22: renderer edits are allowed; the verbatim rule is lifted | keeps `App.jsx`/components verbatim *for the port phase*; `window.electronAPI` is already feature-detected everywhere | High |
| D3 | preload replacement | Renderer compat module, not `initialization_script` | debug/tooling reasons; §3.2 table | High |
| D4 | PTY crate | `portable-pty` 0.9.0, vendored with two patches | API matches node-pty usage (`openpty`, `resize`, `try_clone_reader`, `take_writer`, `CommandBuilder`); defects in §2.6 | High |
| D5 | PTY data transport | ~~`Channel<Response>` + 8 ms/64 KiB coalescer~~ → **base64 in `Channel<String>`**, drain-based coalescing (≤64 KiB, flush as soon as the backlog drains, no idle gate) | raw-byte `Channel<Response>` verified slow (JSON byte arrays, fetch hop above ~1 KiB — §6.3); base64 fast and lossless live; 50 ms idle gate made typing echo laggy | High |
| D6 | Input ordering | sync command → mpsc mailbox | verified: non-`async` commands run on the main thread, so arrival order is preserved while the body is non-blocking | Medium-High |
| D7 | Terminal-exit ordering | waiter → drop master → send exit from the coalescer after final flush | reader gets no EOF until the master is dropped (§2.6); one sending thread guarantees data-then-exit | High |
| D8 | Persistence | own JSON file at `app_config_dir`, debounced atomic write, opaque layout | electron-store semantics reproduced exactly; avoids plugin file duplication | High |
| D9 | Config path | `%APPDATA%\com.example.flexclaude-terminal\config.json` | `app_config_dir()` = `config_dir/${bundle_identifier}` (verified); identifier from `package.json:46` | High |
| D10 | Data migration | one-time import from `%APPDATA%\flexclaude-terminal\config.json` | measured existing 35,833-byte file with `layout`+`bounds` | High |
| D11 | Window effects | opaque window, no effects | user decision 2026-12-10; `acrylic` in the source is a no-op | High |
| D12 | Drag & drop | `dragDropEnabled:false` | verified doc: required for HTML5 DnD on Windows | High |
| D13 | Window geometry | physical px + stored scale factor + rect validation | source's DIP/top-left-only check is insufficient | Medium-High |
| D14 | Global shortcuts | plugin registered in Rust, before window creation; press-only; failure → error dialog + exit(1) | `ShortcutState::Pressed` verified; user decision 2026-12-13 supersedes "failure → show window"; verified live (dialog + exit code 1) | High |
| D15 | `"Alt+\`"` spelling | `"Alt+\`"` parses (also `"Alt+Backquote"`) | `global-hotkey` 0.11.0 source: `parse_hotkey` splits on `+`, `parse_key` maps `` "`" `` → `Backquote` | High |
| D16 | Tokio | not added | blocking ConPTY reads need threads, not tasks | Medium |
| D17 | Single instance | not implemented in M1 | Electron has none; adding it changes behaviour (second launch becomes a no-op) | Medium |
| D18 | `ws` dependency | delete at cutover | unused in `src/` | High |
| D19 | Error convention | always `Ok(envelope)`, never `Err` | `saveLayout` call sites have no `.catch()` (`App.jsx:409,446,483,535`) | High |
| D20 | Windows child reaping | close ConPTY + `killer.kill()`; Job Object only if grandchildren survive — **reopened and superseded by D22** | M3.7 + M1.9 crit 9 verified (R5): detached grandchildren survived, parity with Electron (C6), Job Object declined *for parity*. D22 drops parity; Job Object now implemented (`job.rs`) and verified live (detached `ping` dies on app `taskkill /F`) | High |
| D21 | Toggle slide animation | ~~deferred to post-cutover backlog~~ **superseded: implemented 2026-12-13** (`window/quake.rs`, 9 frames / 150 ms, 250 ms debounce, D24 guard) | user decisions 2026-12-10 (cut) and 2026-12-12 (deferred, not abandoned); implementation + live slide sampling in PROGRESS.md | High |
| D22 | Parity with the Electron app | **Dropped (user decision 2026-12-13).** The Tauri app carries new features/fixes over the Electron one and is the product going forward. Focus: general performance and robustness. Consequences: (a) renderer edits allowed (D2 superseded) — debounce layout saves, event-driven focus-manager re-traversal, dead-code removal (`TestDragButton.jsx` deleted); (b) replay buffer for output produced during page reload (R12 rough edge closed); (c) Job Object reopens D20; (d) `is_minimized()` bounds guard; (e) M6 cutover simplified — no side-by-side parity soak; (f) M3 B1/B2/B6 and the M4 perf battery deferred (user decision, same day). Implemented and live-verified 2026-12-13; evidence in PROGRESS.md | High |
| D23 | Settings / preferences design | **New surface, not a port (user, 2026-12-13).** `settings` key in `config.json` with `schema_version`; opaque doc otherwise untouched. Strict `apply_patch` (unknown keys error; `quakeShortcut`/`schemaVersion` rejected — the quake shortcut travels through `set_quake_shortcut`, so a taken combination never leaves the app without a hotkey and config never describes an inactive binding). Bindings are accelerator strings shared by the in-app matcher (`src/platform/shortcuts.js`) and the Rust plugin. Themes apply to **xterm only** (UI chrome stays dark); live-apply via `terminal.options.*` without recreating terminals; font family/size commit on blur/Enter, steppers/select/checkbox immediately. In-app binding conflicts are blocked with a message; the global quake shortcut may legitimately overlap in-app bindings. Modal keyboard-isolated (app handlers inert while open). Implemented + live-verified 2026-12-13; evidence in PROGRESS.md | High |
| D24 | Bounds saves during the slide | **`animating` guard revived.** The slide thread owns `QuakeCtl::animating`; `Resized`/`Moved` handlers skip `bounds` writes while it is set, and the show path persists the final rect once after clearing it. `generation` lets superseded threads exit without touching the flag. Supersedes the §2.4 cut that removed both the guard and the 250 ms debounce. Implemented + live-verified 2026-12-13 (config `bounds` equal the post-slide rect; no write storm observed) | High |
| D25 | pwd tracing for shells whose prompt cannot be hooked | **PEB fallback for `cmd` and `bash.exe` custom shells, OSC 7 hooks retained for pwsh/wps/wsl.** `Terminal::cwd` reads the child process's PEB `CurrentDirectoryPath` (`NtQueryInformationProcess` + `ReadProcessMemory`, `pty/peb_cwd.rs`) on demand at `get_terminal_cwd` time; OSC 7 tracker is the fallback if the read fails. cmd's prompt-template hook is dead under Clink (injects its own prompt under ConPTY — zero OSC 7 in a ConPTY capture; `/D` would strip the user's AutoRun) and a `PROMPT_COMMAND` wrapper cannot survive a user's `~/.bashrc`; both processes call `SetCurrentDirectory` on `cd`, which keeps the PEB in sync. PowerShell is excluded — `Set-Location` never touches the PEB. Implemented + live-verified 2026-12-22 (cmd under Clink and MSYS2 bash track `cd`; evidence in PROGRESS.md) | High |
| D26 | cwd retention across restarts (F24) | **Backend-side, exit-time capture.** The backend is the authoritative cwd source (OSC 7 + PEB, D25), so `lib.rs` snapshots every live terminal's cwd into a `terminalCwds` config key before `close_all()` on shutdown — guarded by `AppState::cwds_captured` so the multiple exit events one shutdown emits capture exactly once (later ones would otherwise see the closed PTYs and wipe the map), and the capture *replaces* the map so terminals closed/exited since the last capture drop out automatically. `create_terminal` resolves the spawn cwd as **stored (if valid) → renderer `cwd` arg (if valid) → home**: the stored entry wins over the renderer arg because for a restored tab that arg is the stale creation-time value, while a split/new-tab carries a fresh id with no stored entry (F1/F16 inheritance unaffected). Chosen over renderer-side polling + a layout write because that depends on the pagehide flush completing during window teardown and is stale by up to one poll interval when the user `cd`s and closes quickly. Implemented + live-verified 2026-12-23 (evidence in PROGRESS.md) | High |

---

## Appendix A — claims NOT verified in this session (18)

| # | Claim | How to check |
|---|---|---|
| A1 | ✅ Resolved: `portable-pty` 0.9.0 uses **ConPTY** on Windows | `src/win/psuedocon.rs` calls `CreatePseudoConsole`; `--headless` conhost observed |
| A2 | `MasterPty`/`Child` are not reliably `Send`/`Sync`, motivating the thread-owns-object design | Compile a `Box<dyn MasterPty + Send>` variant; if it compiles, the mailbox could be simplified (not required) |
| A3 | `disable_drag_drop_handler()` is the builder method corresponding to `dragDropEnabled:false` | `docs.rs/tauri/2.13.0/.../struct.WebviewWindowBuilder.html` lists `disable_drag_drop_handler`; confirm it is the one wired to the config key |
| A4 | Tauri shortcuts registered via `Builder::with_shortcuts` + `with_handler` do not also require a JS permission | Register Rust-side only, then confirm the toggle works with `capabilities/default.json` containing only `core:default` |
| A5 | `core:default` is a valid permission identifier | Inspect the JSON schema emitted by `tauri-build` under `src-tauri/gen/schemas/` |
| A6 | `std::fs::rename` replaces an existing destination on Windows | Unit test in M1: write `a`, write `b`, `rename(b, a)`, read `a` |
| A7 | `backgroundThrottling` is ignored on Windows **and** the default policy actually suspends this app's webview when hidden | M3.6 (hide 10 min + 50 MB output). The doc quote is verified; the practical severity is not |
| A8 | `new Worker(blob:)` works in WebView2 under `csp: null` | M4.5: open the editor, check console for worker errors |
| A9 | WebGL addon initialises in WebView2 158 on this GPU | M4.4 console log; also test on a GPU-less VM |
| A10 | `-webkit-app-region: drag` still provides window dragging in a frameless Tauri window | M1: drag the top bar; if it fails, fall back to `window.start_dragging()` on `mousedown` ⚠️ |
| A11 | Right-click → Inspect is available in debug builds | M1: right-click the window under `tauri dev` |
| A12 | The NSIS default `webviewInstallMode` is a silent download bootstrapper | `tauri.conf.json` schema / `tauri build` output on a clean VM (M5.2) |
| A13 | `Channel::send` signature is `send<I: IpcResponse>(&self, data: I) -> tauri::Result<()>` | docs.rs `struct.Channel` method list (page rendered unusually in this session); usage with `?` is shown in Tauri's own docs |
| A14 | ✅ Resolved (2026-12-13): the crate in use is **`windows` 0.62.2** (not 0.101.0). `CreateJobObjectW` / `SetInformationJobObject` / `AssignProcessToJobObject` / `JOBOBJECT_EXTENDED_LIMIT_INFORMATION` / `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE` all verified present; note `JobObjectExtendedLimitInformation` is a **free const** (`pub const JobObjectExtendedLimitInformation: JOBOBJECTINFOCLASS`), not an enum variant or associated const. Implemented in `src-tauri/src/job.rs`, verified live | `src-tauri/src/job.rs`; app.log `job: created (KILL_ON_JOB_CLOSE)`; detached `ping` killed by `taskkill /F` on the app |
| A15 | `CREATE_NO_WINDOW` = `0x08000000` and `CommandExt::creation_flags` accepts it | `std::os::windows::process::CommandExt` docs + `where` smoke test (no console window flashes) |
| A16 | `"%APPDATA%\flexclaude-terminal"` is the Electron userData folder *by name resolution* (not just by observation) | `app.getName()` resolves `productName` then `name`; `package.json` has only `name` (`flexclaude-terminal`). The folder exists on this machine, which is consistent |
| A17 | `initialization_script` is exempt from CSP and runs before the first page script | Tauri/WebView2 `AddScriptToExecuteOnDocumentCreated` docs (rejected option, low stakes) |
| A18 | Vite's default `build.target` is safe for WebView2 158 (Chromium ≥ 120) | Compare WebView2 158's Chromium version with Vite's default target list |

Everything else asserted in this document was verified against crates.io, docs.rs, the Tauri v2 documentation, the npm registry, or the Electron source at the cited line during this session.

---

## Appendix B — evidence commands used (reproducible)

```
# crate versions
GET https://crates.io/api/v1/crates/<name>            -> crate.max_stable_version

# API surface
GET https://docs.rs/tauri/2.13.0/tauri/webview/struct.WebviewWindow.html
GET https://docs.rs/tauri/2.13.0/tauri/ipc/struct.Channel.html
GET https://docs.rs/tauri/2.13.0/src/tauri/ipc/channel.rs.html      # eval vs fetch, ordering
GET https://docs.rs/portable-pty/0.9.0/portable_pty/                 # openpty / try_clone_reader / take_writer
GET https://docs.rs/global-hotkey/0.11.0/src/global_hotkey/hotkey.rs.html  # "`" -> Backquote
GET https://v2.tauri.app/develop/calling-frontend/                   # events vs channels
GET https://v2.tauri.app/reference/config/                           # dragDropEnabled, backgroundThrottling, windowEffects
GET https://unpkg.com/@tauri-apps/api@2.13.0/core.js                 # Channel ordering, ArrayBuffer payloads

# app persistence, measured on this machine
%APPDATA%\flexclaude-terminal\config.json    (35,833 bytes; keys: layout, bounds)
```
