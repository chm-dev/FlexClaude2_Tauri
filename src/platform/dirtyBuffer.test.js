// Unit tests for the dirty-buffer (unsaved-changes) helpers. Pure logic only —
// the buffer-vs-baseline comparison that decides whether a file-backed editor
// tab is dirty, and the close-prompt decision that picks between the
// unsaved-changes / changed-on-disk (F14) / combined confirmations.

import { describe, it, expect } from 'vitest';
import { isBufferDirty, initialDirtyBaseline, resolveEditorClosePrompt } from './dirtyBuffer';

describe('isBufferDirty', () => {
  it('is false when the buffer matches the baseline (no unsaved changes)', () => {
    expect(isBufferDirty('hello', 'hello')).toBe(false);
    expect(isBufferDirty('', '')).toBe(false);
    expect(isBufferDirty('line1\nline2', 'line1\nline2')).toBe(false);
  });

  it('is true when the buffer differs from the baseline (unsaved changes)', () => {
    expect(isBufferDirty('hello', 'hello!')).toBe(true);
    expect(isBufferDirty('hello', 'hello')).toBe(false);
    expect(isBufferDirty('', 'x')).toBe(true);
    expect(isBufferDirty('x', '')).toBe(true);
  });

  it('clears when the buffer is undone back to the baseline (exact comparison)', () => {
    // The point of the exact-comparison choice: editing then undoing to the
    // original content is no longer dirty — no false prompt on close.
    const baseline = 'function a() {}\n';
    expect(isBufferDirty(baseline, 'function a() { x }\n')).toBe(true);
    expect(isBufferDirty(baseline, 'function a() {}\n')).toBe(false);
  });

  it('never flags when the baseline is unknown (null/undefined)', () => {
    // A tab whose file has not loaded yet (or whose read failed) has no
    // reference to compare against — it must not raise a false "unsaved".
    expect(isBufferDirty(null, 'anything')).toBe(false);
    expect(isBufferDirty(undefined, 'anything')).toBe(false);
    expect(isBufferDirty(null, '')).toBe(false);
    expect(isBufferDirty(undefined, undefined)).toBe(false);
  });

  it('treats an empty-string baseline as a real baseline (0-like, not unknown)', () => {
    // '' is a valid loaded content (an empty file), not "unknown".
    expect(isBufferDirty('', '')).toBe(false);
    expect(isBufferDirty('', 'content')).toBe(true);
  });

  it('is whitespace- and case-sensitive (exact string comparison)', () => {
    expect(isBufferDirty('a', 'A')).toBe(true);
    expect(isBufferDirty('a', 'a ')).toBe(true);
    expect(isBufferDirty('a b', 'a  b')).toBe(true);
  });
});

describe('initialDirtyBaseline', () => {
  it('seeds the baseline from pre-read content for file-backed tabs', () => {
    expect(initialDirtyBaseline('C:/dir/file.txt', 'hello')).toBe('hello');
    expect(initialDirtyBaseline('C:/dir/file.txt', '')).toBe('');
  });

  it('returns null for a restored file-backed tab until the mount read resolves', () => {
    expect(initialDirtyBaseline('C:/dir/file.txt', undefined)).toBeNull();
  });

  it('never seeds a baseline for in-memory editors, even after a restart', () => {
    // Regression: a top-bar editor's content auto-persists to the layout, so
    // after a restart it round-trips back through initialContent. Seeding a
    // baseline from it flagged every later edit as unsaved (dot in tab).
    expect(initialDirtyBaseline(undefined, 'restored layout content')).toBeNull();
    expect(initialDirtyBaseline(null, 'restored layout content')).toBeNull();
    expect(initialDirtyBaseline('', 'restored layout content')).toBeNull();
    expect(initialDirtyBaseline(undefined, undefined)).toBeNull();
    // …and a null baseline never flags, whatever the buffer becomes.
    expect(isBufferDirty(initialDirtyBaseline(undefined, 'restored'), 'restored + edit')).toBe(false);
  });
});

describe('resolveEditorClosePrompt', () => {
  it('returns "none" when neither flag is set (close immediately)', () => {
    expect(resolveEditorClosePrompt(false, false)).toBe('none');
  });

  it('returns "dirty" for unsaved changes only', () => {
    expect(resolveEditorClosePrompt(true, false)).toBe('dirty');
  });

  it('returns "external" for a changed-on-disk file only (F14 unchanged)', () => {
    expect(resolveEditorClosePrompt(false, true)).toBe('external');
  });

  it('returns "both" when the tab is dirty AND externally modified', () => {
    expect(resolveEditorClosePrompt(true, true)).toBe('both');
  });

  it('is symmetric in its handling of the two flags (no flag is dropped)', () => {
    // Each flag independently forces a prompt; neither is silently ignored.
    expect(resolveEditorClosePrompt(true, false)).not.toBe('none');
    expect(resolveEditorClosePrompt(false, true)).not.toBe('none');
    expect(resolveEditorClosePrompt(true, true)).not.toBe('none');
    expect(resolveEditorClosePrompt(false, false)).toBe('none');
  });
});