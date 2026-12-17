# Progress log

Chronological record of this port, **newest first**. `HANDOFF.md` stays small
(current state + next steps only, ≤ ~120 lines); everything detailed —
evidence, implementation mechanics, verified records, findings — lives here.
Read HANDOFF first; consult this file when you need the why or the proof.

---

## 2026-12-17 — feature backlog for next dev sessions (docs only)

### No code changes — user-requested backlog recorded in HANDOFF + plan

User instruction: "Do not check anything or edit anything except docs." No
code, no app inspection, no commits. Six features requested for the next dev
sessions, recorded in `HANDOFF.md` (Feature backlog section) and
`PORTING_PLAN.md` §7 ("Batch 2 — requested 2026-12-17", F13–F18):

1. **F13 — disable tab rename when the actual file from disk is opened in the
   editor.** File-backed tabs (F9) are named after the file; rename disabled.
2. **F14 — modified-file protection in the editor when a file opened from disk
   changes**: star on the tab title + alert before closing. *Open question:*
   the wording covers both a dirty editor buffer and external change detection
   on the file on disk — confirm scope with the user before implementing.
3. **F15 — "Open File location" in the editor context menu** for tabs opened
   from disk (reveal the file in Explorer).
4. **F16 — pwd tracing across all known shells**, custom implementation per
   shell (cmd, bash). Known shell ids: `cmd`, `powershell`, `wps`, `wsl`.
5. **F17 — status bar. Gated by design from the user; more specifics needed
   before actionable.** Kept in the backlog so it is not forgotten — do not
   start unprompted.
6. **F18 — remove the first part of the Monaco editor context menu, if
   possible**: Go to Definition, Go to References, Go to Symbol, Peek. User
   caveat "if possible" — feasibility to confirm in Monaco 0.58.0.

## 2026-12-14 — terminal 3px inset + flexlayout panel-bg fix

### `43686e1` — user-requested CSS, cascade-order fix

