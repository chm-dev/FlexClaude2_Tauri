// Unit tests for the native file-drag state machine (#42). Pure adapter
// fakes only: the controller owns the lifecycle decisions (synchronous drag
// start, parallel read gate, priming, session phases, guarded cancel) and
// every DOM / IPC / React effect is injected. No DOM, no Tauri.

import { describe, it, expect, vi } from 'vitest';
import {
  createNativeFileDragController,
  cancelMirroredDrag,
  suppressGlassDomDrag,
  toCssPosition,
  exceedsDragThreshold,
  primePosition,
} from './fileDrag';

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

// Drain the microtask chain (controller defers the read behind a
// `Promise.resolve().then(...)` so a synchronous enter is never blocked).
const flush = () => new Promise((r) => setTimeout(r, 0));

function makeController(overrides = {}) {
  const calls = {
    startDrag: [],
    synthesize: [],
    seed: [],
    remove: [],
    cancel: 0,
    deleteTab: [],
    toast: [],
    focus: [],
    reads: [],
  };
  const pendingReads = [];
  let counter = 1;
  const controller = createNativeFileDragController({
    readTextFile: (path) => {
      calls.reads.push(path);
      const d = deferred();
      pendingReads.push(d);
      return d.promise;
    },
    allocateEditorId: () => `editor-${++counter}`,
    seedEditorState: (editorId, path) => calls.seed.push([editorId, path]),
    removeEditorState: (editorId) => calls.remove.push(editorId),
    startDrag: (json, onDrop) => {
      calls.startDrag.push({ json, onDrop });
      return overrides.startDragResult ?? true;
    },
    // Real FlexLayout calls onDrop synchronously inside the mouseup
    // dispatch (onDragEnd), before the controller's post-dispatch check —
    // emulate that when autoDrop is set; tests that need the no-dropInfo
    // case simply leave it off.
    synthesize: (type, x, y) => {
      calls.synthesize.push([type, x, y]);
      if (type === 'mouseup' && overrides.autoDrop) {
        const last = calls.startDrag[calls.startDrag.length - 1];
        last.onDrop(node(last.json.id));
      }
    },
    cancelDrag: () => {
      calls.cancel += 1;
      return true;
    },
    deleteTab: (editorId) => calls.deleteTab.push(editorId),
    toast: (name, detail) => calls.toast.push([name, detail]),
    requestFocus: (editorId) => calls.focus.push(editorId),
    ...overrides.deps,
  });
  return { controller, calls, pendingReads };
}

const node = (id) => ({ getId: () => id });

describe('handleEnter', () => {
  it('starts the mirrored drag synchronously, before the read resolves', async () => {
    const { controller, calls } = makeController();
    expect(controller.handleEnter({ paths: ['/home/user/notes.txt'], position: { x: 100, y: 80 } }))
      .toBe(true);
    // Drag started and initial move synthesised in the same tick — the
    // regression test for the #42 race (old code awaited the read first).
    expect(calls.startDrag).toHaveLength(1);
    expect(calls.startDrag[0].json).toMatchObject({
      type: 'tab',
      name: 'notes.txt',
      component: 'editor',
      id: 'editor-2',
      helpText: '/home/user/notes.txt',
      enableRename: false,
      config: { filePath: '/home/user/notes.txt' },
    });
    expect(calls.seed).toEqual([['editor-2', '/home/user/notes.txt']]);
    expect(calls.synthesize).toEqual([['mousemove', 100, 80]]);
    // Read starts in parallel (next microtask) — not awaited, not blocking.
    await flush();
    expect(calls.reads).toEqual(['/home/user/notes.txt']);
  });

  it('ignores an enter with no paths', () => {
    const { controller, calls } = makeController();
    expect(controller.handleEnter({ paths: [] })).toBe(false);
    expect(controller.handleEnter({})).toBe(false);
    expect(calls.startDrag).toHaveLength(0);
    expect(calls.reads).toHaveLength(0);
  });

  it('does not seed or read when the layout is not mounted', () => {
    const { controller, calls } = makeController({ startDragResult: false });
    expect(controller.handleEnter({ paths: ['/a.txt'], position: { x: 10, y: 10 } })).toBe(false);
    expect(calls.seed).toHaveLength(0);
    expect(calls.reads).toHaveLength(0);
    expect(calls.synthesize).toHaveLength(0);
  });

  it('supersedes a still-dragging session instead of stranding it', async () => {
    const { controller, calls, pendingReads } = makeController();
    controller.handleEnter({ paths: ['/a.txt'], position: { x: 100, y: 100 } });
    controller.handleEnter({ paths: ['/b.md'], position: { x: 120, y: 120 } });
    expect(calls.cancel).toBe(1);
    expect(calls.remove).toEqual(['editor-2']);
    expect(calls.startDrag).toHaveLength(2);
    expect(calls.startDrag[1].json.id).toBe('editor-3');
    // The superseded read settling late must not toast or clean up the new drag.
    await flush();
    pendingReads[0].resolve({ success: false, error: 'invalid UTF-8' });
    await flush();
    expect(calls.toast).toHaveLength(0);
    expect(calls.remove).toEqual(['editor-2']);
    await flush();
    pendingReads[1].resolve({ success: true, content: 'hello' });
    await flush();
    expect(calls.cancel).toBe(1);
  });
});

