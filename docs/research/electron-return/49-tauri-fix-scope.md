# #49 addendum — Tauri #42 DnD fix scope (≤2 vs >2 dev-days)

Scope date: **2026-12-25** (Europe/Warsaw). Scoping only — no code was
changed and no app was launched. Written against `src/App.jsx` at the
current `research/electron-return-44` tip, `flexlayout-react@0.7.15`
(`node_modules/flexlayout-react/lib/{DragDrop,view/Layout}.js`), the
#42 root-cause record in `PROGRESS.md` (2026-12-25, "later"), and
`49-drag-drop.md` (Electron side).

## Judgment (first, as requested)

**≤ 2 dev-days. DnD is therefore NOT a migration trigger.**

The pre-registered #49 threshold (README.md) requires *both*:
Electron ≥ 95% on real Nemo drops **and** the Tauri fix scoped at
**> 2 dev-days**. Electron's half is met (`49-drag-drop.md`: 25/25
valid trials). This scope judges the Tauri half at **1.5–2 dev-days**
typical (2.5 worst case), so the pair does not fire and the trigger
does not fire. The estimate is a scope judgment, not a measured fix:
if live trials force a flexlayout-react patch/vendor, a Monaco
content-sync rework, or a Rust-side change, the estimate breaks and
the trigger would fire on the Electron 25/25 + Tauri >2-day pair.
That breakage condition is stated explicitly in §5/§6 so the #44
synthesis can use the judgment conditionally rather than absolutely.

