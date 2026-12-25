# #49 — Native file drag-and-drop: Electron vs the Tauri #42 problem

Research date: 2026-12-25. Research only; the Electron spike is unpackaged
research code under `experiments/electron-return/`, **not production code** and
not the current app. Target Electron **45.8.2** (Chromium **156.0.8078.159**,
Node 24.24.0) — the exact version recommended by
`docs/research/electron-return/51-upgrade-path.md`.

## Verdict (short)

**Electron handles real Nemo file drops reliably on this X11 machine: 25/25
valid trials succeeded (plus 1/1 on the host display before automation broke),
with the correct path and the file opened at the drop position.** Tauri #42
reports roughly 1 in 10–15 drops working (~7–10%), qualitatively and without a
formal trial count. That clears the ≥95% bar for Electron. Whether it becomes a
migration *trigger* depends on the other half of the pre-registered threshold:
if the known `App.jsx` race fix brings Tauri to ≥95% in ≤2 dev-days, the
trigger does not fire. That scoping was **not** done in this subtask (#42 fix
effort is not one of my deliverables); the finding is: **Electron has no
native-DnD defect here, so DnD does not argue against an Electron return.**
The main cost is a small platform change, not reliability (below).

Two caveats matter and are spelled out below:

1. **Chromium hides file paths during `dragenter`/`dragover`** (protected
   mode: `dataTransfer.files` is empty). The current frontend reads the file
   and starts the FlexLayout drag on drag-*enter* (a Tauri-native event that
   carries paths immediately). In Electron that event can only be produced at
   drop time, so the current UI cannot show FlexLayout's drop-zone preview
   during a file drag without a frontend change. The drop itself lands at the
   cursor position and works (25/25).
2. Most trials were run on a **nested Xephyr X11 display** on the same
   machine because, after the first successful host-display drop, the host
   pointer got stuck in an X11 synchronous grab (button 1 down, pointer frozen
   at 1515,912) and remained stuck after all my processes were killed. That is
   an automation-environment fault, not an Electron failure — but it means
   the 25-trial denominator is from Xephyr, not the physical :0 display. The
   same Electron binary, Nemo version and XDND/HTML5-DnD path were used.

## What was tested

| | |
|---|---|
| Machine | Mint 27 / Cinnamon, X11, 2560x1440, NVIDIA. `XDG_SESSION_TYPE=x11` |
| Electron | 45.8.2, unpackaged spike (`experiments/electron-return/`), production Vite build of the CURRENT frontend |
| Window | Electron `BrowserWindow`: frameless, `skipTaskbar`, 1600x450 on Xephyr (host tests: 2560x720) |
| Drag source | Nemo (`nemo --no-desktop /tmp/flexterm-dnd-test`), list view, files `alpha.txt` (20 B) and `beta.md` (20 B) |
| Automation | Python Xlib `XTest` press-move-release (`scripts/xdrag.py`), with **XdndSelection-owner polling**: a non-zero owner whose `WM_CLASS` is `nemo` proves Nemo actually initiated an XDND drag. Trials with no owner are **invalid** and excluded |
| Success criterion | After a valid drag, the persisted layout gains exactly one editor tab whose `config.filePath` is `/tmp/flexterm-dnd-test/alpha.txt` (path correct), and the editor loads its content |
| Raw evidence | `experiments/electron-return/logs/dnd-xephyr-trials.jsonl` (25 trials), `logs/dnd-multifile-dom.json`, `logs/dnd-multifile-after-tabs.json`, `logs/layout-dnd-after.json`, `shots/` |

## Trial ledger

### Valid real Nemo drops (single file, Nemo → terminal pane)

Display :9 (Xephyr), 25 scripted trials in one Electron instance (basic
layout 4T+3E+1S, but the drop target was the top-left terminal pane):

| valid trials | successes | path correct | result |
|---|---|---|---|
| 25 | 25 | 25/25 | **100%** |

Every valid trial has `started: true`, `owner_class: "nemo"` in
`logs/dnd-xephyr-trials.jsonl`; tab count incremented by exactly 1 each time
(3→28 editor tabs) and `alphaTabs` incremented each time. A drop into an
already-open tabset adds a tab there; the drop position chose the tabset
(dropping on the terminal pane opened the editor as a tab in that pane, not
in some other pane).

Host display :0: the **first** real drop also worked (Electron DOM log:
`dragenter`/`dragover`/`drop` with `types:["Files"]`, `files:1`; the editor
opened `alpha.txt` with the correct content). After that a stuck host pointer
grab made further `:0` automation impossible. At least 5 scripted and ~6
manual attempts on `:0` produced **no drag received** and are recorded as
invalid, not failures.

### Invalid automation attempts

| display | what happened | counted? |
|---|---|---|
| :0 | 5 scripted trials `started:false`; several manual drags while the pointer was frozen | **no** — Nemo never started a drag |
| :0 | pointer frozen at 1515,912 with `Button1` state; XTest motion ignored; killing Nemo, Electron, the GTK probe and Xephyr did not clear it; all slave devices report buttons up | — |

The first valid `:0` drop and the 25 valid Xephyr drops are the evidence for
Electron; the invalid attempts say nothing about Electron.

### Multi-file drop (1 trial)

Nemo multi-select (`alpha.txt` + `beta.md`, ctrl-click) dragged onto the
terminal pane on Xephyr:

- Electron delivered **2 files** at `drop`: `files: 2`, names
  `["alpha.txt","beta.md"]` (`logs/dnd-multifile-dom.json`).
- The current frontend opened **only the first** (`alpha.txt`): one new tab,
  `filePath` correct (`logs/dnd-multifile-after-tabs.json`, screenshot
  `shots/electron-drop-multifile.png`).

