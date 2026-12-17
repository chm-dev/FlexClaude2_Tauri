// Unit tests for the F14 external-change detection helper. Pure logic only —
// the mtime comparison that decides whether a file-backed editor tab is
// flagged as "changed on disk".

import { describe, it, expect } from 'vitest';
import { isExternallyModified, MTIME_POLL_INTERVAL_MS } from './fileChangeDetection';

describe('isExternallyModified', () => {
  it('is false when the mtime matches the baseline (no change)', () => {
    expect(isExternallyModified(1000, 1000)).toBe(false);
    expect(isExternallyModified(1700000000000, 1700000000000)).toBe(false);
  });

  it('is true when the mtime differs (file changed on disk)', () => {
    expect(isExternallyModified(1000, 1001)).toBe(true);
    expect(isExternallyModified(1000, 999)).toBe(true);
    expect(isExternallyModified(1700000000000, 1700000000123)).toBe(true);
  });

  it('never flags when the baseline is unknown (null/undefined/NaN)', () => {
    // A tab that has not recorded a baseline yet must not raise a false flag.
    expect(isExternallyModified(null, 1000)).toBe(false);
    expect(isExternallyModified(undefined, 1000)).toBe(false);
    expect(isExternallyModified(NaN, 1000)).toBe(false);
    expect(isExternallyModified(Infinity, 1000)).toBe(false);
  });

  it('never flags when the current stat is unknown (failed poll)', () => {
    // `{success:false}` (file deleted / unreadable) resolves to no mtime —
    // treated as "unknown", never as a change.
    expect(isExternallyModified(1000, null)).toBe(false);
    expect(isExternallyModified(1000, undefined)).toBe(false);
    expect(isExternallyModified(1000, NaN)).toBe(false);
    expect(isExternallyModified(1000, Infinity)).toBe(false);
  });

  it('never flags when both sides are unknown', () => {
    expect(isExternallyModified(null, null)).toBe(false);
    expect(isExternallyModified(undefined, undefined)).toBe(false);
    expect(isExternallyModified(NaN, NaN)).toBe(false);
  });

  it('ignores non-number types (defensive against malformed IPC payloads)', () => {
    expect(isExternallyModified('1000', '1001')).toBe(false);
    expect(isExternallyModified('1000', 1001)).toBe(false);
    expect(isExternallyModified(1000, '1001')).toBe(false);
    expect(isExternallyModified({}, 1001)).toBe(false);
  });

  it('distinguishes 0 from a real mtime (0 is a valid baseline)', () => {
    // 0 is not "unknown" — it is a finite number. A change away from 0 flags.
    expect(isExternallyModified(0, 0)).toBe(false);
    expect(isExternallyModified(0, 1)).toBe(true);
    expect(isExternallyModified(1, 0)).toBe(true);
  });
});

describe('MTIME_POLL_INTERVAL_MS', () => {
  it('is a positive finite number of milliseconds', () => {
    expect(typeof MTIME_POLL_INTERVAL_MS).toBe('number');
    expect(Number.isFinite(MTIME_POLL_INTERVAL_MS)).toBe(true);
    expect(MTIME_POLL_INTERVAL_MS).toBeGreaterThan(0);
  });
});