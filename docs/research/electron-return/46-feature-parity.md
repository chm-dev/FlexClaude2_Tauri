# #46 — Feature-parity and backend-gap inventory: what an Electron return must reimplement

Research date: **2026-12-25**. Research only; no code changed, no app
launched. Sources: current repo (`src/`, `src-tauri/src/`) and
`/home/chm/Dev/manyTerm2` (read-only), both read directly. Pre-registered
thresholds: `docs/research/electron-return/README.md` (#44).
Companion: `51-upgrade-path.md` (target Electron 45.8.2; this document
assumes that target, not 28).

## Verdict (short)

- The frontend is genuinely decoupled: **55 production call sites, 31
  distinct `electronAPI` methods**, all behind one shim
  (`src/platform/electronAPICompat.js:28-188`). A fresh Electron
  main/preload that honours the same names, args, return shapes and
  never-reject envelope serves **all** of `src/` unchanged except the
  6 files in §5.
- `manyTerm2` covers **8 of 28 Tauri commands** (terminal CRUD,
  `get_available_shells`, layout, `window-control`), and only 4 of those
  8 are contract-compatible without changes. It has **no** settings,
  presets, terminal history, custom shells, file I/O, clipboard, mtime,
  cwd, scrollback-replay, quake-height, or tray code.
- The Rust backend is **11,722 LOC** total, ~7,460 LOC before
  `#[cfg(test)]` modules (4,277 LOC of tests). A JS main-process
  reimplementation is **3,500–5,000 LOC** (production + tests) — not a
  929-LOC port.
- **Fresh shell (variant 1) is cheaper than revive-manyTerm2
  (variant 2)** — see §7. Revive saves the 8 partially-working
  handlers and `shellConfig.js`'s shell definitions, but pays the same
  20-command gap, the same Electron 28 → 45 upgrade (#51), the same
  config-store rewrite, and a second frontend transplant (delete
  `manyTerm2`'s 1,529-LOC frontend, graft 8,268 LOC). Fresh shell
  starts from the one contract that already works.

## 1. Corrected counts (issue text vs actual code)

| Claim in #44/#46 | Actual (grep, 2026-12-25) |
|---|---|
| "31 distinct `invoke(...)` call sites in `src/`" | **28** `invoke()` calls, all inside `src/platform/electronAPICompat.js:53-187`. No other `src/` file calls `invoke` directly. |
| "`≈ 12 electronAPI methods`" (manyTerm2 preload) | **12** preload methods (`preload.js:3-45`). Correct. |
| "≈ 929 LOC main" | **929** LOC exactly: `main.js` 358 + `preload.js` 45 + `globalShortcuts.js` 81 + `windowUtils.js` 43 + `shellConfig.js` 343 + `toggleAnimation.js` 59. Correct. |
| "≈ 11,722 LOC Rust" | **11,722** (`wc -l src-tauri/src`). ~7,460 pre-test-module, 4,277 test-module. Correct. |
| "`npm test` 358 passed / 25 files" | **Confirmed** by running `npm test` 2026-12-25: 25 files, 358 tests passed. |
| Shim surface | **32** methods defined (`electronAPICompat.js:28-188`); **31 used** in production code (55 call sites). Only `removeAllListeners` is unused outside tests — keep it for old-preload compatibility. |
| Tauri command surface | **28** `#[tauri::command]` functions across `commands/{terminal,files,clipboard,history,shells,layout,presets,settings,window}.rs`. |

The "31" in the issues is therefore a stale pre-shim count; the
authoritative numbers for effort work are **28 commands / 32 shim
methods / 31 used**.

## 2. Per-command inventory

Contract invariants (AGENTS.md, verified in `commands/mod.rs:17-31`):
every command resolves to `{success:true, ...}` or
`{success:false, error}` and **never rejects**; layout is a JSON
**object**, never a string; `get_available_shells` returns an ordered
array; `create_terminal` on an existing id returns `existed:true`
without respawning. Effort classes: **S** ≤ 1 day, **M** 1–3 days,
**L** > 3 days, for one experienced dev, Electron 45.8.2, node-pty
prebuilds assumed working (#51 gate).

### 2.1 Terminal / PTY commands

| Tauri command (handler) | Current contract | manyTerm2 coverage | Contract delta for Electron | Effort |
|---|---|---|---|---|
| `create_terminal` (`commands/terminal.rs:55`) | `(terminalId, shellId?, onData Channel<String base64>, onExit Channel<{exitCode}>, sinceMs?, cwd?)` → `{success, existed}`. Sync spawn; reattach on existing id + replay (§4). | **Stale.** `main.js:218` `(terminalId, shellId)` only; pushes raw `Buffer` via `webContents.send('terminal-data', id, data)`; no `sinceMs`/`cwd`; `existed:true` without reattach. | Replace Channels with `webContents.send` + a preload keyed by id (see §2.1 note); add `sinceMs` replay buffer and `cwd` validation (persisted `terminalCwds` wins — `terminal.rs:32-35`); keep sync-spawn-before-resolve (documented in `terminal.rs:5-13`). | **M** |
| `get_terminal_cwd` (`terminal.rs:209`) | `{success, cwd: string|null}` (null when unknown) or `{success:false}`. | **Missing.** | New: Windows PEB + OSC 7 tracker, Unix `/proc/<pid>/cwd` (§4). | **L** |
| `write_terminal` (`terminal.rs:163`) | `(terminalId, data string)` → `{success}` / `Terminal not found`. | **Present, compatible.** `main.js:267` same shape. | None. | **S** |
| `resize_terminal` (`terminal.rs:174`) | `(terminalId, cols, rows)` → `{success}` / `Terminal not found`. | **Present, compatible.** `main.js:278`. | None. | **S** |
| `close_terminal` (`terminal.rs:190`) | `(terminalId)` → `{success}`; sets `closing`, suppresses exit event. | **Stale.** `main.js:287` kills and deletes, but `onExit` still fires (no closing suppression). | Add closing flag; suppress exit event (§4). | **S** |
| `terminal-data` push | Channel of base64 strings; shim decodes and routes by id (`electronAPICompat.js:37-42`). | **Stale.** `webContents.send` with raw Buffer; preload `onTerminalData(callback)` only, no id argument (`preload.js:14`). | Preload must become `onTerminalData(terminalId, cb)` keyed like the shim (`electronAPICompat.js:126-133`), returning `cb` for `removeListener`. Raw Buffer over IPC is fine in Electron — base64 is a Tauri-Channel workaround, not needed. | **S** |
| `terminal-exit` push | Channel of `{exitCode}` (camelCase, null when unknown); only for unexpected exits. | **Stale.** `webContents.send('terminal-exit', id)` — no exit code, fires on explicit close too. | Carry exit code; suppress on explicit close (§4). | **S** |

### 2.2 Shells

| Tauri command | Current contract | manyTerm2 coverage | Delta | Effort |
|---|---|---|---|---|
| `get_available_shells` (`commands/shells.rs:18`) | `{success, shells: ShellDef[]}` — built-ins (existence-filtered, ordered) **then** custom profiles. `ShellDef` = `{id, name, executable, args, cwd, env, icon}`. | **Stale but close.** `main.js:257` → `listAvailableShells()` returns `Object.values(available)` — an array, and `ShellDef` shape is **identical** (`shellConfig.js:9-85`). Gaps: no `$SHELL`-first reorder on Unix, no `/etc/shells` extras, existence check via `where`/execSync, `getSpawnOptions` uses `TERM: xterm-color` (current: `xterm-256color` + `COLORTERM=truecolor`), no custom profiles. | Port `shells.rs:405-470` detection + `available_with_custom` merge; fix TERM/COLORTERM; keep definition tables verbatim. | **M** |
| `get_custom_shells` (`shells.rs:31`) | `{success, shells: [{id?, name, executable, args?}]}` — raw stored profiles only. | **Missing.** Old `shells` config key was never written (plan §1.6/C9, `config.rs:52-53`). | New: read `shells` array from config doc. | **S** |
| `save_shells` (`shells.rs:42`) | `(shells: array)` → normalised list echoed; assigns `custom-N` ids, rejects reserved/duplicate ids, empty name/executable. | **Missing.** | New: port `normalize_custom` (`shells.rs:550`), write through config writer. | **M** |

### 2.3 Files

| Tauri command | Current contract | manyTerm2 coverage | Delta | Effort |
|---|---|---|---|---|
| `read_text_file` (`commands/files.rs:35`) | `(path)` → `{success, content}`; guards: non-empty, regular file, ≤ 20 MiB, UTF-8 only (`read_to_string`). | **Missing.** Old EditorComponent read via `fs`? No — old frontend had no file-backed tabs at all. | New: `fs.promises.readFile`, same guards. | **S** |
| `write_text_file` (`files.rs:56`) | `(path, content)` → `{success}`; creates missing parent dirs. | **Missing.** | New: `fs.promises.writeFile` + `mkdir -p` parent. | **S** |
| `reveal_file_in_explorer` (`files.rs:143`) | `(path)` → `{success}`; file must exist. Win: `explorer /select,"…"` via `ShellExecuteW`; Linux: D-Bus `FileManager1.ShowItems` (5 s bounded) → `xdg-open` parent fallback. | **Missing.** | New: `shell.openPath` alone cannot select — Linux D-Bus + Windows `/select` must be reimplemented (bounded thread → async timeout). | **M** |
| `open_path_in_explorer` (`files.rs:182`) | `(path)` → `{success}`; directory must exist. Win: `explorer "…"`; Linux: `ShowFolders` → `xdg-open`. | **Missing.** | New: same FileManager1/`xdg-open` machinery as reveal. | **S** (shared with reveal) |
| `get_file_mtime` (`files.rs:107`) | `(path)` → `{success, mtimeMs}`; missing/unreadable → `{success:false}` (renderer treats as "unknown"). | **Missing.** | New: `fs.stat`, `mtimeMs`. | **S** |

### 2.4 History, layout, presets

| Tauri command | Current contract | manyTerm2 coverage | Delta | Effort |
|---|---|---|---|---|
| `save_terminal_history` (`commands/history.rs:23`) | `(terminalId, payload)` opaque `{t, v, lines}` envelope, stored verbatim as `<config>/terminal-history/<sanitised-id>.json`; atomic temp+rename; 1 MiB cap. | **Missing.** (Old app had no scrollback persistence.) | New: port `history.rs` (sanitise id: `[A-Za-z0-9._-]` else `_`). | **S** |
| `load_terminal_history` (`history.rs:38`) | `{success, exists:true, payload}` or `{success, exists:false}` (no `payload` key). Corrupt → `exists:false`. | **Missing.** | New: same, degrade-on-corrupt. | **S** |
| `delete_terminal_history` (`history.rs:49`) | Idempotent removal. | **Missing.** | New. | **S** |
| `save_layout` (`commands/layout.rs:24`) | `(layoutJson: object)` → `{success}`; stored verbatim under `layout`, debounced disk write. | **Present.** `main.js:301` same envelope. | Keep object-not-string check (old handler did not validate; add it). | **S** |
| `load_layout` (`layout.rs:33`) | `{success, layoutJson}` or `{success}` with **no** `layoutJson` key when absent (drives App's default-layout fallback). | **Stale.** `main.js:314` returns `{success, layoutJson: undefined}` → JSON-serialised as `{success:true}` with key dropped by accident, but if a layout is stored it returns the same shape. Behaviourally near-compatible; make the omission explicit. | None material. | **S** |
| `list_presets` (`commands/presets.rs:18`) | `{success, presets: {name: layoutJson}}` (empty object when none). | **Missing.** | New: read `presets` map from config doc. | **S** |
| `save_preset` (`presets.rs:30`) | `(name, layoutJson object)` → `{success}`; overwrites same name. | **Missing.** | New. | **S** |
| `delete_preset` (`presets.rs:44`) | `(name)` → `{success}`; idempotent. | **Missing.** | New. | **S** |

### 2.5 Clipboard, settings, window

| Tauri command | Current contract | manyTerm2 coverage | Delta | Effort |
|---|---|---|---|---|
| `read_clipboard_text` (`commands/clipboard.rs`) | `{success, text}`; empty/non-text → `{success:false, error:"clipboard is empty or contains no text"}`; Linux bounded 5 s. | **Missing.** | New: Electron main-process `clipboard.readText()` (#51: renderer clipboard removed in 44). | **S** |
| `write_clipboard_text` (`clipboard.rs`) | `(text)` → `{success}`; Win32 `SetClipboardData` / arboard on Linux. | **Missing.** | New: `clipboard.writeText(text)`. | **S** |
| `get_settings` (`commands/settings.rs:19`) | `{success, settings}` — full `Settings` document, normalised on load. | **Missing.** | New: read `settings` key, apply `normalize()` (§3). | **M** |
| `save_settings` (`settings.rs:31`) | `(patch)` partial camelCase → `{success, settings}` (normalised echo); unknown keys error; `defaultShell` must be a known shell; `quakeShortcut` rejected here (use `set_quake_shortcut`). | **Missing.** | New: port `apply_patch` + `normalize` (`settings.rs:151,203`) + shell validation. | **M** |
| `set_quake_shortcut` (`settings.rs:67`) | `(shortcut)` → `{success, shortcut}`; register **new before unregistering old**; only persists once live; invalid string errors. | **Stale.** `globalShortcuts.js` registers hardcoded `Alt+\`` / `Alt+Shift+\`` at startup only; no rebinding. | New: `globalShortcut.unregister`/`register` swap with old-first safety, persist on success. | **M** |
| `adjust_quake_height` (`settings.rs:137`) | `(delta: i32)` → `{success, quakeHeightPercent}`; `clamp_height` to 10–100 (pure, `settings.rs` tests); persists, live-resizes visible window anchored to `quakeEdge`. | **Missing.** Height was always ½ monitor (`windowUtils.js:7`, `globalShortcuts.js:64`). | New: port `clamp_height` + quake geometry (§4). | **M** |
| `window_control` (`commands/window.rs:14`) | `(action)` → `{success}` / `Unknown action`; `close` goes through the run loop's teardown. | **Present, compatible.** `main.js:328` identical actions. | Keep; ensure `close` flushes config + kills PTYs (Electron `before-quit` / `window-all-closed`). | **S** |

### 2.6 System integration (no IPC command — main-process only)

| Surface | Current Tauri implementation | manyTerm2 coverage | Delta |
|---|---|---|---|
| Tray | `lib.rs:122` `build_tray`: left-click toggles quake; menu Show/Hide, Settings (emits `open-settings` event), Quit. | **Missing.** No `Tray` anywhere. | New: `electron.Tray` + `Menu`; settings via `webContents.send('open-settings')` → App's listener (`App.jsx:940` — see §5). |
| Single instance + `--toggle` | `lib.rs:248-262`: second launch with exactly `--toggle` toggles the window; `--hidden` starts hidden but forces visible if shortcut registration fails. | **Partial.** `--hidden` exists (`main.js:173-176`); no `requestSingleInstanceLock`, no `--toggle`. | New: `app.requestSingleInstanceLock()` + `second-instance` handler. |
| Quake toggle | `window/quake.rs:494` LOC: 250 ms debounce, visible+focused → hide / visible-unfocused → focus / hidden → show; Windows 150 ms/9-frame slide, Linux instant + deferred EWMH activation; `animating`/`generation` guards. | **Partial.** `globalShortcuts.js` (81 LOC) + `toggleAnimation.js` (59 LOC) do the same *semantics* top-edge only; no debounce guard beyond a 250 ms timeout flag, no edge/height settings, no activation retry. | Port semantics; reimplement geometry/animation against `settings.quakeEdge`/`quakeHeightPercent`; keep 250 ms debounce. |
| Bounds | `window/bounds.rs` + `lib.rs` run loop: save on resize/move (not while animating), validate against monitors, `scaleFactor` stored. | **Partial.** `windowUtils.js` (43 LOC) validates against displays; `main.js:130-140` saves on resize/move unconditionally. | Keep; add `scaleFactor`, animating gate. |
| No-maximize | `window/no_maximize.rs`: Win32 subclass blocks shell-driven maximize of frameless window. | **Missing.** | New or drop — verify whether the quake window can be maximized by the shell in Electron; if not, document the drop. |
| Fatal shortcut failure | `lib.rs:27-62`: alert + exit 1 before window if global shortcut fails. | **Partial.** `globalShortcuts.js` only `console.error`s on failure. | New: match Tauri's fatal policy (AGENTS.md). |

## 3. PTY lifecycle parity — what node-pty gives free vs not

Current backend: `pty/session.rs` (2,277 LOC; 984 pre-test-module) —
one terminal = **four threads + mailbox** (`session.rs:1-31`):
owner (commands), waiter (`wait()`), reader (master reads), coalescer
(batching to `Channel`). `pty/manager.rs` (234 LOC) reserves ids and
holds sink holders so a recreate mid-spawn swaps Channels instead of
dropping them.

### 3.1 Given for free by `@lydell/node-pty`

- `pty.spawn(file, args, {cols, rows, cwd, env, name})` — forkpty/ConPTY
  spawn, `terminal.pid`, `terminal.write(data)`, `terminal.resize(cols, rows)`,
  `terminal.kill()`, `terminal.onData(cb)`, `terminal.onExit(cb)`.
  This is exactly what `manyTerm2/main.js:83,239-252` already uses.
- `manyTerm2`'s `killAllTerminals` (`main.js:179-197`) already kills
  every terminal on `before-quit`.

### 3.2 Must be newly written in Electron main

| Semantics (Rust source) | Why node-pty alone doesn't cover it |
|---|---|
| **Unix SessionReaper** (`job.rs`, 793 LOC): registry `sid (setsid shell pid) → /proc starttime`; `kill_session` scans `/proc/[0-9]*/stat` field 6 (parsed after the last `)`), SIGKILLs the whole session, pid-reuse guard via starttime, bounded 4-pass rescan; `kill_all` only at app exit, entries stay until then. | node-pty's `kill()` signals the child only. A shell with a background job (`sleep 1000 &`) survives and holds the tty — the exact #26 problem. Electron main needs the same `/proc` scan (Node `fs.readdirSync('/proc')` + parse `stat`) or an equivalent process-group kill. **This is the largest single new PTY chunk.** |
| **ConPTY wait → drop-master → drain ordering** (`session.rs:19-24`): reader gets no EOF on exit; exit event is emitted by the coalescer *after* the reader disconnects, never by the waiter, so "last output, then exit" holds. | node-pty's `onExit` fires on child exit; output arriving after `wait()` can race the exit notification. Electron main must buffer/drain and emit data before exit, or accept the race and record it. |
| **`closing` suppression** (`session.rs:334,400-406`): explicit `close_terminal` sets `closing` before kill; `emit_exit` checks it. | node-pty's `onExit` cannot distinguish explicit vs unexpected. A boolean per terminal, set in the close handler. |
| **Post-wake drain bound** (`session.rs:64-73`): Unix reader polls master + wakeup socket; on wake, drain ≤ **75 ms / 256 KiB** so a flooding survivor can't block the exit event. | node-pty has no wakeup-socket reader model. Electron main must implement its own drain deadline after `onExit` before forwarding exit. |
| **Replay buffer** (`session.rs:57-62,351-380`): 256 KiB ring of `(unix_ms, payload)`; on `create_terminal` with existing id, `reattach` replays chunks strictly after `sinceMs` under the same lock, so replayed chunks can never overtake live ones. | No node-pty feature. New main-process ring + reattach path. |
| **Batching** (`session.rs:47-51`): coalesce reader chunks into ≤ 64 KiB messages, flush as soon as backlog drains (no idle wait). | node-pty delivers raw chunks; Electron main should coalesce similarly, or the renderer pays per-chunk IPC. |
| **cwd tracking** (`session.rs:106-260` OSC 7 scanner; `pty/peb_cwd.rs` 274 pre-test LOC): primary source is Windows PEB read / Unix `/proc/<pid>/cwd`; OSC 7 scanner (4 KiB payload cap, split-chunk safe) is the fallback, fed by spawn-time hooks injected for cmd/pwsh/wps/wsl (`shells.rs:207-260`). | node-pty gives no cwd. Electron main needs the same primary+fallback pair, including the OSC 7 prompt hooks and WSL safety check (`wsl_cwd_is_safe`). |
| **Spawn env / cwd validation** (`session.rs:496-524`, `commands/terminal.rs:38-48`): `TERM=xterm-256color`, `COLORTERM=truecolor`, `SHELL` = resolved absolute path; inherited `cwd` validated (Unix: any absolute existing dir; Windows: local dir, or safe Linux path only for `wsl`); persisted `terminalCwds` wins over renderer's `cwd`. | `manyTerm2`'s `getSpawnOptions` (`shellConfig.js:314-329`) sets `name: 'xterm-color'`, `cwd` = homedir or per-shell `cwd`, env = `process.env` only. All of this must be ported. |

**Net:** node-pty replaces the *spawn + I/O* layer (~40% of the PTY
work). The lifecycle, reaper, replay, cwd and batching layers
(~60%, ~2,000 Rust LOC incl. tests) are new Electron-main code either
way. The `manyTerm2` terminal handlers give the spawn skeleton only.

## 4. Config: format, migration, and the electron-store question

### 4.1 Current format (`config.rs:41-69`)

One opaque JSON document at `<config dir>/com.flexterm.app/config.json`
(`%APPDATA%\com.flexterm.app` / `$XDG_CONFIG_HOME/com.flexterm.app` /
`~/.config/com.flexterm.app`), held as a `serde_json::Map` mutated key
by key so future-version fields survive a rewrite. Keys:

| Key | Contents |
|---|---|
| `layout` | FlexLayout JSON object, verbatim |
| `bounds` | `{width, height, x, y, scaleFactor}` (physical px) |
| `settings` | Full `Settings` document (`settings.rs:128-155`: `schemaVersion`, `theme`, `fontFamily`, `fontSize`, `cursorBlink`, `defaultShell`, `quakeShortcut`, `quakeEdge`, `quakeHeightPercent`, `editorMinimap`, `shortcuts`) |
| `presets` | Map `name → layout JSON object` |
| `shells` | Array of `{id?, name, executable, args?}` custom profiles (absent when empty) |
| `terminalCwds` | Map `terminalId → cwd` captured at last app exit |
| `migratedFrom` | Migration marker (see §4.2) |

Plus `terminal-history/<sanitised-id>.json` per terminal and
`app.log` in the same directory.

### 4.2 First-run migration chain (`config.rs:122-220`)

1. If `config.json` or `config.json.bak` is readable → load it, no
   migration (an `app.log` alone does **not** count as existing state).
2. Else, if previous-Tauri dir `com.example.flexclaude-terminal` has a
   readable document → **migrate wholesale** (its format is this app's
   own), copy its `terminal-history/*.json` into an absent/empty target
   history dir only, set `migratedFrom` to that path.
3. Else, if Electron dir `flexclaude-terminal/config.json` exists →
   copy **only `layout` and `shells`** (never `bounds`), set
   `migratedFrom` to that path. `shells` in the old Electron shape
   (`{available: {...}}`) fails to parse and degrades to "no profiles".
4. A migration marks the document dirty so it persists immediately
   (no waiting for a later edit).

### 4.3 Write semantics (`config.rs:80-140`)

- **Debounced atomic writer:** one thread, `WRITE_INTERVAL = 260 ms`
  (chosen so 200 rewrites in 10 s produce ≤ 40 disk writes, not 41 at
  250 ms). `mark_dirty` claims `dirty` then signals; the writer claims
  `dirty` under `write_lock` before writing.
- **`flush()`** (window hide, process exit): takes `write_lock`
  **before** claiming `dirty`, so a completed `flush()` guarantees all
  prior changes are on disk. Lock order `write_lock → doc` everywhere.
- **Atomic:** temp file + rename; `config.json.bak` copied before the
  first overwrite of a session; corrupt/missing `config.json` falls
  back to `.bak`.

### 4.4 Does `electron-store` fit?

**No — use plain JSON + a writer equivalent.** Reasons:

1. `electron-store` (`conf` underneath) is a key-value store with its
   own file layout, migration machinery and defaults semantics; the
   current format is an *opaque document* with key-by-key mutation,
   unknown-field preservation, and a hand-rolled `migratedFrom`
   marker. Forcing it into `electron-store` means re-deriving
   debounce + atomic-write + `.bak` behaviour on top of `conf`'s
   writes, which defeats the point.
2. `manyTerm2`'s use was the opposite shape: `new Store()`, `get`/`set`
   on `bounds`/`shells`/`layout` only, stored under `flexclaude-terminal`.
   The current app's config dir is `com.flexterm.app` and its format
   has six more keys — the store is a rewrite either way.
3. The needed JS is small and well-bounded: a `Map`-equivalent object,
   a 260 ms debounce timer, `writeFileSync` to a temp + `renameSync`,
   a `flush()` with the same lock-order discipline (a simple
   `writing` flag + `dirty` flag suffices in JS's single-threaded main
   process — the Rust lock ordering exists because of threads; in JS
   the only race is re-entrancy, which a guard flag closes), and
   `.bak` backup. This is ~150–250 LOC with tests, not a framework
   decision. The `electron-store` 12 bump itself (#51) is therefore
   moot for a fresh shell; it only matters if reviving `manyTerm2`
   verbatim, where it still needs the format rewrite above.

## 5. Tauri-coupled frontend files (beyond the shim)

`src/main.jsx:1` imports the shim; deleting that import and adding the
Electron preload bridge is the easy part. The files below need real
edits in a transplant. Everything else in `src/` (components, hooks,
`src/platform/*` pure helpers, `src/settings/`, SCSS) is shell-neutral
— verified by grep: no other `@tauri-apps` imports, no
`data-tauri-drag-region` attributes, no `listen()` calls.

| File | Coupling (evidence) | Electron replacement |
|---|---|---|
| `src/main.jsx:1` | `import './platform/electronAPICompat.js'` — creates `window.electronAPI` over Tauri. | Delete import; Electron preload populates `window.electronAPI`. |
| `src/platform/electronAPICompat.js` (188 LOC) | Whole file: `invoke`/`Channel` from `@tauri-apps/api/core` (line 3); base64 Channel decoding; per-id listener buckets. | Delete. Replace with a thin preload (`contextBridge.exposeInMainWorld`) mirroring the shim's method signatures — including `onTerminalData(terminalId, cb)` and `removeListener(channel, listener, terminalId?)`. |
| `src/platform/electronAPICompat.test.js` | Tests the shim's Channel routing / base64 / listener buckets. | **Does not transplant** — tests the deleted shim. Replace with preload IPC tests (or drop; coverage moves to main-process tests). |
| `src/App.jsx:2-3` | `listen` from `@tauri-apps/api/event`; `open`/`save`/`confirm` from `@tauri-apps/plugin-dialog`. | `listen('open-settings')` → `window.electronAPI.onOpenSettings(cb)` (or `ipcRenderer.on` via preload). Dialogs → new preload bridge backed by `dialog.showOpenDialog` / `showSaveDialog` / `showMessageBox` in main. |
| `src/App.jsx:940` | `listen('open-settings', …)` (tray Settings). | Preload event subscription, as above. |
| `src/App.jsx:1052-1055` | `listen('tauri://drag-enter'/'-over'/'-drop'/'-leave')` — native OS file-drag *cancellation* of FlexLayout's internal drag (synthesize `mouseup`, `_onDragCancel`). | **Design decision needed.** Electron/Chromium HTML5 DnD is the #49 hypothesis — the native drag events are a Tauri-specific workaround. In Electron, use renderer `dragenter`/`dragover`/`drop`/`dragleave` on the layout container instead, or keep a main-process `will-navigate`/`drag` equivalent. This is the one frontend behaviour change with a live hypothesis attached; do not delete the handlers without the #49 measurement. |
| `src/App.jsx:720-770` | Dialog calls `openNativeDialog`/`saveNativeDialog` (F9 open, Save As). | Preload dialog bridge (above). Return-shape mapping: Tauri returns string/array/null; Electron `showOpenDialog` returns `{canceled, filePaths}`. |
| `src/App.jsx:1161, 1215` | `confirmNativeDialog` (close-with-changes prompts). | Same bridge → `showMessageBox` with button mapping. |
| `src/App.jsx:50` | Imports `classifyReadError`, `fileBaseName` from `src/platform/fileDrop` — pure, but the *drop path* it supports currently reads `dataTransfer.files` bytes (WebView2 gives no paths). | Keep pure helpers; in Electron the drop handler should use the new `webUtils.getPathForFile` preload bridge (#51) so tabs bind to real paths instead of in-memory bytes. |
| `src/components/TerminalComponent.jsx:7` | `import { openUrl } from '@tauri-apps/plugin-opener'` (web-links addon). | Replace with `shell.openExternal(url)` via preload bridge (or main-process `setWindowOpenHandler`). |
| `src/platform/explorerPath.js:40` | `__APP_PLATFORM__` Vite define = `process.platform` of the *build host* (gates Windows drive/UNC vs POSIX paths). | Keep the define — Vite still builds per-OS. No change needed beyond verifying `vite.config.js`'s define survives the Vite 8 bump (#51). |
| `src/scss/flex_theme.scss:96` | `-webkit-app-region: no-drag` (only occurrence). | No-op in Electron; leave or delete. Drag regions in Electron use `BrowserWindow` frameless + `-webkit-app-region: drag` on the TopBar — verify whether the current TopBar drags at all (it currently reports mousedown to App, `TopBar.jsx:5`). |
| `src/components/TerminalComponent.jsx:91-151` | Legacy `localStorage` scrollback migration into backend history on first read. | Keep — shell-neutral; backend `load_terminal_history` returns `exists:false` and the migration runs once. |

**Net frontend edit surface: 5 files** (`main.jsx`,
`electronAPICompat.js` + its test, `App.jsx`,
`TerminalComponent.jsx`, `explorerPath.js` verification only) plus
one design decision (OS-drag cancellation). `src/platform/*` pure
helpers and all 24 other test files are untouched.

## 6. Reuse map (verbatim vs port vs rewrite)

| Asset | Verbatim | Port / adapt | Rewrite |
|---|---|---|---|
| Current `src/` frontend (8,268 LOC) | Components, hooks, `platform/*` pure helpers, SCSS | `App.jsx` dialog/event/drag sections, `TerminalComponent.jsx` opener | `electronAPICompat.js` → preload |
| `npm test` (358 tests, 25 files) | **24 files** (all pure-helper tests) | — | `electronAPICompat.test.js` (1 file) |
| `cargo test` (141 tests) | — | Port the *pure* logic tests as JS unit tests: `clamp_height`, `Settings::normalize`, OSC 7 scanner, `sanitize_terminal_id`, `wsl_cwd_is_safe`, shell detection | Threading/lifecycle tests have no direct analogue |
| `manyTerm2` main (929 LOC) | Shell definition tables (`shellConfig.js:9-85`), `windowUtils` display validation logic | `globalShortcuts` toggle semantics, `toggleAnimation` slide math, `main.js` create/write/resize/close handlers, layout handlers | SessionReaper, cwd, replay, config writer, settings/presets/history/files/clipboard, tray, single-instance |
| `manyTerm2` frontend (1,529 LOC) | — | — | **Delete entirely** (superseded; no tests) |
| Config format | `config.json` document shape, `layout`/`bounds` key names, `migratedFrom` chain | Debounce/atomic-write semantics | `electron-store` → plain JSON writer (§4.4) |
| Rust `shells.rs` / `settings.rs` / `config.rs` pure logic | — | Direct JS ports (tables, `normalize`, `clamp_height`, OSC 7 scanner) | — |

## 7. Two-variant effort estimate

Assumptions (stated, per README): one experienced dev; Electron
**45.8.2** (not 28 — the upgrade is priced in both variants per #51);
node-pty prebuilds load (#51 gate — if not, add 1–2 days per variant);
parity only, no new features; Windows x64 + Linux X11; current
frontend as the starting point for variant 1; `npm test` must stay
green except the shim test.

### Variant 1 — Fresh Electron shell + current frontend

| Work | Estimate |
|---|---|
| Preload bridge (32 methods, keyed listeners, `webUtils`, dialogs, opener, `open-settings`) + delete shim | 2–3 days |
| Config writer (debounce/atomic/`.bak`/`flush`) + migration chain | 2–3 days |
| Terminal manager: node-pty spawn, batching, closing suppression, replay, drain bound, SessionReaper, cwd (PEB/OSC7/`/proc`), spawn env/cwd validation | 5–8 days |
| Shells: detection port + custom profiles + `save_shells` normalisation | 2–3 days |
| Settings/presets/history/files/clipboard handlers (thin, over config writer) | 3–4 days |
| Window: quake (edges/height/debounce/animation), bounds, tray, single-instance, `--toggle`/`--hidden`, fatal-shortcut policy | 3–4 days |
| Frontend edits (§5, 5 files) + electron-builder 26 packaging (#51) | 2–3 days |
| **Total** | **~21–30 dev-days ≈ 4–6 dev-weeks** |

Main-process LOC: **3,500–5,000** (production ~2,500–3,500 + JS
unit tests for the ported pure logic). This sits at the top of the
README effort threshold (≤ 6 dev-weeks **and** ≤ 1.5× the Tauri fix
path) — the threshold test cannot be passed by the upgrade alone;
it depends on the Tauri-side cost, which is the other workstream's
number.

### Variant 2 — Revive `manyTerm2` + graft current frontend

| Work | Estimate |
|---|---|
| Everything in variant 1 **except**: keep `main.js`'s 4 terminal handlers, layout handlers, `shellConfig.js` tables, `toggleAnimation`/`windowUtils` skeletons | −3–4 days saved |
| **Plus:** Electron 28 → 45 upgrade on a codebase whose `electron-store`/`node-pty` pins must move anyway (#51 — no saving here) | same |
| **Plus:** replace `manyTerm2`'s frontend (1,529 LOC, 6 components) with current `src/` — delete, rewire `main.jsx`, re-check every `electronAPI` call against the old preload's 12 methods, discover the 20 missing commands only as they surface | +2–4 days |
| **Plus:** config format rewrite (`electron-store` → plain JSON, `com.flexterm.app`, migration chain) — the old store gives nothing reusable | same as v1 |
| **Plus:** `shellConfig.js` must be rewritten anyway (no `$SHELL` reorder, `/etc/shells`, TERM/COLORTERM, custom profiles, OSC 7 hooks) — the tables are the only reuse | same as v1 |
| **Total** | **~23–32 dev-days ≈ 4.5–6.5 dev-weeks** |

Main-process LOC: **3,000–4,500** (starts at 929, but ~60% of it is
reworked; the final count converges on variant 1).

### Which is cheaper, and why

**Fresh shell (variant 1) is cheaper — by a small, real margin
(~2–3 days), not by a landslide.** The reasons:

1. The 20 missing commands dominate both variants identically;
   variant 2's head start is 4 terminal handlers + 2 layout handlers
   that are *stale* in exactly the ways §2 flags (no `sinceMs`/`cwd`,
   no closing suppression, no exit code, wrong TERM, no reattach).
2. The Electron 28 → 45 upgrade (#51) is unavoidable in both;
   variant 2's supposed advantage — "it already works" — is the
   28.3.3 fallback the lab may use for measurement, not a shipping
   asset.
3. Variant 2 pays a *second* transplant: deleting a working-but-old
   frontend and discovering contract mismatches call-by-call, instead
   of writing one preload against a contract that is already fully
   specified by `electronAPICompat.js`.
4. Variant 2 keeps the `electron-store` migration question open
   (§4.4 answers it: plain JSON either way), so there is no config
   saving either.

The margin is small enough that if the lab's 28.3.3 fallback
measurement shows the upgrade is non-trivial, variant 2's
"measure on the working old app" path is still useful for *measurement*
— just not as the implementation path. **Do not choose variant 2 for
the implementation on the evidence here; it would need a concrete
reason (e.g. a maintainer preference for the old `shellConfig.js`
structure) to overcome the graft cost.**

## 8. Uncertainties (explicit)

1. **node-pty prebuild ABI on Electron 45** (#51 gate) — if source
   builds are needed, +1–2 days per variant and C++20 toolchain work.
2. **Quake animation on Linux X11 under Electron 45** — `manyTerm2`'s
   slide assumed off-screen parking; the Tauri port found Muffin
   clamps windows to the work area. Whether Electron's Linux window
   manager behaviour matches must be measured, not assumed.
3. **OS-drag cancellation (§5, `App.jsx:1052`)** — whether Electron's
   HTML5 DnD makes the Tauri native-drag workaround unnecessary is
   exactly #49's hypothesis; this document does not decide it.
4. **No-maximize** (`window/no_maximize.rs`) — whether Electron's
   frameless window can be shell-maximized needs a live check; if it
   cannot, the feature drops for free.
5. **PEB cwd read from JS** — the Rust PEB reader is 274 pre-test
   LOC of unsafe Win32. A JS equivalent needs a native helper or an
   OSC 7-only fallback on Windows; effort impact is inside the
   variant-1 terminal-manager band but the *approach* is undecided.
6. **Effort bands are estimates** from LOC counts and handler-by-
   handler inspection, not from a spike. The README's 6-week /
   1.5× threshold test needs the Tauri fix-path cost from the
   parallel workstream before a go/no-go can be called.

## Sources

Local, read directly 2026-12-25:

- `src/platform/electronAPICompat.js` (188 LOC, 32 methods),
  `src/main.jsx`, `src/App.jsx`, `src/components/TerminalComponent.jsx`,
  `src/components/TopBar.jsx`, `src/hooks/useSettings.jsx`,
  `src/platform/{settings,shortcuts,explorerPath,fileDrop}.js`,
  `src/scss/flex_theme.scss`
- `src-tauri/src/commands/{terminal,files,clipboard,history,shells,layout,presets,settings,window,mod}.rs`
- `src-tauri/src/{config,history,job,settings,shells,state,lib}.rs`,
  `src-tauri/src/pty/{session,manager,peb_cwd}.rs`,
  `src-tauri/src/window/{quake,bounds,activate,no_maximize}.rs`
- `/home/chm/Dev/manyTerm2/src/{main,preload,globalShortcuts,windowUtils,shellConfig,toggleAnimation}.js`,
  `/home/chm/Dev/manyTerm2/package.json`, `vite.config.js`
- `docs/research/electron-return/51-upgrade-path.md` (target version,
  toolchain bumps); `AGENTS.md` (IPC contract invariants);
  `docs/research/electron-return/README.md` (thresholds).
- `npm test` run 2026-12-25: 25 files, 358 tests passed.
