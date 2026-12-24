// Unit tests for the bug-11 editor-mount readiness helpers. Pure logic only
// (node vitest, no DOM): the decisions that keep a restored file-backed tab's
// initial file load off Monaco's undo stack — @monaco-editor/react applies a
// post-mount `value` prop change via executeEdits + pushUndoStop (an undoable
// edit), so the <Editor> must not mount empty before the disk content is in
// hand.

import { describe, it, expect } from 'vitest';
import { needsInitialFileRead, shouldMountEditor } from './editorLoading';
import { isBufferDirty } from './dirtyBuffer';

describe('needsInitialFileRead', () => {
  it('is true only for a file-backed tab without pre-read content (the restore path)', () => {
    // Restored tab: bug 10 seeds a language-only editorStates entry, so
    // initialContent is undefined and the mount read owns the buffer.
    expect(needsInitialFileRead({ filePath: 'C:\\work\\notes.txt', initialContent: undefined })).toBe(true);
  });

  it('is false for the pre-read open/drag-drop path — content already in hand', () => {
    expect(needsInitialFileRead({ filePath: 'C:\\work\\notes.txt', initialContent: '' })).toBe(false);
    expect(needsInitialFileRead({ filePath: 'C:\\work\\notes.txt', initialContent: 'content' })).toBe(false);
  });

  it('is false for in-memory tabs — there is no file to read', () => {
    expect(needsInitialFileRead({ filePath: undefined, initialContent: undefined })).toBe(false);
    expect(needsInitialFileRead({ filePath: undefined, initialContent: 'layout content' })).toBe(false);
  });
});

describe('shouldMountEditor', () => {
  it('mounts in-memory tabs immediately, even before any read settles', () => {
    expect(shouldMountEditor({ filePath: undefined, initialContent: undefined, initialReadDone: false })).toBe(true);
    expect(shouldMountEditor({ filePath: undefined, initialContent: 'x', initialReadDone: false })).toBe(true);
  });

  it('mounts pre-read file-backed tabs immediately (Open dialog / drag-drop)', () => {
    expect(shouldMountEditor({ filePath: 'C:\\a.txt', initialContent: '', initialReadDone: false })).toBe(true);
    expect(shouldMountEditor({ filePath: 'C:\\a.txt', initialContent: 'content', initialReadDone: false })).toBe(true);
  });

  it('defers a restored file-backed tab until the mount read settles', () => {
    // The bug-11 window: mounting now would create the model empty and the
    // read's setCode() would land as an undoable executeEdits entry.
    expect(shouldMountEditor({ filePath: 'C:\\a.txt', initialContent: undefined, initialReadDone: false })).toBe(false);
  });

  it('mounts a restored tab once the read has settled — success or failure', () => {
    // Both settle paths flip initialReadDone: on success the model's initial
    // value is the disk content; on failure the editor still mounts (empty,
    // pre-fix behaviour) instead of hanging on the placeholder.
    expect(shouldMountEditor({ filePath: 'C:\\a.txt', initialContent: undefined, initialReadDone: true })).toBe(true);
    // Failure leaves the dirty baseline null (nothing was read), so dirty
    // tracking stays silent until a save re-baselines.
    expect(isBufferDirty(null, '')).toBe(false);
  });

  it('never unmounts a live editor over a Save As rebind', () => {
    // An in-memory tab seeds initialReadDone = true (no read required at
    // mount); a later filePath binding must not tear the editor down.
    expect(shouldMountEditor({ filePath: 'C:\\saved.txt', initialContent: undefined, initialReadDone: true })).toBe(true);
  });
});

describe('bug 11 end-to-end (pure logic)', () => {
  it('a restored tab never mounts <Editor> with empty content', () => {
    const filePath = 'C:\\work\\restore.txt';
    const diskContent = 'line 1\nline 2';

    // First render: the tab requires an initial read, so initialReadDone
    // starts false and the mount gate defers the <Editor> (placeholder).
    expect(needsInitialFileRead({ filePath, initialContent: undefined })).toBe(true);
    const initialReadDone = !needsInitialFileRead({ filePath, initialContent: undefined });
    expect(shouldMountEditor({ filePath, initialContent: undefined, initialReadDone })).toBe(false);

    // The mount read settles with the disk content (setCode + baseline +
    // initialReadDone batch together): the editor's FIRST render carries the
    // content as `value`, so the model starts from the file — the initial
    // load is not an undoable edit, and Ctrl+Z after launch cannot clear it.
    expect(shouldMountEditor({ filePath, initialContent: undefined, initialReadDone: true })).toBe(true);

    // Dirty semantics unchanged: baseline = disk content, clean until edited;
    // undoing a later edit back to the file content clears the flag again.
    expect(isBufferDirty(diskContent, diskContent)).toBe(false);
    expect(isBufferDirty(diskContent, `${diskContent}\nedit`)).toBe(true);
    expect(isBufferDirty(diskContent, diskContent)).toBe(false);
  });

  it('the pre-read open path mounts with content and no read wait', () => {
    const filePath = 'C:\\work\\opened.txt';
    // openFilePathInEditor pre-reads and seeds editorStates[id].content, so
    // the component skips its own read and mounts immediately.
    expect(needsInitialFileRead({ filePath, initialContent: 'pre-read' })).toBe(false);
    expect(shouldMountEditor({ filePath, initialContent: 'pre-read', initialReadDone: false })).toBe(true);
  });
});