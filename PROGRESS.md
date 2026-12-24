# Progress log

Chronological record of this port, **newest first**. `HANDOFF.md` stays small
(current state + next steps only, ≤ ~120 lines); everything detailed —
evidence, implementation mechanics, verified records, findings — lives here.
Read HANDOFF first; consult this file when you need the why or the proof.

---

## 2026-12-24 (backlog addendum 3) — Features 13–14: top-bar auto-hide + keyboard navigation

User added two more feature requests for future sessions (no implementation):

- #13 top-bar auto-hide after it loses focus and receives no clicks/dragging
  for a configurable timeout; default **4 seconds**, changeable/disable-able in
  settings.
- #14 top-bar keyboard navigation: Tab cycles all items from the leftmost,
  arrow keys move between items, Enter activates the focused item. Current
  issues: Tab reaches only the shell items; Enter does nothing.

Updated `BACKLOG.md` and `HANDOFF.md` next steps (bug #13, features #3–#14);
docs-only and uncommitted.

---

## 2026-12-24 (backlog addendum 2) — Feature 12: bookmarks/favorites captured

User added feature #12 for future sessions (no implementation this session):
bookmark terminal paths and editor files, with a shared Bookmarks/Favorites
component.

- Add via context menu or a status-bar star left of the folder icon; the star
  reflects bookmark state. The status-bar star's right-click menu offers
  "Show favorites" and "Edit favorites" (view/edit states).
- Dedicated component with view/edit states and two rows or tabs of entries
  (rows-vs-tabs still to be tested/confirmed); first 10 entries use `1:`…`0:`
  monospace labels and can be quick slots / created via shortcuts in other
  places.
- Edit mode: create new entries, in-place path editing + native browse,
  reorder, delete with in-place red-button two-click confirmation (no native
  confirm).
- Shift-variant terminal/editor creation shows a bookmark level (terminal
  replaces the #9 submenu; editor gets a new submenu), with `1`–`0` quick
  shortcuts for the first 10 entries.
- Editor context menu also shows recent paths/files (Recents).
- Open points recorded: rows vs tabs, recents scope/ordering, how quick slots
  are created elsewhere.

Updated `BACKLOG.md`, `HANDOFF.md` next steps (bug #13, features #3–#12) and
this log. Docs only; left uncommitted for user review/acceptance.

---

## 2026-12-24 (backlog addendum) — Bug 13 + features 8–11 captured

User added one bug and four feature requests for future sessions (no
implementation this session):

- Bug 13: resizing the layout loses focus.
- #8 "Jump to" moved out of the command palette's per-tab `Jump to: <name>`
  entries into its own command-palette-like picker; configurable shortcut
  (default F2); also openable from the command palette.
- #9 terminal creation: per-shell command-palette actions; top-bar **T**
  submenu when more than one shell is available — **T** = default terminal,
  **1–0** = subsequent shells, closes on focus loss or **Esc**.
- #10 collapsible terminals for running processes/servers: collapse keeps the
  process alive; a status-bar button lists collapsed terminals; click for an
  overlay preview or drag back into the layout.
- #11 experimental Browser component for localhost web UIs (e.g. DSH Web)
  inside the layout.

Updated `BACKLOG.md` and the `HANDOFF.md` next steps (bug 13, features 3–11);
no code touched. Docs left uncommitted for user review/acceptance.

---

## 2026-12-24 (merge) — `fix/backlog-bugs` fast-forwarded into `main`

User asked to merge everything to main. Fetched `origin` (unchanged `dc151ae`),
checked out `main`, and fast-forwarded it 7 commits to `9473b89` (bugs 1–12 +
docs cleanup/backlog). Pushed `origin/main`; verified remote `main` is
`9473b89`. `fix/backlog-bugs` remains at the same commit. Working tree clean,
now on `main`. `HANDOFF.md` updated from the old branch note to `main`.

---

## 2026-12-24 (acceptance) — Bugs 11 & 12 accepted and committed

User reviewed the bug 11–12 handover and asked to commit all outstanding
changes. Both fixes were committed separately, keeping their changes disjoint:

- `30316b1` — bug 11: `EditorComponent.jsx` defers the Monaco mount for restored
  file-backed tabs until the initial read settles, with the pure gating logic
  and tests in `src/platform/editorLoading.js` / `editorLoading.test.js`.
- `796054f` — bug 12: `StatusBar.jsx` computes dirty per focused component and
  `App.jsx` passes `layoutRevision`; pure decision logic and tests in
  `src/platform/statusBar.js` / `statusBar.test.js`.

Bugs 1–12 are now accepted/committed. `BACKLOG.md` bug section now records only
that no open bugs remain; `HANDOFF.md` current state/next steps updated to the
new feature backlog. Full `npm run build` was already green on this tree and
vitest has 341 passing tests. Changes pushed to `origin/fix/backlog-bugs`.

---

## 2026-12-24 (docs) — Docs cleanup + new feature backlog (surface research only)

User asked to clean the docs, remove stale items so auto-ingested docs stay
lean, and capture five new feature requests for later sessions; explicitly
"surface level research only" and features are to be implemented in subsequent
sessions.

**Cleanup**
- `AGENTS.md` (the file DSH auto-ingests; `dsh-agent-instructions` defaults are
  AGENTS.md/CLAUDE.md + `.local` overlays): 168 → 116 lines / 11.7 → 8.5 KB.
  Moved the ~60-line tauri-pilot + release-build CDP manual out to a new
  on-demand `DEBUGGING.md` (listed in the Documents table and linked from a
  one-line Debugging section). Updated the stale config-path note: the live
  config is `%APPDATA%\com.example.flexclaude-terminal\config.json`; the
  Electron `%APPDATA%\flexclaude-terminal\config.json` is only the one-time
  migration source. Trimmed date/incident provenance, fixed the timezone note
  (Europe/Warsaw); dropped the decision date from the quake note.
- `HANDOFF.md`: 120 → 78 lines. Removed accepted-bug history (bugs 1–10 detail,
  per-item bug 6–10 section), duplicate tauri-pilot/quake notes, stale F-line
  "done" status and the old F17 gating line. Kept bugs 11–12 awaiting re-test,
  the state table, next steps (now including the new deliverables) and the
  live rough edges. Dropped the F23 alt+arrow open question (never followed up;
  F23 accepted).
- `BACKLOG.md`: 120 → 92 lines. Removed the ten fixed/accepted bugs (history in
  PROGRESS; one-line pointer kept so numbering continues) and the placeholder
  feature #3; kept features 1–2; added features 3–7.
- No app source touched; bugs 11–12 working tree unchanged. `npm run build` was
  already green on this tree (docs-only diff); no rebuild needed.

**New backlog features (for subsequent sessions)**
- #3 hotkey lock state for terminals: while a terminal is focused in the locked
  state, ignore all other app hotkeys.
- #4 disable the general Print hotkey (Ctrl+P triggers system print).
- #5 Monaco hotkey review: list defaults, user decides which to disable and
  which become configurable app bindings **before implementation**.
- #6 hardware metrics in the status bar: GPU usage, GPU RAM, CPU, RAM, network
  in/out bandwidth, storage read/write bandwidth; **research first**; PowerToys
  is only a starting point — evaluate Rust crates, Windows APIs, or any other
  more efficient approach.
- #7 settings overhaul: categories as tabs; consider replacing the floating
  modal with a layout component; **user tests before final commit**.

**Surface research captured in BACKLOG**
- PowerToys' relevant implementation is the Command Palette Performance Monitor
  extension (`src/modules/cmdpal/ext/Microsoft.CmdPal.Ext.PerformanceMonitor` in
  github.com/microsoft/PowerToys): CPU/memory/network/network-speed/disk/GPU/
  battery/overview, exposed as Dock bands. Metric helpers were lifted from
  DevHome `extensions/CoreWidgetProvider` (CPUStats, GPUStats, MemoryStats,
  NetworkStats, DiskStats); `NativeMethods.txt` lists the Win32/.NET APIs
  (GlobalMemoryStatusEx, GetPerformanceInfo, NtQuerySystemInformation,
  GetIfTable2, DXGI, DeviceIoControl, System.Diagnostics.PerformanceCounter).
  Recorded as a starting point only; no Rust library chosen.
- Monaco: installed 0.58.0; defaults come from
  `KeybindingsRegistry.getDefaultKeybindings()` in
  `esm/vs/platform/keybinding/common/keybindingsRegistry.js`, populated by
  editor actions (`registerEditorAction` + `kbOpts`) and command registrations.
  No full list produced yet: a plain Node import failed on DOM access and
  headless Chrome could not launch in this DSH sandbox (crashpad/mojo "Access
  denied"), so a browser/Vite harness is needed next session.
  `editor.getSupportedActions()` gives ids/labels to join; Ctrl+P conflict with
  #4 noted.
- `web_search` was unavailable (DeepSeek API 402); GitHub API/raw fetches were
  used for the surface research.

**Uncommitted / pending** — docs-only changes await user review/acceptance
(commit workflow: no commit before acceptance). No app or harness processes left
behind; the temporary `.tmp` harness was removed and its static-server job
stopped.

---

## 2026-12-24 (follow-up) — Bugs 11 & 12: undo-after-launch clears editor; status-bar dirty dot sticks

User accepted bugs 6–10 ("All tested and fixed"), reported bug 11 during that
testing, then bug 12 while bug 11 was being fixed. Both fixed via sequential
qwen4-35b-a3b subagents (`task-6`, `task-7`), lead-reviewed/verified. Bugs 6–10
were committed first (`46a00d2`); these two are **uncommitted pending user
re-test/acceptance**. 341 vitest tests pass (was 320); full `npm run build`
passes (release compile 34.5 s, exe + NSIS 5.76 MiB).

**Bug 11 — Ctrl+Z after launch cleared restored disk-file editors.** Root cause
confirmed against `@monaco-editor/react` 4.7.0 source: a restored file-backed
tab mounts `<Editor value="">` immediately while the mount read awaits
`readTextFile`; the later `setCode(res.content)` changes the `value` prop, and
the wrapper applies post-mount value changes through
`executeEdits("", [full-range replace])` + `pushUndoStop()`. That makes the
initial file load an undoable "empty → file" entry: Ctrl+Z undid the whole
load, leaving content empty while the dirty baseline still held the file text
(dirty/prompt broken; a subsequent save could write the emptied buffer).

Fix: new pure `src/platform/editorLoading.js` (`needsInitialFileRead` —
latched at first render for file-backed tabs without pre-read content;
`shouldMountEditor` — per-render gate) + 10 tests. `EditorComponent.jsx` adds
`initialReadDone` state (seeded true unless an initial read is required); the
mount read flips it on settle (success **or** failure; read wrapped in
try/catch so a thrown IPC error still mounts an empty editor), and the render
gate shows a brief "Loading <file>…" inline-styled placeholder instead of
mounting `<Editor>` empty. The read's `setCode` and the readiness flip batch
into one render, so `<Editor>`'s first render already carries the disk content
as `value` — no undoable load entry. Pre-read Open/drag-drop, in-memory tabs,
Save As rebind (never unmounts a live editor), dirty baseline, language
seeding and bug 9's gate are unchanged.

*Verification:* Chrome-headless harness (Vite + real Monaco, mocked 400 ms
`readTextFile`): placeholder shown then editor mounted with content; Ctrl+Z with
no edits left the buffer at "first line" with **zero** content/dirty events;
insertText `X` → content 35 chars, dirty true; Ctrl+Z → content 34 chars, dirty
false. Actual Tauri dev run on the user's restored `qwen4_fast.bat`: Ctrl+Z
after launch left length 248 / hash 3565189980 unchanged, dirty dots 0; `x`
edit → dirty dot 1 + status dot; Ctrl+Z → length 248 / hash 3565189980, dirty
dots 0, status dot false. Temporary harness files removed.

**Bug 12 — status-bar dirty dot persisted after leaving the editor.** Root
cause: `StatusBar.jsx`'s 500 ms refresh set `isDirty` only in its editor branch;
the terminal branch set `activeRef`/kind/path but never cleared `isDirty` (only
the "other component" branch reset it), so once any editor was dirty the ●
stayed forever when focus moved to a terminal. Fix: new pure
`src/platform/statusBar.js` (`statusBarDirtyFor(component, isDirty)` → true only
for `editor` + dirty; every other component/no focus always false) + 11 tests
(decision table + real flexlayout Model focus/close cases). `StatusBar.jsx`
computes dirty once per refresh for every branch and sets it functionally;
`App.jsx` passes `layoutRevision` and the refresh effect depends on it, so
tab/selection changes clear immediately instead of waiting for the poll.
Alt+arrow cycle dispatches only `SET_ACTIVE_TABSET` (no revision), so that one
path clears within ≤500 ms.

*Verification:* Chrome-headless StatusBar harness with a real flexlayout Model:
dirty editor focused → dot true; select terminal-1 → dot false + `C:\Temp`;
select editor-1 → dot true; select terminal-2 → dot false. Actual Tauri dev
run: dirty `qwen4_fast.bat` → status dot true + file path; click `powershell 4`
tab → status dot false, terminal cwd `C:\Temp\ninfer-nemochonk-3090`; return to
the dirty editor → status dot true + file path again.

**Hygiene.** User's release instance (PID 1512) was running during
implementation, so live/repro work initially used a separate Vite + headless
Chrome harness (no interference; cleaned up). After the user closed it, the
dev app validated both bugs end-to-end (above), config was backed up/restored
(hash `F91795BB…F21247` matched), and the full build ran with no app running;
no app/dev/Chrome processes remain. `BACKLOG.md` bugs 11–12 marked fixed,
awaiting user re-test; docs updated. Observed while testing: `@monaco-editor/
react` value-prop changes are the undo-stack hazard, and Monaco's
`div.native-edit-context` rejects pilot `type` (click + `press` works).

---

## 2026-12-24 — Backlog bugs 6–10: focus on maximize, split guard, file-backed editor language

Five remaining backlog bugs fixed via one sequential qwen4-35b-a3b subagent per
shared task (`task-1`…`task-5`), each verified by the lead (diff review, tests,
live pilot checks). All changes were **user-tested/accepted and committed** on
2026-12-24 (`46a00d2` on `fix/backlog-bugs`). 320 vitest tests pass (was 255);
`npm run build:react` (18.27 s) and full **`npm run build`** pass (release
compile 53.4 s, exe + NSIS 5.76 MiB bundle).

**Bug 6 — maximize/restore loses focus.** `Actions.MAXIMIZE_TOGGLE` is the only
action a toggle dispatches (`action.data.node` = tabset id); flexlayout mutates
`_maximizedTabSet` / `_activeTabSet` directly with no nested `SELECT_TAB`, so
the tab-click focus funnel never ran, while the button click left focus on the
toolbar button. Added pure `src/platform/maximizeFocus.js`
(`resolveMaximizeFocusTarget`: toggled tabset's selected tab, same both
directions) + 12 tests (mocks + real Model: no nested SELECT_TAB, active set,
selection unchanged) and an `App.jsx` `handleModelChange` branch calling
`focusComponent(targetId)` + `handleFocusChange(targetId)` (existing rAF
retry/already-focused funnel).
*Live:* selected a terminal tab (active `xterm-helper-textarea`), clicked
Maximize tabset → active still `xterm-helper-textarea`, `.flexlayout__tabset-
maximized` present; clicked Restore tabset → active still terminal textarea,
maximized class gone.

**Bug 7 — disable SPLIT while maximized.** Added pure
`src/platform/splitGuard.js` (`isTabsetMaximized`, `isSplitBlocked`; reads the
live model so restore re-enables naturally) + 14 tests (mocks + real
maximize→restore Model). `App.jsx`: `addSplitTerminal` early-returns before
allocating a counter/spawning when its target tabset is maximized (covers
Ctrl+Shift+D, top-bar chord, palette, context callback); factory passes
`splitDisabled={isSplitBlocked(model, id)}`; palette `Split terminal` entry is
omitted while the active tabset is maximized. `TerminalComponent.jsx`: context
menu Split item disabled with title "Split is disabled while this tabset is
maximized"; existing disabled CSS already styled it.
*Live:* while maximized, synthetic contextmenu → Split `disabled:true` with
that title; Ctrl+Shift+D synthetic keydown left 6 tabs / 1 terminal (no-op);
F1 palette had no Split entry. After Restore: Split `disabled:false`, Ctrl+
Shift+D created a 7th tab / 2nd terminal (closed with Ctrl+W → back to 6/1),
palette contained "Split terminal" again.

**Bug 8 — restored disk files opened as plaintext.** Root cause: the user's
two file-backed tabs (`qwen4_fast.bat`, `start-mistral.cmd`) had no entries in
`EXT_LANGUAGE_MAP`, so the mount read fell back to `plaintext`; the dropdown
also lacked those Monaco language ids. Added `bat`/`cmd` → `bat` and
`ps1`/`psm1`/`psd1` → `powershell`, plus `editorLanguageOptions()` (curated
base list + every map output, deduped) in `editorLanguage.js` (8 new tests);
`EditorComponent.jsx` dropdown uses it and derives the language in a
mount-only effect (also covers pre-read Open/drag-drop mounts that previously
stayed on the `javascript` default).
*Live:* on launch, clicking the restored tabs showed selector values `bat` and
`bat` with file content loaded (`EditorComponent` containers visible and
populated). Post-bug-10 restart, `.bat` remained bat and `.cmd` showed the
persisted python choice (below).

**Bug 9 — language change after relaunch wiped content/dirty state.** Restored
file-backed tabs had no snapshot in `editorStates`; `handleEditorLanguageChange`
seeded `{content:''}`, which flowed back as `initialContent=''` and triggered
EditorComponent's sync effect (wiping `code`, `codeRef`, `baselineContentRef`).
Added pure `src/platform/initialContentSync.js`: `shouldSyncInitialContent`
(file-backed tabs never sync parent content; useState handles pre-reads, mount
read handles the rest; in-memory tabs still sync) and `mergeLanguageState`
(preserves existing content, never fabricates content) + 6 tests. Wired into
`EditorComponent.jsx` (sync effect gate; removed the file-backed baseline-
overwrite branch — mount read/Save-As/saveFile own the baseline) and App's
`handleEditorLanguageChange`.
*Live:* on the restored `start-mistral.cmd`, changing the dropdown kept content
length 1279 / hash 1697387506 exactly, selector changed, dirty dots 0; a
subsequent typed edit set the dirty dot (state still tracks unsaved changes).
After a full restart, changing the restored python tab to rust again kept
length 1279 / hash 1697387506 and dirty dots 0.

**Bug 10 — disk-file language not persisted.** `buildLayoutJson`'s file-backed
branch persisted neither language nor content, and restore created no state
entry. Added pure `src/platform/editorLayoutState.js` (`effectiveFileLanguage`,
`editorConfigForLayout`, `editorStateForLayout`) + 25 tests (incl. real
Model round-trips, repeated save/restore, legacy content+filePath).
File-backed tabs now persist `editorLanguage` (chosen, else extension, else
plaintext), strip stale `editorContent`, and restore a **language-only**
`editorStates` entry (never content, so the disk read still runs). Both open
paths seed extension-derived language; applyLayoutJson deletes a legacy
file-backed `editorContent`.
*Live:* selected `start-mistral.cmd` on a restored tab, changed language to
python; config then showed `editorLanguage:"python"` with no `editorContent`
(and `qwen4_fast.bat` gained `"bat"`), saved within the debounce. Quit via
`window_control("close")`, restarted: the tab restored with selector `python`
and full content; changing it to rust after restart persisted the same way.

**Verification hygiene.** All 5 subagents ran sequentially (one qwen4 model at
a time) and did not commit; lead reviewed every diff. Baseline `npm test` was
255. Live checks used `npm run dev` + `tauri-pilot`; config was backed up first
and restored after quit (SHA-256 matches the pre-session value), and all app
processes were exited. Note for future pilot runs: `type` rejects Monaco's
contenteditable `div.native-edit-context`; clicking then `press "x"` works.
The user tested and accepted the batch on 2026-12-24; bugs 6–10 statuses mark
it fixed/accepted/committed. `BACKLOG` gained no new items from this batch.

---

## 2026-12-23 — Terminal scrollbar: variable-driven inset, focus-outline clearance, focused-only

Bug 2 was accepted by the user. Follow-up requests on the native xterm
`.xterm-viewport` scrollbar (DOM renderer in dev, WebGL in release — the
viewport scrollbar is the same DOM element in both):

- **Inset extension.** The viewport is extended into the wrapper inset via
  `--terminal-scrollbar-{top,right,bottom,left}-offset` (all CSS variables in
  `:root`, derived from `--terminal-inset` and `--focus-outline-width`).
  Initially the top offset was `-var(--terminal-inset)`, which painted over
  the top focus outline. All three sides now use
  `calc(0px - var(--terminal-inset) + var(--focus-outline-width))`, i.e. −2 px
  at current values, leaving 2 px clearance to the wrapper edge — verified live
  (viewport top/right/bottom deltas all 2 px; focused screenshot shows the top
  blue outline again).
- **Single source for focus geometry.** `--focus-outline-offset` is derived
  from `--focus-outline-width` (`calc(0px - var(--focus-outline-width))`), not
  a separate literal; the focus rule uses `--focus-outline-width` /
  `--focus-outline-color` / `--focus-outline-offset`.
- **Focused-only scrollbar.** `.terminal-container:not(:focus-within)
  .xterm-viewport` sets `scrollbar-width: none` and
  `::-webkit-scrollbar { display: none }`. Scrolling is unchanged; only the
  gutter is hidden. Live: focused viewport gutter 8 px, unfocused gutter
  0 px (`scrollbar-width: none`); unfocused screenshot shows no scrollbar and
  no outline, focused screenshot shows both.
- Scrollbar appearance literals (8 px, colours, radius) are now
  `--scrollbar-*` variables shared by the app and spreadsheet scrollbar rules.

`npm run build:react`, `npm test` (255 passed) and full `npm run build`
(release exe + NSIS bundle) all pass; the dev instance was running for live
checks. The dev job later exited with status 0; no active instance remains.
Changes are
**uncommitted** pending user acceptance of the scrollbar behaviour (bug 2
itself was already accepted).

---

## 2026-12-23 — Bug 2 terminal padding rework: unpadded xterm host

The user killed the release instance and authorized a debug instance. Started
`npm run dev` and verified it with tauri-pilot. **Root cause:** FitAddon 0.10
`proposeDimensions()` reads `terminal.element.parentElement` computed
height/width (the padded `.terminal-wrapper`) and subtracts padding from
`terminal.element` (`.xterm`, which has zero padding), not from the parent. The
old `.xterm { height: calc(100% - 4px) }` also subtracted only one inset despite
4 px padding on every side. Pre-fix live geometry included a 1179×339 wrapper,
1171×327 xterm and 1163×323 screen; the second terminal's 289 px screen extended
below its 278 px xterm and 290 px wrapper, and the third's 663 px screen extended
below its 654 px xterm. At 17 px rows these were 19/17/39 rows; the content-box
heights 331/282/658 correctly produce 19/16/38 rows.

**Fix:** `TerminalComponent.jsx` now places an unpadded `.terminal-xterm-host`
inside the padded `.terminal-wrapper`; the existing ref, `terminal.open`, resize
observer and focus checks target that host. The outer wrapper retains the 4 px
`--terminal-inset` ring and `background: var(--terminal-bg)`. The host and xterm
use `width/height: 100%` with no calc, so FitAddon measures the host content box.
The container remains the positioning context for search/spawn overlays.

**Verified after HMR:** hosts/xterm were 1171×331, 1171×282 and 665×658; screens
were 1163×323, 1163×272 and 655×646, all inside their hosts. The ring computed
to `rgb(30, 30, 30)`, matching the active theme. `npm test`: **255 passed**;
`npm run build:react` and full `npm run build` both passed (release exe + NSIS
5.76 MiB bundle). `tauri-pilot logs --level error`: no logs captured. The debug
job later exited with status 0; a subsequent `tauri-pilot ping` found no active
instance, and the process check found a release executable (PID 17296), which
was not stopped. All bug-2 changes are **uncommitted**; do not commit before
user acceptance. The pre-existing TEMP DEBUG block in `EditorComponent.jsx`
still needs removal before handover/commit.

---

## 2026-12-23 — User re-test: bug 2 (terminal padding) still broken; bugs 1/3/4/5 accepted

The user test-accepted the backlog bug fixes after the verification audit below.
Result: **bugs 1 (launch Ctrl+Tab), 3 (spreadsheet focus), 4 (focus-after-move)
and 5 (editor dirty state) are confirmed fixed.** **Bug 2 (terminal padding) is
NOT fixed.** The working-tree fix is applied (4 px `--terminal-inset` +
`.terminal-wrapper` theme background), but the user reports the render is still
wrong: **the terminal content is still partially behind the terminal canvas.**
The container-padding change did not resolve it, so the root cause is elsewhere
than the wrapper padding — most likely xterm canvas/viewport geometry or how the
renderer surface is sized/positioned relative to the padded wrapper.

**User instruction: do not attempt a fix this session** — this is recorded for
the next session. The next session should reproduce live (tauri-pilot against a
dev build; quit any running release instance first to free the `` Alt+` `` quake
hotkey) and inspect the xterm canvas vs. wrapper geometry before changing
anything. Bugs 1/3/4/5 stay uncommitted (working tree); the batch commit is
pending bug 2 (or the user's decision to commit the rest separately).

---

## 2026-12-23 — Backlog bug verification (bugs 1–5 vs current code)

User asked to confront the `BACKLOG.md` bug list with the current code state,
expecting most to be already fixed, and to verify bug 5 (work interrupted on
it last session). Audit result: **all five are addressed in code**; bugs 1–4
carry their fixes in the **uncommitted working tree**, bug 5's fix is
**committed**. No code changes were needed this session — verification only.

Method: code inspection of each fix against the live source, the vitest suite
(**255 passed**, up from 243 — the +12 are `moveFocus.test.js`), and
`npm run build:react` (clean; only the benign chunk-size warning). The Rust
side is untouched by these fixes, so cargo tests / full `tauri build` were not
re-run (full build still required before handover per the commit workflow).

- **Bug 1 — Ctrl+Tab on launch switches the wrong tabset.** Fixed in
  `src/hooks/useFocusManager.js`: `focusFirstVisible` now calls
  `onFocusChangeRef.current?.(visible[0])` after focusing the first visible
  component. `focusComponent` moves DOM focus but fires none of flexlayout's
  mouse-driven handlers, so the active tabset restored from the saved layout
  stayed stale and `cycleTab` (Ctrl+Tab) cycled the wrong tabset. The new call
  routes through App.jsx's `handleFocusChange` → `Actions.setActiveTabset`,
  the same funnel the alt+arrow cycle uses (bug-A invariant). Wiring confirmed:
  `onFocusChange: handleFocusChange` is passed to `useFocusManager`.
- **Bug 2 — terminal padding.** Fixed in `src/scss/app.scss`
  (`--terminal-inset` 3px→4px; `.terminal-wrapper` gains
  `background: var(--terminal-bg)`) and `src/components/TerminalComponent.jsx`
  (inline `--terminal-bg` from `getTheme(settings.theme).theme.background`, so
  the padding ring paints the active theme's background, not window chrome).
  The `.xterm` height calc shares `--terminal-inset`, so they stay in sync.
  **(Superseded by the 2026-12-23 re-test above: the fix is applied but the
  render is still broken — terminal content partially behind the canvas. Bug 2
  is NOT fixed; needs rework next session.)**
- **Bug 3 — spreadsheet focus broken.** Fixed in
  `src/components/SpreadsheetComponent.jsx`: the focus function now targets
  `.fortune-sheet-overlay` (fortune-sheet's `<main tabIndex=-1>` grid surface,
  confirmed present in `@fortune-sheet/react` dist) with an rAF retry for the
  async grid mount, then a `.sr-only` fallback, then the container. The old
  selector targeted luckysheet's `.luckysheet-grid-window` (nonexistent here)
  and hidden contenteditable fields.
- **Bug 4 — focus lost after moving a component.** Fixed via a new
  `src/platform/moveFocus.js` (`resolveMoveFocusTarget`) + an App.jsx
  `handleModelChange` hook on `Actions.MOVE_NODE`. A drag-move dispatches only
  MOVE_NODE (selection + active-tabset are plain field mutations inside
  flexlayout's `drop`), so the SELECT_TAB funnel never ran and the moved
  component never got focus. The hook focuses the moved tab (tab drag) or the
  destination tabset's selected tab (whole-tabset drag, which orphans the
  dragged tabset). 12 new unit tests, including integration checks against the
  real flexlayout `Model` (MOVE_NODE carries `data.fromNode`, dispatches no
  nested SELECT_TAB; CENTER drop selects the moved tab; tabset drag orphans).
- **Bug 5 — editor dirty state not cleared when content returns to the
  original.** The fix is **committed** (`dirtyBuffer.js` exact-comparison
  design, 7f25f68 + cde22bf): `isBufferDirty` compares the live buffer against
  the load/save baseline exactly, so undoing back to the original clears the
  flag; `handleEditorChange` re-reports on every change (including undo) and
  `reportDirty` fires only on transitions. Unit-tested
  (`dirtyBuffer.test.js`: "clears when the buffer is undone back to the
  baseline"). **Live verification was the interrupted step**: last session added
  a TEMP DEBUG block to `EditorComponent.jsx` (`window.__debugEditor`, marked
  "Remove before handover") to drive a tauri-pilot repro. It is still in the
  working tree. Live re-check was **not** performed this session: the only
  running `flexclaude-terminal` (PID 344) is a **release** build (pilot is a
  no-op there) and holds the `` Alt+` `` quake hotkey, so a dev instance cannot
  start without quitting it — and AGENTS.md says stop only processes we started.
  Code + unit-test verification stands; a live pilot repro remains optional.
  Note: the baseline is the raw file content while Monaco normalizes EOL to the
  model's EOL (majority rule) — identical for pure-LF / pure-CRLF files, but a
  mixed-EOL file could in principle keep a residual mismatch; not the reported
  symptom and not investigated further.

---

## 2026-12-23 — Bugs/features backlog created (`BACKLOG.md`)

User asked for a separate markdown list of bugs and feature requests. Created
`BACKLOG.md` with the bugs and feature requests they listed (terminal/editor
focus issues, terminal padding, status-bar terminal info, dynamic tab names),
plus a blank feature slot. Indexed in AGENTS.md's Documents table and
referenced from HANDOFF.md. Not yet prioritised or scheduled; the list grows as
the user adds items.

---

## 2026-12-23 — Open-in-Explorer live re-check + porting plan archived

Two housekeeping items closed out this session.

### Open-in-Explorer forward-slash fix — live re-check (HANDOFF next-step #2)

The 2026-12-22 fix (`files.rs::explorer_param_path` normalises `/`→`\`
before `ShellExecuteW`, because Explorer's command-line parser silently
ignores a quoted forward-slash parameter and falls back to its default
folder — and `ShellExecuteW` still returns success, so the fallback is
invisible to the caller) was code-complete and unit-tested but never
re-confirmed on a real focused window. Done this session via tauri-pilot on
the running debug app.

Setup: a `flexclaude-terminal` process (PID 328) was holding the global
`` Alt+` `` quake hotkey — which would make the Tauri dev app exit fatally on
a failed registration — and the user authorised killing it. The user no
longer runs the old Electron app, so that process was a built/dev instance of
this project; the process name is shared by the old Electron app and the
Tauri build, so name alone couldn't tell them apart. `npm run dev`; pilot
connected (plugin + CLI 0.8.2).

The live layout lives in the **Tauri** config
`%APPDATA%\com.example.flexclaude-terminal\config.json` (not the Electron
`%APPDATA%\flexclaude-terminal\` one): 6 terminals across 3 tabsets,
including a `wsl` tab (terminal-27) and a `git-bash` custom shell
(terminal-25). Live cwds via `ipc get_terminal_cwd`: terminal-22 / -30 /
-26 report Windows paths **with forward slashes** (`C:/Users/chm2`,
`C:/Users`) — exactly the case the fix targets; terminal-27 (wsl), -28 and
-25 report no cwd (`{success:false}`).

Test — Windows terminal (terminal-30, cmd):

- `ipc write_terminal` cd'd it into a fresh distinctive dir
  `C:\Users\chm2\explorer-probe-20261223-122547`; `get_terminal_cwd` then
  reported `C:/Users/chm2/explorer-probe-20261223-122547` (forward slashes,
  PEB normalisation) — the exact input the fix handles.
- Baseline: **zero** Explorer windows open (enumerated via Shell.Application
  COM), so any window appearing afterwards is unambiguously from the test.
- Clicked the status-bar folder icon (`.status-bar__open`, the
  "Open current path in Explorer" entry point) via `tauri-pilot click`.
- Result: Explorer opened `file:///C:/Users/chm2/explorer-probe-20261223-
  122547` — the cwd, not the default fallback. **Fix confirmed
  end-to-end.**

Test — WSL gating (terminal-27): focusing the wsl tab left the status bar
empty with **no folder icon** (`.status-bar__open` absent) — the
`isExplorerOpenablePath` gate rejects the no-cwd / Linux-path case, so the
action is disabled there. The context-menu entry point shares the identical
`open_path_in_explorer` command and `fetchExplorerPath` gate (both
unit-tested); pilot has no right-click, so the status-bar path stands as the
live confirmation of the shared code path.

Cleanup: terminal-30 cd'd back to `C:/Users/chm2`, the probe dir removed,
the Explorer window closed. No residue left in the user's app state.

### Porting plan archived

`PORTING_PLAN.md` (967 lines) moved to `archive/PORTING_PLAN.md`
(`git mv`, history preserved). Rationale: the port is complete (M6 cutover
done) and the app has moved well beyond the original Electron source, so
the plan's forward-looking content (milestones §7, roadmap, risk register
§8) is superseded by PROGRESS.md / HANDOFF.md. Its one uniquely-
consolidated piece — the decision log D1–D26 (§11) — is preserved inside the
archived file; PROGRESS.md and code comments already reference those
decisions by number with their rationale in context. AGENTS.md's Documents
table now points at the archive.

---

## 2026-12-23 — Terminal cwd retained across app restarts (F24)

User request: "terminal components to retain cwd/pwd throughout app
restarts." A restored terminal tab used to reopen in its *creation-time*
cwd (the `config.cwd` the layout carries from a split/new-tab) or, with
no `config.cwd`, in home — never where the user had actually `cd`ed to.

**Design: backend-side, exit-time capture.** The backend is already the
authoritative cwd source (OSC 7 tracker + PEB fallback, F16/D25), so the
capture reads it at shutdown rather than polling the renderer. Chosen over
a renderer-side "poll every tab and write it into the layout" approach
because that (a) depends on the pagehide flush completing during window
teardown and (b) is stale by up to one poll interval when the user `cd`s
and closes quickly.

- `src-tauri/src/config.rs`: new `terminalCwds` key — a map of terminal id
  → cwd. `get_terminal_cwd(id)` / `set_terminal_cwds(Vec<(String,String)>)`;
  an empty list removes the key (same posture as `shells`). Round-trip +
  empty-removes-key unit test added.
- `src-tauri/src/pty/manager.rs`: `live_cwds()` snapshots every *Ready*
  slot's `terminal.cwd()` (Starting slots have no shell to ask; `None`
  cwd = the shell reported nothing yet).
- `src-tauri/src/lib.rs`: `capture_terminal_cwds(&state)` runs before
  `close_all()` in all three shutdown paths (`WindowEvent::Destroyed`,
  `RunEvent::ExitRequested`, `RunEvent::Exit`) — the PEB read and OSC 7
  tracker need the shell process alive. Guarded by
  `AppState::cwds_captured` (AtomicBool, `swap`): a shutdown emits several
  exit events, and the later ones would otherwise see the already-closed
  PTYs and overwrite the map with an empty one. The capture *replaces* the
  whole map, so terminals closed/exited since the last capture drop out
  automatically (no stale entries, no id-reuse hazard).
- `src-tauri/src/commands/terminal.rs`: `create_terminal` resolves the
  spawn cwd as **stored cwd (if valid) → renderer `cwd` arg (if valid) →
  shell default (home)**. The stored entry wins over the renderer arg
  because for a restored tab that arg is the stale creation-time value; a
  split/new-tab carries a fresh id with no stored entry, so its explicit
  cwd still applies (F1/F16 unaffected). The same validity filter applies
  to both (Windows path must be a real dir; a leading `/` is only accepted
  for `wsl` and only when `wsl_cwd_is_safe`). Extracted the filter into
  `spawn_cwd_is_valid(shell, p)`.

**Verification.** `cargo test` **85 passed** (84 + 1 new config test);
`npm run test` **243 passed**; `build:react` succeeds. Full `npm run build`
(`tauri build`, release) also passes — release exe
(`target/release/flexclaude-terminal.exe`, 14.6 MB) + NSIS bundle
(`FlexClaude Terminal_1.0.0_x64-setup.exe`, 5.76 MiB) produced, no errors
(only the benign vite chunk-size warning). Live end-to-end via
tauri-pilot on the user's real 8-tab layout (only the selected tab of each
tabset is mounted, so 3 terminals were live):

1. `write_terminal` cd'd **terminal-30** (cmd, layout `config` has *no*
   `cwd`) to `C:\dev\AI\FlexClaude2_RUST\src`; `get_terminal_cwd` →
   `C:/dev/AI/FlexClaude2_RUST/src` (PEB).
2. `window_control("close")` → config.json gained
   `terminalCwds: {terminal-26: C:/Users, terminal-27: /mnt/c/Users/chm2,
   terminal-30: C:/dev/AI/FlexClaude2_RUST/src}`.
3. Restart → terminal-30 (no `config.cwd`) reopened in
   `C:/dev/AI/FlexClaude2_RUST/src` — the store is the source, not home.
4. Precedence proof: cd'd **terminal-26** (pwsh, layout `config.cwd =
   C:/Users`) to `C:\dev`; close → store `terminal-26: C:/dev`; restart →
   it reopened in `C:/dev`, i.e. the stored cwd beat the stale
   creation-time `config.cwd`.

**Known edge (accepted).** A hard kill (taskkill /F) never runs the exit
handlers, so the cwds of that session are not captured — same posture as
the scrollback "abrupt kill" note. Only the selected tab of each tabset is
mounted (FlexLayout), so only those tabs' cwds are captured; a non-selected
tab is created on demand and spawns in home until it has been the selected
tab once.

## 2026-12-23 — Status bar: editor file path, folder icon, dirty dot

User request (on `main`, after the `feat/status-bar` merge): when a
file-backed editor tab is focused, the status bar should show the
file's path (with the folder icon, like a terminal), plus the same
modified dot the tab title shows. Renderer only, no backend change.

- `src/components/StatusBar.jsx`: focus handling generalised by
  component. Terminals poll `get_terminal_cwd` as before (in-flight
  skip + stale-response guard). Editors read `config.filePath`
  synchronously from the active node (no IPC; in-memory tabs have no
  `filePath`, so the bar stays empty). The folder icon is shown when
  the *containing directory* is Explorer-openable (terminals: the cwd
  itself); clicking re-reads the tab config at click time (Save As
  rebinds it) and opens the parent directory via
  `open_path_in_explorer`. The dirty ● (blue `#4fc1ff`, same as the
  tab's `.editor-tab-dirty-dot`) renders between the folder icon and
  the path, mirroring the tab's indicator-before-name order.
- `src/App.jsx`: exposes `dirtyTick` (was `[, setDirtyTick]`) and a
  stable `isEditorDirty(id)` ref reader, passed to `StatusBar`; the
  bar's poll effect depends on `dirtyTick` so the dot appears /
  disappears with the tab instead of up to one poll interval late.
  Only the dirty dot is mirrored — the F14 external-change ★ is a
  separate marker and stays tab-only.
- `src/platform/explorerPath.js`: new pure `parentDirectoryPath`
  (either separator; root cases `C:\file` → `C:\`, `/file` → `/`;
  null for bare/drive-relative names), unit-tested.
- `npm run test`: **243 passed** (240 + 3 new `parentDirectoryPath`
  tests); `build:react` succeeds. Live check still open (restart the
  dev instance; see HANDOFF next steps).

## 2026-12-23 — Status-bar pwd displays Windows paths with backslashes

User request (before committing the branch): the status bar showed the
backend's forward-slash cwd (`C:/Users/chm2`) — correct data, wrong
presentation. Display-only fix, platform-neutral by shape rather than by
host:

- `src/platform/displayPath.js` (new, pure): `formatDisplayPath(cwd)`
  re-renders only unambiguously Windows-local paths (drive-letter
  `C:…`, UNC `\\…` / `//…`) with backslash separators; POSIX paths
  (`/home/…`, `/mnt/c/…`, `/`) and relative paths pass through
  untouched, so a future Linux port shows native separators unchanged.
- `StatusBar.jsx` renders `formatDisplayPath(pwd)`; the raw `pwd` still
  drives the Explorer gate and click handler, and cwd inheritance is
  untouched (backend normalises for Explorer itself).
- `npm run test`: **240 passed** (235 + 5 new `displayPath` tests);
  `build:react` succeeds.

## 2026-12-22 (23:56) — Open-in-Explorer opened Documents: forward-slash paths

User reported the new feature "always opens Documents no matter current
path". Root cause found live, not in the cwd source:

- `tauri-pilot ipc open_path_in_explorer` with a backslash path
  (`C:\Users\chm2\explorer-probe-12345`) opened the folder correctly;
  the same path with forward slashes (`C:/Users/…`) opened a new
  **Documents** window while returning `{success:true}`.
- Reproduced in isolation with P/Invoke `ShellExecuteW` (no app code):
  Explorer's command-line parser ignores a quoted forward-slash
  parameter and falls back to its default folder, yet still returns a
  success code — invisible to the caller. Both cwd sources emit forward
  slashes (PEB normalisation, OSC 7), so every real invocation hit it;
  F15 reveal was unaffected only because editor `filePath`s are
  OS-native backslash paths.
- Fix (`commands/files.rs`): `explorer_param_path` normalises `/` →
  `\` before building the `/select,"…"` / `"…"` parameter, used by both
  `reveal_in_explorer` and `open_dir_in_explorer`. Unit-tested
  (`explorer_param_path_normalises_separators`). No renderer change.
- Verification: `cargo test` **84 passed** (83 + 1); `cargo build`
  relinked `target/debug/flexclaude-terminal.exe`. Live re-check still
  needs the user to restart their running debug instance (PID 1244,
  started 23:48 — not started by me, so left running; a second instance
  would exit fatally on the quake shortcut).

## 2026-12-22 — Open current path in Explorer (terminal context menu + status bar)

**Branch `feat/status-bar`**, uncommitted. User request: an
"Open current path in Explorer" entry on the terminal right-click menu
"whenever possible", plus a folder icon before the status-bar path that
opens it in Explorer on click. Built on the F17 pwd slice: the cwd source
is `get_terminal_cwd` (OSC 7 / PEB), so both entry points share one
"whenever possible" rule — a WSL terminal's Linux cwd (`/home/…`,
`/mnt/c/…`) and a shell that has reported nothing yet are not openable
in Windows Explorer.

### Implementation

- Backend — `src-tauri/src/commands/files.rs`: new `open_path_in_explorer`
  (registered in `lib.rs` next to `reveal_file_in_explorer`). Guard
  `validate_explorer_dir_path` (extracted, unit-tested, no spawn): non-empty
  path that stats as an existing directory. Launch reuses the F15
  `ShellExecuteW` pattern, refactored into a shared `shell_execute_explorer`
  helper (`reveal_in_explorer` keeps its `/select,"…"` form verbatim; the
  folder form passes the quoted path as the sole parameter, so spaces
  survive). Fire-and-forget, same as F15: explorer's non-zero exit code is
  never inspected. Renderer: `electronAPICompat.js` gains
  `openPathInExplorer(path)`.
- `src/platform/explorerPath.js` (new, pure): `isExplorerOpenablePath(cwd)`
  accepts only drive-letter (`C:\…` / `C:/…`) and UNC (`\\server\share\…`)
  paths; rejects POSIX/WSL, relative, drive-relative and non-strings.
  Both entry points gate on it, so they cannot disagree; the backend's
  stat check remains the real guard.
- Terminal context menu (`TerminalComponent.jsx`): new item between Split
  and Copy (menu clamp sizes bumped to 210×280). `fetchExplorerPath()`
  reads `get_terminal_cwd` + the gate; on menu open it sets
  `canOpenInExplorer` (functional `setContextMenu` update, so a closed/
  replaced menu is untouched), and on click it re-fetches so a `cd` after
  opening the menu still opens the fresh directory. Failures log only.
- Status bar (`StatusBar.jsx` / `status-bar.scss`): folder-icon `<button>`
  (inline SVG, `currentColor`, `aria-label`/`title` "Open current path in
  Explorer") rendered before the path only when `isExplorerOpenablePath(pwd)`.
  Click re-fetches the focused terminal's cwd (falls back to the displayed
  path only if the re-read fails; a successful re-read with no openable
  cwd opens nothing). Bar is now a flex row (`__pwd` flexes with ellipsis,
  icon fixed).

### Verification

- `npm run test`: **235 passed** (230 + 5 new `explorerPath` tests).
- `cargo test`: **83 passed** (82 + `explorer_dir_path_guard`), 5 ignored.
- `npm run build:react`: succeeds; `.status-bar__open` present in the
  compiled `StatusBar-*.css`; both entry points + `open_path_in_explorer`
  in the built chunks.
- **Live check still open**: a user's release build (PID 4124, started
  23:02) owns the quake shortcut, and a second Tauri instance exits fatally
  on registration failure, so no debug instance was launched. Next live
  session: quit the release build, `npm run dev`, then right-click a
  Windows terminal (item enabled, Explorer opens the cwd; `cd` first) and
  click the status-bar folder icon; confirm the item is disabled / the
  icon hidden on a WSL tab.

## 2026-12-22 — PEB cwd fallback for cmd and bash.exe (Clink-proof)

**Branch `feat/status-bar`** (same branch as the status-bar slice). User
approved the PEB fallback assessed 2026-12-22. Renderer untouched —
`get_terminal_cwd` was already the single source; only the backend's
answer for `cmd` / `bash.exe` shells changed.

### Implementation

- `src-tauri/src/pty/peb_cwd.rs` (new): `query_process_cwd(pid)` reads
  the target's PEB `CurrentDirectoryPath` via `OpenProcess` +
  `NtQueryInformationProcess` (ProcessBasicInformation for the PEB,
  ProcessWow64Information to pick the 32-bit layout) + `ReadProcessMemory`
  — plain `extern "system"` FFI, no new crate. `peb_cwd_eligible` gates
  on shell id `cmd` or an executable whose file name is `bash.exe`
  (case-insensitive); `normalize_peb_path` converts `C:\x\` → `C:/x`
  and rejects non-drive paths. Pure helpers are unit-tested; two
  `#[ignore]`d live tests spawn cmd.exe / MSYS2 bash.exe in a known cwd
  under ConPTY and assert the PEB read.
- `src-tauri/src/pty/session.rs`: `Terminal` gains `peb_eligible`
  (computed in `spawn` from the un-hooked shell). `Terminal::cwd()`
  queries the PEB first for eligible shells (`pid` was already stored)
  and falls back to the OSC 7 tracker when the read fails; all other
  shells use the tracker alone. Pull-on-demand: fresh at
  `get_terminal_cwd` time, no polling thread.
- `src-tauri/src/commands/terminal.rs`: `get_terminal_cwd` doc updated.

### Verification

- `cargo test --lib`: **82 passed** (79 baseline + 3 peb_cwd unit
  tests), 5 ignored. `peb_live` ignored tests: **2 passed**.
- Live in the app (tauri-pilot): cmd tab (Clink autorun) reported
  `C:/Users/chm2`, then `C:/Windows/System32` after `cd`; git-bash
  reported `C:/Users/chm2`, `C:/Windows` after `cd /c/Windows`, and
  `E:/msys64/home` after `cd /home`; the status bar followed the
  focused git-bash tab. pwsh/WSL OSC 7 paths untouched.

## 2026-12-22 — F17 first slice: one-line status bar with focused terminal's pwd

**Branch `feat/status-bar`** (from `main`; uncommitted, as usual — the
pre-existing `TopBar.jsx`/`app.scss`/`shell-button.scss` edits predate
this session and were left untouched). User un-gated F17 for this slice:
a small one-line status bar at the bottom holding only the pwd of the
currently focused terminal; empty for non-terminal focus.

### Implementation (renderer only, no backend change)

- `src/components/StatusBar.jsx`: polls `get_terminal_cwd` every 500 ms
  for the selected tab of the active tabset — the same definition of
  "active" the split/cwd-inheritance paths use (`App.jsx`
  `getActiveTerminalCwd`). Non-terminal tabs, no model, or a terminal
  that has reported no cwd leave the bar empty. Polls skip while one is
  in flight; a response is dropped when focus changed mid-flight
  (stale-response guard via an `activeIdRef`); state only changes when
  the value actually differs.
- `src/scss/status-bar.scss`: 24 px bar (25 px with border), panel bg,
  secondary text, ellipsis truncation, imported by the component like
  `shell-button.scss`; `.layout-container { min-height: 0 }` so the
  layout shrinks to fit it.
- `src/App.jsx`: lazy `StatusBar` mounted after `.layout-container`
  inside `.app` (already a flex column), with an empty-bar Suspense
  fallback so the geometry never jumps while the chunk loads.

### Verification

- `npm run test`: 230 passed (unchanged — no test for the poll loop;
  the value logic is a thin wrapper over the already-covered IPC).
- `npm run build:react`: succeeds; `StatusBar-*.js`/`*.css` chunks
  emitted, `.status-bar` present in the compiled CSS.
- Live (tauri-pilot, debug build): focused `powershell 2` tab →
  `C:/Users/chm2`; `ipc write_terminal` `Set-Location C:\Windows` →
  bar showed `C:/Windows` within 2 s, and back to `C:/Users/chm2` on
  returning. Focused `git-bash` tab → bar empty (no OSC 7 hook, per the
  git-bash assessment). Bar measured 25 px, flush to the viewport
  bottom. Dev instance stopped afterwards.

## 2026-12-22 — cmd status-bar blank: confirmed Clink under ConPTY (not the bar)

User reported the new status bar shows nothing for cmd and asked whether
Clink is the cause. Verified end-to-end:

- `get_terminal_cwd` for both live cmd tabs returns `{cwd: null}` even
  after `cd C:\Windows\System32` (pwsh/WSL controls report correctly), so
  the failure is backend tracing, not the status bar.
- A temporary no-`/D` variant of `f16_live_cmd_emits_osc7` (removed
  after the run) under ConPTY with Clink autorun parses **zero** OSC 7:
  Clink v1.9.37 injects and renders its own powerline prompt (OSC 0
  titles, OSC 8 `file:` hyperlink), so the `prompt` template carrying the
  OSC 7 never executes. In a plain pipe Clink falls back to a plain
  prompt and the hook *does* emit OSC 7 — the F16 record's "works with
  `/D`" conclusion was right, but Clink's ConPTY behaviour was only
  inferred, not tested, until now.
- Fix remains the PEB-poll fallback for `cmd` (proven to track `cd`
  under Clink autorun, 2026-12-22 assessment); `/D` is not an option —
  it would strip the user's AutoRun/Clink.

## 2026-12-22 — git-bash pwd tracing: none today; PEB poll is the viable route

**Trigger** (user): pwsh and cmd pwd tracing work — what about git-bash,
which is configured and working in the app? Investigation only, no code
change.

### Current state: no tracing for git-bash

The user's "git-bash" is a custom profile (`custom-1` →
`E:\msys64\usr\bin\bash.exe`, `args: []` — MSYS2 bash, not Git for
Windows). `with_cwd_hook` matches only the four built-in ids, so custom
shells get verbatim args and no hook; `get_terminal_cwd` returns `null`
and splits spawn in `${HOMEPATH}`. The scanner parses OSC 7 only.

### Dead ends ruled out empirically

- **OSC 9;9**: the user's `~/.bashrc` sources Intelligent Terminal's
  shell-integration v3, which emits `OSC 9;9;$PWD` per prompt — but only
  when `INTELLIGENT_TERMINAL=1` is set (guard at script line 12), which
  our app does not do. Verified: 0 OSC 9;9 and 0 OSC 7 in a bare
  `bash -i` session. Parsing 9;9 would require depending on a
  third-party script and setting a foreign env var — rejected.
- **OSC 7 wrapper hook** (WSL pattern): `exec -i` is invalid syntax
  (`exec bash -i` needed), `.bashrc` clobbers an env-imported
  `PROMPT_COMMAND`, and `--rcfile <(...)` under `exec` mis-parses in
  pipe tests. Most invasive of the three options; unproven under ConPTY.

### Viable: PEB poll (same mechanism as the manyterm assessment above)

Probed live on this machine: MSYS2 `bash.exe`'s PEB
`CurrentDirectoryPath` tracks `cd` — `cd /c/Windows/System32` →
`C:\Windows\System32\`, `cd /home` → `E:\msys64\home\` — in Windows form,
ready for the existing `is_dir()` spawn filter. No spawn-arg changes, no
dependence on user rc files. Same caveats as the cmd fallback: PEB layout
is undocumented (WoW64 handling), and the poll must be gated on the
right shells — custom ids are user-chosen, so detection would need to be
by executable (`bash.exe`) or an explicit opt-in. Recommendation if
pursued: one PEB-poll fallback for `cmd` (Clink case) and `bash.exe`
custom shells, OSC 7 hooks untouched for pwsh/wps/wsl.

## 2026-12-22 — Old pwd-tracing implementation found and assessed (no code change)

**Trigger** (user): current F16 pwd tracing "does not work as it should";
asked to find the shell-specific pwd tracing implemented years ago in a
similar project and assess porting viability. Assessment only — no code
changed; the HANDOFF deferral on the cwd/OSC 7 code still stands.

### Where it lives

`C:\dev\manyterm__\components\xterm\includes\index.js:159-180` (all three
copies — `manyterm`, `manyterm__`, `manyterm___` — carry the same logic;
diffs are pty package name / rows / resize guards only; `git log -S pid-cwd`
shows it was present from the first commit of the file). It is **not**
shell-specific: one shell-agnostic mechanism for every shell. A full
`C:\dev\AI` sweep for OSC 7 / `PROMPT_COMMAND` / prompt-hook patterns finds
no other implementation (the Electron `FlexClaude2` source has none, per
the F16 record). The current Rust OSC 7 hooks are, ironically, the more
shell-specific of the two.

### How it worked

On every PTY `data` chunk, a 400 ms debounced `setTimeout` calls
`pidCwd(thisPTY.pid)` and, on change, `container.extendState({cwd})`.
`pid-cwd@1.2.0` (`lib/win.js`) does not query directly: it `exec`s a bundled
native helper `win_pwdx.exe` (psutil-derived C++, BSD) per poll, which
opens the target process (`PROCESS_QUERY_INFORMATION | PROCESS_VM_READ`),
reads its PEB via `NtQueryInformationProcess` + `ReadProcessMemory`, and
prints `RTL_USER_PROCESS_PARAMETERS.CurrentDirectoryPath`. The code itself
documents the limit: it reports the *main* shell process only — starting
`zsh` from `bash` leaves cwd at the parent's location.

### Empirical verdict (probed live on this machine, 2026-12-22)

A throwaway ctypes probe re-implemented the PEB read and drove real shells:

- **cmd.exe tracks `cd`** — with and without Clink autorun (the actual
  broken case for F16): `C:\Windows\System32\`, then `D:\` after
  `cd /D D:\`. (An earlier `cd D:\` without `/D` looked stale — plain
  `cd` does not switch drive.)
- **PowerShell does not track `Set-Location`** — pwsh 7 and Windows
  PowerShell 5.1 both kept reporting the startup directory. PowerShell
  keeps its location in memory and never calls `SetCurrentDirectory`.
- **WSL would report the wrong thing**: the PID is the Windows `wsl.exe`
  launcher; its PEB cwd is the Windows startup dir, not the Linux `$PWD`.

### Porting assessment

- **Not viable as a replacement** for the OSC 7 hooks: it would fix exactly
  the one shell that is currently broken (cmd under Clink) while breaking
  the only shell that currently works (PowerShell) and doing nothing for
  WSL.
- **Viable as a cmd-only (optionally custom-shell) fallback layered on top
  of the existing hooks**: `pty/session.rs:spawn` already captures
  `child.process_id()`; the PEB read ports in-process (~150 lines,
  Windows-only, no helper exe, no per-poll process spawn), riding the
  existing debounced-on-output pattern. It covers native processes that
  call `SetCurrentDirectory`; it would not help nested shells or
  PowerShell-style logical locations. Risks: undocumented PEB layout /
  WoW64 handling (the C++ source branches for 32-bit targets), trailing
  `\` in the returned path needs normalising like the OSC 7 scanner.
- No implementation done; decision deferred to the user. If pursued, keep
  PowerShell/WSL hooks untouched and add the PEB poll only for `cmd`
  (and only after a live check under the app's real ConPTY spawn path).

## 2026-12-22 — Floating top-bar buttons aligned on one height

**Trigger** (user): "Align all components' buttons on the floating top bar."

### Root cause

The three button kinds had independent, line-height-derived metrics, so
their boxes (and glyphs) sat on different axes: `.component-button` used
`6px 12px` padding with the UA default `line-height: normal`; `.shell-button`
used `0.5rem 0.75rem` padding (taller, ~40px) plus `0 0.25rem` side margins
— and its `.shell-buttons` container had no CSS at all (a plain block, so
spacing came from the margins, wider at the ends than between buttons);
`.settings-button` was a fixed `36×28px` box holding a 30px cog. Hover also
shifted shell buttons `translateY(-1px)` while component buttons only
moved on `:active`.

### Change

- `src/scss/app.scss`: `.top-bar` now defines `--top-bar-button-height:
  32px`. `.component-button` and `.settings-button` take that height with
  `box-sizing: border-box`, horizontal-only padding (`0 12px` / none) and
  `line-height: 1` on the button and its icon/label spans; `.component-buttons`
  gains explicit `align-items: center`, and a new `.shell-buttons` rule
  matches it (`flex`, `align-items: center`, `gap: 8px`). Settings keeps
  its 36px width and 30px glyph — it now fits the 32px box instead of
  overflowing a 28px one.
- `src/scss/shell-button.scss`: same shared height
  (`var(--top-bar-button-height, 32px)` — the fallback covers use outside
  the bar), `box-sizing: border-box`, `padding: 0 0.75rem`, `margin: 0`
  (container gap now spaces them), `line-height: 1` on button/icon/label,
  inner gap unified to the component buttons' 6px, hover lift removed and
  `:active` unified to `translateY(1px)` like `.component-button`.
- `src/components/TopBar.jsx`: fixed the `.shell-buttons` indentation only.

No behaviour, colours, icons or labels changed; widths still follow each
label. Bar height is now `32px + 12px` (top-bar padding) rather than the
tallest shell button's height.

### Evidence

- `npm run build:react` builds clean; the compiled CSS was inspected and
  shows `--top-bar-button-height: 32px` on `.top-bar`, `height:
  var(--top-bar-button-height)` on `.component-button`/`.settings-button`,
  and `height: var(--top-bar-button-height, 32px)` on `.shell-button`.
- `npm run test`: **230 pass** (16 files) — no CSS tests exist, so this is
  a build + compiled-CSS check only; a live Ctrl+T glance is still open
  (the bar is hidden by default).

## 2026-12-20 — In-memory editors no longer show the dirty dot after a restart

**Trigger** (user): "Unsaved / unopened files from filesystem should not have
modified logic (dot in tab). However currently when I create editor component,
restart the app, modify editor content — unsaved dot appears."

### Root cause

Dirty tracking was keyed on a non-null baseline, not on file binding. A
fresh top-bar editor has `initialContent === undefined`, so its baseline
seeded `null` and never flagged — but its content auto-persists into the
layout (`handleEditorContentChange` → `buildLayoutJson` → `editorContent`).
On restart `applyLayoutJson` restored that content as `initialContent`, and
`EditorComponent` seeded the dirty baseline from *any* defined
`initialContent` (mount `useRef` and the late-arrival effect), then
`handleEditorChange` reported dirty whenever the baseline was non-null.
So a restored in-memory editor flagged every edit as unsaved, and the close
prompt fired too — even though nothing was unsaved (layout auto-save).

### Change

- `src/platform/dirtyBuffer.js`: new pure helper `initialDirtyBaseline(filePath,
  initialContent)` — seeds from `initialContent` only when the tab is
  file-backed; in-memory tabs always seed `null`, and a restored
  file-backed tab (`initialContent === undefined`) seeds `null` until its
  mount read resolves (unchanged behaviour).
- `src/components/EditorComponent.jsx`: mount baseline via
  `initialDirtyBaseline`; the late-arrival `initialContent` effect seeds
  only when `filePath` is set; `handleEditorChange` reports dirty only
  when `filePath` is set (defence in depth — a null baseline already
  returns false from `isBufferDirty`). Stale comments about the old
  HTML5 file-drop placeholder seeding updated: all file opens (dialog +
  native drag-drop) are file-backed via `openFilePathInEditor` /
  `handleFileDragEnter`. No `App.jsx` change: `dirtyRef`/`isDirtyTab`/
  close prompts only ever see reports from file-backed tabs now.
  Save As rebind (already `filePath`-gated) still baselines the buffer
  clean, so dirty tracking starts correctly once an in-memory editor is
  saved to a file.

### Evidence

- Unit: `dirtyBuffer.test.js` +3 tests (pre-read seed, restored
  file-backed null, in-memory never seeds — including the restart
  round-trip, asserting a null baseline never flags). `npm run test`:
  **230 pass** (16 files). `npm run build:react` builds clean.
  Not live-verified via tauri-pilot in this session — the gating is
  three `filePath` checks on already-reviewed paths; a live
  create → restart → edit check is still worthwhile next session.

## 2026-12-20 — Floating rounded center top bar (branch `feat/floating-topbar`)

**Trigger** (user, on branch `main`, clean tree): "Create new branch.
Replace topbar with floating rounded, center bar. All items and
interactions should remain. Get rid of closing X only." Two follow-ups
in the same session: remove the drag info, and replace the white focus
border with the terminal's blue one.

### Change

- **Floating pill** (`src/scss/app.scss` `.top-bar`): `position: absolute;
  top: 12px; left: 50%; transform: translateX(-50%)` (minifier rewrites
  to `translate(-50%)`), `border-radius: 5px` (changed from the initial
  `999px` pill on user request, 2026-12-20), `var(--bg-secondary)`
  background, 1px `--border-color` border, `0 8px 24px rgba(0,0,0,.45)`
  shadow, `max-width: calc(100vw - 24px)`. Out of the flex flow, so the
  layout is full-height underneath in both states: the
  `.top-bar-visible` / `.top-bar-hidden` conditionals in `App.jsx` and
  their SCSS wrappers are gone (`.layout-container` is now a plain
  `flex: 1` child). Centered by geometry, not by the old
  `space-between` left/center/right split — the three groups remain,
  with `justify-content: center` + `gap: 16px`.
- **Items/interactions unchanged**: 3 component buttons + shell buttons
  (`onComponentMouseDown` / `onShellMouseDown` → `startDeferredDrag`,
  viewport `clientX/Y` so absolute positioning is safe), settings gear
  (`onOpenSettings`), `containerRef` programmatic focus + F20 chords,
  `shells-changed` reload. Removed only: the ✕ (`handleWindowControl`
  + `.window-controls` / `.window-control` + `.close:hover` red rule in
  `TopBar.jsx` / `app.scss`). Close via tray Quit / palette "Quit" is
  untouched. Dead Electron-only `-webkit-app-region: no-drag` lines on
  the three groups went with the rework; settings button's now-redundant
  `margin-right: 6px` dropped.
- **Drag info removed**: the `.top-bar-center` / `.drag-hint` ("💡 Drag
  components to layout or click to add") block is gone from
  `TopBar.jsx` and its SCSS. Hover tooltips on the buttons
  ("Click to add or drag to place …" / "Drag to create split terminal
  with …") were kept — they describe an interaction, not a displayed
  info banner.
- **Focus border blue**: no author rule set the outline, so focus fell
  back to the UA default (computed `outline-color: rgb(204,204,204)`,
  3px, on the root and buttons). `.top-bar:focus` now mirrors the
  terminal/editor/spreadsheet rule exactly — `2px solid
  var(--accent-color); outline-offset: -2px` — and `.top-bar
  button:focus-visible` uses the same, `:focus-visible` so a mouse
  drag/click on a shell button leaves no ring.

### Evidence

- Live (tauri-pilot, `npm run dev`): Ctrl+T synthetic keydown toggles
  the bar (first dispatch toggled on, second off — React re-render lag
  explains an initial "no top-bar" query). Geometry after opening:
  `x=640 y=12 w=1280 h=55, centerDelta=0` (viewport 2560), `position:
  absolute`, `borderRadius: 999px`, shadow as specified, `hasClose:
  false`, settings/hint present, 3 component + 5 shell buttons, root
  focused, `.layout-container` height 648 = full viewport (was 608
  with the in-flow bar). Screenshot confirmed the pill over the tab
  row. After the drag-hint removal (HMR): `hasHint: false`,
  `w=1092`, still centered, all items present.
- Focus rule: present in the live stylesheet after HMR
  (`.top-bar:focus { outline: 2px solid var(--accent-color);
  outline-offset: -2px; }`) and in `build:react` output. Computed-style
  verification of `:focus` itself was **not** possible headlessly:
  synthetic input / `SetForegroundWindow` never gave the WebView
  `document.hasFocus()` (stays `false`, `matches(':focus')` false
  despite `activeElement` being the element) — a known pilot
  limitation, same class as the `press`/`type` OS-focus note in
  AGENTS.md. Under a real focused window the new rule applies by
  cascade; worth a one-glance check next live session.
- `npm run test` **227 pass**; `npm run build:react` clean (compiled
  CSS: pill + focus rules present, `window-control` / `drag-hint`
  absent). No Rust changes; no TopBar unit coverage exists (as before).

### Follow-ups (same branch, 2026-12-20)

- **Radius 5px**: `.top-bar` `border-radius: 999px` → `5px` (user
  request). `build:react` clean; compiled CSS confirms `5px`.
- **Escape hides the bar when it is focused**: in `App.jsx`
  `handleKeyDown`'s top-bar-focus guard (same `contains(activeElement)`
  + non-text-entry conditions as the F20 chords), an unmodified
  `Escape` now does exactly what a subsequent Ctrl+T close does —
  `setIsTopBarVisible(false)` + `restoreLastFocus()` — with
  `preventDefault`/`stopPropagation` so it never reaches xterm/layout.
  Placed before the chord check (Escape is not a chord; `matchesChord`
  still returns null for it). Live-verified with tauri-pilot:
  Ctrl+T → bar present, focused, radius `5px`; Escape → bar gone and
  `document.activeElement` restored to a terminal
  `.xterm-helper-textarea` (not body). Negative: bar open but focus
  moved to a terminal textarea, Escape → bar stays. `npm run test`
  **227 pass**; `build:react` clean. (A stale leftover
  `flexclaude-terminal` from the previous session's dev server was
  stopped by PID before the fresh `npm run dev` run.)

---

## 2026-12-19 — Optimization audit recorded (proposal only, nothing implemented)

**Trigger** (user): "Analyze codebase and propose optimizations if you find
any places to apply them. Don't look for it at any cost. It is ok if
codebase is sound." A follow-up asked to put the proposal into a
separate MD and mark it as the next thing to do in HANDOFF.

### Outcome

Static analysis only (no builds, no live tests; subagents were stopped
at the user's request — no VRAM for them). Verdict: the codebase is
mostly sound; the hot paths already carry documented optimizations
(base64 `Channel<String>`, immediate coalescer flush, `OnceLock` shell
cache, debounced config writer). Six ranked candidates were recorded
in `OPTIMIZATIONS.md`:

1. `electronAPICompat.js` dispatch is O(N terminals) per chunk — key
   listeners by terminal id.
2. `App.jsx:1693-1710` — every in-memory-editor keystroke calls
   `setEditorStates`, re-rendering the whole App; ref-only update is
   safe (state is read only at mount; `EditorComponent.jsx:147` guard).
   Needs a live pilot check.
3. `pty/session.rs:122-176` — OSC 7 scanner byte-loops every chunk;
   add a `chunk.contains(&0x1b)` fast path.
4. `App.jsx:1734-1738` — spreadsheet dedupe stringifies the workbook
   twice; cache the last JSON string.
5. `pty/session.rs:558-559` — coalescer should take ownership of the
   first chunk instead of `extend_from_slice`.
6. `shells.rs` — `where` subprocess per custom shell per call
   (speculative, cold path).

Explicitly rejected: input batching (unmeasured, adds latency),
`[profile.release]` LTO/strip (M5 packaging parked), gating the
`devtools` feature (unverified in tauri 2.13).

### Evidence

File:line citations for every candidate are in `OPTIMIZATIONS.md`.
Baselines referenced: vitest 220 pass, cargo 78 tests (HANDOFF state;
not re-run in this audit). No code was changed; `HANDOFF.md` now lists
the proposal as next step 1.

---

## 2026-12-19 — Optimizations #1–#5 implemented (proposal in `OPTIMIZATIONS.md`)

**Trigger** (user): "Let's do optimizations according to the docs" — i.e.
HANDOFF next step 1. #1, #3, #4, #5 together (headless-testable), then #2
with a live pilot check; #6 only if custom shells become a real annoyance.

### #1 — Per-id `terminal-data` dispatch

`src/platform/electronAPICompat.js`: `terminal-data` listeners now live in
`Map<terminalId, Set<cb>>`; the data Channel's `onmessage` notifies only the
owning terminal's bucket. `onTerminalData(terminalId, cb)` takes the id;
`removeListener('terminal-data', listener, terminalId)` deletes from that
bucket and prunes it when empty (omitting the id scans all buckets —
cold unmount path only). `removeAllListeners('terminal-data')` clears the
map. `terminal-exit` keeps the broadcast `Set` (exits are rare; its
handler's id check is the routing). `TerminalComponent.jsx` passes
`terminalId` on register/cleanup. New `electronAPICompat.test.js` (7
tests, mocking `@tauri-apps/api/core`'s `Channel`/`invoke` and driving
`onmessage` directly): only the owner is notified, removal is per-id,
unkeyed removal scans, `removeAllListeners` clears, unknown id is a
no-op, exit still broadcasts.

### #3 — OSC 7 fast path

`pty/session.rs` `Osc7Scanner::scan()`: `if matches!(state, Idle) &&
!chunk.contains(&0x1b) { return Vec::new() }` — memchr skip for the ~99%
of chunks with no escape. The idle guard is load-bearing: mid-sequence
states (`Esc`/`Payload`/…) must still scan `ESC`-free chunks (payload
collection, split sequences). `found` is now `Option<Vec<String>>`,
allocated only on a hit. New test pins both halves: plain text skipped,
and an `ESC`-free second chunk continuing a split payload still parses.

### #5 — Coalescer takes the first chunk

Coalescer loop: `if batch.is_empty() { batch = chunk; } else {
batch.extend_from_slice(&chunk) }` — one less memcpy per batch (batch is
always empty at loop entry after `flush`'s `clear()`).

### #4 — Spreadsheet JSON cache

`App.jsx`: new `spreadsheetJsonRef` (id → last-persisted JSON). The
load path seeds it from `newSpreadsheetStates`; `handleSpreadsheetDataChange`
compares only `JSON.stringify(normalizedData)` against the cached string
and updates the cache on persist (one stringify per debounced `onOp`
instead of two). Fallback: if the cache has no entry, stringify the
previous data once.

### #2 — Editor keystrokes update the ref only

`handleEditorContentChange` now writes `editorStatesRef` directly and
skips `setEditorStates` (state is read only for `initialContent` /
`initialLanguage` at mount; the editor's sync effect guards on
`!== code`; `buildLayoutJson` reads the ref at flush time). Open-file
seeds (load, open dialog, file drag) keep `setEditorStates`. Found in
review: `handleEditorLanguageChange` built from React state — after #2
that would clobber the ref's freshest content with the stale snapshot,
so it now bases on `editorStatesRef.current` too (still calls
`setEditorStates` so the language prop reaches the editor).

### #6 — Skipped

Speculative cold-path work (`where` per custom shell); no annoyance
reported, 0–2 custom profiles. Left as-is per the proposal's own gate.

### Evidence

- `npm run test`: **227 pass** (16 files; 220 baseline + 7 new).
- `cargo test` (`src-tauri`): **79 pass, 3 ignored** (78 baseline + 1 new).
- `npm run build:react`: clean.
- Live (tauri-pilot, dev build): created a fresh in-memory "Editor 2"
  (Ctrl+T + `e` chord), typed `zq9-mk2` via OS-level `press`, toggled the
  top bar twice (unrelated re-renders) — marker intact in the visible
  editor; `%APPDATA%\com.example.flexclaude-terminal\config.json`
  contains `"editorContent": "zq9-mk2// Welcome to…"` (debounced save
  captured the latest ref content). #1 live sanity: activated the `cmd`
  and `powershell` tabs in turn and `ipc write_terminal`'d distinct
  `echo … > opt1-t*.txt` markers — both files got their own terminal's
  marker. (Terminal *content* is not DOM-visible, so the read-side
  routing proof is the unit test; the live check proves the terminals
  spawn/accept input as before.)
- Test residue (user's app state, noted not cleaned): an "Editor 2"
  tab was created and the pre-existing file-backed "Editor" tab's buffer
  picked up stray keystrokes (`opt2m…` prepended — never saved to disk);
  the `cmd`/`powershell` tabs were activated. Dev app stopped after the
  checks.

---

## 2026-12-18 — Quit added to the command palette

**Trigger** (user): "Add Quit to the command palette."

### Change

One entry appended to `paletteCommands` in `App.jsx`:

```js
{
  id: 'quit',
  label: 'Quit',
  run: () => window.electronAPI?.windowControl?.('close'),
},
```

It reuses the existing quit path — `window_control("close")`, the same one the
tray's Quit menu item and the top-bar ✕ button use: the main window closes, the
run loop's `WindowEvent::Destroyed` handler tears the PTYs down, flushes the
config and `app.exit(0)` (lib.rs). No backend change, no confirmation dialog
(consistent with tray/top-bar). The palette filters by label substring, so
typing "quit" finds it; the entry sits last in the list.

### Evidence

- `npm run test`: **220 pass** (15 files).
- Live (tauri-pilot, dev build): F1 (the user's `openCommandPalette` binding)
  opens the palette; typing "quit" leaves exactly one item — "Quit", active;
  Enter runs it → palette closes, window closes, process exits (`PROCESS GONE`,
  `npm run dev` exits 0). The IPC path was also verified standalone:
  `tauri-pilot ipc window_control --args '{"action":"close"}'` exits the app.
- **Palette-test gotcha** (cost one false negative): clearing the query resets
  `activeIndex` to 0, so Enter runs the *first* item — the first Enter attempt
  ran "Jump to: drv.txt" (palette closed, window stayed). Type the target's
  label first so it is the active match, then Enter.

---

## 2026-12-18 — Launch focus no longer lost when the only component is an editor

**Trigger** (user): "When you launch an app and the only component on the screen
is editor focus is lost (outside of the editor somewhere). Currently layout is
editor only so you can debug."

### Reproduction (tauri-pilot, instrumented cold start)

Added temporary `[focus-dbg]` logs to `focusFirstVisible`, `focusComponent`, and
the editor's `registerFocusable`, then cold-started the app (editor-only layout,
one Monaco tab). The logs pinned it exactly:

```
focusFirstVisible START    t=1274 ms
BUDGET EXHAUSTED frame 60  t=1522 ms   ← gave up after ~250 ms
editor REGISTERED editor-7 t=3041 ms   ← Monaco registered ~1.5 s too late
```

`document.activeElement` stayed `BODY`, `.monaco-editor.focused` false, no warn
logged (the budget-exhausted path is a deliberate silent no-op). A page **reload**
in the same session worked (Monaco warm → registered at t≈183 ms, focus moved) —
so the bug is specific to the **cold** start, where Monaco must initialize from
scratch.

### Root cause

`focusFirstVisible` (the 2026-12-17 launch-focus fix) retried via `requestAnimationFrame`
until a component registered, with a budget of **60 frames** ("~1 s at 60 fps",
sized for "xterm/Monaco init … a few hundred ms"). Two things broke that assumption:

1. **Cold Monaco is slow.** A cold editor took ~1.8 s from model-set to
   `registerFocusable` (Monaco bundle + workers + instance), far past the budget.
2. **Frame counts are not time.** rAF cadence is not vsync-locked here — the 60
   frames burned in ~250 ms (~240 fps) under load, so the real budget was a
   fraction of a second, not ~1 s.

Either alone would likely have been survivable; together the budget expired long
before the editor existed, and focus was silently dropped to the body.

### Fix — time-based budget (`useFocusManager.focusFirstVisible`)

Replaced the frame counter with a wall-clock budget:

```js
const BUDGET_MS = 5000;
const start = performance.now();
const tryFocus = () => {
  const visible = getVisibleComponents();
  if (visible.length > 0) {
    if (!shouldTakeInitialFocus(document.activeElement, document.body)) return;
    focusComponent(visible[0]);
    return;
  }
  if (performance.now() - start < BUDGET_MS) requestAnimationFrame(tryFocus);
};
```

Everything else is unchanged: the poll still runs each frame, the
`shouldTakeInitialFocus` stand-down guard is untouched, and the loop still stops
the moment a component registers (or the user interacts), so the longer budget
only extends the *wait*, never delays the focus. 5 s ≈ 3× the measured cold-Monaco
registration, with margin for slower machines; the cost of a longer budget is
nil because the loop exits as soon as there is something to focus.

**Why not a registration-triggered focus** (focus the component the instant it
registers): the rAF poll already catches registration within one frame, so a
trigger adds nothing but a stale-arm edge case (arm set at launch, layout empty,
a tab added much later would auto-focus). The poll is simpler and equivalent.

### Evidence

- **Cold-start live check (final code, instrumentation removed)**: editor-only
  layout, fresh `npm run dev` → `document.activeElement` = `DIV.native-edit-context`
  inside `.editor-container`, `.monaco-editor.focused` true, `isBody:false`, no
  error logs. (Same step before the fix left focus on `BODY`.)
- `npm run test`: **220 pass** (unchanged — the fix is DOM-timing in a hook; the
  node-only vitest suite can't exercise the rAF loop, and the pure decision half
  `shouldTakeInitialFocus` is already covered in `initialFocus.test.js`).
- `npx vite build`: clean — only the pre-existing >500 kB chunk warnings.

### Decisions / notes

- **Budget is a wait, not a delay**: the loop focuses on the first frame a
  component is visible, so 5 s does not mean "focus lands after 5 s" — it means
  "keep waiting up to 5 s for something to focus".
- **Instrumentation removed** before finishing; the `[focus-dbg]` logs were
  temporary and are not in the diff.
- The close-focus (DELETE_TAB) fix from earlier today is untouched by this.

---

## 2026-12-18 — Closing the last tab of a tabset no longer loses focus

**Trigger** (user): "When last tab in tabset is closed focus is lost."

### The gap in the close-focus fix

The 2026-12-17 close-focus fix moved focus to the tab flexlayout reveals when a
closed tab goes away — but it deliberately returned `null` for the last-tab case
("tabset gone/empty → do not steal focus", `closeFocus.js` edge-case note). The
reasoning was that `_tidy` deletes the empty tabset and flexlayout creates a
fresh empty one in an empty root, so "nothing is revealed". That is true for the
*revealed-tab* decision, but it left focus on the body: the closed component
unmounts and nothing takes its place, even when **other tabsets with live
components remain**. User report: focus is lost.

### What actually happens on last-tab close (verified against flexlayout 0.7.15)

`TabNode._delete` → `TabSetNode._remove` → `_removeChild` → `model._tidy()`
(`RowNode._tidy` deletes empty tabsets when `enableDeleteWhenEmpty`, default
true; empty rows cascade up) → `adjustSelectedIndex`. Post-delete:

- the closed tabset is gone from the id map (`getNodeById` misses);
- if it was the only tabset, the root gets a fresh empty tabset
  (`selected: -1`, no children) and it becomes the active tabset;
- if other tabsets remain, they are untouched — their selections intact.

So the only missing piece is the focus decision: when nothing is revealed in the
closed tab's place, focus should fall back to a **remaining** component.

### Fix — a fallback in the pure resolver, no wiring change

`resolveCloseFocusTarget` already funnels both close paths (Ctrl+W / PTY exit
via direct `model.doAction`; X button via `onAction`) through `handleModelChange`
→ `focusComponent(targetId)` + `handleFocusChange(targetId)`. The fix only
changes what the resolver returns for the last-tab case:

- **`captureCloseFocusContext`** now also captures the tabset's **siblings**
  (its parent row's children ids, in order) and its **index** among them — the
  tree is gone by decision time, and a sibling row tidied away with it cannot be
  recovered post-hoc.
- **`resolveCloseFocusTarget`**: when the closed tab was the selection and
  nothing is revealed (tabset gone, or left empty under
  `enableDeleteWhenEmpty: false`), it falls back to:
  1. the **nearest surviving sibling tabset** with a selection — left sibling
     first, then right, then the rest in row order (non-tabset siblings and
     gone/unselected ones skipped);
  2. else the **first remaining tabset with a selection** in model visit order
     (`visitNodes`, left-to-right / top-to-bottom) — covers nested rows and the
     case where the closed tabset's whole row was tidied away;
  3. else `null` — the closed tabset was the only one (fresh empty tabset, no
     component remains); focus is genuinely unattachable and stays put.
- **App.jsx**: no wiring change — `handleModelChange` already focuses whatever
  target the resolver returns (and `handleFocusChange` re-points the active
  tabset, which `_tidy` left dangling). Comments updated.

### Edge cases

- **Only tabset closed** → fresh empty tabset has no selection → `null` → focus
  stays on the body (nothing to focus; unchanged from before, correctly).
- **Non-selected tab closed** → `wasSelected:false` → `null` (focus stays put),
  even if it was the tabset's last tab — focus was never on it.
- **Sibling with no selection / gone sibling / nested-row sibling** → skipped in
  order; the visit-order fallback catches the rest.
- **First-visit fallback target** (component not yet mounted) → `focusComponent`
  handles it via the `requestFocus` mark (unchanged machinery).
- **Active tabset after the delete** → `_tidy` leaves `_activeTabSet` pointing at
  a gone node; `getActiveTabset()` returns undefined, and `handleFocusChange`
  re-points it at the fallback target's tabset (Bug-A invariant).

### Evidence

- `npm run test`: **220 passed** (206 baseline + **14 new** in
  `closeFocus.test.js` — 19 → 33: capture now asserts `siblings`/`index`; eight
  mock fallback cases incl. the defensive unknown-index case; five real-`Model`
  integration cases incl. two/three tabsets, nearest-sibling preference, and a
  nested-row visit-order fallback).
- `npx vite build`: clean — only the pre-existing >500 kB chunk warnings.
- **Live check (tauri-pilot, debug build)**: layout had two tabsets, one tab
  each — tabset 0 "cmd 2" (terminal, focused: `xterm-helper-textarea`), tabset 1
  "drv.txt" (editor). Clicked tabset 0's X button → tabsets 2→1, and
  `document.activeElement` moved from the terminal to the drv.txt editor
  (`.editor-container` → `.monaco-editor`, `.monaco-editor.focused` true,
  `isBody:false`), no error logs. Before the fix this exact step dropped focus
  to the body. (Side effect: the "cmd 2" test tab is gone from the saved layout —
  part of the test-residue cleanup HANDOFF already lists.)

### Decisions / notes

- **Why a fallback instead of keeping the empty tabset**: deleting the empty
  tabset is the layout behaviour the app wants (`tabSetEnableDeleteWhenEmpty`
  default, relied on by the existing tests); only the focus decision was wrong.
- **Why nearest-sibling over first-in-visit-order**: with 3+ tabsets in a row,
  first-in-order jumps to the leftmost even when the closed tabset was on the
  right; nearest-left matches what a terminal-multiplexer user expects. Visit
  order remains the fallback for nested rows.
- **Why siblings are captured pre-delete**: `_tidy` can remove the closed
  tabset's whole row (and any empty sibling rows) in the same action, so the
  post-delete model cannot answer "what was next to it".

---

## 2026-12-18 — Removed leftover diagnostics from the right-click-exit investigation

**Trigger** (user): "When app in focus right click anywhere on the layout exits the
whole program. Some diagnostic work has already been done in previous unfinished
session" — then corrected: "it got fixed in previous session. But some diagnostics
are left over. Remove it."

The previous (unfinished) session had added uncommitted diagnostic code to chase the
right-click-exit bug, all marked `DIAGNOSTIC (right-click-exit bug)`:

- `src-tauri/src/lib.rs`: a `std::panic::set_hook` writing `PANIC:` lines to
  `app.log`; `window-event: {event:?}` tracing on every `RunEvent::WindowEvent`;
  extra tracing on `Destroyed` (webview count), `app.exit(0)`, `ExitRequested`,
  `Exit`; and a `no_maximize::set_trace_dir(...)` call.
- `src-tauri/src/window/no_maximize.rs`: a `TRACE_DIR: OnceLock<PathBuf>` +
  `set_trace_dir()`, and a message tracer logging `WM_CLOSE | WM_DESTROY |
  WM_CONTEXTMENU | WM_SYSCOMMAND | WM_RBUTTONDOWN | WM_RBUTTONUP` (with wparam/
  lparam) to `app.log` before the subclass chain.

The user reported the bug itself as fixed in that session; only the diagnostics
remained in the working tree. Removed with
`git checkout -- src-tauri/src/lib.rs src-tauri/src/window/no_maximize.rs` — the
only uncommitted changes were the diagnostics, so this restored both files to HEAD
exactly. `git status` now clean on `main` at 6e45316; no `DIAGNOSTIC`/`msgtrace`/
`TRACE_DIR`/`panic::set_hook` markers remain anywhere in `src-tauri/src`. The
running app instance (started before the cleanup) keeps the old build until the
next rebuild/restart.

---

## 2026-12-18 — Positional native file drop: drop zones + splits via FlexLayout's drag engine

**Trigger** (user, after the real-path drop landed): "I dont think you can test
native drag and drop. But currently native file dropping do not work as it should.
It just opens editor as a new tab on currently active tabset. You cannot pick the
place it lands on." The Phase-2 `tauri://drag-drop` listener opened `paths[0]`
into the **active** tabset (`addTabToActiveTabSet`), ignoring the release
position. The user chose **full drop zones incl. splits** — parity with
FlexLayout's internal tab drag.

### Approach: mirror the OS drag into FlexLayout's own mouse-driven engine

The native handler emits `tauri://drag-enter/over/drop/leave` with a
`PhysicalPosition` but **no DOM mouse events**. FlexLayout's drop-zone rendering
(outline rect, edge-dock indicators) and the final `Actions.addNode` are driven
entirely by document `mousemove`/`mouseup` — `DragDrop.ts` `_onMouseMove`/
`_onMouseUp` read only `clientX/clientY` (verified in source). So we
**synthesise** those events from the OS drag positions and let FlexLayout do the
rest: authentic parity, minimal custom code. Rejected: a custom overlay +
`_findDropTargetNode` with a placeholder node (`Node._canDockInto` needs a real
`Node`), and driving `Layout` internals directly (fragile).

`src/App.jsx`:
- Import `DragDrop`; add `fileDragRef` (is a file drag active) and a module-level
  `synthesizeMouse(type, x, y)` helper.
- Replace the `tauri://drag-drop`-only listener with four handlers:
  - **drag-enter** — read the file up front (same 20 MiB / UTF-8 gate +
    `classifyReadError` toast as the Open dialog, so a bad drop never leaves an
    empty tab); pre-assign `editor-${n}`, seed `editorStatesRef` +
    `setEditorStates` with the content, `requestFocus`, then
    `addTabWithDragAndDrop(undefined, json, onDrop)` with `config.filePath` —
    this starts FlexLayout's drag engine.
  - **drag-over** — `synthesizeMouse('mousemove', pos.x/dpr, pos.y/dpr)`. The
    native position is physical px relative to the WebView2 child-window client
    area (== page viewport); FlexLayout subtracts the layout rect itself.
  - **drag-drop** — `synthesizeMouse('mouseup', …)`; FlexLayout runs
    `Actions.addNode` at the computed target, `onDrop` focuses the new tab.
  - **drag-leave** — if a file drag is active, `DragDrop.instance._onDragCancel()`
    (the engine's own Escape/dragleave teardown — private, but the only clean
    one) so a drag released off-window doesn't strand the glass pane / outline.
- The `dpr` conversion assumes the WebView2 child-window client area coincides
  with the page viewport (offset ~0); live-verified at 100% DPI.

### Evidence

- HMR applied clean; `tauri-pilot ping` ✓, no error logs.
- **User live-tested a real OS drag and confirmed all three**: (1) drop zones /
  edge-dock indicators appear during the drag, (2) the file lands where released
  (specific tabset / split / beside-a-tab), (3) "Open File location" works in the
  editor context menu — "Yes all 3 are check. All works very well."
- A synthetic renderer-emit probe was inconclusive (tab count shifted; the dropped
  tab wasn't locatable by name) — the user's real drag is the authoritative signal.

---

## 2026-12-18 — Native Tauri drag-and-drop: dropped files get a real path ("Open File location")

**Trigger** (user): "In the Editor when file is opened by being dropped it lacks
Open File location option in context menu. It should act exactly as files opened
by Open option from within editor." After the WebView2 path limitation was
explained, the user approved rewriting the drag onto **Tauri native DnD** — on a
new branch `dnd_rewrite`.

### The hard constraint: WebView2 gives no path for HTML5 file drops

The committed file-drop feature (entries below) opens dropped files **in memory**
because WebView2/Chromium populates neither `text/uri-list` nor `File.path` for
OS file drops (confirmed live). No path → no `config.filePath` → the editor
context menu's "Open File location" (gated on `filePath`) never appears and Save
can only go to Save-As. The only way to get a real path is the **native Tauri
drag-drop handler**, which receives `CF_HDROP` paths at the OS level and emits
them as `tauri://drag-drop` (`payload.paths`).

### Why it took two phases

Enabling the native handler makes wry's `DragDropController` `RevokeDragDrop` +
`RegisterDragDrop` on every WebView2 child window, **replacing WebView2's
internal `IDropTarget`** — which kills all HTML5 DOM drag events. The top-bar →
layout drag ran on HTML5 DnD (FlexLayout `onExternalDrag`), so it would die.
(FlexLayout's *internal* DnD — tab reorder, splitter, tabset — and Monaco's
selection-drag are mouse-based and unaffected; only Monaco's drop-into-editor,
an HTML5 feature, is lost — accepted.)

**Phase 1 — top-bar drag onto mouse events.** The top bar's component/shell
buttons dropped HTML5 `draggable`; `startDeferredDrag` records the mousedown and,
past FlexLayout's own 5 px threshold, hands the drag to FlexLayout's mouse-based
engine (`addTabWithDragAndDrop`). A click with no movement still adds the
component. Fixed a latent arg-contract bug on the way: `ShellButton` forwarded
`(shell, e)` while `TopBar` supplied a 1-param arrow, so the real event was
dropped and `e.button` was `undefined` — the drag never started. `ShellButton`
now forwards just the event.

**Phase 2 — native handler + `tauri://drag-drop`.**
- `src-tauri/src/lib.rs`: removed `.disable_drag_drop_handler()` (the native
  handler is on by default — `tauri-runtime` `WebviewAttributes::new` sets
  `drag_drop_handler_enabled: true`).
- `src/App.jsx`: extracted `openFilePathInEditor(path)` from `openFileInEditor`
  (read via `readTextFile`; toast the classified error on failure; else open a
  file-backed tab — `config.filePath`, file-name tab, `helpText` = full path,
  rename off). Added a `tauri://drag-drop` listener opening `paths[0]`. Removed
  the dead HTML5 file-drop path (`handleFileDrop`, `onExternalDrag`,
  `currentDragData`, `currentShellDragIdRef`, the `onExternalDrag` prop) and the
  unused `fileDrop`/`editorLanguage` imports.
- `src/main.jsx` + deleted `src/platform/dragDropGuard.js`: the navigation guard
  listened for HTML5 `dragover`/`drop`, which never fire now — dead code.

### Evidence

- `tauri dev` cargo rebuild finished clean (13.9 s); app restarted,
  `tauri-pilot ping` ✓, no error logs.
- `npm run test` — **206 tests pass** (15 files). `fileDrop.test.js` +
  `editorLanguage.test.js` untouched and green — the pure helpers stay; only the
  App.jsx imports were trimmed.
- **Needs a real file drag to verify end-to-end** (tauri-pilot can't simulate OS
  `CF_HDROP` drags): drag a text file from Explorer onto the layout → it should
  open file-backed with "Open File location" in the editor context menu.

### Known limitations / edges

- Only `paths[0]` is opened on a multi-file drop (avoids an `editorCounter`
  staleness collision); multi-file is a possible follow-up (needs a ref counter).
- The old 10 MiB front-end drop gate is gone; the backend's 20 MiB cap + UTF-8
  gate apply (oversized/binary → toast, no tab).
- `fileDrop.js` keeps `parseFileDropPath`/`isOversizedDrop`/`decodeDroppedText`
  (now unused by the app, still unit-tested) — cleanup optional.

---

## 2026-12-18 — File-drop editor: dirty ●, close-confirm and Save now work for dropped files

**Trigger** (user test of the sidestep above): "Drag and drop works very well.
But save / modified close confirm / modified icon in the tab title is not
working for dropped files."

### Root cause: every file-behavior is gated on `filePath`, and a dropped tab has none

A dropped file opens as an **in-memory** tab (no `config.filePath` — WebView2
gives no path, see the entry below). Three behaviors all key off `filePath` or
the dirty flag, so none of them fired:

1. **Dirty ● never showed.** `EditorComponent.handleEditorChange` only called
   `reportDirty(...)` `if (filePath)`. In-memory tabs were deliberately excluded
   ("auto-saved to the layout, a dirty flag is meaningless there").
2. **Close-confirm never fired.** `App.jsx handleLayoutAction` / `closeActiveTab`
   prompt only when `isDirtyTab(node) || isExternallyModifiedTab(node)`; with no
   dirty flag ever set, a modified dropped tab closed silently.
3. **The dirty baseline was never seeded even if tracking were enabled.**
   `baselineContentRef` is initialised from `initialContent` **at mount** — but a
   dropped tab is created from a placeholder and bound to its content *after*
   mount (`handleFileDrop` → `setEditorStates`), so `initialContent` was
   `undefined` at mount and the baseline stayed `null`. `isBufferDirty(null, …)`
   never flags, so the tab could not be dirty even with the gate open.

The **Save** path itself was already wired (`handleSave` / Ctrl+S → `onSaveAs` →
`saveAsInEditor` → native Save dialog → `writeTextFile` → bind `config.filePath`);
it simply had no dirty state to react to, and with no original path the only
correct target is a user-chosen one (Save As).

### Fix (EditorComponent.jsx only — two small changes)

- **Seed the baseline when `initialContent` arrives post-mount.** The
  `initialContent` effect (which already syncs `code`/`codeRef`) now also sets
  `baselineContentRef.current = initialContent`. A fresh top-bar editor never
  hits this branch — its content is typed, so `initialContent` tracks `code` and
  the `initialContent !== code` guard stays false, leaving its baseline `null`.
- **Open the dirty gate to baseline-carrying tabs.** `handleEditorChange` now
  reports dirty when `filePath || baselineContentRef.current !== null`. A fresh
  top-bar editor (null baseline) still never flags; a dropped tab (baseline =
  the dropped content) tracks unsaved changes against it. Exact buffer-vs-
  baseline comparison is unchanged, so undoing back to the dropped content
  clears the ●.

Everything downstream already worked once the flag is set: `reportDirty` →
`handleDirtyChange` → `dirtyRef` + tick → `iconFactory` renders the blue ●, and
`handleLayoutAction`/`closeActiveTab` show the unsaved-changes prompt. After a
Save As the tab binds `filePath`, the rebind effect re-baselines and clears the
●, and later Ctrl+S writes straight to the bound file.

**Accepted side effect:** a *restored* in-memory editor tab (layout carried
`editorContent`, no `filePath`) now also carries a baseline at mount, so it too
tracks dirty and prompts on close. That is protective, not a regression — closing
such a tab removes it from the layout and its content is not re-saved.

### Evidence

- `npm run test` — **206 tests pass** (no new tests; the change is component-
  level, and `isBufferDirty`'s null-baseline contract is already covered).
- `npm run build:react` — builds clean (✓ 18.85 s).
- **User-verified live** (2026-12-18): "Everything works as expected" — drop a
  text file → tab opens; edit → blue ● appears; close → unsaved-changes prompt;
  Save / Ctrl+S → Save dialog binds a path, ● clears, later saves write to it.

---

## 2026-12-18 — File-drop editor: sidestep the empty `text/uri-list` — read the file's bytes from the FileList

**Trigger** (user test of the feature below): "For all files there is this
notification ['The file path could not be determined']. So your fear about
uri-list not being populated is correct. Can this be sidestepped?"

### Finding: `text/uri-list` is empty in WebView2 for OS file drops

The original implementation's one open risk (the entry below) materialised:
WebView2/Chromium does **not** populate `text/uri-list` when a file is dragged
from Explorer — `dataTransfer.getData('text/uri-list')` returns `''` at drop
time, so `parseFileDropPath` returned null for every drop and the tab was
always removed with the "path could not be determined" toast.

Both ways to get a real path were dead ends:

- **`File.path`** — Electron-only; a Chromium `File` from a drop carries
  `name`/`size`/`type`/`lastModified` but no path.
- **The native Tauri drag-drop handler** (`DragDropEvent::Drop { paths }`, real
  paths via CF_HDROP) — wry's `DragDropController` (`wry-0.58.2
  src/webview2/drag_drop.rs`) enumerates the WebView2 child windows and, for
  each, `RevokeDragDrop(hwnd)` + `RegisterDragDrop(hwnd, wry_target)`. That
  **replaces** WebView2's internal `IDropTarget` — the object that converts OLE
  drag messages into the HTML5 DOM drag events the layout runs on. Enabling it
  kills HTML5 DnD (the whole top-bar→layout drag UX), exactly what
  `disable_drag_drop_handler()` in `lib.rs` / AGENTS.md guards against. Not
  viable.

### The sidestep: read the bytes from `dataTransfer.files[0]`

`dataTransfer.files` **is** populated at drop time (only `getData()` is
restricted during dragover/dragenter). A dropped `File` gives `name`, `size`
and the full content — just no path. So the fallback opens the file **in
memory**: no `config.filePath`, the tab is named after `File.name`, and Save /
Ctrl+S falls into the existing Save-As flow (EditorComponent already routes a
path-less tab's save to `onSaveAs`, which binds the buffer to a user-chosen
path). Trade-off: no save-back-to-original and no external-change detection for
dropped files — the path simply is not available.

**Why the bytes reach the handler** (verified in `flexlayout-react` source, not
assumed): for an external drag, `Layout.onDragEnter` calls `onExternalDrag(event)`
and stashes `drag.onDrop`; `DragDrop.startDrag` (event type `dragenter`)
registers the document `drop` event as `_onMouseUp`, which calls `_fDragEnd(event)`
→ `Layout.onDragEnd(event)` → `fnNewNodeDropped(newNode, event)`. So
`handleFileDrop` receives the **real HTML5 drop event** with
`dataTransfer.files` intact.

### Implementation

- **`src/platform/fileDrop.js`**: added `decodeDroppedText(bytes)` — decodes an
  ArrayBuffer/ArrayBufferView as UTF-8 with `TextDecoder('utf-8', {fatal:true})`
  and returns `null` on invalid UTF-8 (the app's binary definition, matching the
  backend's `read_to_string`). `File.text()` is **not** usable for the gate: it
  substitutes U+FFFD for invalid bytes instead of failing, so a binary file
  would "succeed". Header comment rewritten to record the WebView2 reality.
- **`src/platform/editorLanguage.js`** (new, pure): `EXT_LANGUAGE_MAP` extracted
  from EditorComponent (single source of truth) + `languageForFileName(name)`
  (last dot-segment, lowercased; undefined when no/unknown extension). The
  fallback has no path, so the language comes from `File.name`.
- **`src/components/EditorComponent.jsx`**: local `EXT_LANGUAGE_MAP` replaced by
  the shared import (behaviour identical).
- **`src/App.jsx`**: `handleFileDrop` restructured — size gate first (from
  `files[0].size`, applies to both sources), then best-effort `text/uri-list` →
  file-backed tab (unchanged, for any drag source that does provide it), else
  the byte-read fallback: `file.arrayBuffer()` → `decodeDroppedText` → seed
  `editorStates[id].content` + `.language` (`languageForFileName(file.name)`),
  `updateNodeAttributes(id, {name})` (no `filePath`), `requestFocus`. Binary /
  oversized / unreadable drops still remove the tab + toast. The "path could not
  be determined" toast is gone.

### Evidence

- `npm run test` — **206 tests pass** (193 existing + 5 `decodeDroppedText` +
  8 `editorLanguage`).
- `npm run build:react` — builds clean (✓ 19.93 s); App/EditorComponent compile
  with the new imports.
- Live smoke test **blocked**: the user's packaged Electron app (PID 17368) was
  running and owns the global ``Alt+` `` hotkey, so the Tauri app would exit 1
  (AGENTS.md). Not killed (not started by this session). The real OS file drag
  still needs a user-assisted test (HANDOFF Next steps) — but the path source is
  now the FileList bytes, present at drop time by spec.

---

## 2026-12-18 — File-drop editor: dragging a text file from Explorer opens it in an editor tab

**Goal** (user request, new feature — not in the Electron original): "Dragging a
text based file onto the layout allows to create an editor component same way as
if it was dragged from the top bar, but it opens the dragged file. If the file is
not text based (ie binary) or it's size is bigger then 10mb it fails to create
editor instance with the notification with info about it."

### Design

- **Mechanism**: FlexLayout's external-drag path — the same one the top-bar
  buttons use. `onExternalDrag` returns `{json, onDrop}` at dragenter;
  FlexLayout creates the tab synchronously at drop (`Actions.addNode`) and then
  calls `onDrop(node, event)` with the HTML5 drop event. This lands the editor
  at the **drop position** (a split/tabset under the cursor), which is what
  "same way as if it was dragged from the top bar" asks for. The Tauri native
  drag-drop handler (`DragDropEvent::Drop { paths }`, real paths) is **not** an
  option: it is mutually exclusive with HTML5 DnD on Windows, and the layout UX
  depends on HTML5 DnD (`disable_drag_drop_handler()` in `lib.rs`, plan R3).
- **Path source**: `dataTransfer.getData('text/uri-list')` at **drop** time.
  WebView2/Chromium exposes `dataTransfer.files` (name/size, no `path` —
  `File.path` was Electron-only) and restricts `getData()` during
  dragover/dragenter. `text/uri-list` carries `file:///C:/...` URIs. **Unverified
  assumption**: that WebView2 populates it for OS file drops — tauri-pilot can't
  simulate OS drags, so this needs a user-assisted real drag (HANDOFF Next
  steps). Graceful failure: no path → the tab is removed and a toast explains.
- **Gates**: size first (`dataTransfer.files[0].size > 10 MiB` → reject before
  reading, so an oversized file is never loaded into memory), then the read.
  Binary detection reuses the backend's `read_text_file` — `read_to_string`
  fails on invalid UTF-8, the app's definition of "not a text file" (same check
  F9 relies on). The backend's 20 MiB cap stays as a backstop; the drag path
  enforces the stricter 10 MiB up front.
- **Create-then-validate**: FlexLayout creates the tab synchronously from a
  placeholder JSON, so validation is necessarily after creation. On any failure
  the tab is removed (`Actions.deleteTab`) and a toast explains; on success it
  is bound to the file. The size gate is synchronous, so an oversized drop is
  removed in the same batch (no visible tab).
- **No content seeding at dragenter**: the placeholder tab briefly shows the
  editor's welcome content until the read resolves (~1–200 ms; imperceptible
  for small files). Seeding `editorStates` at dragenter was rejected — it would
  skip EditorComponent's mount-load effect (which sets the language from the
  extension) and leak state on cancelled drags.

### Implementation

- **`src/platform/fileDrop.js`** (new, pure, 15 unit tests): `MAX_DROP_FILE_SIZE`
  (10 MiB), `parseFileDropPath` (uri-list → first file path; drive-letter + UNC
  forms, percent-decode, comment/non-file line skip, manual-strip fallback),
  `isOversizedDrop`, `classifyReadError` (invalid UTF-8 → "not a valid text
  file (binary content)"), `fileBaseName`.
- **`src/App.jsx`**: `onExternalDrag` gains a `Files` branch (after the shell +
  FlexLayout-tab branches) returning the placeholder editor tab
  (`id: editor-${Date.now()}`, mirroring the shell drag's `terminal-${Date.now()}`)
  and `onDrop: handleFileDrop`. `handleFileDrop` parses the path, gates on size,
  reads via `read_text_file`, and on success seeds `editorStates[id].content`
  (the `editorStatesRef` mirror pattern from `openFileInEditor`), binds
  `config.filePath` + name + `helpText` + `enableRename:false` via
  `Actions.updateNodeAttributes`, and `requestFocus(id)`. A `showToast(name,
  detail)` helper pushes into the existing `exitToasts` stack.
- **`src/components/ToastStack.jsx`**: `ExitToast` now uses `toast.detail` when
  present (file-drop rejections), else derives the detail from `exitCode`
  (unchanged exit behavior). CSS reused as-is.
- **`src/components/EditorComponent.jsx`**: one-line fix — the `initialContent`
  effect also sets `codeRef.current = initialContent`. The file-drop open binds
  content + `filePath` in the same commit, and the Save-As rebind effect
  baselines the dirty state from `codeRef`; without the sync it would baseline
  the stale welcome content (wrong dirty state after undo). Verified safe for
  the F9 / restore / Save-As flows (the effect only acts when the values differ).

### Evidence

- `npx vitest run` — **193 tests pass** (178 existing + 15 new `fileDrop`).
- `npm run build:react` — builds clean (✓ 19.99 s); App/Editor/ToastStack
  compile.
- Not live-verified: the real OS file drag (tauri-pilot limitation). The
  `text/uri-list` assumption is the one open risk — see HANDOFF Next steps.

---

## 2026-12-18 — Top-bar focus restore: closing the bar returns focus to the component in use

**Goal** (user report): "After topbar is opened and closed — focus does not
return to any component. Should return to the component which was in use while
top bar toggle was invoked."

### Bug

Ctrl+T shows the top bar **and focuses it** (F20: `TopBar` focuses its root on
mount, establishing the chord context). Ctrl+T again hides it — the bar's root
unmounts, the focused element is removed from the DOM, and the browser drops
focus to `document.body`. No component is left focused, so the user cannot type
until they click into one. (The chord path — Bug B — was already fine: its own
actions place focus, the add paths `requestFocus` the new component.)

### Fix

Remember the last component that held focus; return focus to it when the toggle
closes the bar.

- **Tracking** (`useFocusManager`): a document-level `focusin` listener asks
  the new pure helper `findFocusedComponentId` (`src/platform/topBarFocus.js`,
  reuses `isComponentFocused`) which registered component contains
  `document.activeElement`, and stores that id in `lastFocusedComponentRef`.
  `focusin` bubbles, so one listener sees every focus move (clicks, the
  alt+arrow cycle, programmatic focus). The bar's root is **not** a registered
  component, so focusing the bar never overwrites the memory — the remembered id
  is always the component in use when the bar was opened (or the last one the
  user clicked into while it was open). `unregisterFocusable` drops the memory
  when the component goes away.
- **Restore** (`useFocusManager.restoreLastFocus`): no-ops when nothing was
  remembered or the component is gone; otherwise delegates to `focusComponent`,
  which already carries the already-focused no-op (a component the user clicked
  into while the bar was open keeps focus) and the rAF retry (the bar's removal
  commits in the same frame; the component is already mounted/visible, so the
  first attempt lands).
- **Wiring** (`App.jsx`): the Ctrl+T toggle and the palette's "Toggle top bar"
  command call `restoreLastFocus()` **only when closing** (`isTopBarVisible`
  was true). Opening needs nothing (`TopBar` focuses itself). The chord path
  deliberately does **not** restore. `isTopBarVisible` + `restoreLastFocus`
  added to the keydown effect's dep array so the handler closure is fresh.

### The `isReady`-flip pitfall (found by live verification)

The first live run still left focus on the body. Debug logging showed
`restoreLastFocus` firing with a **null** memory. Cause: the terminal/editor
registration effects re-run on their ready flip (`isReady` / `isEditorReady` in
the dep array) — the cleanup `unregisterFocusable` **drops the memory**, then
the effect registers again, but the component was focused before the flip and
stays focused across it, so **no new `focusin` fires** to re-set the memory.
The memory was wiped exactly when the component was still the focused one.

Fix: `registerFocusable` now re-remembers the component when it registers
**while it already holds focus** (`isComponentFocused(entry,
document.activeElement)`). This handles the unregister/re-register lifecycle
uniformly for all component types (terminal, editor, spreadsheet).

### Evidence (live, tauri-pilot, debug build)

Synthetic `KeyboardEvent`s via `eval` (plain DOM listeners, no `isTrusted`
check); `document.activeElement` inspected after each step:

- Ctrl+T open → `DIV.top-bar` focused; Ctrl+T close → focus back on
  `TEXTAREA.xterm-helper-textarea` (`focusRestored: true`, not body). ✓
- Repeated toggle cycles restore every time. ✓
- Focused the **second** terminal, toggled → restore targeted terminal index 1
  (the correct component, not just "a" terminal). ✓
- Bar open → clicked into the first terminal → closed bar → focus **stayed** on
  the clicked component (already-focused no-op). ✓
- Editor tab (created via the `e` chord): toggled → `[DBG-restore] editor-2` →
  focus back on Monaco's `native-edit-context` inside the editor tab. ✓
- Palette (user's binding is **F1**, not the default ctrl+shift+p): bar+palette
  open → "Toggle top bar" → bar+palette closed, focus restored to the terminal. ✓
- Chord path (`e` → new editor): focus went to the new editor, no restore. ✓

Note: the user's `openCommandPalette` binding is `f1` (settings loaded from the
backend; the on-disk `config.json` has no `shortcuts` key — the backend stores
them separately). Tests must use F1, not Ctrl+Shift+P.

### Files

- `src/platform/topBarFocus.js` (new) — `findFocusedComponentId` (pure).
- `src/platform/topBarFocus.test.js` (new) — 8 unit tests.
- `src/hooks/useFocusManager.js` — `lastFocusedComponentRef`, `focusin`
  listener, re-remember-on-register, `restoreLastFocus`, unregister cleanup.
- `src/App.jsx` — restore on toggle close (Ctrl+T + palette), dep-array update.
- Suite: **178 tests** (was 170); `npm run build:react` clean.

---

## 2026-12-17 — Editor right-click context menu gains the fab-menu options

**Goal** (user request): copy the editor-fab (⋮) toggle-menu options into
Monaco's right-click **editor context menu** — Open, Save, Save As, Open File
location (file-backed tabs only) and Minimap — laid out as:

```
Open File location / Open / Save / Save As   ← on top
──────────────────────────────────────────   ← divider under them
… built-in groups (Share / Rename / Format / Cut-Copy-Paste …)
Minimap                                      ← directly before Command Palette
Command Palette
```

The fab menu itself stays in place (user: "Leave expending menu in place for
now"). "Command Palette" = Monaco's built-in `editor.action.quickCommand` item
(group `z_commands`, order 1), not the app's own Ctrl+Shift+P palette.

### Design

- **Registration via the public `monaco.editor.addEditorAction` API** (not
  `MenuRegistry` directly): it registers a command whose `run(editor, …)`
  receives the **focused-or-active editor** — the same resolution Monaco's own
  Cut/Copy context-menu items use (`clipboard.js` → `getFocusedCodeEditor()`,
  priority 10000) — and appends an EditorContext menu item with the given
  group/order/precondition. Verified against `standaloneEditor.js:107-149` and
  `editorExtensions.js:167-183` (`runEditorCommand`).
- **Per-tab actions need the editor instance.** `addEditorAction` registers ONE
  global command per id, but Save / Save As / Open File location must act on the
  editor the menu was opened in. A module-level registry
  (`src/platform/editorContextMenu.js`) maps **Monaco editor instance → per-tab
  entry** `{ save, saveAs, reveal }`; EditorComponent registers/unregisters its
  entry (keyed on the instance from `onMount`, re-registered when `filePath`
  changes so the Save As rebind stays fresh). The commands look the entry up by
  the editor they receive.
- **Global actions** (Open → `openFileInEditor`, Minimap → `toggleMinimap`) are
  supplied by App.jsx via `setEditorContextMenuGlobalActions` (merged, not
  replaced) and read at click time — so registration order doesn't matter.
- **"Open File location (if applicable)"** uses a **per-editor context key**
  `flexclaudeFileBacked`: EditorComponent creates it with
  `editor.createContextKey(...)` and sets `!!filePath` on mount + on rebind.
  The menu item's `precondition` (bare key → `ContextKeyExpr.has`, truthiness)
  is evaluated against the editor's **scoped** context-key service — the same
  service `createContextKey` writes to (`codeEditorWidget.js:212` scoped
  service; `:224` child instantiation service binds it for contributions, so
  ContextMenuController and `runEditorCommand`'s precondition check both read
  it). Plain in-memory tabs therefore never show the item — mirroring the fab
  menu, which only renders the button when `filePath` is set.
- **Layout via menu groups** (`compareMenuItems`, `menuService.js:293-328`:
  falsy groups last, `'navigation'` first, then lexical `localeCompare`, then
  `order`):
  - File actions in group **`'0_file'`** — `'0'` sorts before every built-in
    group (`'11_share'`, `'1_modification'`, `'9_cutcopypaste'`, `'z_commands'`),
    so they land on top. Orders: reveal 1, open 2, save 3, saveAs 4 (the user's
    listed order).
  - **Divider under them** is automatic: `fillInActions`
    (`menuEntryActionViewItem.js:79-112`) pushes a `Separator` before each new
    non-primary group, so the separator lands after the `'0_file'` group.
  - **Minimap in `'z_commands'` order 0** — the built-in Command Palette group;
    order 0 vs 1 puts Minimap directly before Command Palette with **no
    separator between** (same group).
- **F18 interaction**: the new items use group `'0_file'`/`'z_commands'` and
  `flexclaude.`-prefixed command ids, so the F18 trim filter (drops group
  `'navigation'` + blocklisted navigation ids) never touches them. The actions
  module has a double-registration guard (checks `MenuRegistry.getMenuItems`
  for an existing `flexclaude.editor.open` item) so a dev HMR re-evaluation
  can't append duplicates.

### Files

- **New** `src/platform/editorContextMenu.js` — pure registry + constants
  (command ids, groups, context-key name, `registerEditorContext` /
  `unregisterEditorContext` / `getEditorContext` /
  `setEditorContextMenuGlobalActions` / `getEditorContextMenuGlobalActions`).
  No monaco import → unit-testable (F18 pattern).
- **New** `src/platform/editorContextMenuActions.js` — side-effect module:
  imports monaco + the registry, registers the five items via
  `monaco.editor.addEditorAction` (guarded).
- **New** `src/platform/editorContextMenu.test.js` — 12 tests (registry
  semantics, global-action merge, group-sort invariants, constants).
- **Modified** `src/components/EditorComponent.jsx` — side-effect import of the
  actions module; `fileBackedKeyRef`; two effects (context key create/update;
  registry register/unregister).
- **Modified** `src/App.jsx` — `applyPatch` from `useSettings`; `toggleMinimap`
  callback; effect handing `{ openFile, toggleMinimap }` to the registry.

### Verification

- `npm run test` — **170 tests pass** (12 new).
- `npm run build:react` — Vite production build succeeds (EditorComponent chunk
  builds; no import/syntax errors).
- Monaco internals verified by reading the 0.58.0 source: `addEditorAction`
  option names + `runEditorCommand` editor resolution; `createContextKey` on
  `StandaloneCodeEditor` → scoped service; `ContextKeyExpr.has` truthiness;
  `compareMenuItems` group/order sort; `fillInActions` separator placement.
- **Not yet live-verified** (see HANDOFF next steps): the running instance is a
  release build (pilot is a no-op there) and launching `npm run dev` needs the
  hotkey free.

### Known limits / notes

- The Minimap context-menu item is a plain "Minimap" toggle (no On/Off label or
  checkmark) — `addEditorAction` has no `toggled` support; the editor itself
  shows the minimap state. A checkmark would need manual `MenuRegistry`
  registration + a per-editor context key; deferred as not requested.
- The commands rely on Monaco's focused-editor resolution at click time (same
  as built-in Cut/Copy). If no editor is focused/active the command no-ops
  gracefully (`getEditorContext(undefined)` → undefined).
- The fab menu is untouched and still works (both paths coexist).

---

## 2026-12-17 — Editor tabs show an unsaved-changes star + prompt before closing

**Goal** (user request): the editor tab should show a star/indicator when the
file has **unsaved changes** (the user edited the buffer but hasn't saved), and
closing such a tab should prompt before discarding the changes. This is a **new
feature** — there was no dirty-buffer tracking before. It is deliberately
separate from **F14** (external-change detection), which flags a tab when the
file changes **on disk** after it was opened — a different concept. Both can be
true at once, and F14 must keep working.

### Design

- **Dirty definition (decision record): exact buffer-vs-baseline comparison**,
  not an "edited once" latch. A file-backed tab is dirty when its live buffer
  differs from the content it was loaded from / last saved to. Undoing back to
  the original content therefore **clears** the flag — no false "unsaved
  changes" prompt for a buffer that matches the file again. A null baseline
  (file not loaded yet / read failed) never flags — there is nothing to compare
  against, so a transient "unknown" cannot raise a false "unsaved". Pure
  decision in `src/platform/dirtyBuffer.js` (`isBufferDirty`), unit-tested.
- **Reporting follows the F14 pattern**: EditorComponent owns the buffer and
  reports dirty transitions up via a new `onDirtyChange(editorId, dirty)`
  callback — **transition-only** (a `lastDirtyReportedRef` guard), so a
  keystroke-per-change stream does not churn the parent. App.jsx mirrors it in
  `dirtyRef` (a ref, read synchronously by the close interception) + a
  `dirtyTick` state bumped only on an actual transition, so the tab star
  re-renders. Mirrors `externalChangeRef`/`externalChangeTick` exactly.
- **Dirty clears on**: save (`saveFile` re-baselines to the written buffer),
  Save As (a `filePath`-change effect re-baselines — the buffer was just written
  to the new file; the effect is guarded by `prevFilePathRef` so it never fires
  on mount), and initial load / layout restore (the baseline is seeded from the
  loaded content; `applyLayoutJson` also drops all dirty flags, mirroring F14).
- **Scope: file-backed tabs only.** In-memory tabs are auto-saved to the layout
  (debounced `scheduleSave`, no explicit save), so a dirty indicator is
  meaningless there and a close prompt would be noise — they are excluded
  (`handleEditorChange` only reports dirty when `filePath` is set). The user's
  report was about "unsaved changes in the file".

### Tab star + both-states handling

- `iconFactory` (the tab button's leading content) now renders two independent,
  visually distinct markers: a **blue ●** (`#4fc1ff`, `.editor-tab-dirty-dot`)
  for unsaved changes and the existing **amber ★** (`#e8a33d`, F14) for
  changed-on-disk. A tab that is BOTH shows **both** (wrapped in
  `.editor-tab-indicators`, an inline-flex with a 0.25em gap) — hiding one would
  lose information. Decision: show both, dirty first.
- The F14 star's own styles are unchanged (only wrapped), so F14 is not broken.

### Close prompt

- New `confirmEditorTabClose(node)` picks the confirmation via the pure
  `resolveEditorClosePrompt(dirty, extModified)` (unit-tested): `none` → close
  immediately; `dirty` → unsaved-changes prompt; `external` → F14's
  changed-on-disk prompt (**unchanged**); `both` → a combined prompt that
  mentions both (unsaved changes lead — the user's own work is at risk). A
  dialog failure fails safe (keep the tab open), matching F14.
- Wired into **both** close paths: `handleLayoutAction` (the X button + the
  single-tab-stretch close, which flexlayout routes through `onAction`) and
  `closeActiveTab` (Ctrl+W + the palette "Close tab"). The confirm-redispatch in
  `handleLayoutAction` drops both ref entries before re-dispatching;
  `handleTerminalProcessExit` (the Ctrl+W funnel) drops both as well.

### Edge cases

- Tab closed → both `dirtyRef` and `externalChangeRef` entries dropped
  (`handleTerminalProcessExit` + the `handleLayoutAction` redispatch).
- Layout save/restore → `applyLayoutJson` drops all dirty flags; the restored
  file-backed editors re-read their files (the layout stores only `filePath` for
  them — `buildLayoutJson` skips content for file-backed tabs) and start clean.
- Save As → dirty clears (the `filePath`-change effect re-baselines).
- The star re-renders on dirty transitions via the `dirtyTick` bump (F14
  pattern; flexlayout has no memo/PureComponent/shouldComponentUpdate, so the
  App re-render refreshes the tab buttons and re-invokes `iconFactory`, whose
  stable closure reads the fresh refs).

### Evidence

- `npm run test`: **158 passed** (147 baseline + **11 new** in
  `src/platform/dirtyBuffer.test.js` — `isBufferDirty` exact comparison incl.
  undo-back-to-original + null-baseline-never-flags + empty-string-is-a-real-
  baseline; `resolveEditorClosePrompt` all four flag combinations). 11 test
  files now (was 10).
- `npx vite build`: clean — only the pre-existing >500 kB chunk-size warnings,
  `✓ built in 20.88s`.
- **Live end-to-end verification not run** (open a file, edit, confirm the ●
  appears on the tab; close the tab, confirm the unsaved-changes prompt): the
  user's packaged Electron app owns the global `` Alt+` `` hotkey (the Tauri app
  treats quake-registration failure as fatal, exit 1). Live check is the natural
  next step, blocked while the Electron app runs. The renderer-side logic is
  covered by the unit tests + build above.

### Known limitation (narrow, pre-existing architecture — not introduced here)

- **Preset apply (F10) with a dirty file tab**: `applyLayoutJson` drops the
  dirty flags, but a *reused* editor instance (same tab id + same `filePath`)
  keeps its buffer (the `loadedRef` guard skips the re-read) and does not
  re-report — so the star could clear while the buffer is still dirty. This is
  narrow (preset apply is rare and would have to reuse the exact file tab) and
  stems from the pre-existing buffer-preservation-across-preset-apply behaviour
  (which also applies to F14's mtime baseline). Left as-is; worth a follow-up if
  preset apply + dirty tabs ever matter.

---

## 2026-12-17 — App launch now focuses the first visible component

**Goal** (user request): on app launch nothing was focused — the browser left
focus on the body, so the user had to click into a component before typing.
Expected: app launch focuses the first visible component in the layout. This is
a **deliberate-behavior change, not a regression**: the old code intentionally
avoided launch focus ("Restored layouts (app start, preset apply) never mark,
so they keep whatever focus the browser gives — no focus stealing" — the F21
comment in `useFocusManager.js`). The user now wants launch focus; preset apply
and layout swaps must keep the old no-steal behaviour.

### Design

- **New `focusFirstVisible()` in `useFocusManager`**: retries via
  `requestAnimationFrame` until `getVisibleComponents()` is non-empty, then
  calls `focusComponent(visible[0])`. Components register asynchronously over
  several frames (terminal on xterm `isReady`, editor on Monaco ready,
  spreadsheet on mount; flexlayout's `tabEnableRenderOnDemand` mounts only each
  tabset's selected tab), so the visible list is empty for the first few frames.
  **Retry budget: 60 frames (~1 s at 60 fps)** — generous for cold xterm/Monaco
  init. If nothing registers within the window (empty layout, or a layout swap
  mid-window unregisters everything) it is a **silent no-op** — an empty layout
  is not an error, so no warn.
- **Focus-stealing guard**: before focusing, `shouldTakeInitialFocus(document.activeElement, document.body)`
  must be true — i.e. focus is still on the body/null. If the user already
  clicked into a component or opened the top bar during the retry window, the
  launch focus stands down.
- **Launch-only scope**: App.jsx fires it **once**, keyed on the first non-null
  model, via `initialFocusDoneRef`. F10 preset apply goes through the same
  `applyLayoutJson` → `setModel`, but the flag is already true by then, so
  preset apply / layout swaps never re-trigger launch focus (no focus stealing).
- **New pure module `src/platform/initialFocus.js`** (project convention: pure
  decisions in `src/platform/`, node-testable): `shouldTakeInitialFocus(activeEl, bodyEl)`
  — true when `activeEl` is null/undefined or the body (focus untouched); false
  otherwise (user moved focus). `document.body` is passed in (not read inside)
  so the helper stays pure and node-testable.

### Wiring

- `useFocusManager` returns `focusFirstVisible`; the F21 `pendingFocusRef`
  comment updated (restored layouts no longer "keep whatever focus the browser
  gives" at app start — launch uses the one-shot `focusFirstVisible`; preset
  apply still doesn't mark).
- App.jsx: destructures `focusFirstVisible`, adds `initialFocusDoneRef`, and a
  `useEffect` on `[model, focusFirstVisible]` that fires once when the model
  first becomes non-null.

### Edge cases

- **Empty layout** (no visible components) → retry budget exhausts, silent
  no-op, no warn.
- **First visible component's focusFunction fails** → the existing
  `focusComponent` rAF retry + `console.warn` covers it (reused, nothing new).
- **User interacts during the retry window** → `shouldTakeInitialFocus` returns
  false → stand down (no focus stealing).
- **Preset apply / layout swap** → `initialFocusDoneRef` already true → no
  re-trigger.

### Evidence

- `npm run test`: **147 passed** (140 baseline + **7 new** in
  `src/platform/initialFocus.test.js` — the pure `shouldTakeInitialFocus`
  decision against mock stand-ins: null/undefined/body → true; any other element
  → false; reference (not tagName) comparison; defensive bodyEl-null case).
- `npx vite build`: clean — only the pre-existing >500 kB chunk-size warnings,
  `✓ built in 22.08s`.
- **Live end-to-end verification not run** (launch the app, confirm the first
  terminal/editor gets focus): the user's packaged Electron app owns the global
  `` Alt+` `` hotkey (the Tauri app treats quake-registration failure as fatal,
  exit 1). Live launch check is the natural next step, blocked while the Electron
  app runs. The renderer-side logic is covered by the unit tests + build above.

---

## 2026-12-17 — Clicking a tab now focuses the component inside it

**Goal** (user report): clicking a tab with the mouse selects the tab, but
keyboard focus is lost (falls to the body / stays on the tab button) instead of
moving to the module (component) inside the clicked tab. Expected: clicking a
tab should focus the component inside that tab, so the user can type immediately.
The Ctrl+Tab focus fix and the close-tab focus fix were already good — this
extends the same "focus the component on the tab" behaviour to mouse clicks.

### Investigation — nothing focused the component on the click path

Verified against the vendored flexlayout-react 0.7.15 source
(`node_modules/flexlayout-react/lib/`):

- **Tab click** → `TabButton.onClick` → `layout.doAction(Actions.selectTab(id))`
  → the SELECT_TAB case in `Model.doAction` → `_setSelected(pos)` +
  `_activeTabSet = parent` → `_changeListener(action)` → the app's
  `onModelChange`. **Nothing on this path calls `focusComponent`** — that is the
  bug. (Tab buttons are plain `div`s without `tabindex`, and the mousedown is
  `preventDefault`'d by `DragDrop.startDrag`, so focus never lands on the button
  either — it stays wherever it was, typically the body.)
- **All three selection paths funnel through SELECT_TAB**: a tab-button click,
  the Ctrl+Tab / Ctrl+Shift+Tab cycle (`cycleTab` → `model.doAction`), and the
  command palette's "Jump to" all dispatch `Actions.selectTab` →
  `new Action(SELECT_TAB, { tabNode })`. So `action.data.tabNode` carries the
  tab id, and `handleModelChange` is the single consumer point.
- **DELETE_TAB does NOT nest a SELECT_TAB**: `TabNode._delete` →
  `TabSetNode._remove` → `adjustSelectedIndex` mutates the selection directly
  (`_setSelected`), no nested action. So the close-focus fix (which focuses the
  revealed tab itself) is not double-focused by a SELECT_TAB hook.

### Design decision — one funnel, not a mouse-specific hook

Two options were considered:

- **(a) Hook the SELECT_TAB model-change path** and remove the now-redundant
  explicit `focusComponent` calls in `cycleTab` and the palette. One consumer
  covers mouse click, Ctrl+Tab and the palette jump; least duplication.
- **(b) A mouse-specific hook** (e.g. in `handleLayoutAction`), keeping the
  explicit calls in `cycleTab` / the palette.

**Chose (a).** All three paths already dispatch the same action, so a single
SELECT_TAB consumer is the cleanest, least-duplication funnel — the same
"one consumer at the model-change point" reasoning as the close-focus fix. The
explicit `focusComponent` calls in `cycleTab` and the palette become redundant
(the hook fires for them too) and were removed; keeping them would focus twice.

### Fix

- **New pure module `src/platform/tabFocus.js`** (project convention: pure
  decisions in `src/platform/`, node-testable — like `closeFocus.js` /
  `focusTabset.js`):
  - `resolveTabFocusTarget(model, action)` → the tab id to focus from a
    SELECT_TAB action (`action.data.tabNode`), or `null` when there is nothing
    to focus (no model/action, no tab id, or the id does not resolve to a real
    tab node — defensive).
  - `isComponentFocused(component, activeEl)` → true when the component's
    registered root already contains the focused element (the already-focused
    no-op decision).
- **App.jsx wiring**:
  - `handleModelChange` gains a SELECT_TAB branch: resolve the target, then
    `focusComponent(targetId)` (reuses the Ctrl+Tab machinery — first visit via
    the `requestFocus` mark, revisit via the rAF retry). Falls through to the
    existing save/revision bump (the selection is part of the serialized layout).
  - `cycleTab` and the palette "Jump to" no longer call `focusComponent`
    themselves (the hook covers them; calling it too would focus twice).
- **`useFocusManager.js`**:
  - `registerFocusable` gains an optional 4th arg `rootElement` (the component's
    container ref), stored on the focusable entry. Backward compatible — without
    it the already-focused check simply never fires.
  - `focusComponent`'s retry loop gains an **already-focused guard**: if the
    component's root already contains `document.activeElement`, it has focus —
    no-op (don't re-focus / don't steal) instead of burning the retry loop and
    ending in a "never took focus" warn.
- **Terminal / Editor / Spreadsheet components** pass their container ref as the
  4th arg to `registerFocusable` (EditorComponent gained a `containerRef` on its
  `.editor-container` div — `editorRef` holds the Monaco *instance*, not a DOM
  node).

### Edge cases

- **Clicking the tab of the component you are already in** → the containment
  guard no-ops (focus stays, no re-focus / no steal). Without the guard,
  `focus()` is a no-op, `activeElement` never moves, and the retry loop ends in
  a warn — the guard also removes that pre-existing noise from Ctrl+Tab on a
  single-tab tabset.
- **Clicking a tab in a different tabset** → flexlayout sets `_activeTabSet`
  unconditionally in the SELECT_TAB case, so the Bug-A invariant (active tabset
  follows the selection) holds with **no extra wiring**; pinned by an
  integration test.
- **First-visit tabs** (component not yet mounted) → `focusComponent`'s
  `requestFocus` mark handles it (unchanged from the Ctrl+Tab fix).
- **No regressions**: the F21 alt+arrow cycle (`focusNext`/`focusPrevious`) does
  not use `focusComponent` and is untouched; the close-focus fix is untouched
  (DELETE_TAB does not nest SELECT_TAB, verified).

### Evidence

- `npm run test`: **140 passed** (122 baseline + **18 new** in
  `src/platform/tabFocus.test.js` — mock stand-ins for the two pure helpers plus
  real-`Model` integration tests pinning the library facts the fix relies on:
  SELECT_TAB carries the tab id in `action.data.tabNode` and fires even when the
  tab was already selected; SELECT_TAB sets the active tabset; DELETE_TAB does
  not nest SELECT_TAB).
- `npx vite build`: clean — only the pre-existing >500 kB chunk-size warnings,
  `✓ built in ~22s`.
- **Live check not run**: the user's packaged Electron app owns the global
  `` Alt+` `` hotkey (the Tauri app treats quake-registration failure as fatal);
  the renderer-side logic is covered by the unit tests above. A live mouse-click
  check is the natural next verification once the Electron app is quit.

### Decisions / notes

- **Why the single SELECT_TAB funnel over a mouse-specific hook**: all three
  selection paths already dispatch the same action, so one consumer at the
  model-change point is the least-duplication funnel and matches the
  close-focus fix's reasoning. The redundant explicit calls were removed rather
  than left to double-focus.
- **Why the already-focused containment guard**: clicking the tab of the
  component you are in must be a no-op. The guard checks
  `root.contains(document.activeElement)` — true only when the component
  genuinely has focus (a `display:none` element cannot hold focus), so it is
  safe for the revisit-hidden retries (which still work) and for the
  Ctrl+Tab / close-tab paths.
- **DOM-timing logic is not unit-testable** (vitest suite is deliberately
  node-only, `vitest.config.js`): the rAF-retry / `requestFocus`-mark half of
  `focusComponent` and the containment check against `document.activeElement`
  need a DOM. `isComponentFocused` is the pure decision half and is fully
  tested; the rAF orchestration around it is not. Documented per the task's
  allowance.

---

## 2026-12-17 — Closing a tab now focuses the tab revealed in its place

**Goal** (user report): after closing a tab — Ctrl+W or the tab's X button —
keyboard focus was lost (nothing focused / focus fell to the body). Expected:
focus moves to the tab flexlayout reveals/selects when the closed tab goes away.

### How the two close paths funnel (verified against flexlayout-react 0.7.15 source)

Both paths end in `Actions.DELETE_TAB` on the model, and **both funnel through
flexlayout's `onModelChange`** — `Model.doAction` always ends with its change
listener (`model/Model.ts:432-434`), which `Layout` wires to the app's
`onModelChange` prop (`view/Layout.tsx:279,324-329`):

1. **Ctrl+W / context-menu "Close" / PTY exit** → `closeActiveTab()` /
   `handleTerminalProcessExit` → direct `model.doAction(Actions.deleteTab(id))`
   (bypasses `onAction`).
2. **X button** (`view/TabButton.tsx:86`) and the single-tab-stretch close
   (`view/TabSet.tsx:106`) → `layout.doAction` → the app's `onAction` hook
   (`handleLayoutAction`) → `model.doAction`.

So `handleModelChange` (App.jsx) is the single consumer point that covers both
paths — chosen over hooking each close path separately (least duplication).

### What flexlayout does to the selection on DELETE_TAB

`TabNode._delete` → `TabSetNode._remove` → `adjustSelectedIndex`
(`model/Utils.ts:48-69`), then `_tidy`:

- closed tab **was the selection, not last** → selection index stays → the
  **next** tab slides into it and becomes the selection;
- closed tab **was the selection and last** → the **new last** tab is selected;
- closed tab **was NOT the selection** → selection unchanged (or shifts down by
  one to the *same* tab) → focus must **not** move;
- closed tab was the **only** tab → selection becomes -1 and `_tidy` deletes the
  empty tabset (`tabSetEnableDeleteWhenEmpty` defaults true,
  `model/RowNode.ts:370-375`) → nothing revealed → focus must **not** be stolen.

All four behaviours are pinned by unit tests against the **real** flexlayout
`Model` (node-compatible), not just mocks.

### The catch — the node is gone by the time `onModelChange` runs

`doAction` rebuilds the id map (`_updateIdMap`) *before* notifying, so the
deleted tab (and its parent tabset reference) is unreachable from the action's
node id alone. The parent tabset + whether the closed tab was its selection must
therefore be captured **before** the delete runs.

### Fix

- **New pure module `src/platform/closeFocus.js`** (project convention: pure
  decisions in `src/platform/`, node-testable — like `focusTabset.js`):
  - `captureCloseFocusContext(model, tabId)` → `{ tabsetId, wasSelected }` or
    `null` (unknown id / not a tabset child / no model).
  - `resolveCloseFocusTarget(model, ctx)` → the revealed tab's id, or `null`
    when focus must be left alone (no ctx; closed tab was not the selection;
    tabset gone/empty).
- **App.jsx wiring** (44 lines added, no deletions):
  - `closeFocusRef` holds the capture between the two synchronous moments
    around the same `doAction` call.
  - Capture in `handleTerminalProcessExit` (before its `model.doAction`) and in
    `handleLayoutAction`'s DELETE_TAB branch (before flexlayout executes — the
    F14 confirm-redispatch reuses the capture; the native dialog blocks any
    interleaving action, and every other delete re-captures before its own
    dispatch, so a stale capture from a cancelled confirm is never consumed).
  - Consumer in `handleModelChange` on `DELETE_TAB`: resolve the target, then
    **`focusComponent(targetId)`** (reuses the Ctrl+Tab machinery — handles
    mounted-but-hidden revisits via rAF retry and first visits via the
    `requestFocus` mark) **plus `handleFocusChange(targetId)`** to keep the Bug-A
    invariant (active tabset follows keyboard focus; no-op when the tabset is
    already active, i.e. the Ctrl+W case).

### Timing

`handleModelChange` runs synchronously inside `doAction`, **before** React
commits the selection re-render (`Layout.onModelChange` only *schedules*
`forceUpdate`). `focusComponent` is built for exactly this: the rAF retry loop
waits out the commit (≤5 frames), and the `requestFocus` mark is consumed at
mount. Same mechanism as the proven Ctrl+Tab fix — no new timing logic.

### Edge cases

- **Last tab in a tabset**: tabset deleted by `_tidy` → `getNodeById` misses →
  `null` → no focus steal, no crash. (flexlayout then creates a fresh empty
  tabset in an empty root — untouched.)
- **Non-selected tab closed**: `wasSelected:false` → `null` → focus stays put
  (even if it was in another tabset's component).
- **Tabset with nothing selected** (`selected:-1`): `wasSelected:false` → no-op.
- **Editor vs terminal vs spreadsheet tabs**: identical — the fix works on tab
  ids, and `focusComponent` is component-agnostic (all three register via
  `registerFocusable`).
- **Externally-modified editor tab (F14)**: capture happens before the confirm
  cancel; confirm-redispatch consumes it correctly; cancel leaves a stale
  capture that is never consumed (every delete re-captures first).
- **No regressions**: `cycleTab` (Ctrl+Tab), the F21 alt+arrow cycle, and
  `focusComponent` itself are untouched; the new code only adds behaviour on
  `DELETE_TAB`.

### Evidence

- `npm run test`: **122 passed** (103 baseline + **19 new** in
  `src/platform/closeFocus.test.js` — mock stand-ins for the pure helpers plus
  real-`Model` integration tests for the full capture→delete→resolve flow,
  including the change-listener funnel).
- `npx vite build`: clean — only the pre-existing >500 kB chunk-size warnings,
  `✓ built in ~21s`.
- **Live check not run**: the user's packaged Electron app was running and owns
  the global `` Alt+` `` hotkey; the Tauri app treats quake-registration failure
  as fatal (exit 1 before the window is built), and the user's process was not
  killed (AGENTS.md rule). The renderer-side logic is covered by the unit tests
  above; a live Ctrl+W / X-button check is the natural next verification once
  the Electron app is quit.

### Decisions / notes

- **Why the model-change path over per-path hooks**: one consumer covers both
  close paths (and any future `DELETE_TAB` dispatcher) with a single resolve +
  focus call; per-path hooks would duplicate the decision and miss paths like
  the PTY-exit toast close.
- **Why a ref for the capture**: capture and consumption are two synchronous
  moments around the same `doAction` call; `onModelChange` only receives
  `(model, action)`, so there is no other channel. The ref is cleared on
  consumption.
- **DOM-timing logic is not unit-testable** (vitest suite is deliberately
  node-only, `vitest.config.js`): the rAF-retry / `requestFocus`-mark half of
  the fix lives in `useFocusManager.focusComponent` and needs a DOM. It is
  unchanged from the Ctrl+Tab fix and proven there; the new pure decision logic
  is fully tested. Documented per the task's allowance.

---

## 2026-12-17 — Ctrl+Tab now focuses the component on the target tab

**Goal** (user request, verbatim): *"When tab is being changed (with ctrl tab) -
whatever module is on a tab being switched to should be focused."* Ctrl+Tab /
Ctrl+Shift+Tab (F23) switched the tab but left the component on the newly
selected tab (terminal / editor / spreadsheet) unfocused — the user had to focus
it manually.

### Root cause — the target component is not focusable when `selectTab` runs

`cycleTab` (App.jsx) dispatched `Actions.selectTab(targetId)` and nothing else;
selecting a tab never moves DOM focus. The obvious fix — "call the component's
focus function after `selectTab`" — does **not** work, for two reasons verified
against the vendored flexlayout-react 0.7.15 source (`node_modules/flexlayout-react/src/`):

1. **Lazy mount, then keep-mounted-hidden.** `tabEnableRenderOnDemand` defaults
   to `true` (`model/Model.ts:75`). `view/Tab.tsx` renders a tab's component only
   once it has been selected: `renderComponent` state starts as
   `!enableRenderOnDemand || selected` and a `useLayoutEffect` flips it to `true`
   when `selected` arrives — **and never resets it**. So:
   - **First visit**: the component is **not mounted** → never registered with
     `useFocusManager` → there is no focus function to call.
   - **Revisit**: the component **is mounted but hidden** — `hideElement`
     (`view/Utils.tsx:60`) puts `display:none` on unselected tabs
     (`enableUseVisibility` defaults to `false`, `Model.ts:59`). `.focus()` on a
     `display:none` element is a **no-op**.
2. **React has not committed the re-render yet.** `model.doAction(selectTab)` →
   flexlayout `Layout.onModelChange` → `forceUpdate()` (`view/Layout.tsx:325`),
   which React 18 **schedules** (default lane → Scheduler/MessageChannel), it is
   not synchronous. A focus call issued right after `doAction` runs against the
   **pre-commit DOM**: the target element is still hidden (revisit) or absent
   (first visit).

So in **both** cases the component cannot be focused at the moment `selectTab`
returns. (The active tabset is already correct — `SELECT_TAB` sets
`_activeTabSet`, `Model.ts:370` — so no Bug-A-style sync is needed here.)

### Fix — `focusComponent` in `useFocusManager`, deferred across frames

New `focusComponent(componentId)` (returned by the hook) tells the two cases
apart and waits out the commit:

- **Not registered** (first visit): delegate to the existing **F21 `requestFocus`
  mark**. `registerFocusable` consumes it when the component mounts — by then it
  is the selected (visible) tab, so the focus lands. No new mechanism; the same
  path newly created components already use, and `unregisterFocusable` still
  drops the mark if the component goes away first.
- **Already registered** (revisit): call the registered focus function on the
  next `requestAnimationFrame`, **retrying while `document.activeElement` does
  not move** (up to `MAX_ATTEMPTS = 5`). A non-moving activeElement means the
  element is still hidden (React has not committed); once it moves, focus has
  landed and `currentFocusIndex` is advanced — **only then**, so the alt+arrow
  cycle never starts from a component that is not focused. A `console.warn`
  fires if focus never takes (diagnosable, not silent).

`cycleTab` calls `focusComponent(targetId)` right after `selectTab`. It
deliberately does **not** fire `onFocusChange` — `SELECT_TAB` already set the
active tabset, so a sync dispatch would be redundant.

**No focus stealing on startup / layout restore**: `focusComponent` is only
called from the two explicit user actions below. Layout restore
(`applyLayoutJson` → `Model.fromJson`) never dispatches `SELECT_TAB` and never
calls `focusComponent`; restored components keep the F21 behaviour (no mark → no
focus grab).

### Extended beyond Ctrl+Tab (explicitly, per the task's allowance)

- **Command-palette "Jump to: …"** entries now also call `focusComponent(id)`
  after `selectTab(id)` — the same one-line extension, equally safe: the palette
  runs `onClose()` **before** `command.run()` (`CommandPalette.jsx:49-52`), so
  there is no palette input to steal focus back from.
- **Mouse-click tab switching is NOT changed.** It is handled inside flexlayout
  (the tab-button click dispatches `SELECT_TAB` internally); hooking it would
  mean intercepting `onModelChange` for every `SELECT_TAB` — more invasive, and
  it would double-fire with the two paths above. Click-to-select-without-
  focusing-the-content is also standard tab behaviour, so it is left as-is.

### Evidence

- `npm run test`: **103 passed** (baseline unchanged — no regressions).
- `npx vite build`: clean — only the pre-existing >500 kB chunk-size warnings
  (Spreadsheet / Editor / Terminal components), `✓ built in ~20s`.
- flexlayout behaviour verified against the vendored source (file:line refs
  above), not assumed.

### Decisions / notes

- **Why rAF-retry instead of `flushSync` or a single rAF**: `flushSync` does not
  reliably flush flexlayout's Scheduler-scheduled `forceUpdate` (a default-lane
  update, not sync-lane), and a **single** rAF can fire *before* the
  MessageChannel task carrying React's re-render (the browser may run a rendering
  step between the keydown task and the scheduled task). The retry loop is robust
  to both orderings and to a delayed commit; 5 frames (~80 ms) is ample margin
  for a re-render that normally lands within 1–2.
- **Why the `document.activeElement` check**: it is the only synchronous signal
  that focus actually landed (a `.focus()` on a hidden element is a silent
  no-op). It cannot false-positive here: while the target is still hidden, the
  previous tab's element is not yet `display:none`, so nothing else moves
  activeElement; and the target element cannot already be activeElement (it was
  blurred when its tab was hidden).
- **No new unit tests**: the fix is imperative DOM-timing logic (rAF,
  `document.activeElement`, refs). The vitest suite is deliberately node-only
  ("Pure logic only — no DOM", `vitest.config.js`), and there is no new *pure*
  helper worth extracting — the registration check and the retry counter are
  trivial one-liners, and wrapping the rAF loop in a dependency-injected function
  purely for coverage would make the real code harder to read without testing
  anything real. The fix is therefore verified by the unchanged 103-test
  baseline + clean build + the source-level timing analysis above. A live
  tauri-pilot check (Ctrl+Tab → confirm the terminal/editor/spreadsheet takes
  focus) is the recommended end-to-end confirmation but was **not** run (the
  user's app may be running; task said not to disrupt it).

---

## 2026-12-17 — Bug fixes: new-tab targeting after keyboard focus (A) + top-bar close after chord (B)

**Goal**: fix two renderer bugs reported after F20/F23 landed:

- **Bug A** — after moving focus into a terminal in another tabset with alt+arrows
  (the F23 component-focus cycle), a new terminal/editor/spreadsheet/split lands in
  the **wrong** tabset (the last mouse-clicked one, not the focused one).
  Mouse-clicking the target tabset first works correctly.
- **Bug B** — after a top-bar chord action (Ctrl+T shows+focuses the bar, then
  T/E/S/D/O/P), the top bar **stays open**; it should close after the action runs.

### Root cause (Bug A) — confirmed in flexlayout-react 0.7.15

flexlayout tracks an "active tabset" (`Model._activeTabSet`) that is updated
**only by mouse-driven actions**:

- `SELECT_TAB` — a tab-button click (also sets the active tabset),
- `SET_ACTIVE_TABSET` — a mousedown inside a tab's content or on its tab strip
  (`Tab.onMouseDown` / `TabSet.onMouseDown`, `lib/view/`),
- `MAXIMIZE_TOGGLE`.

The F23 component-focus cycle (`useFocusManager.focusNext/Previous`) moves focus
with a programmatic `element.focus()`, which fires **none** of those handlers. So
after alt+arrows move focus into another tabset the active tabset is stale (still
the last mouse-clicked one). Every "add to active tabset" path —
`addNewTerminal`/`addNewEditor`/`addNewSpreadsheet` (`layoutRef.addTabToActiveTabSet`),
`addSplitTerminal` (`model.getActiveTabset()`) — plus `getActiveTerminalCwd`,
Ctrl+W, Ctrl+S and Ctrl+Tab cycling then target the wrong part. A mouse click on
the target tabset works because the click updates the active tabset.

The active tabset is **runtime state, not serialised**: `Model.toJson()` emits
`{global, borders, layout}` only, so it is never persisted (and a layout restore
never carries it).

### Fix (Bug A) — keep the active tabset in sync with keyboard focus

The task hypothesis was to re-point the add paths at "the tabset holding DOM
focus". **Decision: a different, smaller fix.** flexlayout exposes no node-id DOM
attribute (only index-based `data-layout-path`), so a DOM→node mapping would be
fragile and would still leave mouse-click staleness. Instead the fix keeps
flexlayout's own active tabset honest — one source of truth, no add-path changes:

- `useFocusManager` gains an `onFocusChange(componentId)` option, fired after the
  cycle successfully focuses a component (held in a ref so `focusNext`/
  `focusPrevious` don't churn their dep arrays).
- App.jsx's `handleFocusChange` resolves the focused component's tabset with the
  pure `resolveFocusTabsetSync` (new `src/platform/focusTabset.js`) and, when it
  differs from the current active tabset, dispatches
  `Actions.setActiveTabset(tabset.getId())`.
- Mouse behaviour is untouched (flexlayout already updates the active tabset on
  click), so the active tabset always reflects the last interaction — keyboard or
  mouse. Every consumer of it (add paths, split, cwd inheritance, Ctrl+W/S,
  Ctrl+Tab cycling) now targets the focused part consistently.
- `handleModelChange` skips the layout save + revision bump for `SET_ACTIVE_TABSET`
  (focus state, not a layout change, and not serialised) so the per-focus-change
  sync doesn't write the layout on every alt+arrow.

**cwd inheritance** (`getActiveTerminalCwd`) needs no separate change — it reads
`model.getActiveTabset()`, which is now synced, so a new terminal inherits the cwd
of the terminal in the *focused* tabset.

**Known gap (accepted, not a regression)**: focus moved by the browser's own Tab
key (not the alt+arrow cycle) is not synced — it is outside the reported repro and
would need the DOM→node mapping this fix deliberately avoids.

### Fix (Bug B) — close the top bar after every chord action

In App.jsx's chord keydown block, `setIsTopBarVisible(false)` now runs after
`chordActionsRef.current[chordAction]?.()`. **Decision**: close after *every*
chord, not just the ones that add a tab — the bar is a transient launcher
(menu-like), so it should never linger after a keyboard action. Focus ends up
somewhere sensible for all six chords: the add paths `requestFocus` the new
component; the settings/palette chords focus their own modal/input (which mount in
the same re-render that unmounts the bar).

### Files changed

- `src/platform/focusTabset.js` (new): `resolveFocusTabsetSync` — pure decision
  (focused component → tabset to activate, or null when there is nothing to do).
- `src/platform/focusTabset.test.js` (new): 12 tests — a mock-model decision table
  plus 4 integration tests against the real flexlayout `Model` (node→tabset
  mapping via `getParent`/`getType`/`getId`).
- `src/hooks/useFocusManager.js`: `onFocusChange` option + ref; fired in
  `focusNext`/`focusPrevious` after a successful focus.
- `src/App.jsx`: `handleFocusChange` wired into `useFocusManager`;
  `setIsTopBarVisible(false)` after the chord action; `handleModelChange` skips
  `SET_ACTIVE_TABSET`.

### Tests

- `npm run test`: **103 passed** (91 baseline + 12 new in focusTabset.test.js).
- `npx vite build`: succeeds (only the pre-existing chunk-size warnings).
- No Rust change; `cargo test` unaffected. Renderer-only fix, `src-tauri` untouched.

---

## 2026-12-17 — F20: chord-style shortcuts while the top bar is focused

**Goal**: Ctrl+T opens *and focuses* the top bar; while the top bar has focus,
single unmodified "chord" keys trigger actions (e.g. `T` = new terminal). Extends
the keyboard-shortcut system (D23).

### Mechanism

- **Top-bar-focused context**: the TopBar root is focusable (`tabIndex={-1}`) and
  focuses itself on mount (via a `containerRef` owned by App). Ctrl+T shows the bar
  → it mounts → it takes focus → the chord context is active. Focus stays until the
  user clicks/tabs elsewhere. Ctrl+T's existing show/hide toggle is unchanged.
- **Chord handling**: App.jsx's capture-phase keydown handler checks
  `topBarRef.current.contains(document.activeElement)` (and that the active element
  is not a text entry — `isTextEntryTarget`) before the modifier bindings. A chord
  is a **bare key** (no ctrl/shift/alt/meta) in `TOPBAR_CHORDS`; on a match it runs
  the mapped action and returns. Because chords are bare keys they can never collide
  with the modifier bindings, and keys the top bar needs (Escape, arrows, Enter on a
  focused button) are not chords and pass through untouched.
- **Fixed, not rebindable** (decision): chords are a context mode rather than
  app-wide bindings, so they live in `TOPBAR_CHORDS` (platform/shortcuts.js) outside
  `SHORTCUT_ACTIONS`/`DEFAULT_SHORTCUTS`/the settings UI.
- Chord actions are wired through a `chordActionsRef` (assigned each render after
  the handlers exist) so the keydown effect — defined earlier in the file — avoids a
  TDZ dep-array reference.

### Chord map (fixed)

| Key | Action |
|---|---|
| `T` | New terminal (spec anchor) |
| `E` | New editor |
| `S` | New spreadsheet |
| `D` | Split terminal |
| `O` | Open settings |
| `P` | Open command palette |

Covers the top bar's actions (terminal/editor/spreadsheet/settings) plus split and
the palette. No chord for "close window" (too dangerous as a single key).
Escape/arrows/Enter are deliberately not chords.

### Files changed

- `src/platform/shortcuts.js`: `TOPBAR_CHORDS`, `CHORD_ACTIONS`, `matchesChord`.
- `src/components/TopBar.jsx`: focusable root (`tabIndex={-1}`, `containerRef`),
  self-focus on mount.
- `src/App.jsx`: `topBarRef`, `isTextEntryTarget`, chord block in the keydown
  handler, `chordActionsRef` wiring, `containerRef` prop to TopBar.
- `src/platform/shortcuts.test.js`: matchesChord tests (bare-key match, modifier
  rejection, top-bar keys pass through, no collision with default bindings).

### Tests

- `npm run test`: **91 passed** (78 baseline + 13 new in shortcuts.test.js: 24 → 37).
- `cargo test`: 78 passed (unchanged by F20 — no Rust change for chords).
- `npx vite build`: succeeds.

---

## 2026-12-17 — F23: tab navigation within the focused layout part (tabset)

**Goal**: Ctrl+Tab / Ctrl+Shift+Tab cycle the selected tab **within the focused
tabset only** — scoped to that part, never jumping across tabsets or layout parts.
Extends the keyboard-shortcut system (D23).

### Binding reconciliation (decision)

`focusNext` (ctrl+tab) / `focusPrevious` (ctrl+shift+tab) already moved focus
between *components* globally (`useFocusManager`). F23's default (Ctrl+Shift+Tab)
collided with `focusPrevious`. **Chose option (b): distinct tab-nav actions +
rebind** — keep the component-focus cycle (a separate feature) and give tab
navigation its own actions:

- `tabNext` = `ctrl+tab`, `tabPrevious` = `ctrl+shift+tab` (new; the tab keys now
  cycle tabs within the focused tabset).
- `focusNext` → `alt+arrowright`, `focusPrevious` → `alt+arrowleft` (component
  focus cycle rebinds; behaviour unchanged).

Rationale: the tab keys match browser/multiplexer convention for *tabs*, and F23
wants Ctrl+Shift+Tab for tab cycling; moving component focus to alt+arrows keeps
both. The conflict finder stays honest — all defaults mutually distinct
(regression-tested).

**Migration**: a stored document carrying the pre-F23 defaults for *both* focus
bindings (user never customised them) would now collide with the new tab defaults,
so `Settings::normalize()` rebinds the focus cycle to alt+arrows. Idempotent; a
user who customised either binding is left untouched. (A user who deliberately set
both to exactly the old values is indistinguishable and gets migrated — they can
rebind in Settings.)

### Mechanism

- `cycleTab(delta)` (App.jsx): reads `model.getActiveTabset()` — flexlayout's own
  active-tabset tracking (a tab click dispatches SELECT_TAB which sets
  `_activeTabSet`; a mousedown inside a tab's content dispatches SET_ACTIVE_TABSET),
  so "focused part" = the part the user last interacted with. Computes the next
  index with the pure `cycleTabIndex(current, total, delta)` (wraps), then dispatches
  `Actions.selectTab(targetId)` — the same action a tab click uses, which keeps the
  tabset active. The result indexes the tabset's own children, so the cycle cannot
  escape it.
- `cycleTabIndex` (platform/shortcuts.js): pure index math, unit-tested (forward/
  back wrap, single tab, nothing selected, stale index, empty tabset).
- Keydown branches in App.jsx's capture handler; `useFocusManager` keeps alt+arrows
  for component focus (distinct bindings — no collision).

### Files changed

- `src/platform/shortcuts.js`: tabNext/tabPrevious actions + defaults; focusNext/
  focusPrevious rebind; `cycleTabIndex`.
- `src-tauri/src/settings.rs`: `tab_next`/`tab_previous` fields + defaults; patch
  cases; migration in `normalize()`; updated + new tests.
- `src/App.jsx`: `cycleTab`, tabNext/tabPrevious keydown branches.
- `src/platform/shortcuts.test.js`: cycleTabIndex tests + default-distinctness guard.

### Tests

- `cargo test`: **78 passed** (76 baseline + 2 new: `f23_tab_shortcut_keys_patch_and_validate`,
  `f23_migration_rebinds_stale_focus_defaults`), 3 ignored.
- `npm run test`: 91 passed (shared count — see F20 entry).
- `npx vite build`: succeeds.

---

## 2026-12-17 — F16: pwd (cwd) tracing across all known shells

**Goal**: every built-in shell (`cmd`, `powershell`/pwsh 7+, `wps`/Windows
PowerShell 5.1, `wsl`) reports its current working directory, so
`get_terminal_cwd` returns a cwd for all of them and split/new tabs can inherit
it. Custom shells (`custom-N`) stay hook-less (cwd unknown) per F11. The
Electron app has **no** pwd tracing — this is a new feature, not a port.

### Mechanism per shell

All hooks emit **OSC 7** (`ESC ] 7 ; file://<host>/<path> BEL|ST`) — the standard
cwd-reporting escape — which the existing `Osc7Scanner` (F1) parses.
`shells::with_cwd_hook(shell, inherited_cwd)` builds the per-shell args:

- **powershell / wps** (unchanged from F1): `-Command` + a prompt wrapper that
  emits OSC 7 before each prompt.
- **cmd** (new): `cmd /k "if defined PROMPT (prompt $e]7;file:///$p$e\%PROMPT%)
  else (prompt $e]7;file:///$p$e\$p$g)"`. `$e` = ESC, `$p` = current drive+path
  (backslashes), `$g` = `>`; `$e\` is the ST terminator. The `if defined PROMPT`
  guard **preserves a user-set prompt**: if `PROMPT` is defined (by the user or
  an AutoRun tool) the hook chains to it via `%PROMPT%` (expanded at parse time)
  instead of clobbering it; the else branch reproduces the default `$p$g`. The
  hook contains no `"` chars, so cmd's `/k` quote-stripping can't interfere.
  `$p` yields backslash paths → the scanner normalises them (below); UNC stays
  rejected.
- **wsl** (new): `wsl.exe -e bash -c '<hook>'` where the hook is
  `__fc_osc7() { printf '\033]7;file://%s\007' "$PWD"; }; export -f __fc_osc7;
  PROMPT_COMMAND=__fc_osc7; export PROMPT_COMMAND; exec -l bash`. **Force bash**
  (not `$SHELL` — unreliable, reports `sh` on this machine). `export -f` is
  required (else the child bash errors `command not found`). bash imports
  `PROMPT_COMMAND` from the environment (verified, even with `--norc`) and it
  fires in the interactive login shell reached via `exec -l bash`. The reported
  cwd is a **Linux path** (e.g. `/mnt/c/Users/chm2`, `/home/user`).
- **custom-N**: no hook (cwd unknown), per F11.

### WSL cwd inheritance

A split off a WSL terminal should start in that terminal's Linux path.
`with_cwd_hook` prepends `cd -- '<path>' 2>/dev/null; ` inside the hook when
`inherited_cwd` is `Some(p)` and `shells::wsl_cwd_is_safe(p)`. Chose `cd` inside
the hook over `wsl.exe --cd <path>` for version-independence and graceful
fallback (a stale path falls back to the default cwd instead of erroring).
`wsl_cwd_is_safe` requires: non-empty, starts with `/`, length ≤ 4096, and free
of `'`, `"`, `` ` ``, `$`, `\` and control chars (denylist — the path is
single-quoted in the hook, so these could break out / inject).

`spawn()` bakes the Linux cwd into the hook and passes `None` to `cmd.cwd` for
`/`-prefixed cwds (a Linux path is meaningless as a Windows process cwd).
`create_terminal` forwards a `/`-prefixed cwd only when `shell.id == "wsl"` and
the path is safe; Windows cwds still go through the `is_dir()` filter.

### Scanner extension (`parse_osc7_payload`)

The F1 scanner accepted only `file://<empty-host>/<unix-path>`. Extended to:

- **Windows drive paths with backslashes** (`file:///C:\Users\test`): detected
  via `bytes[1] == b':'` and `bytes[2]` being `/` or `\`; backslashes normalised
  to `/` → `C:/Users/test`.
- **Unix paths whose leading slash was consumed** (`file:///home/user` → after
  stripping `file://` the remainder starts with `home`): the leading `/` is
  restored → `/home/user`.
- Still rejected: non-empty hosts (remote), UNC (`file://\\server\share`), empty
  paths.

### Verification (live, on this machine)

Three `#[ignore]`d live tests in `session.rs` (`capture_pty_output` spawns a
real shell under ConPTY, captures output for a fixed settle, kills the child +
drops the master, then runs the bytes through `Osc7Scanner`). Run with
`cargo test -- --ignored`:

- **cmd** (`f16_live_cmd_emits_osc7`): passes **with `/D`** (disables registry
  AutoRun). Captured `ESC]7;file:///C:\Users\chm2 ESC\` + default prompt
  `C:\Users\chm2>` — backslash payload, ST-terminated, prompt preserved.
  **Clink caveat**: this machine autoruns Clink, which replaces the prompt, so
  the hook's OSC 7 does not appear under Clink (cmd cwd degrades gracefully to
  unknown). The app does **not** pass `/D` (that would strip the user's
  AutoRun/Clink); on Clink machines cmd cwd is unknown. The mechanism itself is
  verified correct on a clean cmd.
- **wsl** (`f16_live_wsl_emits_osc7`): passes end-to-end. Captured
  `ESC]7;file:///mnt/c/Users/chm2 BEL` — Linux path, BEL-terminated, scanner
  parses it.
- **wsl inheritance** (`f16_live_wsl_inherits_cwd`): passes.
  `with_cwd_hook(wsl, Some("/tmp"))` → the new shell starts in `/tmp` and
  reports it.

Empirical findings that shaped the design (from exploration): `$SHELL`
unreliable; bash imports `PROMPT_COMMAND` from env; `export -f` required;
Windows cmd `>` redirect mangles the OSC prefix (capture inside WSL instead);
`wsl.exe --cd` works but falls back to `/` on an invalid path; wsl.exe starts
with PWD = the translated Windows cwd.

### Tests

- `cargo test`: **76 passed** (baseline 71; +5 pure-logic: `wsl_cwd_safety`,
  `with_cwd_hook_per_shell`, `with_cwd_hook_wsl_inherits_cwd`,
  `osc7_normalises_cmd_backslash_paths`, `osc7_accepts_unix_paths`;
  `osc7_rejects_remote_hosts_and_unix_paths` split into
  `osc7_rejects_remote_hosts` + the two accept tests), **3 ignored** (live).
- `npm run test`: **78 passed** (unchanged — no frontend change; the renderer
  already passes the cwd string through).
- `npx vite build`: succeeds (chunk-size warnings pre-existing).

### Files changed

- `src-tauri/src/shells.rs`: `CMD_CWD_HOOK` / `WSL_CWD_HOOK` consts,
  `wsl_cwd_is_safe`, `with_cwd_hook(shell, inherited_cwd)`, updated CWD_HOOK
  doc, 3 unit tests.
- `src-tauri/src/pty/session.rs`: extended `parse_osc7_payload` + docs,
  `spawn()` wires `with_cwd_hook` + Linux-cwd handling, scanner tests, 3
  `#[ignore]`d live tests + `capture_pty_output` helper.
- `src-tauri/src/commands/terminal.rs`: `create_terminal` cwd filter (Linux cwd
  only for wsl + safe), `get_terminal_cwd` doc.

---

## 2026-12-17 — F14: modified-file protection in the editor (external-change detection)

**Scope (confirmed by user 2026-12-17): external change detection only** — no
dirty-buffer / unsaved-edit tracking. When a file opened from disk (F9 "open
file in editor", or bound via Save As — the tab config carries `filePath`)
changes on disk after it was opened, the app (1) shows a star on the tab title
("this file changed on disk; my buffer is stale") and (2) asks before closing
the tab, so a stale view is never silently discarded. If the user cancels, the
tab stays open.

### Detection mechanism — mtime polling

- **New Tauri command `get_file_mtime(path)`** (`src-tauri/src/commands/files.rs`,
  registered in `lib.rs` next to `reveal_file_in_explorer`): returns
  `{success:true, mtimeMs}` — the file's last-modified time in **milliseconds
  since the UNIX epoch** — or `{success:false, error}`. Guards mirror
  `read_text_file`: non-empty (trimmed) path, stat-checked to an existing
  regular file. Extracted into a `file_mtime_ms(path)` helper so the guard +
  the mtime read are unit-testable.
- **Renderer**: `electronAPICompat.js` exposes `getFileMtime(path)`.
- **Pure logic** in a new module `src/platform/fileChangeDetection.js`:
  `isExternallyModified(baselineMtimeMs, currentMtimeMs)` returns `false` if
  either side is not a finite number (unknown → never flags), else
  `baseline !== current`. Plus `MTIME_POLL_INTERVAL_MS = 3000`.
- **Per-tab polling** in `EditorComponent.jsx`: on mount (and again whenever
  `filePath` changes — the Save As binding) the component records the file's
  current mtime as the **baseline** (the buffer's source of truth), then polls
  every 3 s. A mtime that diverges from the baseline means the file changed on
  disk → `onExternalChange(editorId, true)`; back to baseline → `false`. A
  failed stat (file deleted / unreadable) is "unknown" and never flags. The
  interval is cleared on unmount / `filePath` change.
- **Lifecycle (documented decision)**: the flag is **reactive** — recomputed
  each poll from baseline vs current. The app's own **Save re-records the
  baseline** (after a successful write) and clears the star, so its write never
  reads as an external change and the buffer == file again. The star stays until
  the baseline is re-recorded (save / Save As rebind), the tab closes, or the
  layout is swapped. Restored-but-never-selected tabs are not polled (flexlayout
  `tabEnableRenderOnDemand` default) — they have no buffer to be stale and read
  fresh content on first selection, so per-tab polling on mount is complete.

### Star mechanism — flexlayout `iconFactory`

flexlayout-react 0.7.15 renders the `Layout` prop `iconFactory(node)` as the
tab button's **leading content** (`.flexlayout__tab_button_leading`, before the
name; the button is `display:flex; gap:0.3em`, so the star is auto-separated).
`App.jsx` passes an `iconFactory` that returns a styled `<span>★</span>`
(`.editor-tab-ext-star`, amber `#e8a33d`, tooltip "Changed on disk — the buffer
may be stale") **only** for editor tabs whose id is in `externalChangeRef`;
everything else renders `null`. This does **not** touch the tab name, so the
"name = filename" convention and the F13 rename-disable stay intact. (Chosen
over `node.getClassName()` — that is persisted to the layout JSON and would
leave a stale star after restart — and over `titleFactory`, which would replace
the name.)

State lives in `externalChangeRef` (a ref, so the close interception reads it
synchronously) + an `externalChangeTick` state bumped **only on an actual flag
transition** (so the poll's every-tick `false` calls don't churn re-renders).
`EditorComponent` reports via the stable `handleExternalChange` callback.

### Alert-before-close flow

Two close paths, both intercepted:

1. **Tab close button** — flexlayout routes it through `layout.doAction`, which
   consults the `Layout` prop `onAction`; returning `undefined` **cancels** the
   action. `handleLayoutAction` cancels the close for a flagged editor tab,
   shows the confirmation, and on confirm re-dispatches the same action directly
   on the model (`model.doAction` bypasses `onAction`, so no re-entry).
2. **F3 / palette "Close tab"** — the app's own `closeActiveTab` →
   `handleTerminalProcessExit` → `model.doAction` (not via `onAction`), so
   `closeActiveTab` checks the flag itself and confirms before proceeding.

The confirmation is `@tauri-apps/plugin-dialog`'s `confirm()` (warning kind,
"Close tab" / "Keep open"); **cancel keeps the tab open**. A dialog failure
fails safe (returns false → tab stays open), so a broken dialog can never
silently discard a stale view. `dialog:allow-confirm` added to
`capabilities/default.json`. Ref cleanup: `handleTerminalProcessExit` deletes
the entry; `applyLayoutJson` clears the whole map on a layout swap.

### Files touched

- `src-tauri/src/commands/files.rs` — `file_mtime_ms` helper + `get_file_mtime`
  command + test.
- `src-tauri/src/lib.rs` — registered `get_file_mtime`.
- `src-tauri/capabilities/default.json` — `dialog:allow-confirm`.
- `src/platform/electronAPICompat.js` — `getFileMtime`.
- `src/platform/fileChangeDetection.js` (new) — `isExternallyModified` +
  `MTIME_POLL_INTERVAL_MS`.
- `src/platform/fileChangeDetection.test.js` (new) — 8 vitest cases.
- `src/components/EditorComponent.jsx` — baseline ref, poll effect, save
  re-record, `onExternalChange` prop.
- `src/App.jsx` — `externalChangeRef` + tick, `handleExternalChange`,
  `confirmExternalChangeClose`, `isExternallyModifiedTab`, `handleLayoutAction`
  (`onAction`), `iconFactory` (star), `closeActiveTab` interception, ref
  cleanup; `confirm` import; `iconFactory`/`onAction` on `<Layout>`;
  `onExternalChange` on `<EditorComponent>`.
- `src/scss/app.scss` — `.editor-tab-ext-star` styling.

### Tests / evidence

- `cargo test` **71 passed** (70 + new `file_mtime_guard_and_change`: existing
  file → positive mtime; `set_modified` to a known instant → `mtimeMs` equals
  it exactly; empty / whitespace / missing / directory → `{success:false}`).
  The `set_modified` handle must be opened **for writing** (Win32 SetFileTime
  needs FILE_WRITE_ATTRIBUTES) — a read-only handle gives access-denied.
- `npm run test` **78 passed** (70 + 8 new `fileChangeDetection` cases: match /
  differ / unknown baseline / unknown current / both unknown / non-number
  types / 0-is-a-valid-baseline / poll interval positive).
- `npx vite build` clean (19.6 s, pre-existing chunk-size warnings only).
- **Not live-verified** (app not launched per dev-loop hygiene). The command is
  drivable via `tauri-pilot ipc get_file_mtime --args '{"path":"…"}'`; the
  star + close alert need a manual run (open a file, edit it externally, watch
  the star, try to close).

### Deviations / notes

- The star is a **leading icon**, not a title suffix — flexlayout has no
  built-in "changed" indicator, and `iconFactory` is the least invasive hook
  that doesn't touch the name.
- File **deletion / rename** while a tab is open is treated as "unknown"
  (stat fails → no flag), not as a change — mtime-based detection can't
  distinguish a deletion from a transient stat error. Out of the confirmed
  scope; noted as a known edge.
- The confirmation message states the file on disk is **not modified** by
  closing (accurate — closing discards the stale buffer, the newer file stays).

---

## 2026-12-17 — Batch 2, part 2: F15 (Open File location) + F18 feasibility

### F15 — "Open File location" in the editor's file-actions menu

New Tauri command `reveal_file_in_explorer(path)`
(`src-tauri/src/commands/files.rs`, registered next to
`read_text_file`/`write_text_file` in `lib.rs`):

- **Guards** mirror `read_text_file`: non-empty (trimmed) path, stat-checked
  to an existing regular file; otherwise `{success:false, error}`. Extracted
  into `validate_reveal_path` so the guard is unit-testable without spawning
  Explorer. No size cap — revealing a large file is harmless.
- **Spawn**: `ShellExecuteW(NULL, "open", "explorer.exe", "/select,\"<path>\"",
  NULL, SW_SHOWNORMAL)` — ShellExecuteW appends the parameters verbatim to
  the executable, producing exactly the classic
  `explorer /select,"C:\dir\file.txt"` command line (quoted path, spaces
  survive). Deliberately *not* `std::process::Command::arg`: Rust re-quotes
  the whole argument (`"/select,\"…\""`), which Explorer's command-line
  parser does not reliably accept. HINSTANCE > 32 = success (Win32
  contract); the opaque handle is compared as `isize`.
- **Fire-and-forget**: explorer.exe exits non-zero even on success, so the
  exit status is never inspected; the only surfaced failure is the shell
  refusing to launch (ShellExecuteW ≤ 32).
- Non-Windows fallback returns a descriptive error (module compiles
  everywhere, like `clipboard.rs`).

Renderer: `electronAPICompat.js` exposes `revealFileInExplorer(path)`;
`EditorComponent.jsx` adds an "Open File location" menuitem to the FAB
`.editor-fab-menu` (after Save As), rendered **only when `filePath` is set**
(file-backed tabs — F9 open / Save As binding); plain in-memory tabs don't
show it. `handleRevealFile` closes the menu, invokes the command, and
console.errors on `{success:false}` (same pattern as `saveFile`).

**Tests**: `cargo test` **70 passed** (69 + new `reveal_path_guard` covering
existing file / empty / whitespace / missing / directory). The spawn itself
is deliberately not tested — `cargo test` must not open real Explorer
windows, and explorer.exe's exit code is meaningless anyway. `npm run test`
**63 passed** (unchanged); `npx vite build` clean (19.7 s, pre-existing
chunk warnings only). Not live-verified (app not launched); the command is
drivable via `tauri-pilot ipc reveal_file_in_explorer --args '{"path":"…"}'`
for a live check.

### F18 — Monaco context-menu trim: implemented (navigation group removed)

**Correction to an earlier same-day note**: I first concluded the first
context-menu group was "already hidden" because the app registers no language
providers. That was **wrong for the languages the user actually edits**. The
app's `import * as monaco from 'monaco-editor'` resolves (per the package
exports map, `"." → import → ./esm/vs/index.js`) to `esm/vs/index.js`, which
imports `./languages/features/typescript/register.js` (and css/html/json).
That register module is **not** a mere re-export — it ends with:

```js
languages.onLanguage("typescript", () => getMode().then((m) => m.setupTypeScript(typescriptDefaults)));
languages.onLanguage("javascript", () => getMode().then((m) => m.setupJavaScript(javascriptDefaults)));
```

with `modeConfigurationDefault = { completionItems, hovers, documentSymbols,
definitions, references, documentHighlights, rename, diagnostics, … : true }`.
`tsMode.js:69-87` then calls `languages.registerDefinitionProvider` /
`registerReferenceProvider` / `registerDocumentSymbolProvider` when those flags
are set. So for **.ts/.js** files Monaco sets up the TS language service with
definition + reference + document-symbol providers → `hasDefinitionProvider` /
`hasReferenceProvider` are true → the navigation group **does** render. (The
earlier "no providers" premise only holds for provider-less file types like
plaintext.) The user's request implies they see the items — confirmed.

The group (`MenuId.EditorContext`, group `navigation`) contains: Go to
Definition (`editor.action.revealDefinition`), Go to Declaration
(`editor.action.revealDeclaration`), Go to Type Definition
(`editor.action.goToTypeDefinition`), Go to Implementations
(`editor.action.goToImplementation`), Go to References
(`editor.action.goToReferences`), and the "Peek" submenu entry
(`MenuId.EditorContextPeek` → Peek Definition / Declaration / Type Definition /
Implementations / References). (There is no "Go to Symbol" item in Monaco's
context menu — "Go to Symbol…" is quick-access only, `standaloneGotoSymbolQuickAccess.js`;
the request's list is approximate.)

**What was implemented** — remove the whole navigation group from the context
menu; the underlying commands/keybindings (F12, Shift+F12, …) keep working:

- `src/platform/monacoContextMenuTrim.js` — **pure** filter logic + blocklists
  (no monaco import, so it is unit-testable in the node vitest env).
  `isTrimmedContextMenuItem(menuId, item)` drops, for `EditorContext`: any item
  with `group === 'navigation'` (catches all five commands **and** the Peek
  submenu entry, which carries no command) plus a command-id safety net; for
  `EditorContextPeek`: the blocklisted Peek command ids. Every other menu
  (command palette, menubar, …) is untouched. MenuId instances are compared via
  their `.id` string (`MenuId` constructor stores `this.id = id`).
- `src/platform/monacoContextMenuTrimPatch.js` — the monkey-patch. Deep-imports
  `MenuRegistry` from `monaco-editor/platform/actions/common/actions.js` (the
  exports map `"./*.js" → "./esm/vs/*.js"` allows it; it resolves to the **same**
  module instance the `monaco-editor` graph uses — ESM identity is per resolved
  file — verified: the built bundle contains a single copy of `actions.js`,
  `_appendImplicitItems` appears exactly twice = one definition + one call site).
  Wraps `MenuRegistry.getMenuItems` (the menu service calls it on every menu
  build, `menuService.js createMenuActionGroups`), filtering the result with the
  pure predicate. `this` is preserved via `.call`. Guards: skips the patch if
  `getMenuItems` isn't a function, and passes through any non-array result — so
  a future Monaco that renames the method or changes the item shape degrades to
  "menu untrimmed" instead of breaking the editor.
- `src/components/EditorComponent.jsx` — side-effect import of the patch module
  (before any editor/menu is built).
- `src/platform/monacoContextMenuTrim.test.js` — 7 vitest cases: navigation
  group dropped (incl. the command-less Peek entry), command-id safety net,
  clipboard/format items kept, Peek blocklist, other menus untouched, malformed
  input defensive.

**Why this approach**: Monaco 0.58.0 has no supported per-item context-menu
control (`contextmenu: false` is all-or-nothing; `MenuRegistry` is not in the
public `editor.api` surface). Filtering `getMenuItems` is the least-fragile
lever — additive, cannot corrupt editor state, graceful degradation. Alternatives
considered and rejected: filtering `_menuItems` directly (touches LinkedList
internals), patching `appendMenuItem` pre-registration (import-order fragile),
CSS/DOM hiding (i18n-fragile), `contextmenu:false` + custom menu (too invasive).

**Tests**: `npm run test` **70 passed** (63 + 7 new). `cargo test` **70
passed** (unchanged — no Rust touched). `npx vite build` clean (19.7 s,
pre-existing chunk warnings only); verified the trim strings bundle into the
EditorComponent chunk and `actions.js` is not duplicated. Not live-verified
(app not launched — Alt+` may be held by the user's Electron app); the patch is
additive and guarded, and the filter logic is unit-tested.

## 2026-12-17 — Batch 2, part 1: F13 + F19 + F21 + F22 (renderer only)

### F13 — tab rename disabled for file-backed editor tabs

flexlayout-react 0.7.15's tab rename is the built-in **double-click** rename in
`TabButton.tsx`, gated by `node.isEnableRename()` — a per-node `enableRename`
attribute inherited from the global `tabEnableRename` (default true). A
per-node `enableRename: false` overrides the global, and flexlayout persists
it into the layout JSON (toJson writes it when it differs from the default),
so restored tabs stay non-renameable without any backfill.

`src/App.jsx`:

- `openFileInEditor` (F9 open): tab JSON now carries `enableRename: false`
  next to `helpText: path`.
- `saveAsInEditor` (F9 Save As): the `updateNodeAttributes` payload now
  includes `enableRename: false` (the tab becomes file-backed there).
- The helpText backfill effect now also patches `enableRename: false` onto
  file-backed editor tabs restored from layouts saved before this change
  (collect patches first, then act — `doAction` mutates the tree; converges
  because the patched tab no longer matches `isEnableRename()`).

**Deviation from the task hint**: it mentioned "App.jsx's tab context menu" —
no tab context menu exists in this app (`Layout` gets no `onContextMenu`; only
`TerminalComponent` has one). Rename is double-click-only, so the per-node
attribute is the complete gate. Plain in-memory editor tabs keep rename.

### F19 — SPLIT button removed from the top bar

`src/components/TopBar.jsx`: the hardcoded `component-button` block (⧉ icon,
name "split", `onClick onAddSplitTerminal`) is gone, replaced by an
explanatory comment. **Kept**: the `onAddSplitTerminal` prop in TopBar's
signature and in App.jsx's `<TopBar>` usage; the Ctrl+Shift+D shortcut; the
terminal context-menu split; the command palette's "Split terminal" entry.
The underlying split feature is untouched.

Mechanical note: the ⧉ character (U+29C9) would not match through the edit
tool's literal matching; the block was removed with a verified line-range
operation instead.

### F21 — new module instances get focus once initialized

`src/hooks/useFocusManager.js`: new `pendingFocusRef` Set + `requestFocus(id)`
API. `registerFocusable` consumes the mark when the component registers itself
ready (focus + `currentFocusIndex` sync); `unregisterFocusable` drops stale
marks so a component closed before initializing can never fire later. Only
newly created instances are marked — layout restore (app start, preset apply)
never marks, so no focus stealing on startup.

`src/App.jsx` calls `requestFocus` in: `addNewTerminal`, `addNewEditor`,
`addNewSpreadsheet`, `addSplitTerminal`, `openFileInEditor`, and both
`onExternalDrag` `onDrop` callbacks (guarded `node?.getId?.()` — flexlayout
calls `onDrop` with no args when a drag is cancelled).

`src/components/EditorComponent.jsx`: new `isEditorReady` state set in
`handleEditorDidMount`; the focus-manager registration effect now deps on it
instead of `editorRef.current` — a ref change never re-renders, so before
this a new editor only registered on a later unrelated re-render and its
pending focus could fire late and steal focus from whatever the user opened
in the meantime. TerminalComponent (registers on `isReady`) and
SpreadsheetComponent (registers on mount, container fallback focus) needed no
changes.

Not live-verified (renderer-only batch, app not launched); the mechanism is
pure renderer state and the registration timing is covered by the existing
component effects.

### F22 — layout-derived module instance numbering

`src/platform/tabNaming.js`: new `GENERIC_COMPONENT_BASE_NAMES`
(`{editor: 'Editor', spreadsheet: 'Spreadsheet'}`) and
`nextGenericTabName(component, usedNames)` — reuses `nextFreeSuffixedName`;
unknown component ids are capitalized as a fallback, else `'Tab'`.

`src/App.jsx`: `getTerminalTabNames` generalized to
`getComponentTabNames(component)`; `addNewEditor`/`addNewSpreadsheet` name
tabs via `nextGenericTabName(...)` instead of `Editor ${counter}`;
`onExternalDrag` re-derives editor/spreadsheet names at drop time (TopBar
bakes a counter-based name into the drag JSON at dragstart, before the layout
state is known). Tab **ids** stay counter-based (`editor-${counter}`) for
uniqueness; only the displayed name is layout-derived. `applyLayoutJson`'s
counter derivation is unchanged. Create → close → create now yields "Editor"
again; "Editor 2" only when an "Editor" tab is actually on the layout.

### Evidence

- `npm run test`: **63 passed** (4 files) — was 58; +5 `nextGenericTabName`
  tests in `tabNaming.test.js` (17 in that file), covering base-name reuse
  after close, suffix-only-when-taken, file-backed/shell-named tabs not
  blocking the base, and the unknown-component fallback.
- `npx vite build`: clean (21.1 s; only the pre-existing chunk-size warnings).
- No commit (per instruction); changes left in the working tree.

## 2026-12-17 — feature backlog for next dev sessions (docs only)

### No code changes — user-requested backlog recorded in HANDOFF + plan

User instruction: "Do not check anything or edit anything except docs." No
code, no app inspection, no commits. Eleven features requested for the next
dev sessions, recorded in `HANDOFF.md` (Feature backlog section) and
`PORTING_PLAN.md` §7 ("Batch 2 — requested 2026-12-17", F13–F23):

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
7. **F19 — remove SPLIT from the top bar.** Drop the SPLIT control from the
   top bar; the underlying split feature stays unless told otherwise.
8. **F20 — chord-style keyboard shortcuts after the top bar is shown**:
   Ctrl+T opens and focuses the top bar; while the top bar is focused,
   single-key chords apply (e.g. T creates a new terminal). Extends the
   shortcut system; needs a top-bar-focused context.
9. **F21 — creating a new instance of any module focuses it right after it is
   initiated.**
10. **F22 — module instance numbering should reflect current state**: name
    "Editor" if no other Editor is on the layout; today the counter adds 1
    per session-created instance (create → close → create = "Editor 2").
11. **F23 — tab navigation on the currently focused layout part**: default
    Ctrl+Shift+Tab; cycles tabs within the focused layout part (tabset).
    Scoped to the focused part, not global. Extends the shortcut system.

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
