// Native (Tauri) file drag-and-drop onto the layout — the mirrored-drag
// state machine behind `tauri://drag-enter` / `drag-over` / `drag-drop` /
// `drag-leave` (App.jsx wires the events; this module owns the decisions).
//
// Why a state machine: the OS drag emits no DOM mouse events, so the drag is
// mirrored into FlexLayout's mouse-based drag engine by synthesising
// mousemove/mouseup at the OS cursor position. The previous implementation
// `await`ed the file read before starting the mirrored drag, so any drop
// released before the IPC resolved was dropped on the floor (the ~1-in-10–15
// flakiness in #42), and a `mouseup` with no preceding `mousemove` took
// FlexLayout's cancel path (no `dropInfo`, no `addNode`).
//
// This controller therefore starts the mirrored drag *synchronously* on
// drag-enter with an optimistic, language-only editor state and starts the
// file read in parallel. The read is a validation gate only: the editor does
// its own mount read for file-backed tabs (see EditorComponent's Bug 11 /
// Bug 9 handling), so the controller never seeds `content` — seeding
// `content: ''` would suppress that mount read and a late content update
// would be ignored for file-backed tabs. A read failure cancels the drag
// (pre-drop) or removes the just-added tab (post-drop), toasts, and cleans
// up the optimistic state.
//
// Sessions are per-drag objects, not a single "active" flag: a read that
// settles after its drag was dropped, left, or superseded is judged against
// that session's own phase, so a stale read can never toast, delete, or
// clean up a newer drag's tab. `primed` tracks whether any synthesised
// `mousemove` has ever crossed FlexLayout's 5px-from-origin threshold
// (`addTabWithDragAndDrop` starts at `_startX/_startY = 0`, `_dragging =
// false`); a drop that never primed the drag first gets a guaranteed
// threshold-crossing move, then the exact drop move, then `mouseup`.
//
// All DOM / IPC / React work goes through injected adapters, so the whole
// lifecycle is unit-testable with fakes (fileDrag.test.js).

import { classifyReadError, fileBaseName } from './fileDrop';
import { languageForFileName } from './editorLanguage';

// FlexLayout's drag threshold (DragDrop._onMouseMove): a `mousemove` only
// starts the drag when it is more than 5px from the start position. With
// `addTabWithDragAndDrop(undefined, ...)` the start position is (0, 0).
export const DRAG_THRESHOLD_PX = 5;

// Convert a Tauri drag payload position (physical px) to viewport CSS px
// for FlexLayout, which subtracts the layout rect itself. Returns undefined
// for a missing position.
export function toCssPosition(position, devicePixelRatio = 1) {
  if (!position || typeof position.x !== 'number' || typeof position.y !== 'number') {
    return undefined;
  }
  const dpr = devicePixelRatio || 1;
  return { x: position.x / dpr, y: position.y / dpr };
}

// True when a move from `start` to `position` crosses FlexLayout's threshold
// and therefore flips its `_dragging` flag.
export function exceedsDragThreshold(position, startPosition = { x: 0, y: 0 }) {
  if (!position || !startPosition) return false;
  return (
    Math.abs(startPosition.x - position.x) > DRAG_THRESHOLD_PX ||
    Math.abs(startPosition.y - position.y) > DRAG_THRESHOLD_PX
  );
}

// A position guaranteed to cross the threshold from the (0, 0) origin of an
// `addTabWithDragAndDrop(undefined, ...)` drag, kept near the drop so the
// transient drop target it computes is close to the real one (the exact
// drop-position move immediately follows and recomputes it). Client
// coordinates are non-negative, so `max(pos + 6, 6)` is always > 5.
export function primePosition(position) {
  return {
    x: Math.max(position.x + 6, DRAG_THRESHOLD_PX + 1),
    y: Math.max(position.y + 6, DRAG_THRESHOLD_PX + 1),
  };
}

// Tear a mirrored drag down via FlexLayout's private `_onDragCancel`, but
// only while the engine says a drag is actually in progress. Both terminal
// paths (`_onMouseUp` and `_onDragCancel` itself) set `_active = false` and
// `hideGlass()` clears `_rootElement`; an unguarded second call dereferences
// `undefined` (`this._rootElement.removeEventListener` — the #42 TypeError,
// via `_onDragLeave` and via App's post-drop `drag-leave`). Returns true when
// the cancel was dispatched.
export function cancelMirroredDrag(dragDrop) {
  if (!dragDrop || typeof dragDrop.isActive !== 'function' || !dragDrop.isActive()) {
    return false;
  }
  try {
    dragDrop._onDragCancel?.();
    return true;
  } catch {
    return false;
  }
}