describe('handleOver / handleDrop', () => {
  it('mirrors over positions and drops with mousemove then mouseup', () => {
    const { controller, calls } = makeController({ autoDrop: true });
    controller.handleEnter({ paths: ['/a.txt'], position: { x: 100, y: 100 } });
    controller.handleOver({ position: { x: 150, y: 140 } });
    controller.handleDrop({ position: { x: 160, y: 150 } });
    expect(calls.synthesize).toEqual([
      ['mousemove', 100, 100],
      ['mousemove', 150, 140],
      ['mousemove', 160, 150],
      ['mouseup', 160, 150],
    ]);
    expect(calls.focus).toEqual(['editor-2']);
    expect(calls.remove).toHaveLength(0);
  });

  it('primes the drag when no move ever crossed the 5px threshold from (0, 0)', () => {
    const { controller, calls } = makeController();
    controller.handleEnter({ paths: ['/a.txt'], position: { x: 3, y: 3 } });
    controller.handleDrop({ position: { x: 3, y: 3 } });
    expect(calls.synthesize).toEqual([
      ['mousemove', 3, 3],
      ['mousemove', 9, 9], // prime: guaranteed > 5px from the (0, 0) start
      ['mousemove', 3, 3], // exact drop position recomputes the drop target
      ['mouseup', 3, 3],
    ]);
  });

  it('falls back to the last over position when the drop has none', () => {
    const { controller, calls } = makeController();
    controller.handleEnter({ paths: ['/a.txt'], position: { x: 100, y: 100 } });
    controller.handleOver({ position: { x: 150, y: 150 } });
    controller.handleDrop({});
    expect(calls.synthesize.slice(-2)).toEqual([
      ['mousemove', 150, 150],
      ['mouseup', 150, 150],
    ]);
  });

  it('drops the optimistic state when no drop target was hit (onDrop never called)', async () => {
    const { controller, calls, pendingReads } = makeController();
    controller.handleEnter({ paths: ['/a.txt'], position: { x: 100, y: 100 } });
    controller.handleDrop({ position: { x: 100, y: 100 } });
    // No onDrop invocation: released outside the layout. The session is
    // closed now, not stranded, and a late read failure changes nothing.
    expect(calls.remove).toEqual(['editor-2']);
    await flush();
    pendingReads[0].resolve({ success: false, error: 'invalid UTF-8' });
    await flush();
    expect(calls.toast).toHaveLength(0);
    expect(calls.deleteTab).toHaveLength(0);
  });

  it('cleans up when FlexLayout cancels while dragging (onDrop with no node)', () => {
    const { controller, calls } = makeController();
    controller.handleEnter({ paths: ['/a.txt'], position: { x: 100, y: 100 } });
    calls.startDrag[0].onDrop(undefined);
    expect(calls.remove).toEqual(['editor-2']);
    // A following tauri drag-leave must not cancel again.
    controller.handleLeave();
    expect(calls.cancel).toBe(0);
  });

  it('ignores over / drop / leave with no active drag', () => {
    const { controller, calls } = makeController();
    controller.handleOver({ position: { x: 10, y: 10 } });
    controller.handleDrop({ position: { x: 10, y: 10 } });
    controller.handleLeave();
    expect(calls.synthesize).toHaveLength(0);
    expect(calls.cancel).toBe(0);
  });
});