**This is a current-frontend limitation, not an Electron one**:
`handleFileDragEnter` in `src/App.jsx` reads `paths[0]`. The Tauri path uses
the same handler, so Tauri behaves identically. Electron's `dataTransfer.files`
carries every dropped path; a multi-file implementation is a frontend change
for *both* stacks.

### Layout DnD still works (1 trial)

FlexLayout's own tab drag is **mouse-based** at the current version
(`App.jsx` "Native-DnD rewrite (phase 1)"), so enabling HTML5 file DnD does
not compete with it — the Tauri `dragDropEnabled:false` trade-off has no
Electron counterpart. Dragged the `Editor` tab header into the terminal
tabset with the mouse: the layout collapsed from two tabsets to one tabset
containing both tabs (`logs/layout-dnd-after.json`; before/after screenshots
`shots/xephyr-layout-before.png` / `shots/xephyr-layout-after.png`). Tauri's
current HTML5 DnD restriction and the Electron path coexist; no regression
observed.

## How Electron receives the drop (what the platform change would be)

1. **Path resolution**: `File.path` was removed in Electron 32. The spike's
   preload exposes `webUtils.getPathForFile(file)` (Electron ≥32) via
   `contextBridge`; `sandbox:true`, `contextIsolation:true`, no
   `nodeIntegration`. That worked for every dropped file.
2. **Bridge to the current frontend**: `src/App.jsx` listens for
   `tauri://drag-enter|over|drop|leave`. The spike's alias module
   (`experiments/electron-return/app/shims/event.js`) listens to DOM
   `dragenter/dragover/drop/dragleave` (capture phase) and dispatches the same
   `tauri://drag-*` events with `{paths, position}` (physical px), so the
   **current App.jsx handlers run unmodified**. `dragSession` de-dupes the
   per-child `dragenter` storm; only `dataTransfer.types` containing `Files`
   is handled (Monaco text drags are ignored).
3. **Protected mode**: during `dragenter`/`dragover` Chromium gives
   `files.length === 0` (observed in every trial; `types:["Files"]` only).
   `dataTransfer.files` is populated at `drop`. Therefore the App's
   `handleFileDragEnter` (which calls `readTextFile(path)` immediately and
   calls `addTabWithDragAndDrop`) cannot run during the hover. The bridge:
   - on `dragenter`: records that a file drag started; if files were somehow
     available it dispatches `drag-enter`;
   - on `drop`: if paths were not available at enter, dispatches
     `drag-enter` with the paths, **waits for the handler's returned promise**
     (file read + FlexLayout drag start), then dispatches `drag-over` at the
     drop position and, 80 ms later, `drag-drop` → the synthesised mouseup
     that makes FlexLayout add the tab at that position.
   This is the "current frontend unmodified" compromise. A real port would
   change `App.jsx` to show the drop indicator from `dragover` (files not
   needed) and read/open on `drop`; that is small but non-zero frontend work,
   and it removes the 80 ms replay step. It is not a Tauri-vs-Electron
   reliability issue.
4. **Playback timing**: 25/25 drop replays landed in the right pane; the
   80 ms replay delay was invisible to the test (no timing failures). The
   synthetic `mousemove`/`mouseup` uses the same `synthesizeMouse` helper the
   Tauri path already uses (`App.jsx`).

## Comparison with Tauri #42 evidence

| | Tauri (#42, current build) | Electron 45.8.2 spike |
|---|---|---|
| Observed success | "~1 in 10–15" opens the editor (user report, no formal count) | **25/25 valid** real Nemo drops + 1/1 on :0 |
| Failure signature | drop ignored; on success a `TypeError: this._rootElement.removeEventListener` in flexlayout + callback warnings on drag-enter | no failure in 25; no such TypeError observed in the Electron console |
| Paths at drag-enter | yes (native `tauri://drag-*` event supplies paths; the App reads on enter) | **no** until drop (Chromium protected mode) — hover preview needs a frontend change |
| Layout DnD | required `dragDropEnabled:false` because native drag-drop swallowed HTML5 DnD; layout DnD is now mouse-based too | mouse-based layout DnD unaffected by HTML5 file DnD; both work |
| Multi-file | opens only `paths[0]` (same App.jsx) | opens only `paths[0]` (same App.jsx) |
| Where measured | host display :0 | 25 on nested Xephyr :9 + 1 on :0 (see caveat) |

Per the README trigger, DnD counts for migration **only if** Electron ≥95%
**and** Tauri stays <95% after the known `App.jsx` race fix is scoped at
>2 dev-days. Electron's side of the bar is met (100%, n=25 valid). A separate
scoping pass (`docs/research/electron-return/49-tauri-fix-scope.md`, added
2026-12-25) puts the Tauri fix at **≤2 dev-days (1.5–2 typical, 2.5 worst
case)**, so the pair does **not** fire: **DnD is not a migration trigger.**
The Electron port still needs its own small frontend change for hover
preview. If live trials force a flexlayout patch or a Monaco sync rework,
the scoping doc's stated breakage condition would revive the trigger.

## Caveats

- The 25-trial denominator is on nested Xephyr because of the host-pointer
  grab described above; Xephyr has the same X11 XDND and Chromium HTML5 DnD
  stack, but no NVIDIA hardware compositing for Electron (WebGL falls back
  as needed), which does not affect the drop path. A host-display rerun (after
  the stuck grab is cleared, e.g. by a physical click or closing the grabbing
  app) is the obvious verification I could not do.
- The spike's drop success uses the **replay** path because of Chromium
  protected mode. A production build must decide between that replay and a
  frontend change; both were exercised at the drop position, only the replay
  was used in the 25 trials.
- No 2-day Tauri fix was attempted; the verdict is deliberately about
  Electron's reliability only.
