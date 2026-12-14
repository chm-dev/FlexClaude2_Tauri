// P9: unit tests for the pure scrollback helpers (plan §7 polish table):
// capture/trim from an xterm-shaped buffer and envelope parsing for restore.
// The terminal is stubbed — only `buffer.normal.{length,getLine}` and
// `line.{translateToString,isWrapped}` are touched by the code under test.

import { describe, it, expect } from 'vitest';
import {
  SCROLLBACK_MAX_TEXT,
  LEGACY_SESSION_MARKER,
  trimTrailingBlankLines,
  captureScrollbackLines,
  parseHistoryEntry,
} from './scrollback';

// lines: [{ text, wrapped? }] oldest→newest, as xterm's buffer reports them.
const makeTerminal = (lines) => ({
  buffer: {
    normal: {
      length: lines.length,
      getLine: (y) => {
        const l = lines[y];
        if (!l) return null;
        return {
          // Real BufferLine.translateToString(true) trims trailing no-content
          // cells; mirror that so capture semantics match production.
          translateToString: (trimEnd) =>
            trimEnd ? l.text.replace(/\s+$/, '') : l.text,
          isWrapped: l.wrapped === true,
        };
      },
    },
  },
});

describe('trimTrailingBlankLines', () => {
  it('drops trailing empty and whitespace-only lines', () => {
    expect(trimTrailingBlankLines(['a', 'b', '', '   ', '\t'])).toEqual(['a', 'b']);
  });

  it('keeps interior blank lines', () => {
    expect(trimTrailingBlankLines(['a', '', 'b'])).toEqual(['a', '', 'b']);
  });

  it('returns the same array when nothing is trailing', () => {
    const lines = ['a', 'b'];
    expect(trimTrailingBlankLines(lines)).toBe(lines);
  });

  it('handles all-blank and empty input', () => {
    expect(trimTrailingBlankLines(['', '  '])).toEqual([]);
    expect(trimTrailingBlankLines([])).toEqual([]);
  });
});

describe('captureScrollbackLines', () => {
  it('captures oldest→newest, trimmed at the tail', () => {
    const t = makeTerminal([
      { text: 'old' },
      { text: 'prompt> ' },
      { text: '' },
      { text: '' },
    ]);
    expect(captureScrollbackLines(t)).toEqual(['old', 'prompt>']);
  });

  it('re-joins wrapped continuation lines into logical lines', () => {
    const t = makeTerminal([
      { text: 'hello' },
      { text: ' world', wrapped: true },
      { text: 'next' },
    ]);
    expect(captureScrollbackLines(t)).toEqual(['hello world', 'next']);
  });

  it('returns null for an empty or all-blank buffer', () => {
    expect(captureScrollbackLines(makeTerminal([]))).toBeNull();
    expect(captureScrollbackLines(makeTerminal([{ text: '' }, { text: '   ' }]))).toBeNull();
  });

  it('bounds the capture at SCROLLBACK_MAX_TEXT, keeping the newest lines', () => {
    // ~200 KB of content: over the 128 KiB cap, so only the tail survives.
    const filler = 'x'.repeat(1000);
    const lines = Array.from({ length: 200 }, (_, i) => ({ text: `${i}:${filler}` }));
    const captured = captureScrollbackLines(makeTerminal(lines));
    expect(captured).not.toBeNull();
    const bytes = captured.reduce((n, l) => n + l.length + 1, 0);
    expect(bytes).toBeLessThanOrEqual(SCROLLBACK_MAX_TEXT); // cap checked before each push
    expect(captured[captured.length - 1]).toBe(lines[199].text); // newest kept
    expect(captured.length).toBeLessThan(200); // older lines dropped
    expect(captured[0]).toMatch(/^\d+:x+$/);
  });

  it('treats a wrapped line as a continuation even when it starts the capture', () => {
    // Cap dropped everything before the wrap point; the fragment still stitches
    // onto whatever survives (no orphan crash when lines is empty).
    const t = makeTerminal([{ text: 'orphan', wrapped: true }]);
    expect(captureScrollbackLines(t)).toEqual(['orphan']);
  });
});

describe('parseHistoryEntry', () => {
  it('passes v3 plain-text lines through with savedAt', () => {
    const entry = parseHistoryEntry({ t: 1234, v: 3, lines: ['a', 'b'] });
    expect(entry).toEqual({ savedAt: 1234, lines: ['a', 'b'] });
  });

  it('defaults savedAt to 0 when t is missing', () => {
    expect(parseHistoryEntry({ lines: ['a'] }).savedAt).toBe(0);
  });

  it('strips the legacy session marker (v3 and v1)', () => {
    expect(parseHistoryEntry({ t: 1, lines: [LEGACY_SESSION_MARKER, 'a'] }))
      .toEqual({ savedAt: 1, lines: ['a'] });
    expect(parseHistoryEntry(`${LEGACY_SESSION_MARKER}\na`))
      .toEqual({ savedAt: 0, lines: ['a'] });
  });

  it('trims polluted trailing viewport rows; all-blank restores nothing', () => {
    expect(parseHistoryEntry({ t: 1, lines: ['a', '', ''] }))
      .toEqual({ savedAt: 1, lines: ['a'] });
    expect(parseHistoryEntry({ t: 1, lines: ['', '  '] })).toBeNull();
  });

  it('downgrades retired v2 coloured runs to plain text', () => {
    const entry = parseHistoryEntry({
      t: 7,
      v: 2,
      lines: [
        { t: 'red', r: [{ fg: '#f00', text: 'red' }] },
        { t: '  ', r: [] }, // blank runs are dropped
        { t: 'green', r: [] },
      ],
    });
    expect(entry).toEqual({ savedAt: 7, lines: ['red', 'green'] });
  });

  it('returns null for empty v2', () => {
    expect(parseHistoryEntry({ t: 1, v: 2, lines: [] })).toBeNull();
    expect(parseHistoryEntry({ t: 1, v: 2, lines: [{ t: '  ' }] })).toBeNull();
  });

  it('reads legacy v1 shapes (raw string or {text})', () => {
    expect(parseHistoryEntry('one\ntwo')).toEqual({ savedAt: 0, lines: ['one', 'two'] });
    expect(parseHistoryEntry({ text: 'a\nb' })).toEqual({ savedAt: 0, lines: ['a', 'b'] });
  });

  it('returns null for junk / empty input', () => {
    expect(parseHistoryEntry(null)).toBeNull();
    expect(parseHistoryEntry(undefined)).toBeNull();
    expect(parseHistoryEntry({})).toBeNull();
    expect(parseHistoryEntry({ text: '' })).toBeNull();
    expect(parseHistoryEntry({ lines: [1, 2] })).toBeNull(); // not a v3 string array, not v2
  });
});