describe('read gate', () => {
  it('cancels the drag and toasts when the read fails before the drop', async () => {
    const { controller, calls, pendingReads } = makeController();
    controller.handleEnter({ paths: ['/bin.dat'], position: { x: 100, y: 100 } });
    await flush();
    pendingReads[0].resolve({ success: false, error: 'stream did not contain valid UTF-8' });
    await flush();
    expect(calls.cancel).toBe(1);
    expect(calls.remove).toEqual(['editor-2']);
    expect(calls.toast).toEqual([
      ['bin.dat', 'The file is not a valid text file (binary content).'],
    ]);
    // The cancelled drag ignores further movement.
    controller.handleOver({ position: { x: 120, y: 120 } });
    controller.handleDrop({ position: { x: 120, y: 120 } });
    expect(calls.synthesize).toHaveLength(1); // only the enter move
  });

  it('treats a rejected read promise as a failure', async () => {
    const { controller, calls, pendingReads } = makeController();
    controller.handleEnter({ paths: ['/a.txt'], position: { x: 100, y: 100 } });
    await flush();
    pendingReads[0].reject(new Error('boom'));
    await flush();
    expect(calls.cancel).toBe(1);
    expect(calls.toast).toEqual([['a.txt', 'boom']]);
  });

  it('removes the added tab when the read fails after the drop', async () => {
    const { controller, calls, pendingReads } = makeController({ autoDrop: true });
    controller.handleEnter({ paths: ['/bin.dat'], position: { x: 100, y: 100 } });
    controller.handleDrop({ position: { x: 120, y: 120 } });
    await flush();
    pendingReads[0].resolve({ success: false, error: 'invalid utf-8' });
    await flush();
    expect(calls.deleteTab).toEqual(['editor-2']);
    expect(calls.remove).toEqual(['editor-2']);
    expect(calls.toast).toHaveLength(1);
    expect(calls.cancel).toBe(0);
  });

  it('keeps the added tab when the read succeeds after the drop', async () => {
    const { controller, calls, pendingReads } = makeController({ autoDrop: true });
    controller.handleEnter({ paths: ['/a.txt'], position: { x: 100, y: 100 } });
    controller.handleDrop({ position: { x: 120, y: 120 } });
    await flush();
    pendingReads[0].resolve({ success: true, content: 'hi' });
    await flush();
    expect(calls.deleteTab).toHaveLength(0);
    expect(calls.toast).toHaveLength(0);
    // Session closed: a trailing drag-leave is a no-op.
    controller.handleLeave();
    expect(calls.cancel).toBe(0);
  });

  it('does not cancel when the read succeeds while dragging', async () => {
    const { controller, calls, pendingReads } = makeController({ autoDrop: true });
    controller.handleEnter({ paths: ['/a.txt'], position: { x: 100, y: 100 } });
    await flush();
    pendingReads[0].resolve({ success: true, content: 'hi' });
    await flush();
    expect(calls.cancel).toBe(0);
    controller.handleDrop({ position: { x: 120, y: 120 } });
    expect(calls.focus).toEqual(['editor-2']);
  });
});

describe('handleLeave', () => {
  it('cancels and cleans up when the drag leaves before the drop', async () => {
    const { controller, calls, pendingReads } = makeController();
    controller.handleEnter({ paths: ['/a.txt'], position: { x: 100, y: 100 } });
    controller.handleLeave();
    expect(calls.cancel).toBe(1);
    expect(calls.remove).toEqual(['editor-2']);
    // A late read failure must not toast for a drag that already ended.
    await flush();
    pendingReads[0].resolve({ success: false, error: 'invalid UTF-8' });
    await flush();
    expect(calls.toast).toHaveLength(0);
  });

  it('is a no-op after a successful drop (post-drop drag-leave crash path)', async () => {
    const { controller, calls, pendingReads } = makeController({ autoDrop: true });
    controller.handleEnter({ paths: ['/a.txt'], position: { x: 100, y: 100 } });
    controller.handleDrop({ position: { x: 120, y: 120 } });
    controller.handleLeave();
    expect(calls.cancel).toBe(0);
    // The pending read still gates the added tab.
    await flush();
    pendingReads[0].resolve({ success: false, error: 'invalid UTF-8' });
    await flush();
    expect(calls.deleteTab).toEqual(['editor-2']);
  });
});