// FlexLayout's glass pane listens for HTML5 drag events too. WebKitGTK still
// delivers DOM drag events for an OS file drag, and those interleave with the
// mirrored drag:
//  - `addTabWithDragAndDrop(undefined, …)` never seeds DragDrop._dragDepth,
//    so a DOM `dragleave` on the glass can drive `_onDragLeave` to
//    `_onDragCancel` and silently cancel the mirrored drag *before* Tauri's
//    `drag-drop` arrives (a failed drop with no console output);
//  - when Tauri's drop wins instead, the same delayed `dragleave` runs after
//    `hideGlass()` cleared `_rootElement`, throwing
//    `this._rootElement.removeEventListener` (the #42 error on success).
// The native mirror does not need FlexLayout's HTML5 handlers: Tauri drives
// it through `drag-enter`/`drag-over`/`drag-drop` and synthesized mouse
// events. Remove those three listeners from the glass and install one guard
// that only prevents WebKit's default drag/drop behaviour (navigation).
const guardedGlassPanes = new WeakSet();
const preventDefaultDragHandler = (event) => {
  if (event.type === 'dragenter' || event.type === 'dragover' || event.type === 'drop') {
    event.preventDefault();
    event.stopPropagation();
  }
};

export function suppressGlassDomDrag(dragDrop) {
  const glass = dragDrop?._glass;
  if (!glass) return false;
  if (dragDrop._onDragEnter) glass.removeEventListener('dragenter', dragDrop._onDragEnter);
  if (dragDrop._onMouseMove) glass.removeEventListener('dragover', dragDrop._onMouseMove);
  if (dragDrop._onDragLeave) glass.removeEventListener('dragleave', dragDrop._onDragLeave);
  if (!guardedGlassPanes.has(glass)) {
    glass.addEventListener('dragenter', preventDefaultDragHandler, { passive: false });
    glass.addEventListener('dragover', preventDefaultDragHandler, { passive: false });
    glass.addEventListener('drop', preventDefaultDragHandler, { passive: false });
    guardedGlassPanes.add(glass);
  }
  return true;
}

