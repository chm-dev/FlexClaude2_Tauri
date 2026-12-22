import { describe, it, expect } from 'vitest';
import { isExplorerOpenablePath } from './explorerPath.js';

describe('isExplorerOpenablePath', () => {
  it('accepts drive-letter paths with either separator', () => {
    expect(isExplorerOpenablePath('C:\\dev\\AI')).toBe(true);
    expect(isExplorerOpenablePath('C:/dev/AI')).toBe(true);
    expect(isExplorerOpenablePath('e:\\msys64\\home')).toBe(true);
    expect(isExplorerOpenablePath('  D:\\folder with spaces  ')).toBe(true);
  });

  it('accepts UNC paths', () => {
    expect(isExplorerOpenablePath('\\\\server\\share\\dir')).toBe(true);
    expect(isExplorerOpenablePath('\\\\fileserver\\share')).toBe(true);
  });

  it('rejects Linux / WSL paths', () => {
    expect(isExplorerOpenablePath('/home/user')).toBe(false);
    expect(isExplorerOpenablePath('/mnt/c/dev')).toBe(false);
    expect(isExplorerOpenablePath('/')).toBe(false);
  });

  it('rejects relative, drive-relative and malformed paths', () => {
    expect(isExplorerOpenablePath('relative\\dir')).toBe(false);
    expect(isExplorerOpenablePath('C:foo')).toBe(false);
    expect(isExplorerOpenablePath('C:')).toBe(false);
    expect(isExplorerOpenablePath('\\\\server')).toBe(false);
    expect(isExplorerOpenablePath('\\\\server\\')).toBe(false);
  });

  it('rejects empty and non-string values', () => {
    expect(isExplorerOpenablePath('')).toBe(false);
    expect(isExplorerOpenablePath('   ')).toBe(false);
    expect(isExplorerOpenablePath(null)).toBe(false);
    expect(isExplorerOpenablePath(undefined)).toBe(false);
    expect(isExplorerOpenablePath(42)).toBe(false);
  });
});