describe('cancelMirroredDrag', () => {
  it('does not call the private cancel when the engine is inactive', () => {
    const onCancel = vi.fn();
    expect(cancelMirroredDrag({ isActive: () => false, _onDragCancel: onCancel })).toBe(false);
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('calls the private cancel once when active', () => {
    const onCancel = vi.fn();
    expect(cancelMirroredDrag({ isActive: () => true, _onDragCancel: onCancel })).toBe(true);
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('swallows a throwing cancel and tolerates a missing instance', () => {
    expect(cancelMirroredDrag({ isActive: () => true, _onDragCancel: () => { throw new Error('x'); } })).toBe(false);
    expect(cancelMirroredDrag(null)).toBe(false);
    expect(cancelMirroredDrag({})).toBe(false);
  });
});

describe('suppressGlassDomDrag', () => {
  const makeGlass = () => {
    const listeners = new Map();
    return {
      listeners,
      addEventListener: vi.fn((type, fn) => listeners.set(type, fn)),
      removeEventListener: vi.fn(),
    };
  };

  it('removes FlexLayout HTML5 drag listeners and installs the default guard', () => {
    const glass = makeGlass();
    const onDragEnter = vi.fn();
    const onMouseMove = vi.fn();
    const onDragLeave = vi.fn();
    const dragDrop = {
      _glass: glass,
      _onDragEnter: onDragEnter,
      _onMouseMove: onMouseMove,
      _onDragLeave: onDragLeave,
    };
    expect(suppressGlassDomDrag(dragDrop)).toBe(true);
    expect(glass.removeEventListener).toHaveBeenCalledWith('dragenter', onDragEnter);
    expect(glass.removeEventListener).toHaveBeenCalledWith('dragover', onMouseMove);
    expect(glass.removeEventListener).toHaveBeenCalledWith('dragleave', onDragLeave);
    expect(glass.listeners.has('dragenter')).toBe(true);
    expect(glass.listeners.has('dragover')).toBe(true);
    expect(glass.listeners.has('drop')).toBe(true);
    expect(glass.listeners.has('dragleave')).toBe(false);
  });

  it('prevents the default drag/drop action but never cancels on dragleave', () => {
    const glass = makeGlass();
    suppressGlassDomDrag({ _glass: glass });
    for (const type of ['dragenter', 'dragover', 'drop']) {
      const event = { type, preventDefault: vi.fn(), stopPropagation: vi.fn() };
      glass.listeners.get(type)(event);
      expect(event.preventDefault).toHaveBeenCalled();
      expect(event.stopPropagation).toHaveBeenCalled();
    }
    // No guard listener exists for dragleave, so a stray DOM dragleave is inert.
    expect(glass.listeners.get('dragleave')).toBeUndefined();
  });

  it('is idempotent for the same glass and tolerates a missing glass', () => {
    const glass = makeGlass();
    const dragDrop = { _glass: glass };
    expect(suppressGlassDomDrag(dragDrop)).toBe(true);
    expect(suppressGlassDomDrag(dragDrop)).toBe(true);
    expect(glass.addEventListener).toHaveBeenCalledTimes(3);
    expect(suppressGlassDomDrag(null)).toBe(false);
    expect(suppressGlassDomDrag({})).toBe(false);
  });
});

describe('coordinate helpers', () => {
  it('toCssPosition divides physical px by the device pixel ratio', () => {
    expect(toCssPosition({ x: 200, y: 100 }, 2)).toEqual({ x: 100, y: 50 });
    expect(toCssPosition({ x: 200, y: 100 }, 1)).toEqual({ x: 200, y: 100 });
    expect(toCssPosition(null)).toBeUndefined();
    expect(toCssPosition({ x: '10', y: 10 })).toBeUndefined();
  });

  it('exceedsDragThreshold uses a strict > 5px comparison', () => {
    expect(exceedsDragThreshold({ x: 5, y: 0 })).toBe(false);
    expect(exceedsDragThreshold({ x: 6, y: 0 })).toBe(true);
    expect(exceedsDragThreshold({ x: 0, y: -6 })).toBe(true);
    expect(exceedsDragThreshold({ x: 3, y: 3 })).toBe(false);
  });

  it('primePosition is always more than 5px from the origin', () => {
    expect(primePosition({ x: 0, y: 0 })).toEqual({ x: 6, y: 6 });
    expect(primePosition({ x: 3, y: 3 })).toEqual({ x: 9, y: 9 });
    expect(primePosition({ x: 100, y: 100 })).toEqual({ x: 106, y: 106 });
  });
});