// Create the drag controller. Adapters (all supplied by App.jsx):
//   readTextFile(path)            -> Promise<{ success, content?, error? }> (may throw)
//   allocateEditorId()            -> string, synchronously unique (ref counter)
//   seedEditorState(editorId, path)   language-only optimistic editor state
//   removeEditorState(editorId)
//   startDrag(json, onDrop)       -> boolean (false = layout not mounted)
//   synthesize(type, x, y)        dispatch a synthetic document MouseEvent
//   cancelDrag()                  guarded cancelMirroredDrag(DragDrop.instance)
//   deleteTab(editorId)           remove a tab already added by the drop
//   toast(name, detail)
//   requestFocus(editorId)
export function createNativeFileDragController(deps) {
  const {
    readTextFile,
    allocateEditorId,
    seedEditorState,
    removeEditorState,
    startDrag,
    synthesize,
    cancelDrag,
    deleteTab,
    toast,
    requestFocus,
  } = deps;

  // The most recently begun session. Sessions that already dropped a tab
  // stay reachable through their captured read closure until the read
  // settles; only a still-dragging session is superseded by a new enter.
  let current = null;

  const clearCurrent = (session) => {
    if (current === session) current = null;
  };

  // End a still-dragging session without adding a tab: drop the optimistic
  // state and (optionally) tear the mirrored drag down. The session is
  // closed *before* cancelDrag so a re-entrant onDrop from the cancel path
  // sees an ended phase and is ignored.
  const endDraggingSession = (session, { cancel = false } = {}) => {
    // 'dropping' is the synchronous mouseup dispatch: onDrop may fire (or
    // the drop may resolve with no dropInfo) mid-dispatch.
    if (session.phase !== 'dragging' && session.phase !== 'dropping') return;
    session.phase = 'ended';
    clearCurrent(session);
    removeEditorState(session.editorId);
    if (cancel) cancelDrag();
  };

  const failRead = (session, error) => {
    if (session.phase === 'dragging') {
      endDraggingSession(session, { cancel: true });
      toast(fileBaseName(session.path), classifyReadError(error));
    } else if (session.phase === 'added') {
      session.phase = 'closed';
      clearCurrent(session);
      deleteTab(session.editorId);
      removeEditorState(session.editorId);
      toast(fileBaseName(session.path), classifyReadError(error));
    }
    // 'ended' / 'dropping' / 'closed': the drag already resolved without a
    // tab, or the session already settled — a late failure changes nothing.
  };

  const settleRead = (session, res) => {
    if (!res?.success) {
      failRead(session, res?.error);
      return;
    }
    // Read gate passed. While dragging, nothing to do — the drop still has
    // to land. After a drop the editor's own mount read owns the content;
    // this session is done.
    if (session.phase === 'added') {
      session.phase = 'closed';
      clearCurrent(session);
    }
  };

  const move = (session, position) => {
    if (!position) return;
    if (exceedsDragThreshold(position)) session.primed = true;
    synthesize('mousemove', position.x, position.y);
  };

  return {
    // Synchronous: start the mirrored drag and the file read in the same
    // tick, so a fast drop is never lost waiting for the IPC.
    handleEnter({ paths, position } = {}) {
      if (!paths || paths.length === 0) return false;
      const path = paths[0];
      if (current?.phase === 'dragging') {
        // Rapid re-enter before any leave/drop: tear the previous drag down
        // rather than letting startDrag early-return on its still-active
        // `_dragging` flag.
        endDraggingSession(current, { cancel: true });
      }
      const editorId = allocateEditorId();
      const session = {
        path,
        editorId,
        phase: 'dragging',
        primed: false,
        lastPosition: position,
      };
      const started = startDrag(
        {
          type: 'tab',
          name: fileBaseName(path),
          component: 'editor',
          id: editorId,
          // F9: full path as the tab tooltip; F13: file-backed tabs are not renamed.
          helpText: path,
          enableRename: false,
          config: { filePath: path },
        },
        (node) => {
          if (session.phase !== 'dragging' && session.phase !== 'dropping') return;
          if (node?.getId?.()) {
            session.phase = 'added';
            requestFocus(node.getId());
          } else {
            // Cancelled while dragging (e.g. FlexLayout's own dragleave
            // path) — FlexLayout only calls onDrop with no node when it
            // was dragging; a non-dragging mouseup never reaches here.
            endDraggingSession(session);
          }
        },
      );
      if (!started) return false;
      current = session;
      // Language-only: deliberately no `content` key (see module header).
      seedEditorState(editorId, path);
      if (position) move(session, position);
      // Parallel validation read. A rejection is a failure too.
      Promise.resolve()
        .then(() => readTextFile(path))
        .then(
          (res) => settleRead(session, res),
          (error) => failRead(session, error?.message ?? String(error)),
        );
      return true;
    },

    handleOver({ position } = {}) {
      if (current?.phase !== 'dragging' || !position) return;
      current.lastPosition = position;
      move(current, position);
    },

    handleDrop({ position } = {}) {
      const session = current;
      if (session?.phase !== 'dragging') return;
      const dropPosition = position ?? session.lastPosition;
      if (!dropPosition) {
        endDraggingSession(session);
        return;
      }
      session.phase = 'dropping';
      // A mouseup before any threshold-crossing mousemove takes the cancel
      // path with no dropInfo; prime first, then aim at the exact drop.
      if (!session.primed) {
        const prime = primePosition(dropPosition);
        session.primed = true;
        synthesize('mousemove', prime.x, prime.y);
      }
      move(session, dropPosition);
      synthesize('mouseup', dropPosition.x, dropPosition.y);
      // Synchronous dispatch: if onDrop ran, the phase is 'added' or
      // 'ended'. Still 'dropping' means FlexLayout computed no dropInfo
      // (released outside the layout) and never called onDrop — no tab was
      // added, so drop the optimistic state now instead of stranding it.
      if (session.phase === 'dropping') {
        session.phase = 'ended';
        clearCurrent(session);
        removeEditorState(session.editorId);
      }
    },

    handleLeave() {
      // Only a still-dragging session needs teardown. After a drop this is
      // a no-op — the engine already ended (and the unguarded cancel here
      // was a second crash path), and an 'added' session still awaits its
      // validation read.
      if (current?.phase === 'dragging') {
        endDraggingSession(current, { cancel: true });
      }
    },
  };
}