User: `.terminal-wrapper { padding: 3px }` + `.xterm { height: calc(100% -
3px) }`, "3px is connected so you can put it into variable" → new
`--terminal-inset: 3px` in `:root`, used by both (replaces the same-day
`padding: 0` from `21f58fe`). Also: the three tabset chrome classes
(`__tabset_tabbar_outer`, `__tabset-selected`, `__tabset-maximized`) "should
have background var(--panel-bg)" — **the `5f2ef92` rule never took effect**:
`style.scss` `@use`s app.scss *before* flex_theme.scss (which inlines
flexlayout's `_base`), so flexlayout's equal-specificity rules win, and
selected/maximized additionally paint a gradient `background-image`. Fixed
with `background: var(--panel-bg) !important` (shorthand also kills the
gradient), matching the existing `.flexlayout__tab`/`__tabset_header`
override pattern. All four rules verified in `build/assets/index-*.css`.

## 2026-12-14 — theme: unified panel chrome (`--panel-bg`), top bar bg

### `5f2ef92` — user-supplied CSS, literal colour var-ised

User pasted: tab-bar-outer / selected / maximized tab / `.terminal-container`
should share `background-color: #282528` ("you can change this literal color
to css variable") and `.top-bar` should use `var(--bg-primary)`. Added
`--panel-bg: #282528` to `:root`, a combined rule for the three flexlayout
selectors, switched `.terminal-container` to `--panel-bg`, and `.top-bar`
background to `--bg-primary`. **Latent bug fixed**: `.terminal-container`
previously used `var(--terminal-bg)`, which is never defined as a CSS custom
property anywhere (only the SCSS `$terminal-bg` exists) — the declaration
resolved to nothing. Note `.terminal-spawn-error` still references the same
undefined var (left as-is, out of scope). All four changes verified in the
minified build CSS.

## 2026-12-14 — terminal wrapper padding zeroed

### `21f58fe` — consistent terminal borders

User: "set padding to 0px for this class .terminal-container .terminal-wrapper
so terminals do not have unconsistent border". `padding: 8px` → `0` in
app.scss; wrapper keeps `box-sizing: border-box` + `overflow: hidden`, so
xterm now fills the pane edge-to-edge and pane borders look uniform. Build
clean; no style test coverage. Not live-verified (user's app running).

## 2026-12-14 — top bar: minimize/maximize buttons removed, cog 2x

### `b209700` — cosmetic user-requested tweaks

User: "remove minimize and maximize buttons on top bar" + "resize the cog
icon so it is 2x bigger". Removed the minimize (‒) and maximize (⬜) buttons
from `TopBar.jsx` (close ✕ stays); the `window_control` backend still
supports all three actions — only the UI is gone — and the dead
`.minimize:hover`/`.maximize:hover` rules were dropped from `app.scss`. Cog:
`.settings-button` font-size 15px → 30px with `line-height: 1`; button box
unchanged (transparent, glyph centered, fits the 40px bar). `npm run
build:react` clean; 58/58 vitest (no TopBar coverage). Not live-verified —
user's app instance was running.

## 2026-12-14 — quake-height shortcut default direction inverted

### `0b491f1` — ArrowUp decreases / ArrowDown increases

User: "Ctrl+Alt+ArrowUp should decrease height, Ctrl+Alt+ArrowDown should
increase. I changed it in my config but default values should be the same as
my current settings." Verified the user's config indeed holds the swapped
bindings (`quakeHeightUp: ctrl+alt+arrowdown`, `quakeHeightDown:
ctrl+alt+arrowup`), then swapped only the **default** accelerators in
`settings.rs` (Shortcuts::default) and `shortcuts.js` (DEFAULT_SHORTCUTS),
plus the defaults assertion in `settings.rs`. Action ids, labels ("Increase /
Decrease console height"), ±5 deltas and the App.jsx keydown path are
unchanged — direction follows purely from which action the accelerator
triggers. Stored bindings win over defaults, so the user's config is
untouched by the swap. 69 cargo / 58 vitest green; `npm run build:react`
clean.

## 2026-12-14 — Shortcut cleanup + quake-height resize + unified tab naming

Three user-requested changes, one commit each.

### `10cd9cf` — remove tab-jump shortcuts (tabJump1…9)

User: "Remove key shortcuts for tab1, tab2 etc. It does not work and is not
needed." Removed end-to-end: `SHORTCUT_ACTIONS`/`DEFAULT_SHORTCUTS` entries,
App.jsx keydown branch + the now-unused `selectActiveTabAt`, renderer
`tabJump` array normalization, Rust `Shortcuts.tab_jump` field/defaults/patch
branch, related tests. Stale `tabJump`/`tabJumpN` keys in old config.json
deserialize without error (new regression test — struct has `#[serde(default)]`,
no `deny_unknown_fields`). 67 cargo / 43 vitest after.

### `6c4be2d` — quake-height resize shortcuts (Ctrl+Alt+Up/Down)

User: "Add key shortcuts which would allow resize console vertically
dynamically (which would also change the height setting)." New configurable
actions `quakeHeightUp`/`quakeHeightDown` (defaults `ctrl+alt+arrowup`/
`ctrl+alt+arrowdown`, ±5 points, rebindable in Settings) drive the new
`adjust_quake_height` command: `clamp_height` (pure, i64 math, clamps
10–100, no overflow for any i32 delta) → persist via the debounced writer
(key-repeat storms coalesce) → live **unanimated** resize when visible and
not maximized, via `quake_geometry` anchored to `quakeEdge` (`monitor_rect`
made `pub(crate)`); hidden window keeps old geometry, next slide reads fresh.
Renderer patches `quakeHeightPercent` into settings state on success
(`applyLocalPatch` in useSettings — no backend round-trip). `bindingToLabel`
now renders arrows as "ArrowUp"/"ArrowDown". Verified live: IPC stepping
50→100 clamped, down 100→10 clamped; config.json persisted mid-test; window
outerHeight tracked percent 144–1440 px on a 1440p monitor; synthetic
ctrl+alt+ArrowDown/Up keydowns stepped 10%→15%→10%, bare ArrowUp ignored.
69 cargo / 46 vitest.

### `949baa8` — unified tab naming

User: custom-shell terminals still named "terminal"; editor named "Editor"
via TopBar click but "editor" via drag; unify universal names + capitalize,
shell names reflect the shell (mostly lowercase). New `src/platform/tabNaming.js`
(pure, 12 tests): `terminalTabBaseName(shellId, shellNames)` = built-in map
(`cmd`/`powershell`/`windows powershell`/`wsl`) → custom profile name
trimmed+lowercased ("Git Bash" → `git bash`) → `Terminal` fallback;
`nextFreeSuffixedName` (` 2`/` 3` scheme); `capitalizeGenericTabName` =
case-sensitive `/^(terminal|editor|spreadsheet)( \d+)?$/` migration — generic
lowercase seeds only; user renames, file names, shell names untouched.
App.jsx: shell id→name map from `get_available_shells` (refreshed on
`shells-changed`, mirrors TopBar); default layout seeds `Terminal`/`Editor`;
`applyLayoutJson` migrates saved layouts on load (startup + preset apply).
TopBar.jsx: drag-built tab JSON uses capitalized `tabName` (button labels
stay lowercase); component ids/config keys unchanged. Verified live: custom
profile "git-bash" → tabs `git-bash`/`git-bash 2` (was "terminal"); saved
layout's `editor 16`/`terminal`/`terminal 2` migrated to capitalized, `wsl`
untouched; click path → `Editor 17`. 58 vitest.

---

## 2026-12-14 — Editor Save/Open fix (`4815283`) + split shell inheritance (`ba9f29e`)

User: "Save / Open in editor does not work at all." State before the fix:
`openFileInEditor` existed only behind the command palette's "Open file…"
(`App.jsx:743`); there was **no Ctrl+O binding**, and Ctrl+S did nothing
unless the active tab already carried `config.filePath` — which only the
palette flow could create. So every user-reachable save/open path was dead.

Fix (`4815283`, App.jsx + EditorComponent.jsx + app.scss):
- Global **Ctrl+O** → native open dialog → `readTextFile` → new editor tab
  bound via `config.filePath` (content stays out of the layout JSON, R10).
- **Ctrl+S works for every editor tab**: file-backed → write buffer back;
  plain in-memory → **Save As** flow (save dialog → write → bind
  `filePath`/name/helpText via `updateNodeAttributes`). Handlers registered
  per editor id, closing over `codeRef` (freshest buffer).
- `loadedRef` guard: Save As rebinds `filePath` without re-reading the file
  over the live buffer.
- File-backed tabs restored from older layouts get their full-path tooltip
  backfilled (`helpText`).
- UI: floating round file-actions button (upward menu: Open/Save/Save As/
  Minimap, `width:max-content` fix for the 26px shrink-wrap), language
  selector moved bottom-right clear of Monaco's scrollbar.

Verified live: Ctrl+S and the Save menu item wrote the editor buffer to disk
byte-exact (checked with `ReadAllText`); Ctrl+O raised the native dialog
(post-dialog path proven via seeded `filePath` tab reading content at
mount); tooltip = full path. Backend `read/write_text_file` + dialog
capabilities were intact throughout (ipc-verified pre-change).

Also this session: **`ba9f29e`** — splits inherit the source terminal's
shell (`sourceNode.getConfig().shellId` → `defaultShell` fallback), verified
end-to-end (cmd split → cmd pane via `%COMSPEC%`).

## 2026-12-14 — `npm run build` failure: corrupt 0-byte release artifact (no code change)

User reported `npm run build` failing after the dep-upgrade pass. Error:
`E0463: can't find crate for time` in `cookie-0.18.4`. Root cause: an
interrupted build on 12-10 left `target\release\build\time\…\libtime-….rmeta`
at 0 bytes while its fingerprint still read "fresh"; `cookie 0.18.4` (pulled
in by tauri 2.13.1) is the first crate with `pub use time;` in lib.rs, so the
upgrade surfaced the latent corruption — cargo passed the 0-byte file as
`--extern time=…`. Same family as the documented tauri-codegen 0-byte pitfall,
on the cargo artifact side.

**Fix (environment only)**: `cargo clean -p time --profile release` — note
plain `cargo clean -p time` cleans only the debug profile; the
`--profile release` scope is required. Full `npm run build` then exits 0:
`target\release\flexclaude-terminal.exe` (14.7 MB) + NSIS installer (6.0 MB).
Recurrence one-liner: `cargo clean -p <pkg> --profile release` for the package
named in the E0463 error. Tree-wide 0-byte artifact scan found no others.

## 2026-12-14 — Batch 2 complete: F1, F3–F12, user features, deps, P2/P4–P10

Roadmap finished. One commit each (user policy: commit after every feature).
Orchestrator spawned one subagent at a time (local GPU/VRAM); subagents did
not commit except the two polish batches where they self-committed per
feature to keep the log clean.

**Features**

- **F1 `22042eb`** — per-tab working directory. OSC 7 scanner in
  `pty/session.rs`; `with_cwd_hook` wraps pwsh/wps startup to emit cwd;
  `get_terminal_cwd` command; `create_terminal` accepts a `cwd` arg so
  splits/tabs inherit the source tab's dir.
- **Context menu `3051c84`** (user request) — terminal right-click menu:
  Split / Copy / Search / Clear / Close (`TerminalComponent.jsx`). Paste
  dropped: `navigator.clipboard.readText()` hangs in WebView2; real paste
  came with F3 via Win32.
- **F3 `fa9db24`** — shortcuts: `closeTab` (ctrl+w), `tabJump1..9`,
  `copySelection`, `paste`. New `commands/clipboard.rs` (`read_clipboard_text`
  Win32 — clipboard read from Rust, not the WebView API). Fixed a
  `useSettings.jsx` merge bug (tabJump array vs flat `tabJump1..9` keys).
- **F4 `f0f1790`** — web links: `@xterm/addon-web-links` + `tauri-plugin-opener`
  (ctrl/meta+click opens default browser); capability
  `opener:allow-open-url` + `allow-default-urls`.
- **F5 `6c7b0ec`** — process-exit toast (`src/components/ToastStack.jsx`),
  surfaces exit code; the old silent console.log path is gone.
- **Tab naming `edf40b6`** (user request) — terminal tabs named after their
  shell ("cmd", "cmd 2", "powershell", "powershell 2"…); `SHELL_TAB_NAMES`
  maps cmd/powershell/"windows powershell"/wsl; id-based counter so renaming
  can't collide.
- **F7 `15a8b0b`** — `tauri-plugin-single-instance` 2.5.5: second launch
  unminimizes + shows + focuses the existing window instead of spawning a
  second app.
- **F8 `28b3132`** — command palette (`src/components/CommandPalette.jsx`),
  ctrl+shift+p, z-index 1300 over all overlays.
- **F9 `68d316d`** — file-backed editor tabs: `commands/files.rs`
  (`read_text_file`/`write_text_file`) + `tauri-plugin-dialog` for open/save;
  `filePath` persisted in tab config; Ctrl+S saves; Monaco language from
  extension.
- **Editor UI `30457ce`** (user request) — bottom bar replaced by floating
  controls bottom-left (language dropdown + minimap toggle); minimap choice
  persisted as `editorMinimap` setting.
- **F10 `8062fd2`** — named layout presets: preset map in config.json,
  `commands/presets.rs`, Settings section, `applyLayoutJson` in App.jsx.
- **F11 `62f2811`** — custom shell profiles: revived the dead top-level
  `shells` key (ordered `{id,name,executable,args?}` records; empty list
  removes the key); `CustomShell` + id assignment/reservation checks in
  `shells.rs`; Settings "Shells" section (inline rows, no prompt()); picker
  lists merge profiles after built-ins; missing executables hidden and fall
  back to default at spawn. Custom shells get **no cwd hook** (cwd unknown →
  splits/tabs from them start in home).
- **F12 `5a52cb4`** — quake position/size: `quakeEdge`
  (top|bottom|left|right, default top) + `quakeHeightPercent` (default 50,
  clamped 10–100) in settings; `quake.rs` geometry computed from the
  window's `current_monitor()` (park fully beyond the edge, animate
  axis-agnostically, resize before parking); per-monitor satisfied via
  existing bounds persistence — window reappears on its last monitor at that
  monitor's geometry. 6 geometry unit tests. Live hotkey-toggle check blocked
  by environment (synthetic `` Alt+` `` does not trigger `RegisterHotKey` in
  a headless session); show path verified to land at the unit-tested
  geometry.

**Dependency upgrade pass `4e87bb2`** (user change request): `@tauri-apps/cli`
2.13.1, `monaco-editor` 0.58.0, Rust `tauri` 2.13.1 / `tauri-build` 2.8.1 +
lockfile patches (tokio 1.54, indexmap 2.15; chrono/jiff/schemars trees
dropped, −374 lock lines). Skipped with reasons: **flexlayout-react 0.11.2**
(breaking chain 0.9/0.10.6/0.11 — component rewrite, theme CSS vars
re-namespaced; needs `flex_theme.scss` rewrite), **@xterm/xterm 6.0** (viewport/
scrollbar rework, removed APIs; whole family stays 5.5.0), **react 19**,
**vite 8** (+plugin-react 6 incompatible). `npm audit`: 7 pre-existing
advisories (vite dev-server, dompurify via monaco) — only resolvable via the
skipped majors. Vendored portable-pty + `[patch.crates-io]` untouched.

**Polish**

- **P2 `5ebc9ea`** — `app.log` rotation at 5 MB, keeps `.1`/`.2`, std-only,
  best-effort rename (single writer guaranteed by F7).
- **P4 `aaf7c02`** — terminal spawn failure shows an in-tab error overlay
  with the backend error detail + Retry (re-invokes the same spawn). Live-
  verified via monkey-patched `{success:false,error}` envelope (real spawn
  failures unreachable on this machine — `shells::get` falls back to cmd).
- **P5 `6daa961`** — editor/spreadsheet tab counters parse `node.id`
  (`editor-<n>`/`spreadsheet-<n>`) instead of names (F9 tabs are named after
  files → name-parsing could collide).
- **P6 `c3e266a`** — layout `global` block persisted. Root cause in
  flexlayout-react 0.7.15: `Model.toJson()` writes only options differing
  from library defaults, and all app options equal defaults → saved
  `"global": {}`, which on load resets `defaultJson.global`. Fix:
  `withGlobalOptions()` merges the app's block back on every save path
  (dropping the key would crash `Model.fromJson`).
- **P7 `61a58be`** — scrollback moved from localStorage to
  `%APPDATA%\com.example.flexclaude-terminal\terminal-history\<terminalId>.json`
  (id-sanitized, atomic temp+rename, 1 MiB cap, renderer envelope stored
  opaquely; `save/load/delete_terminal_history` commands). localStorage path
  removed entirely; legacy entries drained once on first read; tab-close
  deletes the file after a 1.5 s grace (restore happens on app restart with
  the tab still in the layout). "History restored" watermark skipped (toast
  infra is exit-specific). Also killed the pre-existing config-test flake:
  test-only `wait_for_file` poll at 4 sites (no production change).
- **P8 `082fb10`** — dead code: `src/App.css` deleted (zero imports; app is
  SCSS), unused `DEFAULT_THEME_ID` export removed.
- **P9 `2f2049a`** — vitest 2.1.9 (`vitest.config.js`, `npm run test`),
  46 tests: scrollback capture/parse/trim (extracted to
  `src/platform/scrollback.js`), settings merge + tabJump normalization
  (extracted to `src/platform/settings.js`), `parseBinding`/`matchesBinding`/
  `eventToBinding`/`bindingToLabel`/conflicts + a guard that
  `SHORTCUT_ACTIONS` ids == `DEFAULT_SETTINGS.shortcuts` keys. Node env, no
  jsdom, ~0.4 s.
- **P10 `4d4ba91`** — zero Dart Sass warnings: `@use` migration in
  `colors.module.scss` (`sass:color.scale` for `scale_color`), own imports in
  `app.scss`/`flex_theme.scss`/`style.scss`, Vite `api:'modern'` +
  `silenceDeprecations:['import']`. CSS output byte-identical except the inert
  `:export{}` block position. The one kept `@import` (flexlayout base
  stylesheet) is intentional — `@use` would break theme mixin scoping.
  **WSL verified end-to-end** (was never run under this code): drag wsl shell
  button → tab, `write_terminal` ran `uname -sr` in distro bash → proof file
  `Linux 5.10.16.3-microsoft-standard-WSL2`. Pilot `drag` needs >5 px
  movement and FlexLayout only honors `onExternalDrag` on dragenter.
- **Top-bar title `a40e086`** (user request) — "FlexClaude2" text removed
  from the top bar (+ dead `.top-bar-title` style).

**Test state**: `cargo test` 66/66; `npm run test` 46/46; `npm run
build:react` clean. Working tree clean at `a40e086`.

Deferred to a future run (user decision, recorded in HANDOFF): flexlayout-react
0.11.2 upgrade, @xterm/xterm 6.0 upgrade. Pre-release gates still parked by
user: M5 packaging/updater, M4 perf battery, M3 B1/B2/B6.

## 2026-12-14 — Batch 1 implemented: F2, P1, P3, F6 (one commit each)

Roadmap batch 1 delivered in order; user policy this session: commit after
each feature (supersedes AGENTS.md "do not commit" for these commits).

- **F2 `b8e1a95`** — split-pane UI. `addSplitTerminal` reworked to
  `Actions.addNode(tab, activeTabset.getId(), DockLocation.RIGHT, -1, true)`
  (installed flexlayout-react 0.7.15 has no `addSplitToActiveNode`; the old
  dead-wired call would have thrown). TopBar "split" button (⧉) + shortcut
  `splitTerminal` default `ctrl+shift+d` mirrored in Rust
  `Shortcuts::default()` with `#[serde(default)]` per-field fallback.
  Verified live: button + shortcut each produced a second/third PTY tabset
  beside the first; `write_terminal` echo created a probe file in the new
  tab (PTY genuinely alive). Caveat: the definition order matters —
  `addSplitTerminal` must be defined before the keydown effect whose dep
  array evaluates it during render (TDZ ReferenceError otherwise).
- **P1 `813ffa2`** — `vite.config.js` function form with
  `esbuild.pure: ['console.log','console.info','console.debug']` for
  `mode === 'production'` only. Zero call-site edits; warn/error kept.
  Bundle check: gated literals absent from `build/assets/`, kept error
  strings present.
- **P3 `f8cbabf`** — R14 `.bak`. `config.rs`: `backup_once` copies
  `config.json` → `config.json.bak` exactly once per session (per-instance
  `AtomicBool`, under write lock, before `write_atomic`); load order
  config.json → .bak → defaults, source logged to app.log. 2 new tests;
  `cargo test` 37/37. Atomic temp+rename already existed.
- **F6 `936c3a4`** — tray icon. `build_tray()` in setup (non-fatal on
  failure): Show/Hide reuses `quake::toggle` verbatim; Settings emits
  `open-settings` (renderer listener in App.jsx opens the existing modal);
  Quit via `window.close()` (PTY teardown + config flush); left-click
  toggles. Cargo features `tray-icon` + `image-png` added. Verified live:
  tray created (`app.log`), icon visible in screenshot, `open-settings`
  emit path proven via pilot eval → `.settings-modal` in DOM.

Known pre-existing issue found during F2: flaky
`config::tests::settings_round_trip_and_leave_other_keys_alone` — race
between `flush()` dirty-flag consumption and immediate file read in the
test. Passed on later runs; not fixed (out of scope).

Next: remaining roadmap (F1, F3–F5, F7–F12, P2, P4–P10).

## 2026-12-14 — Post-M6 roadmap agreed; branch created; HANDOFF rewritten

User asked for proposed new features and polish items for the post-M6 app.
Proposals grounded in the code (dead `onAddSplitTerminal` wiring in
`TopBar.jsx`, console.log noise in production, missing `config.json.bak`
despite R14, append-only `app.log`, localStorage scrollback quota, etc.);
user approved and asked for a branch + plan + fresh handoff.

- Branch `feature/post-m6-improvements` created from `main@e44ed38`
  (tree clean at fork point).
- Roadmap written into `PORTING_PLAN.md` §7, replacing the now-empty
  "After M6 — deferred features" section: features **F1–F12** (per-tab cwd,
  split-pane UI, more shortcut actions, web links, exit notifications, tray
  icon, single instance, command palette, file-backed editor tabs, layout
  presets, custom shell profiles, quake position/size) and polish **P1–P10**
  (console gating, log rotation, config backup, spawn-failure state, id-based
  tab counters, `global` block persistence, scrollback file store, dead code,
  vitest, cosmetics). Batch 1 = **F2 → P1 → P3 → F6**. Pre-release gates
  (M5 packaging, M4 perf battery, M3 B1/B2/B6) unchanged.
- `HANDOFF.md` rewritten for the new state; next step is F2.
- Changes uncommitted (committing is the user's).

## 2026-12-14 — Spreadsheet canvas: black → mid-gray background

User request: the sheet itself (not the surrounding UI) had a black background
with dark gray borders; keep the borders, lift the black to a brighter gray
("not too bright").

**Why the filter, not the library**: fortune-sheet 1.0.4 has no dark theme
(grep for `dark`/`theme` in `@fortune-sheet/{react,core}` dist: zero hits;
`Workbook` props = `Settings` only, no theme option). The canvas is always
rendered light (white cell bg, `#dfdfdf` grid lines, `#000000` text —
`defaultStyle` in `@fortune-sheet/core/dist/index.esm.js` ~line 72529), and
the app darkens it with a CSS filter on `.fortune-sheet-canvas`
(`src/scss/app.scss`).

**Change** (`src/scss/app.scss`, `.fortune-sheet-canvas` filter):
`invert(1) hue-rotate(180deg) brightness(1.08) contrast(1.22) saturate(0.9)`
→ `invert(1) hue-rotate(180deg) contrast(0.67) brightness(1.2) saturate(0.9)`.
Math: after inversion the bg is 0; `contrast(c)` pivots at 0.5, so
`f(0) = (0.5 − 0.5c)·b`. With c = 0.67, b = 1.2 → bg ≈ 0.198 (`#323232`);
grid lines (`#dfdfdf` → 0.125 post-invert) land ≈ 0.305 (`#4d4d4d`, visible
on the bg); black text (→ 1.0 post-invert) stays clamped white. The old
`contrast(1.22)` was what crushed the bg to `#000`.

**Verified**: `npm run build:react` ok; `npm run dev` + tauri-pilot —
computed filter on `.fortune-sheet-canvas` is the new value; screenshot
(`%TEMP%\sheet-check.png`) shows mid-gray sheet bg with visible grid lines
and bright text. Dev app left running for the user to inspect.

## 2026-12-13 — M6 cutover: Electron-era leftovers deleted (staged, uncommitted)

Plan §7 M6, simplified by D22 (no parity soak). Scope was exactly the six
file deletions; `package.json`/`package-lock.json` were already Electron-free
(verified earlier same day). `C:\dev\AI\FlexClaude2` untouched (read-only
rule); the user's packaged Electron app is independent.

**Deleted via `git rm`** (staged; commit left to the user per AGENTS.md):
`src/main.js`, `src/preload.js`, `src/globalShortcuts.js`,
`src/toggleAnimation.js`, `src/windowUtils.js`, `src/shellConfig.js`.

**Pre-delete audit**: repo-wide grep — the six files reference only each
other; `index.html` loads `/src/main.jsx`; nothing in `src/`,
`package.json`, `vite.config.js` or any other config touches them.

**Verification pass (all green)**

1. `npm run build:react` — Vite build ok in 21.4 s (the >500 kB chunk
   warnings are pre-existing: Spreadsheet/Editor components).
2. `cargo test` (in `src-tauri`) — **34/34** passed.
3. `npm run dev` — app starts and runs; `tauri-pilot ping` ✓;
   `ipc get_available_shells --json` returns the ordered 4-shell array
   (`cmd`, `powershell`, `wps`, `wsl`) with `{success:true}`; renderer
   check via `eval`: title "FlexClaude Terminal", React root mounted,
   `.xterm` present (saved layout restored). Quake shortcut registered
   without the fatal path (registration failure = exit 1, so its absence
   proves it registered).

**Dev-loop incidents during the pass** (neither is an app bug)

- First `npm run dev` died: Vite "Port 5173 is already in use" — an
  orphaned `node …vite.js` (PID 7796, started the previous evening) left
  over from the prior session's dev job. Confirmed via
  `Win32_Process.CommandLine` that it was this project's Vite, then killed
  it by id. (Prior session's job list was empty; the process had been
  orphaned by the session ending.)
- Second launch: app exited 1 immediately. `app.log` showed
  `FATAL: could not register alt+`: HotKey already registered` — a prior
  Tauri instance still held the global hotkey. The user killed that
  instance; the third launch came up clean.

**M6 is done.** Remaining scheduled work is all deferred by user decision
(M5 packaging, M4 perf battery, M3 B1/B2/B6); HANDOFF "Next steps" carries
the state.

---

## 2026-12-13 — Settings bugfixes: font-size input sync + default-shell drag path (uncommitted)

Both user-reported settings bugs (reported 2026-12-13, listed top-priority in
HANDOFF) are resolved and live-verified on top of the uncommitted backlog work.
No Rust changes; JS-only.

**1. Font size: input and terminal were decoupled (fixed).**
`SettingsModal.jsx`'s font-size field was uncontrolled (`defaultValue` +
`onBlur` parseInt) and never re-synced after mount: stepper clicks and "Reset
to defaults" changed the terminal font but the input kept the stale number
until the modal reopened. Replaced with a new `FontSizeInput` component —
local `draft` state + `focused` ref; adopts the external `settings.fontSize`
whenever the field is not focused; commits on blur/Enter (trim → `Number` →
empty/NaN reverts the display → clamp to 8..=32 → `setDraft(String(clamped))`
→ `onCommit(clamped)` only when the value changed). Live verification via
tauri-pilot (synthetic `Ctrl+,` opens the modal; `click` on the refs): "+"
stepper took the input 14 → 15 → 16 immediately with the terminal font
following (computed style confirmed); typing `20` + blur committed to the
input, the terminal (20 px) and the backend (`get_settings` → `fontSize: 20`);
restored to 14 the same way. The optimistic-merge + echo path in
`useSettings.applyPatch` needed no change.

**2. Default terminal button "always opens cmd" (click path verified; drag
path fixed).** Static audit of the click chain found it correct end-to-end:
`addNewTerminal` sets `tab.config = { shellId: settings.defaultShell }`,
FlexLayout preserves `config` (registered attribute in `TabNode.js`), the
factory passes it as the `shellId` prop, and `TerminalComponent`'s mount
effect (`deps [terminalId, shellId]`) calls
`createTerminal(terminalId, shellId, sinceMs)`. Live check: with
`defaultShell: "wps"` persisted, clicking 🖥️ spawned
`powershell.exe -NoExit` (Windows PowerShell) and the new layout node carried
`config: { shellId: "wps" }`.

The real gap was the **drag** path: `TopBar.handleDragStart` builds its tab
JSON without a `config`, and `App.onExternalDrag` returned it verbatim — so a
dragged terminal always fell back to the backend's first-available shell
(cmd), regardless of the setting. Fixed in `onExternalDrag`'s `text/plain`
branch: when the dragged component is `terminal`, has no `config.shellId`, and
`settings.defaultShell` is set, inject the config — the same value the click
path uses. `onExternalDrag` is re-created each render, so its closure sees
fresh `settings`. Pilot `drag` (mouse + HTML5 DnD families) did not reproduce
a real external drag from the custom draggable div (no tab was created — an
automation limitation, not an app bug), so the fix stands on the static audit
plus the re-verified click path after HMR. User confirmed to stop drag-testing
("you can just click on the button").

**Findings & pitfalls recorded**

- Pilot `ipc save_settings` persists to backend + disk but does **not** update
  the running app's React state (settings load once on mount) — a settings
  change made this way only takes effect after restart. The first bug-2 repro
  attempt was invalid for exactly this reason.
- Pilot `click` takes a positional ref (`tauri-pilot click e2`) and works
  without OS focus; `press`/`type` lose a focus race even with the
  AttachThreadInput trick. In-app bindings are plain DOM `keydown` listeners
  (no `isTrusted` check), so dispatching synthetic events via `eval` works:
  `document.dispatchEvent(new KeyboardEvent('keydown', {key:'t', ctrlKey:true,
  bubbles:true, cancelable:true}))` (Ctrl+T top bar, Ctrl+, settings).
- React-controlled inputs ignore programmatic `.value` assignment; to drive
  one from `eval`, use the native setter plus an `input` event:
  `Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,
  'value').set.call(input, v)` → `dispatchEvent(new Event('input',
  {bubbles:true}))` (+ `focusout` to commit).
- First `npm run dev` start of the session raced the SettingsModal edit and
  Vite's startup watcher died on EBUSY, orphaning the app process; killed the
  orphan and restarted the dev job after edits were complete.
- `cargo test` must run from `src-tauri/` (repo root has no Cargo.toml).

**State left behind:** `defaultShell` remains `"wps"` in config (it was `null`
at session start — the user's own setting had never persisted; left set so the
default-terminal behaviour can be checked immediately). Font size restored to
14. Test terminals remain in the saved layout (user's plus one from the click
verification). User can change or reset the shell in Settings → Shell.

---

Release builds rendered editor tabs as "Error rendering component" with
`SyntaxError: Unexpected token '<'`: an interrupted build left a 0-byte entry
in tauri-codegen's content-hashed brotli asset cache, which its exists-guard
never rewrites — so the chunk failed to decompress at runtime and Tauri served
the index.html fallback for a .js URL. `src-tauri/build.rs` now self-heals by
deleting 0-byte cache entries before codegen; the release build was rebuilt
and verified (editors + terminal live, `cargo test` 34/34).

---

## 2026-12-13 — After-M6 backlog implemented: quake slide, settings, shortcut rebinding (uncommitted)

The three deferred features from PORTING_PLAN §7 "After M6" are implemented and
live-verified on top of HEAD `2d70d4a` (uncommitted, per instruction).
`cargo test` **34/34** (22 prior + 7 settings + 3 quake + 2 net). `vite
build` clean; release binary built and smoke-tested same session (below).
Design decisions recorded as **D23** (settings/preferences design) and **D24**
(animating-guard for bounds saves) in PORTING_PLAN §11.

**1. Quake toggle slide animation** (backlog #1; supersedes D21's deferral).

- New `src-tauri/src/window/quake.rs`, Electron-parity with
  `C:\dev\AI\FlexClaude2\src\toggleAnimation.js`: 150 ms at 60 fps →
  `FRAMES = 9`, `FRAME_DELAY ≈ 16.67 ms`; `TOGGLE_DEBOUNCE_MS = 250`
  (`toggle_due` uses saturating math so a backwards clock stays blocked).
- `QuakeCtl { animating: AtomicBool, generation: AtomicU64,
  last_toggle_ms: AtomicU64 }`. `toggle()`: debounce → visible+focused →
  hide-slide (9 frames interpolating y up off-screen, then `hide()` +
  flush); visible+unfocused → focus only, no animation; hidden → show-slide
  (park at `monitor.position().y - height` above the screen, `show()` + focus,
  per-frame `set_position` with floor-linear interpolation; final bounds
  persisted after `animating` clears). Maximized or no monitor → plain
  show/hide fallback.
- `generation` lets a superseded slide thread exit without touching
  `animating` (only the newest thread owns the flag).
- **D24**: the `run()` loop's `Resized`/`Moved` bounds saves are gated on
  `!quake.animating` — the slide no longer writes a bounds storm to
  config.json; the show path persists the final rect once, explicitly.
- `quake::register(app, &shortcut)` in `setup()`; registration failure stays
  fatal (startup modal + `exit(1)`, D14/D22). `AppState` gained
  `quake: Arc<QuakeCtl>` and `registered_shortcut: Mutex<String>`.
- Live verification (app window focused, `` Alt+` `` via pilot `press`):
  hide slide sampled with `GetWindowRect` — top 0 → −240 → −400 → −560 →
  −720, then `IsWindowVisible` false; a tap from hidden produced the show
  slide — top −480 → −320 → −240 → −80 → 0, settling at (0,0)–(2560,720);
  a tap while visible-but-unfocused changed no rect (focus-only path);
  config.json `bounds` equal the final rect after the slides.
  Pilot note: `press` needs OS focus, impossible while hidden, so the
  hidden-state taps were sent with `keybd_event` (VK 0x12/0xC0 with scan
  codes 0x38/0x29 — **scan code 0 does not fire `RegisterHotKey`**; that
  first attempt looked like a dead hotkey).
- 3 unit tests (`slide_y` interpolation, debounce, due-calc).

**2. Application preferences** (backlog #2; new work — Electron has none).

- `src-tauri/src/settings.rs`: `Settings { schema_version, theme,
  font_family, font_size, cursor_blink, default_shell, quake_shortcut,
  shortcuts }` + `Shortcuts { toggle_top_bar = "ctrl+t", focus_next =
  "ctrl+tab", focus_previous = "ctrl+shift+tab", terminal_search = "ctrl+f",
  open_settings = "ctrl+," }` (camelCase on the wire). `normalize()` clamps
  and repairs; `apply_patch()` is strict: unknown key → error;
  `quakeShortcut`/`schemaVersion` rejected (the quake shortcut has its own
  command); `fontSize` rounds and clamps to 8..=32; `defaultShell: null` →
  None. 7 unit tests.
- `config.rs`: the doc stays an opaque `serde_json::Map`; `settings` joins
  `layout`/`bounds`/`migratedFrom` with `get_settings()`/`set_settings()`;
  test asserts sibling keys survive a settings write.
- `commands/settings.rs`: `get_settings`; `save_settings(patch)` —
  object-only, `default_shell` validated against `shells::available()`;
  `set_quake_shortcut(shortcut)` — **registers the new binding first**, so a
  taken combination never leaves the app without a hotkey; old binding
  unregistered after; state + config updated only on success; unchanged
  shortcut is an early ok.
- Renderer: `src/settings/themes.js` (four terminal themes — default, light,
  high-contrast, solarized-dark — each with an ANSI palette);
  `src/hooks/useSettings.jsx` (context provider: load on mount, optimistic
  patch merge replaced by the server echo, never throws);
  `src/components/SettingsModal.jsx` (Appearance / Shell / Shortcuts;
  `ShortcutCapture` = click-to-capture, capture-phase window keydown, Esc
  cancels; `CommittedInput` commits on blur/Enter; per-action conflict
  detection via `conflictingBindings`; Reset to defaults); TopBar gear button;
  `App.jsx` lazy-loads the modal and disables app-level key handling while it
  is open; `TerminalComponent.jsx` applies theme/font-family/font-size/
  cursor-blink **live** (`terminal.options.*`, `fit()` + `refresh()` on size
  change) without recreating the terminal.
- **D23**: themes apply to xterm only (UI chrome stays dark); bindings are
  accelerator strings shared by the in-app matcher and the Rust plugin; the
  modal commits immediately (steppers/select/checkbox) except free-text
  fields (blur/Enter).
- Live verification: `ipc get_settings` returns defaults; `save_settings`
  echoes; unknown key → `unknown setting 'bogusKey'`; bad shell →
  `unknown shell 'nope'`; `quakeShortcut` in a patch rejected; `fontSize` 99
  → clamped to 32; valid shell persisted; config.json `settings` key written
  with `layout`/`bounds`/`migratedFrom` untouched. UI: `` Ctrl+, `` opens the
  modal (3 sections, 11 rows, screenshot reviewed); the theme select switched
  xterm live (viewport `rgb(255,255,255)`, rows `rgb(30,30,30)`) and
  persisted; Escape closes; all test values reset to defaults afterwards.

**3. Keyboard navigation & shortcut settings** (backlog #3).

- `src/platform/shortcuts.js`: `parseBinding`/`matchesBinding` (exact
  modifier match; bare modifiers never match)/`eventToBinding`/
  `bindingToLabel`/`conflictingBindings` — the same accelerator-string
  vocabulary the Rust `Shortcut` parser accepts.
- `useFocusManager(model, revision, {shortcuts, enabled})` rebinds
  Ctrl+Tab/Ctrl+Shift+Tab; `App.jsx`'s top-bar/settings handler is
  binding-driven and inert while the modal is open; `TerminalComponent`'s
  Ctrl+F reads its binding from a ref (live rebind) and skips while
  `.settings-overlay` is mounted.
- Live verification of the global path: `` set_quake_shortcut ``
  `ctrl+alt+k` → success + `app.log` `quake: rebinding 'alt+`' ->
  'ctrl+alt+k'`; same value again → early ok; `'not a shortcut'` →
  `{success:false}` with the old binding still live; back to `` alt+` `` →
  success. In-app rebinds round-trip through `save_settings` (per-key merge,
  unit-tested) and reach the UI through the settings context.
- Modal keyboard isolation verified live: `` Ctrl+, `` opens, Escape closes,
  and while open the app-level handlers early-return (no double-fire).

**Production build + smoke test** (same session). `vite build` output in
`build/` (frontendDist) contains the new chunks (`SettingsModal-*.js`,
`themes-*.js`, updated `TopBar`/`TerminalComponent`/`index`). Release binary
built with `cargo build --release --features tauri/custom-protocol` from
`src-tauri/` → exit 0 (1 m 17 s; only our crate recompiled). The binary
contains `get_settings`/`save_settings`/`set_quake_shortcut`/
`quake: rebinding` (embedded frontend assets are compressed, so renderer
strings are not greppable — the asset manifest is). Smoke test: the release
exe starts, stays responsive, and shows the `FlexClaude Terminal` window
(`MainWindowHandle` + `EnumWindows`, `IsWindowVisible` true) — the frontend
is genuinely embedded, not a blank `chrome-error` window. Killed by PID
afterwards. Two findings recorded:

* **AGENTS.md's cargo command was wrong** — bare
  `--features custom-protocol` fails ("the package does not contain this
  feature"); the feature lives on the `tauri` package (`custom-protocol =
  ["tauri-macros/custom-protocol"]`, tauri 2.13.0 Cargo.toml:77), so the
  app must use `--features tauri/custom-protocol`. AGENTS.md corrected.
* Release builds emit a pre-existing `cargo::unused_dependencies` warning
  for `tauri-plugin-pilot` (debug-only plugin, no-op in release) — expected,
  not new.

---

## 2026-12-13 — Parity dropped (D22): five improvements, all live-verified (uncommitted)

User decision: **the Tauri app carries new features/fixes over the Electron
one; Electron parity is dropped.** Focus is general performance and
robustness. The five parity-enabled items were implemented this session on top
of HEAD `2f92c37` (uncommitted, per instruction). `cargo test` **22/22**
(20 prior + 2 new replay tests). Plan updated: D22 added, D2/D5/D20 revised,
§2.3/§3.1/§3.3/§4/§6.3/§6.6/§7/§8/§9/§11 + A14 refreshed.

**1. Renderer edits allowed (D2 lifts the verbatim rule).**

- *Debounced layout saves* (`src/App.jsx`): content saves (editor/spreadsheet
  text) go through `scheduleSave` — a trailing 250 ms timer; the JSON is
  rebuilt at flush time from `editorStatesRef`/`spreadsheetStatesRef`
  (`buildLayoutJson` reads only refs). `pagehide` + unmount flush pending
  saves (`flushPendingSave`). Structural `handleModelChange` saves (add/move/
  close tabs, layout edits) stay immediate. Loss window on abrupt kill: ≤
  250 ms, accepted.
- *Focus manager* (`src/hooks/useFocusManager.js`): the 1 s polling interval
  is gone; re-traversal runs on `[revision, updateComponentOrder]` — event
  driven, zero idle CPU.
- *Dead code*: `src/components/TestDragButton.jsx` deleted (zero references).
- Live verification: instrumented save counter (`__saveCount`) → changed the
  language selector (a debounced path via `handleLanguageChange`) → count
  stayed 2 immediately, became 3 after 600 ms (one trailing save ~250 ms);
  `config.json` gained `"editorLanguage": "javascript"` (mtime confirmed the
  write; key is `editorLanguage`, not `language`). Note: this flipped
  editor-4's language to javascript — harmless test data, left as-is.

**2. Replay buffer for output produced during page reload (R12 closed).**

- `src-tauri/src/pty/session.rs`: `ReplayBuf { chunks: VecDeque<(u64,
  Vec<u8>)>, bytes }`, `REPLAY_MAX_BYTES = 256 KiB` (oldest dropped). Every
  flushed batch is pushed to replay **before** the sinks are sent (lock order
  sinks → replay; flush releases replay first — no deadlock). `Terminal`
  carries `replay: Arc<Mutex<ReplayBuf>>`; `reattach(&self, sinks, since_ms)`
  replays `newer_than(since_ms)` into the fresh sinks.
- `create_terminal` gained `since_ms: Option<u64>`; the renderer passes the
  persisted scrollback's capture time `t`
  (`TerminalComponent.jsx`: `scrollbackTimestamp(scrollbackKey(terminalId))`,
  threaded through `electronAPICompat.createTerminal`). Ordering invariant:
  Rust chunk timestamps (delivery time, unix ms) ≤ renderer persist time for
  anything already in scrollback, so `ts > t` selects exactly the missed gap.
- 2 new unit tests (`cargo test` 22/22).
- Live verification: pwsh ticker `1..400 | ForEach-Object { "TICK-" + $_;
  Start-Sleep -Milliseconds 700 }` running in `terminal-1797077620943`;
  TICK-1..12 intact before reload; `location.reload()` mid-stream; +12 s
  later the terminal showed TICK-1..30 with **zero missing, zero duplicates**
  — the ~2–3 s gap was filled by the replay buffer.

**3. Job Object — reap detached grandchildren (D20 reopened, adopted).**

- New `src-tauri/src/job.rs`: `Job(HANDLE)` (`unsafe impl Send/Sync`),
  `Job::create()` with `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`
  (`JobObjectExtendedLimitInformation` — a free const in windows 0.62.2, not
  an enum variant), `Job::assign(process)`. `AppState` carries
  `job: Option<Job>`; `setup()` creates it (non-fatal on failure, logged as
  `job: created (KILL_ON_JOB_CLOSE)` in `app.log`) and passes it + `log_dir`
  to spawn; `session.rs` assigns every spawned child.
- Live verification: detached grandchild `ping -t 127.0.0.1` (PID 8256, via
  `Start-Process ping -ArgumentList @('-t','127.0.0.1')`) running inside a
  terminal; `taskkill /F /PID 19180` (the app process I started via
  `npm run dev`) → **ping 8256 gone**, app gone, no orphans. The dev job
  exited code 1 (expected when the app dies).

**4. `is_minimized()` bounds guard.**

- `src-tauri/src/window/bounds.rs` `save()`: returns early when
  `window.is_maximized()` **or** `window.is_minimized()`. Previously
  minimizing persisted the minimized rect (x:-32000), so the next start
  restored an off-screen window.
- Live verification: bounds stayed `{height:720, scaleFactor:1.0,
  width:2560, x:0, y:0}` across minimize.

**5. M6 cutover simplified; deferred tests.**

- No side-by-side parity soak (plan §7 M6 updated). `TestDragButton.jsx`
  removal folded into this batch (item 1).
- User decision (same day): M3 **B1** (100 %→150 % scaling), **B2** (unplug
  monitor), **B6** (10-min hide under 50 MB) and the **whole M4 perf battery**
  are deferred — do not block on them. Marked in plan §7.

**Rough edges closed this session** (removed from HANDOFF): output lost
during page reload; detached grandchildren survive app kill; minimized rect
persisted. **Still open:** dev-loop hygiene (see HANDOFF); `press`/`type`
need OS focus in this environment (use `select`/`ipc`/`eval` for driving).

**Process notes:** all four verifications used the dev app launched via
`npm run dev` + `tauri-pilot`; the app is now stopped (killed by the Job
test). Only processes started by this session were killed, by PID. The
Electron app was not touched.

---

## 2026-12-13 — M3: Quake hardening and lifecycle — complete (uncommitted)

M3 (plan §7) implemented and verified live, on top of HEAD `2f92c37`
(working tree: `lib.rs` + `window/bounds.rs` modified, `log.rs` new — not
committed, per user instruction). `cargo test` 20/20 (8 pre-existing + 3
`log` + 9 `bounds`), `cargo build` debug OK.

**Shortcut failure is now fatal (user decision, supersedes plan §2.4 / M3.5).**
The user rejected the "show the window anyway" fallback: if the global
shortcut registration fails, the app must show an error and close *before the
window is rendered*. Implemented in `setup()`: the shortcut is registered
**before** window creation; on `Err` → FATAL line in `app.log` → modal error
dialog (`MessageBoxW`, `MB_OK|MB_ICONERROR|MB_SETFOREGROUND|MB_TOPMOST`,
caption naming `` Alt+` ``) → `config.flush()` → `std::process::exit(1)`.
Verified live with the packaged Electron app holding `` Alt+` ``: dialog
appeared, window never created, exit code 1 (B5). Plan §2.4, §7-M3.5, R4 and
D14 updated to match.

**`--hidden` start.** `argv` is parsed for `--hidden` before window creation;
the window is created hidden (`visible(false)` in the builder) and
`show()` + focus happen only when not hidden. Verified (B4): nothing visible,
no taskbar entry; `` Alt+` `` reveals it.

**File logging.** `src-tauri/src/log.rs` (new): append-only `app.log` in the
config dir; `line(dir, message)` + UTC stamp (`utc_stamp` /
`civil_from_days`; 3 unit tests). Motivation: `#![windows_subsystem =
"windows"]` means `eprintln!` goes nowhere in release. Startup is logged.

**Bounds refactor + tests.** `window/bounds.rs` split into pure helpers —
`rescaled_size(width, height, saved_scale, current_scale)` (ratio 1.0 when
`saved_scale <= 0`, i.e. corrupt/missing scale keeps the size as-is) and
`centre_on_screen(x, y, w, h, monitors)` (empty list → true; centre inside any
monitor rect, half-open) — plus 9 unit tests. `resolve()` keeps the saved
position (A4 decision) and rejects a rect whose **centre** is off-screen →
default bounds (primary monitor, full width × half height).

**Verified live this session:**

- B3 (M3.3): bogus bounds `x=5000` (centre off-screen) written to
  `config.json` → app resolved to default 2560×720 @ (0,0) (measured via
  `GetWindowRect` on the app window; pilot viewport agreed). Config restored
  afterwards — **bounds reverted only; layout kept as-is** (the user may have
  changed it manually). Pre-test backup at
  `%APPDATA%\com.example.flexclaude-terminal\config.json.m3-backup`.
- B4 (M3.4): `--hidden` + toggle — verified live.
- B5 (M3.5, revised criterion): shortcut-failure dialog + exit(1) —
  verified live.
- B7 (M3.7 + M1.9 crit 9): `taskkill /F` on the app left no orphan
  shell/conhost (whole tree died); `close_terminal` (tab close) killed a
  console-attached `ping` grandchild (`CTRL_CLOSE_EVENT` reaps everything
  attached to the ConPTY). A **detached** grandchild (`Start-Process ping
  -WindowStyle Hidden`, own console) survived app kill — identical to
  Electron's single-PID kill (C6), so the D20/R5 Job Object condition
  ("if survivors found") was judged not met; recorded as a known edge,
  Job Object not adopted.

**Deferred / user-dependent:**

- B6 (M3.6, R2 WebView2 hidden-window throttling): the 10-min hide under
  ~50 MB output was not run — deferred at user discretion.
- B1 (100 %→150 % scaling) and B2 (unplug monitor): require user hardware
  actions; not performed in this session.
- R11's "record the WebView2 runtime version in the log at startup"
  mitigation is not implemented (no convenient Rust API); deferred.

**Methodology note (user correction):** the debug app is launched via
`npm run dev` (`tauri dev`), not by `Start-Process`-ing a prebuilt exe. A
shadow `vite` process holding port 5173 makes `tauri dev`'s own vite die
(`strictPort: true` in `vite.config.js`) and aborts the whole dev loop — the
"node process running, cannot start again" symptom. Killing the app makes
`tauri dev` exit (code 1) — expected; restart the job per test run.

**IPC test limitation (found):** `tauri-pilot ipc create_terminal` fails —
"command create_terminal missing required key onData": the CLI cannot
synthesize a `Channel<String>` argument. Drive terminals via restored-layout
ids with `write_terminal` / `close_terminal` instead.

---

## 2026-12-12 — Scrollback: v3 plain-text restore, 800-line cap, finalized

All in `src/components/TerminalComponent.jsx`, uncommitted (HEAD `e434492`).
Three changes land together: the restore redesign that ended the color
experiment, the history-size cap the user asked for, and the finalize pass
that stripped every debug instrument. The user tested the result themselves:
"it looks like all works perfectly now."

**Restore redesign — restored history must sit entirely ABOVE the viewport.**
Root cause of the "fused lines / cursor jumps into history" bug: shells redraw
with ABSOLUTE cursor positions (PowerShell's version notice is `\x1b[3;1H`;
PSReadLine repaints the prompt at `\x1b[<row>;<col>H`), and in xterm those CUPs
are viewport-relative — they only land correctly while the viewport mirrors the
shell's screen. With restored history inside the viewport, the notice CUP
overwrote a history line mid-buffer and stranded the cursor there. Fix
(`restorePlainLines`): write the plain history lines, then `rows` blank filler
lines (`'\r\n'.repeat(rows)`) to push the history entirely above the viewport,
then `\x1b[${rows-1}A` to park the cursor at the viewport top — matching the
shell's cleared screen (line 1). Every CUP now lands on blank filler. The
filler is blank like the shell's screen, and session output consumes it in
order as it grows, so no permanent gap remains. `rows` is read at write time,
after the settle re-fit. Consequence (intended, user-confirmed): a restored
terminal shows a blank viewport; scroll up to reveal the history — "this is
exactly what we wanted. Even if the history long." This supersedes the v2-era
ordering fix (marker-first write + gated live output) and the post-settle
`cleanupTrailingBlanks` rebuild — both gone. The v2 `SESSION_INIT_RE`
init-chunk strip is gone too: with the filler design the screen the shell
initializes on is blank filler, not restored history; `SESSION_INIT_RE` and
its `latin1View` companion lost all references and were removed with the
debug code.

**Colors dropped — storage is v3, plain text.** The v2 per-line `{t, r}` SGR
runs proved fragile (literal-SGR fossils, marker stacking, escape-state desync)
and the user opted for robustness over color. Plain text has no escape state,
so there is nothing for the parser to desync on. Entry:
`{t, v:3, lines:[string]}`. v2 entries are still read (downgraded to plain
text) and v1 legacy entries are read too — both upgraded on the next flush.
The `--- previous session ---` marker is no longer written (per the user's
request); `LEGACY_SESSION_MARKER` exists only to strip it from old entries on
read (both the v3 and v1 paths).

**History-size cap — `SCROLLBACK_LINES = 800`.** In answer to the user's "Is
there any limit now in place?": before this change there were two de-facto
limits, neither settable — xterm's `scrollback` option was never set (default
1000 lines ≈ 25 screens at the fixed 40 rows: the "too long" culprit), and
`SCROLLBACK_MAX_TEXT` (128 KB ≈ ~2500 lines, a quota safety net that never
bound). The user chose 20 screens; 800 lines is now passed as xterm's
`scrollback` option. Because capture reads from `terminal.buffer.normal`, that
one option bounds BOTH live scrolling and the persisted/restored history (max
buffer = rows + scrollback = 840 lines). The window is non-resizable (fixed 40
rows), so a fixed line count = a stable screen count. `SCROLLBACK_MAX_TEXT`
stays as a separate storage-quota safety net (800 lines ≈ 40 KB, so it never
binds for normal sessions).

**Finalize — all debug instrumentation stripped.** Removed: the TEMP DEBUG
onresize/write-wrapper block (`__origWrite`), `DBG hresize` / `DBG settlefit` /
`DBG openfit` logs, the `data`/`parsed` chunk logs, the `__NO_RESTORE__` A/B
bypass, the `window.__terms` exposure, the dead helpers `SESSION_INIT_RE` +
`latin1View`, and the noisy per-batch `Scrollback flush:` log. Kept: the two
low-frequency `Scrollback restored for terminal:` lifecycle logs (consistent
with the existing per-terminal logs), all warn/error handling. Grep
(`DBG|TEMP DEBUG|__terms|__NO_RESTORE__|__origWrite|__noRestore|latin1View|
SESSION_INIT_RE|Scrollback flush`): zero matches.

**Verification (all after the strip, against the user's running dev instance)**

- `npm run build:react` → ✓ built in 19.32 s (TerminalComponent chunk
  415.89 kB; the >500 kB Spreadsheet/Editor/Monaco warnings are pre-existing).
- Post-reload health: `{"xterm":2,"hasTerms":false}` — both terminals mounted,
  `window.__terms` gone (proves the strip is live in the running app);
  `tauri-pilot logs --level error` → "No logs captured".
- Live cap check after reload: both terminals reported `{"sb":800,"rows":40}`
  (buffers at 92 and 383 lines — mid-session, well under the cap as expected).
- End-to-end after finalize: `tauri-pilot ipc write_terminal` with
  `echo FLEXCHECK8842 > <temp>` → `{"success":true}`, and the file existed with
  the marker — input → PTY → shell → filesystem proven on the finalized code.
  Test file deleted afterwards.

**Deferred / noted, not implemented**

- Output produced while the page is reloading is lost: the backend PTY survives
  and `create_terminal` re-attaches (`existed:true`), but there is no replay
  buffer for the gap. A ring-buffer design in the `session.rs` flush path was
  sketched and deliberately left unimplemented.
- A ` > ` fragment was observed below the prompt in the user's restored
  PowerShell history; the user tested and reports all works — left
  uninvestigated.

## 2026-12-12 — Scrollback: restore ordering + dead-space elimination

All in `src/components/TerminalComponent.jsx`, uncommitted (HEAD `e434492`).
Two remaining restart-scrollback defects closed after the v2 work above.

**Ordering fix — live output could land above restored history.** The restore
was written immediately on `terminal.open()`, racing the debounced first
`fit()`/reflow and the shell's first output. Fix: write the restore only after
`open()` + a synchronous `fitAddon.fit()`, and gate live PTY output in
`dataHandler` behind `restoreWritten`/`pendingOutput` (flushed by
`writeRestoreOnce`). Verified: marker at line 0, banner below the restored
block, `baseY==maxScroll`, across repeated reloads.

**Dead space below the prompt.** After a restore the live buffer trailed a
block of empty rows under the prompt (the prompt sat at viewport row ~6 with
dozens of blank rows beneath). Investigation proved the cause was *not* a
`rows` increase (instrumented every fit: rows stayed 40) and *not* the SGR
restore format (a byte-exact restore-format write to a fresh terminal is
clean); it is xterm leaving the initial viewport padding unconsumed when the
restore+banner+prompt block is shorter than, or interleaved with, the 40-row
screen. Fix: a one-time post-settle rebuild (`cleanupTrailingBlanks`, run
1 s after the restore): if trailing blank rows sit below the prompt, capture
the trimmed lines, `terminal.reset()`, rewrite them, `scrollToBottom()`.
Verified: short history → buffer length == rows (normal empty viewport only);
60-line history → prompt at the bottom row (cursorY=39, emptyAfter=1), no
dead space. Also added `trimTrailingBlankLines` at capture and restore so
already-polluted entries are cleaned on read.

**Diagnostic note.** `window.__terms` (exposed terminal refs for buffer
inspection) was added during diagnosis and has been removed. The rebuild uses
only supported xterm APIs (`reset()`, `write`, `scrollToBottom`).

**Caveat.** The rebuild caps live scrollback at `SCROLLBACK_MAX_TEXT` (the
capture cap) because it re-writes from the capture; history beyond the cap is
truncated on the one-time rebuild. Acceptable: storage uses the same cap.

## 2026-12-12 — Scrollback: wipe fixes, colored storage (v2), literal-SGR fossil bug

All in `src/components/TerminalComponent.jsx`, uncommitted (HEAD `e434492`).
Three user-visible bugs closed: restored history vanished right after session
init; restored history lost its colors; restored history showed literal SGR
parameter text ("38;2;243;174;53m" as printable characters).

**Wipe fix 1 — init-strip never matched.** Tauri delivers PTY data as
`Uint8Array` (`electronAPICompat.js` base64-decodes it), so
`SESSION_INIT_RE.exec(out)` coerced the bytes to `"27,91,2J…"` and never
matched; ConPTY's init chunk (`ESC[2J`) slipped through and erased the
restored viewport. Fix: run the regex against `latin1View(bytes)` (char ===
byte) and slice with `subarray`; `terminal.write` still gets the untouched
`Uint8Array`, so xterm's streaming UTF-8 decode is unaffected. Verified with
a byte-exact node repro (`strip-test.mjs`) and a restart repro.

**Wipe fix 2 — cleanup wiped entries on HMR remounts.** Cleanup removed the
`scrollback:<id>` entry synchronously, so a dev-server remount (or any
remount) deleted history that the new mount was about to read. Fix: deferred
removal — `pendingScrollbackRemovals` Map + `SCROLLBACK_REMOVE_GRACE_MS`
(1500 ms); a remount within the grace window cancels the pending removal, a
real tab close lets it expire.

**Colored storage (v2).** Entry is now
`JSON {t, v: SCROLLBACK_VERSION, lines}`, each line `{t, r}` where `r` is a
list of `[len, fg, bg, attr]` runs tiling `t` (`fg`/`bg` = `#rrggbb` or
`p<n>` palette index; `attr` = attribute bitmask). Capture walks
`buffer.normal` newest→oldest under the 128 KB cap (run tuples count against
the budget), re-joins `isWrapped` continuations (runs append), and restore
rebuilds an SGR stream: per colored run a full reset then the run's SGR,
plain runs inherit nothing, trailing `\x1b[0m` so the live shell inherits
nothing from the last restored line. Marker line is dropped on re-restore so
repeated restarts don't stack markers. Old `v`-less/plain entries still
restore (lines without `r` emit plain).

**The fossil bug — root cause was the current restore, not history.**
Initial hypothesis ("an intermediate build wrote `${params}m`") was wrong.
The live trace classified the literal runs as *literal* (parameter text not
preceded by `ESC[`), and a buffer cell scan proved the restored prompt line
stored `3`,`8`,`;`,`2`… as characters with default fg (`-1`). Cause:
`restoreColoredLines` wrote `` `\x1b[0m${params}m` `` — the `0m` **terminates
the CSI**, so what xterm received was reset + the literal text
`38;2;243;174;53m`. Every colored restore produced fossils, and they were
self-perpetuating (restore renders literal cells → capture re-records the
text → entry re-saves the fossils). The merged fragment
`38;2;38;43;68;48;2;243;174;53` is exactly `sgrParams` output for fg
`#262b44` + bg `#f3ae35` (the prompt's colors). Fix:
`` out += `\x1b[0m\x1b[${params}m` `` (line ~321).

**Sanitizer for already-saved entries** (`sanitizeFossilLines`, restore-time,
entry-gated). Gate: `FOSSIL_SIGNATURE_RE = /(?:^|\D)(?:38|48);[0-9]/`. Strip:
`LITERAL_SGR_SEMI_RE = /[0-9;]*;[0-9;]*m/g` (no lookbehind — fossil runs can
be glued onto words, e.g. `pwsh38;2;…m`)
and `LITERAL_SGR_LONE_RE = /(?:(?<![A-Za-z0-9])|(?<=m))[0-9]{1,2}m(?=\s|$)/g`
(boundary kept — lone `7m` has no `;` signal). Healed lines collapse to one
default run; powerline glyphs are untouched. Self-healing: the healed restore
is captured by the next flush, so the entry persists clean. Verified in node
against the real 491-char fossil line (→157 chars, `38;`/`48;` gone, 8 glyphs
kept) plus synthetic cases (glued-to-word run, `7m` banner remnant, quoted
`"7m"` untouched, clean entries untouched).

**Verification (all live, after removing every debug hook)**

- Restores after restart keep content *and* colors: buffer cell scan found
  197 colored cells (fg `#f3ae35`) on restored prompt lines; colored runs per
  entry grew 36 → 57/54 across capture cycles (live output stacks on restored
  colors).
- Fossils: `literalLines: 0` in all three entries across four reload cycles;
  healed log appeared once per affected entry (`healed 7 literal-SGR fossil
  line(s)`), then never again — healed, not regenerated.
- Liveness: enigo-typed markers captured per terminal (`LIVENESS-A`→…943,
  `LIVENESS-E`→…570, `echo ZZQ7`→…943) and `ipc write_terminal` probes
  (`echo PING943`/`PING570`) captured in both — keyboard path, PTY path and
  capture/flush path all proven on both terminals.
- `npm run build:react` OK; zero error-level logs; TEMP DEBUG instrumentation
  (`dbgLog`/`dbgBuf`/`traceLiteral`/`origTermWrite`/`window.__terms`) fully
  removed (grep: 0 matches).

**Pitfall found: Vite transform-cache race broke the app while disk was clean.**
Rapid successive edits left intermediate file states; Vite cached a transform
of a state that parsed but was runtime-broken (`dataHandler` referenced the
already-deleted `dbgChunkUntil`; an earlier state had a duplicated `dbgT0`
declaration → "Identifier already declared" internal error at 19:10:39). The
page kept re-fetching the stale `?t=<mtime>` module URL, so every PTY chunk
threw `ReferenceError` and the terminal looked dead (no echo, stranded
cursor) while the source on disk was provably clean. **If the app misbehaves
in a way the source cannot explain and logs show a ReferenceError against a
module URL, restart the dev server** — its in-memory cache is the suspect.
Also: pilot log timestamps are UTC; local time is UTC+1. And the enigo
`type` transposition quirk bit again (`LIVENESS-B` typed as `LIENESS-B`), so
marker-based checks should tolerate transpositions or use `ipc write_terminal`
instead of typing.

---

## 2026-12-12 — Terminal scrollback persistence across restarts

Renderer-only, entirely in `src/components/TerminalComponent.jsx`
(+254/−14 vs `e434492`, uncommitted). Each terminal tab's recent scrollback
survives an app restart; the entry is dropped when the tab closes. Also
ships the WebGL dev-gating that made terminal verification possible.

**Mechanics**

- Key `scrollback:<terminalId>`, value `JSON {t, text}` (timestamp drives
  eviction order and staleness). Capture walks `buffer.normal`, **not**
  `.active`: full-screen apps (vim/less) switch `active` to the alternate
  screen, which is scratch space.
- Cap 128 KB per terminal (`SCROLLBACK_MAX_TEXT`): walk the buffer
  newest→oldest and stop when the next line would exceed the cap, so the
  most recent content always survives. On `QuotaExceededError`
  (`isQuotaError`), evict other terminals' entries oldest-first and retry;
  give up quietly if the store stays full.
- Flush = 5 s `setInterval` gated by a dirty flag set from
  `terminal.onWriteParsed`, plus `pagehide` and `visibilitychange`-when-
  hidden. Never per keystroke (localStorage is synchronous). An empty
  buffer at flush time deletes the stale entry rather than keeping it.
- Restore happens on mount, **before** `openTerminal()`/listener
  registration/`createTerminal`: xterm's write buffer is FIFO, so restored
  text is guaranteed to land ahead of any PTY output. Prefixed with the
  `--- previous session ---` marker (`PREVIOUS_SESSION_MARKER`), written
  with `\r\n` line endings.
- Unmount = tab close (FlexLayout keeps inactive tabs mounted), so cleanup
  removes the entry.
- `SESSION_INIT_RE` strips ConPTY's init chunk (`ESC[2J` etc.) from the
  first PTY chunk — otherwise it erases the restored viewport.

**Three bugs found and fixed during live verification**

1. *Staircase indent*: restore wrote bare `\n`; xterm LF does not reset
   column 0. → `\r\n`.
2. *Restored content erased*: ConPTY's init chunk contains `ESC[2J`. →
   `SESSION_INIT_RE` strips it (above).
3. *The fold bug* (user-reported: restored history renders at ~half width
   and never re-widens): capture stored **physical** buffer lines. Content
   wider than the terminal wraps into `isWrapped` continuation lines, so
   it was stored fragmented. On restore the fragments become independent
   short lines; xterm's widen path (`_reflowLarger`) can only merge lines
   flagged `isWrapped`, and freshly written text is never flagged →
   stuck narrow forever (narrowing re-wraps fragments, which made resize
   look half-working). Fix: after the newest→oldest collection (cap
   preserved), re-join wrapped continuations into logical lines before
   joining with `\n`.

**Verification**

- Headless round-trip probe (`@xterm/xterm` under node): a 300-char line
  at 125 cols — physical capture stores 125-char fragments (restore +
  widen to 400 → maxLineW=125, broken); joined capture stores one
  300-char logical line (→ maxLineW=300 ✓). Restore written at default
  80 cols, then resize to 125/169/400: all reflow correctly — fill the
  terminal width, or full content width when the terminal is wider.
- Live: `curl wttr.in` in a 117-col pane → 27 wrapped segments in the
  buffer; the stored entry held joined logical lines (longest 125 > 117
  cols, box-drawing border intact). Close, restart → restored
  `logicalMaxW=125`; screenshot shows the weather table rendering across
  the full pane width, no fold.
- `npm run build:react` OK. All `SBDBG` instrumentation removed; the final
  diff touches only `TerminalComponent.jsx`.

**Also in this diff**

- WebGL renderer disabled in dev only (`ENABLE_WEBGL =
  !import.meta.env.DEV`): without `preserveDrawingBuffer`,
  `tauri-pilot screenshot` captures a blank terminal. Shipped builds keep
  WebGL.

**Findings (tauri-pilot / testing)**

- `press` and `type` need OS window focus: `SetForegroundWindow`
  P/Invoke on the app window first. Valid key names include literals
  (`.` works); `period`/`dot`/`fullstop` are rejected.
- With multiple tabs, target terminals via `window.__terms[<id>]` +
  buffer reads (re-added as needed); `snapshot` "Terminal input" refs are
  ambiguous across tabs — it is easy to type into one tab while reading
  another's buffer.

---

## 2026-12-12 — M2: IPC completeness (accepted)

All 8 commands over Tauri IPC, both channels, `saveLayout`/`loadLayout` moved
off the local shim, the wire contract satisfied, the debounce fixed, and the
in-flight spawn race hardened. Plan §7 M2 criteria — the evidence tables are
below.

**What changed**

- **`commands/layout.rs` (new)**: `save_layout` / `load_layout`. The layout is
  an opaque JSON **object** stored verbatim under the `layout` key — the same
  name the Electron file uses. `load_layout` on an empty store resolves to
  `{success:true}` with **no** `layoutJson` key; that absence is load-bearing
  (`App.jsx:93` falls through to the default layout). Neither command can
  reject — `App.jsx` calls `saveLayout` without a `.catch` in four places.
- **`config.rs`**: `get_layout`/`set_layout` (document mutated key by key, so
  `bounds`/`shells`/`migratedFrom` survive). The debounce was **broken** and
  is fixed: `mark_dirty` signals on every rewrite, and the writer thread used
  to wake on the signal and write immediately — one disk write per editor
  keystroke. Now a real rate limit (260 ms — the criterion is "at most 40
  writes per 10 s", and 250 ms admits 41 with timer jitter). A `write_lock`
  serialises the writer thread against `flush()` (window hide / app exit),
  which could otherwise interleave writes into the same temp file.
  `write_count()` feeds the acceptance test.
- **Spawn race (plan §3.3.1)**: `Slot::Starting` now carries a shared
  `SinksHolder` (`Arc<Mutex<Option<Sinks>>>`), and `session::spawn` writes
  through the same holder, so a recreate landing mid-spawn swaps the Channels
  and the coalescer picks them up on its next flush. `Manager::reserve`
  returns `Reserve::Reserved | Ready(terminal) | Starting(holder)`;
  `create_terminal` swaps sinks in both existing cases and returns
  `existed:true` without spawning. Regression test:
  `sinks_swapped_mid_spawn_are_what_the_terminal_streams_to` (the swapped-in
  channel receives the output; the superseded one never sees the marker).
  Note: with today's synchronous commands this hole is unreachable from the
  renderer (tauri-macros `body_blocking` runs non-async commands inline on
  the IPC-delivery thread, serial on Windows), but the hardening is what the
  plan asks for and removes the trap before any async change.
- **`electronAPICompat.js`**: `saveLayout: (layoutJson) => invoke('save_layout',
  { layoutJson })`, `loadLayout: () => invoke('load_layout')` — the local
  stubs are gone.

**Wire contract, verified live** (`tauri-pilot ipc`, `--json` for raw output —
text mode misrenders a command's own `error` key as "✗ unknown error"):

| Check | Result |
|---|---|
| `load_layout`, empty store | `{"success":true}` — no `layoutJson` key |
| `save_layout` → `load_layout` | object round-trips verbatim; editor tab keeps `editorContent` + `editorLanguage`, terminal tab keeps `shellId` |
| `window_control` unknown action | `{"success":false,"error":"Unknown action"}` |
| `window_control` minimize/maximize/close | all work; close goes through the graceful path, no orphans |
| config keys on disk | `bounds`, `layout`, `migratedFrom` — never truncated under write storms (unit test: reader thread parses every read during a 200-rewrite storm, 0 failures, ≤40 writes) |

**Renderer flows, verified live** (tauri-pilot; see the tauri-pilot entry
below for the input caveats that make this possible):

- Ctrl+T shows/hides the top bar; its buttons add tabs: **terminal** (new
  tab + a second `cmd.exe /k` child), **spreadsheet** (fortune-sheet renders).
- **Editor**: typed into Monaco with OS-level keys; the buffer updated and the
  edit landed in `config.json` (`editorContent`, debounced).
- **Spreadsheet**: clicked cell A1 on the canvas overlay (`.fortune-cell-area`
  carries the handlers, not the canvas), typed, Enter → `spreadsheetData`
  persisted with both `celldata` and `data`.
- **Tab drag**: pilot `drag` moved "Terminal 9" before "Editor 9" — FlexLayout
  uses mouse-event drags, and both PTYs survived the reorder.
- **Restart-restore**: after a graceful `window_control("close")` and restart,
  all four tabs came back in the dragged order, the editor content verbatim,
  and the spreadsheet cell read "m2" in the formula bar.
- **Terminal write path**: typed `echo hi>C:\Users\chm2\m2.txt` + Enter into
  the restored terminal; the file appeared — trusted keys → xterm →
  `write_terminal` → PTY → shell, end to end.

**Unit tests**: `cargo test` 8/8 — the three new ones are
`rewrite_storms_coalesce_and_never_truncate_the_file` (M2 criterion 7),
`layout_round_trips_verbatim_under_the_electron_key_name` (criterion 3), and
`sinks_swapped_mid_spawn_are_what_the_terminal_streams_to` (§3.3.1).

---

## 2026-12-12 — M1 acceptance evidence

- **Manual pass (user): all observational criteria green** — window look,
  echo/ANSI, resize refit, `exit` closes the tab, no orphans on the graceful
  path, four shells across 20 opens, `start /b ping -t localhost`. Criterion
  11 (dragging) is obsolete: the window is immovable by user decision.
  Criteria 7 and 10 were already covered by unit tests.
- **tauri-pilot contract checks** against a live `npm run dev`: `ping`
  (0.8.2 both sides), `state` (2560×720, `readyState: complete`),
  `logs --level error` (empty), `eval` (0 `data-tauri-drag-region`, one
  `.xterm`), and the wire contract: `get_available_shells` →
  `{success:true, shells:[cmd, powershell, wps, wsl]}` as an ordered array
  with full `ShellDef` fields; `window_control` unknown action →
  `{success:false, error:"Unknown action"}`; `write_terminal` /
  `resize_terminal` / `close_terminal` on a missing id →
  `{success:false, error:"Terminal not found"}`. Screenshot: top bar with all
  four shell buttons, Monaco editor rendering; the terminal canvas reads
  black, the known WebGL-capture limitation.
- **Not testable via pilot, deferred to M2**: `create_terminal` `existed:true`
  (needs real `Channel`s, i.e. a renderer remount) and layout save/load
  (renderer-local until M2).

---

## 2026-12-12 — Window made immovable & unresizable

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

---

## 2026-12-12 — Terminal search (Monaco-style find widget)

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
  (clears decorations, refocuses the shell). Every manual navigation cancels
  the pending debounced search so it can't fire late and skip a match.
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

---

## 2026-12-12 — Self-contained builds verified

`npm run build` produces `src-tauri\target\release\flexclaude-terminal.exe`
(~12.5 MB, frontend embedded) and the NSIS installer
`src-tauri\target\release\bundle\nsis\FlexClaude Terminal_1.0.0_x64-setup.exe`
(~5.3 MB). The blank-window problem that prompted this was the missing
`custom-protocol` feature — see the pitfall in `AGENTS.md`. The graceful close
path was also verified programmatically: `WM_CLOSE` on the window ends the app
and its `cmd.exe /k` child together, no orphans. Verified by the user:
"working fine".

---

## 2026-12-10 (evening) — Performance: the PTY data path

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

---

## 2026-12-10 — tauri-pilot wired up

`tauri-plugin-pilot` 0.8.2 (crates.io) is registered in `lib.rs` behind
`cfg(debug_assertions)`; `pilot:default` is in `capabilities/default.json`. A
debug build opens the named pipe
`\\.\pipe\tauri-pilot-com.example.flexclaude-terminal`, and the `tauri-pilot`
CLI (`cargo install tauri-pilot-cli`, binary in `%USERPROFILE%\.cargo\bin`)
connects to it, letting an agent inspect and drive the app: `snapshot`,
`click`, `fill`, `drag`, `eval`, `ipc`, `logs`, `assert`, and `tauri-pilot mcp`
(stdio MCP server, for wiring into the agent harness).

* `tauri-pilot ipc <command>` calls the app's Tauri commands directly — the
  fastest way to verify the IPC contract (`{success,...}` shapes, layout as a
  JSON object, shell order, `existed: true`) without clicking through the UI.
* The CLI auto-discovers the running debug app via
  `%LOCALAPPDATA%\tauri-pilot\instances\com.example.flexclaude-terminal.json`;
  no flags needed while exactly one debug instance runs.
* Debug builds only. In release the plugin compiles to a no-op init (0.8.x);
  the permission stays in the capability file, harmlessly.
* Terminal *content* is ConPTY, not DOM: `snapshot`/`eval` see the xterm DOM,
  but the buffer itself is canvas-rendered. To verify a shell end-to-end,
  type a command with a filesystem side effect (e.g.
  `echo hi>C:\Users\chm2\m2.txt`) and check the file — done in M2, works.
* **`press` and uppercase: a known enigo 0.6.1 trap.** A bare `press "X"`
  (or any shifted character: `>`, `:`, uppercase) is silently dropped:
  enigo's Windows `Key::Unicode` path (`keycodes.rs`, `TryFrom<Key> for
  VIRTUAL_KEY`) passes `VkKeyScanExW`'s raw `SHORT` through as the virtual
  key — but the high byte holds the shift state, so shifted characters get
  an invalid VK, Chrome reports `key="Unidentified"`, and nothing is typed.
  Unshifted characters (`a`, `\`, `-`, digits, `enter`, `space`, `ctrl+t`)
  are fine. **Workaround: `press "shift+x"`** — the lowercase base key maps
  to the correct VK and the held Shift yields the character. With this,
  `press` reliably drives Monaco, fortune-sheet's cell input and xterm
  (verified in M2).
* FlexLayout's tab drag is **mouse-event based** (`DragDrop.ts`: mousedown →
  document mousemove/mouseup, not HTML5 DnD), and pilot's `drag` emits both
  families — verified: it reorders tabs for real. A bare synthetic
  `MouseEvent('click')` via `eval` does *not* switch FlexLayout tabs; use
  pilot's `click` (full pointer/mouse sequence).
* Commands whose envelope contains an `error` key (`{success:false, error}`)
  print as "✗ unknown error" in the CLI's text mode — the key collides with
  the RPC-error shape. Use `ipc --json` for the raw response.
* `cargo check` and `cargo test` (4 tests) pass with the wiring in place.
  Runtime smoke-tested against a live `npm run dev` instance (twice): `ping`
  connects (CLI + plugin both 0.8.2), `state` reports the window, `ipc
  get_available_shells` returns the exact ordered shell array with
  `success:true`, and `snapshot -i` renders the terminal/editor tree. The dev
  instance was killed after the test; no orphans.

---

## 2026-12-10 — Before you test: one hotkey conflict

The Electron app is running and owns the ``Alt+` `` hotkey globally
(`globalShortcuts.js:17`). Only one process can hold a global hotkey, so the
Tauri app logs ``FATAL: could not register alt+`: HotKey already registered``
and the shortcut does nothing there. **Quit `FlexClaude Terminal.exe` before
testing the toggle.** The app itself is unaffected — it shows the window
anyway, which is the R4 mitigation working as designed.

---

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
  Double-click on it maximizes. (Moot since the window became immovable.)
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

---

## Decisions taken since the plan was written

The first three are the user's, all on 2026-12-10; the rest on 2026-12-12:

1. **Quake toggle has no slide animation.** `src/toggleAnimation.js` is not
   ported; Alt+` is a plain `hide()`/`show()`. This also removed the animation
   guard and the 250 ms debounce the plan proposed.
2. **Alt+Shift+` (reset bounds) is dropped from scope entirely.**
3. **Opaque window, no acrylic or Mica** — carried from before, so
   `transparent:false`, `shadow:false`, `backgroundColor:#1a181a`. If the
   missing drop shadow bothers you, `.shadow(false)` in `lib.rs` is the one line
   to delete.
4. **Terminal scrollback persists across restarts via localStorage**, for
   *alive* terminals only — the entry is removed when the tab is closed.
   Renderer-only, no Rust changes. *(Superseded 2026-12-12: the
   `--- previous session ---` marker was removed at the user's request and the
   v2 colored-run storage retired — v3 is plain text capped at 800 lines; see
   the top entry.)*
5. **Alt+Space → system menu is left working** (see "Window made immovable"
   above for the full rationale).

Two implementation decisions I took, both recorded in the plan:

* `create_terminal` is **synchronous**, not `#[tauri::command(async)]` as
  plan §2.3 suggested. Electron resolves `create-terminal` only after the spawn
  (`main.js:218-255`) and `TerminalComponent.jsx:172-185` fires its first
  resize from that `.then()`; resolving earlier would make that resize hit
  "Terminal not found" and leave the terminal at the 80×30 spawn size.
* The window is built in `setup`, **not** in `tauri.conf.json`. Tauri creates
  config windows after the setup hook runs (`tauri-2.13.0/src/app.rs`), so
  bounds could not be applied before the first paint there.

---

## Git history notes

* Before M2, everything was committed and the tree was clean; `NEXT_SESSION_PROMPT.md`
  is gone, committed as a deletion — it was the first session's bootstrap
  prompt, fully superseded by `AGENTS.md` + `PORTING_PLAN.md` + `HANDOFF.md`.
* HEAD at the start of the M2 session was `6327150` (window immovability),
  which also carries the M1 acceptance record in HANDOFF's earlier drafts.
* Commits are the user's (AGENTS.md).