Scope of the ≥95% claim: **single-file Nemo drops onto the layout on
Linux X11** (the #49 trial protocol). Multi-file drops are unchanged
(`paths[0]` only — see §3.9) and are not claimed. Windows/WebView2
parity is untested by this scope (same `tauri://drag-*` events, no
Windows trial run).

## 1. Root cause, re-verified against the code

Two stacked races in `src/App.jsx`, plus one engine fragility. All
line numbers are current at scoping time.

1. **The read gates the drag.** `handleFileDragEnter` (lines 965–1008)
   is `async` and `await`s `window.electronAPI.readTextFile(path)`
   (line 970) *before* setting `fileDragRef.current.active = true`
   (line 993) and calling `layoutRef.current.addTabWithDragAndDrop`
   (line 994). `handleFileDragOver` (line 1011) and
   `handleFileDragDrop` (line 1022) both early-return when
   `fileDragRef.current.active` is false. So every `drag-over` /
   `drag-drop` that arrives while the read is in flight is discarded;
   only drops released *after* the read resolves can land. That is
   the ~1 in 10–15 success rate (slow drops win), exactly as
   recorded in `PROGRESS.md`.
2. **A drop with no prior move cancels.** `addTabWithDragAndDrop`
   (`Layout.js:698`) calls `dragStart(undefined, …)`, so
   `DragDrop.startDrag(undefined)` (`DragDrop.js:100`) sets
   `_startX/_startY = 0` and `_dragging = false`. `_onMouseMove`
   (`DragDrop.js:230`) only flips `_dragging` when the synthesized
   position is >5 px from `(0,0)`. A `mouseup` before any
   `mousemove` takes the cancel branch (`DragDrop.js:263` else-path:
   `_fDragCancel`, no `_fDragEnd`) and no `addNode` runs. With the
   pre-activation `drag-over` events lost (bug 1), a fast drop hits
   this even when the read eventually resolves. `handleFileDragDrop`
   (lines 1021–1028) currently synthesizes only `mouseup`.
3. **Double-cancel throws.** `handleFileDragLeave` (lines 1030–1043)
   calls the private `DragDrop.instance._onDragCancel()` unguarded.
   `_onDragCancel` (`DragDrop.js:178`) dereferences
   `this._rootElement` unconditionally, while `hideGlass()`
   (`DragDrop.js:82`) sets `_rootElement = undefined`; a second call
   (post-drop DOM `dragleave`, double-cancel) throws
   `TypeError: this._rootElement.removeEventListener`. This matches
   the failure signature in `49-drag-drop.md:157`. Secondary and
   unpinpointed: `[TAURI] Couldn't find callback id` warnings on
   drag-enter over a terminal, suspected to be listener
   re-registration churn — `handleFileDragEnter` depends on
   `editorCounter` (line 1008), so every editor-counter bump
   re-runs the registration effect (lines 1045–1060) mid-session.

No Rust change is implicated: the `tauri://drag-enter|over|drop|leave`
events carry `paths` and physical `position` already; the defect is
entirely in how `App.jsx` consumes them.

## 2. Fix plan (all in `src/App.jsx`, plus tests)

### 2.1 Make `handleFileDragEnter` synchronous (lines 965–1008)

Split the handler into a **synchronous prefix** and a **parallel
read**:

- Sync prefix, in order: guard re-entry (ignore if
  `fileDragRef.current.active` — a second `drag-enter` for the same
  OS drag must not allocate a second editor); allocate the editor id
  synchronously (see §2.2); seed **optimistic editor state**
  `editorStates[editorId] = { content: '', language:
  languageForFileName(path) || 'plaintext' }` in both
  `editorStates` and `editorStatesRef` (same merge shape as
  `openFilePathInEditor`, lines 690–702); `requestFocus(editorId)`;
  set `fileDragRef.current = { active: true, editorId, path,
  readSettled: false, droppedNodeId: null, token }`; call
  `addTabWithDragAndDrop` synchronously; then synthesize an initial
  `mousemove` at the enter position (`event.payload.position / dpr`,
  same conversion as `handleFileDragOver`, lines 1017–1018) so
  `_dragging` flips and the drop target paints before any
  `drag-over` arrives. (Verify `payload.position` is present on
  `drag-enter`; if a platform omits it, the first `drag-over`
  performs this step — the §2.3 fix still covers drop.)
- Parallel read: fire `readTextFile(path)` without awaiting in the
  prefix. On success, patch `editorStates[editorId].content`
  (functional merge into ref + state, discard if the drag was
  cancelled meanwhile — §2.5). On failure, toast
  `classifyReadError` and clean up per §2.4. The 20 MiB / UTF-8 gate
  is unchanged — it lives in the backend read, not in the ordering.

### 2.2 Functional / ref-mirrored editor counter

`setEditorCounter(newCounter)` with `newCounter = editorCounter + 1`
(line 975) is stale-prone and forces the handler (and its listener
registration) to depend on `editorCounter`. Replace with a
synchronously incremented ref mirror (`editorCounterRef`) used for
the id, plus `setEditorCounter(prev => prev + 1)` for state. The
same mirror must be updated at the other three allocation sites
(`openFilePathInEditor` line 685, `addNewEditor` line 1357,
`buildComponentDragJson` line 1465) so ids can never collide.
Result: `handleFileDragEnter` deps become `[requestFocus]` (stable),
the registration effect stops churning on counter bumps, and the
suspected callback-id warnings should disappear (verify in trials).

### 2.3 `handleFileDragDrop` (lines 1021–1028): move, then up

Synthesize `mousemove` at the drop position **then** `mouseup`, in
that order, same task (DragDrop listeners are synchronous, so the
order is preserved). This guarantees `_dragging === true` and the
drop target computed at drop coordinates before `_onMouseUp` runs
`_fDragEnd` → `addNode`, even when zero `drag-over` events arrived
between enter and drop — the fast-drop case that previously always
lost. Keep the `active` early-return and the `dpr` conversion.

### 2.4 Read failure after the drop has landed (the hard part)

`PROGRESS.md`'s "cancel+toast on failure" assumes failure *before*
the drop. With the parallel read, a binary/oversized file can fail
*after* the tab was already added by the mouseup. Handle both:

- Failure while `active` and not yet dropped: guarded cancel
  (§2.5), clear the optimistic state entry, toast.
- Failure after `onDrop` fired (record `droppedNodeId` from the
  `onDrop` callback, lines 1003–1007): delete the tab with
  `layoutRef.current.model.doAction(Actions.deleteTab(droppedNodeId))`
  — `Actions.deleteTab` exists in flexlayout-react 0.7.15
  (`lib/model/Actions.js:50`) — remove the `editorStates` entry,
  toast. This preserves the current contract (comment lines
  961–963: a bad drop leaves no empty tab behind).

This post-drop cleanup, not the reordering, is the one genuinely
new piece of logic in the fix.

### 2.5 Guarded cancel + cancelled-drag bookkeeping

- `handleFileDragLeave` (lines 1030–1043): only call
  `DragDrop.instance?._onDragCancel?.()` when
  `fileDragRef.current.active` **and** `DragDrop.instance.isActive?.()`
  — `isActive()` is public (`declarations/DragDrop.d.ts`) and returns
  `_active`, which both `_onMouseUp` and `_onDragCancel` clear.
  Keep the `try/catch`. This is the direct fix for the double-cancel
  `TypeError`.
- `onDrop` callback (lines 1003–1007): when `node` is `undefined`
  (cancelled), mark the drag cancelled in `fileDragRef` so a late
  read resolution discards its content patch and the optimistic
  state entry is removed; when a node lands, record
  `droppedNodeId` (§2.4).

### 2.6 `handleFileDragOver` (lines 1010–1019)

Unchanged except: it now also serves as the fallback initial-move
if `drag-enter` carried no position (§2.1). No early-return change
needed once `active` is set synchronously.

### 2.7 Drag preview

No change. `addTabWithDragAndDrop(undefined, …)` already renders a
drag rect (tab-button stamp, `Layout.dragRectRender`) and the
initial `mousemove` (§2.1) paints the drop-zone outline. Verify
visually in live trials; do not assume — the preview is the one
user-visible behaviour that changes timing (it now appears at enter
rather than after the read).

### 2.8 Explicitly out of scope

- **Multi-file drops**: still `paths[0]` only (lines 969, 49-drag-drop.md:98–102).
  A multi-file implementation is a separate frontend change on both
  stacks and is not needed for the ≥95% single-file threshold.
- **flexlayout-react upgrade / vendoring**: stays pinned at 0.7.15
  (the 0.7.15 → 0.11.2 upgrade is deferred per `AGENTS.md`). The
  fix works around the private `_onDragCancel` from `App.jsx`
  rather than patching the library; if trials prove the guard
  insufficient, that is the breakage condition in §5.
- **Layout DnD / top-bar mouse drag** (`startDeferredDrag`,
  lines 1415–1443): untouched; it already gates on the same 5 px
  threshold itself and is mouse-driven, not event-driven.

## 3. Tests

There is no existing `App.jsx` unit-test harness (tests live in
`src/platform/*.test.js`, Vitest, `npm test` = `vitest run`).

1. **Unit (0.25 dev-day):** extract the pure pieces the fix
   introduces — CSS-position conversion (`physical / dpr`),
   optimistic-state builder, and the file-drag state transitions
   (enter → over → drop / leave / read-fail-before / read-fail-after)
   — into `src/platform/fileDrag.js`, with `fileDrag.test.js` in the
   existing pattern. The handlers themselves stay in `App.jsx`
   (wiring, not logic); if extraction proves awkward, drop the
   extraction and keep the logic inline — the live protocol below
   is the real gate either way.
2. **Live acceptance (0.5–1 dev-day, the gate):** replicate the
   #49 Electron protocol on the Tauri build, host display `:0`,
   basic layout: ≥20 **valid** Nemo drops (XdndSelection-owner
   validated, as in `scripts/xdrag.py`), single file, drop on a
   terminal pane. Pass = **≥19/20 (≥95%)** with correct
   `config.filePath` and loaded content, **no** `TypeError:
   this._rootElement` and no callback-id warnings in the console,
   layout DnD still working, multi-file still first-only. Include a
   fast-drop subset (release within ~50 ms of enter) — the case
   that previously always lost. Record raw trial log + screenshots
   next to the Electron evidence.
3. `npm test` + `npm run build` (full Tauri build) before handover,
   per `AGENTS.md` commit workflow.

## 4. Effort estimate

| Work item | Estimate | Basis |
|---|---|---|
| Synchronous enter + optimistic state + initial mousemove (§2.1) | 2–3 h | Reorder of existing code; precedent at lines 690–702 |
| Ref-mirrored counter at 4 allocation sites (§2.2) | 1–2 h | Mechanical, but all four sites must stay in sync |
| Drop move-then-up (§2.3) + guarded cancel / onDrop bookkeeping (§2.5) | 1–2 h | Small; `isActive()` public API verified |
| Post-drop read-failure cleanup (§2.4) | 2–4 h | Only new logic; `Actions.deleteTab` verified present |
| Unit tests (§3.1) | 2 h | Extraction may be skipped if awkward |
| Live trial protocol + iteration (§3.2) | 0.5–1 day | First attempt usually needs one iteration round |
| **Total** | **1.5–2 dev-days typical; 2.5 worst case** | One dev familiar with `App.jsx` / flexlayout-react |

Assumptions: no Rust change; flexlayout-react stays 0.7.15;
`payload.position` present on `drag-enter` (else the first
`drag-over` fallback covers it at no extra cost); host-display
trial access available; the Monaco content patch propagates via
the existing `editorStates` → `initialContentSync` path (verified
by trials, not assumed).

## 5. Risks

- **Private API:** `_onDragCancel` is `@internal`. The `isActive()`
  guard makes double-calls safe at 0.7.15, but the call itself
  remains version-coupled — another reason the deferred flexlayout
  upgrade must re-check this handler. Patching/vendoring
  flexlayout-react would blow the 2-day estimate.
- **Post-drop failure cleanup (§2.4):** deleting a tab that the
  user may have already interacted with, or deleting the wrong id
  if a second drag allocates before the first read settles —
  mitigated by the re-entry guard + per-drag token, but this is
  the highest-risk piece.
- **Content patch after mount:** the editor mounts with
  `content: ''` and receives content by state patch; if
  `initialContentSync` does not re-apply it, dropped files open
  empty. Trial check, not assumed.
- **Preview timing:** the outline now paints at enter; if the
  initial `mousemove` is dispatched before FlexLayout has
  registered its document listeners for this drag, the move is
  lost (same failure as §1.2). Mitigation: dispatch the initial
  move *after* `addTabWithDragAndDrop` returns (listeners are
  registered synchronously inside `startDrag`) — verify by test.
- **Secondary symptoms:** the `[TAURI] Couldn't find callback id`
  warnings are unpinpointed; the stable-deps change (§2.2) is a
  hypothesis, not a proven fix. If they persist, they are cosmetic
  unless they correlate with lost events in trials.
- **Windows:** untested. The same `tauri://drag-*` path is used,
  but WebView2 drag timing differs; do not extrapolate the Linux
  ≥95% result to Windows without a run.

## 6. Judgment restated for the synthesis

- Tauri #42 fix: **≤ 2 dev-days** (1.5–2 typical, 2.5 worst case)
  to reach ≥95% on valid single-file Nemo drops on Linux X11.
- Therefore the #49 DnD trigger **does not fire**: Electron meets
  its half, Tauri's fix is not > 2 dev-days. DnD argues for
  neither migration nor staying — it is a cheap Tauri fix to do
  regardless, and the Electron port would still need its own
  small frontend change for hover preview (`49-drag-drop.md:142–146`).
- **Conditionality:** the judgment holds only while the fix stays
  in `App.jsx` on flexlayout-react 0.7.15 with no Rust change. A
  required library patch/vendor, content-sync rework, or Windows
  parity work beyond the Linux trial protocol would push it
  over 2 days and flip the trigger. The #44 synthesis should
  cite this scope as "≤2 days, conditional on §5 risks not
  materialising", not as a measured result.
