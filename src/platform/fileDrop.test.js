// Unit tests for the file-drop helpers (dragging a text file from Explorer
// onto the layout). Pure logic only — `text/uri-list` parsing, the 10 MiB
// size gate, the binary/read-error classification, the file-name extract, and
// the byte-read fallback's UTF-8 decode (the binary gate).

import { describe, it, expect } from 'vitest';
import {
  MAX_DROP_FILE_SIZE,
  parseFileDropPath,
  isOversizedDrop,
  classifyReadError,
  fileBaseName,
  decodeDroppedText,
} from './fileDrop';

describe('parseFileDropPath', () => {
  it('parses a drive-letter file URI into a Windows path', () => {
    expect(parseFileDropPath('file:///C:/Users/test/notes.txt')).toBe('C:/Users/test/notes.txt');
    expect(parseFileDropPath('file:///D:/dev/project/src/main.rs')).toBe('D:/dev/project/src/main.rs');
  });

  it('decodes percent-encoding (spaces, hashes, unicode)', () => {
    expect(parseFileDropPath('file:///C:/Users/my%20file.txt')).toBe('C:/Users/my file.txt');
    expect(parseFileDropPath('file:///C:/dir/file%231.txt')).toBe('C:/dir/file#1.txt');
    expect(parseFileDropPath('file:///C:/dir/caf%C3%A9.txt')).toBe('C:/dir/café.txt');
  });

  it('takes the first file from a multi-line payload', () => {
    expect(parseFileDropPath('file:///C:/a.txt\r\nfile:///C:/b.txt')).toBe('C:/a.txt');
    expect(parseFileDropPath('file:///C:/a.txt\nfile:///C:/b.txt\n')).toBe('C:/a.txt');
  });

  it('skips comment and non-file lines', () => {
    expect(parseFileDropPath('# a comment\r\nfile:///C:/a.txt')).toBe('C:/a.txt');
    expect(parseFileDropPath('http://example.com/x\r\nfile:///C:/a.txt')).toBe('C:/a.txt');
  });

  it('parses a UNC file URI', () => {
    expect(parseFileDropPath('file://server/share/file.txt')).toBe('\\\\server/share/file.txt');
  });

  it('returns null for empty, malformed, or file-less input', () => {
    expect(parseFileDropPath('')).toBe(null);
    expect(parseFileDropPath(null)).toBe(null);
    expect(parseFileDropPath(undefined)).toBe(null);
    expect(parseFileDropPath('# only a comment')).toBe(null);
    expect(parseFileDropPath('not a uri at all')).toBe(null);
  });

  it('falls back to a manual strip when the URL is malformed but scheme-prefixed', () => {
    // A stray character that breaks `new URL` still yields a usable path via
    // the manual fallback rather than losing the drop entirely.
    const result = parseFileDropPath('file:///C:/dir/file.txt extra');
    expect(result).toBeTruthy();
    expect(result).toContain('C:/dir/file.txt');
  });
});

describe('isOversizedDrop', () => {
  it('allows files up to and including the 10 MiB cap', () => {
    expect(isOversizedDrop(0)).toBe(false);
    expect(isOversizedDrop(1024)).toBe(false);
    expect(isOversizedDrop(MAX_DROP_FILE_SIZE)).toBe(false); // exactly 10 MiB is OK
  });

  it('rejects files strictly larger than the cap', () => {
    expect(isOversizedDrop(MAX_DROP_FILE_SIZE + 1)).toBe(true);
    expect(isOversizedDrop(15 * 1024 * 1024)).toBe(true);
  });

  it('treats a missing/non-numeric size as not oversized (backend is the backstop)', () => {
    expect(isOversizedDrop(undefined)).toBe(false);
    expect(isOversizedDrop(null)).toBe(false);
    expect(isOversizedDrop('big')).toBe(false);
    expect(isOversizedDrop(NaN)).toBe(false);
    expect(isOversizedDrop(Infinity)).toBe(false);
  });
});

describe('classifyReadError', () => {
  it('reports invalid UTF-8 as binary content', () => {
    expect(classifyReadError('cannot read C:\\x\\a.bin: stream did not contain valid UTF-8'))
      .toBe('The file is not a valid text file (binary content).');
    expect(classifyReadError('invalid utf-8 sequence')).toBe('The file is not a valid text file (binary content).');
  });

  it('surfaces other read errors as-is', () => {
    expect(classifyReadError('file not found: C:\\x\\a.txt')).toBe('file not found: C:\\x\\a.txt');
    expect(classifyReadError('access is denied')).toBe('access is denied');
  });

  it('falls back to a generic message when there is no error text', () => {
    expect(classifyReadError('')).toBe('The file could not be read.');
    expect(classifyReadError(null)).toBe('The file could not be read.');
    expect(classifyReadError(undefined)).toBe('The file could not be read.');
  });
});

describe('fileBaseName', () => {
  it('extracts the file name from forward- or back-slash paths', () => {
    expect(fileBaseName('C:/Users/test/notes.txt')).toBe('notes.txt');
    expect(fileBaseName('C:\\Users\\test\\notes.txt')).toBe('notes.txt');
    expect(fileBaseName('notes.txt')).toBe('notes.txt');
  });

  it('returns an empty string for empty input', () => {
    expect(fileBaseName('')).toBe('');
    expect(fileBaseName(null)).toBe('');
    expect(fileBaseName(undefined)).toBe('');
  });
});

describe('decodeDroppedText', () => {
  it('decodes valid UTF-8 bytes to text', () => {
    const bytes = new TextEncoder().encode('hello wörld\nsecond line');
    expect(decodeDroppedText(bytes)).toBe('hello wörld\nsecond line');
  });

  it('decodes an empty buffer to an empty string (not binary)', () => {
    expect(decodeDroppedText(new Uint8Array())).toBe('');
    expect(decodeDroppedText(new ArrayBuffer(0))).toBe('');
  });

  it('returns null for invalid UTF-8 (binary content)', () => {
    // 0xFF is never valid in UTF-8 (here it also looks like a UTF-16 BOM).
    expect(decodeDroppedText(new Uint8Array([0xff, 0xfe, 0x00, 0x41]))).toBe(null);
    // A lone continuation byte with no leading byte is invalid.
    expect(decodeDroppedText(new Uint8Array([0x80]))).toBe(null);
    // A truncated multi-byte sequence at end-of-input is invalid.
    expect(decodeDroppedText(new Uint8Array([0xe4, 0xb8]))).toBe(null);
  });

  it('accepts an ArrayBuffer as well as a typed array', () => {
    const buf = new TextEncoder().encode('abc').buffer;
    expect(decodeDroppedText(buf)).toBe('abc');
  });

  it('returns null for null / undefined input', () => {
    expect(decodeDroppedText(null)).toBe(null);
    expect(decodeDroppedText(undefined)).toBe(null);
  });
});