import { describe, it, expect } from 'vitest';
import { isExplorerOpenablePath, parentDirectoryPath } from './explorerPath.js';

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

describe('parentDirectoryPath', () => {
  it('returns the containing directory with either separator', () => {
    expect(parentDirectoryPath('C:\\dir\\file.txt')).toBe('C:\\dir');
    expect(parentDirectoryPath('C:/dir/file.txt')).toBe('C:/dir');
    expect(parentDirectoryPath('C:/Users/chm2/file.txt')).toBe('C:/Users/chm2');
    expect(parentDirectoryPath('/home/user/file.txt')).toBe('/home/user');
    expect(parentDirectoryPath('\\\\server\\share\\file.txt')).toBe('\\\\server\\share');
    expect(parentDirectoryPath('//server/share/file.txt')).toBe('//server/share');
    expect(parentDirectoryPath('dir/file.txt')).toBe('dir');
  });

  it('returns the root for a file directly under it', () => {
    expect(parentDirectoryPath('C:\\file.txt')).toBe('C:\\');
    expect(parentDirectoryPath('C:/file.txt')).toBe('C:\\');
    expect(parentDirectoryPath('/file.txt')).toBe('/');
  });

  it('returns null when there is no parent', () => {
    expect(parentDirectoryPath('file.txt')).toBeNull();
    expect(parentDirectoryPath('C:file.txt')).toBeNull();
    expect(parentDirectoryPath('')).toBeNull();
    expect(parentDirectoryPath(null)).toBeNull();
    expect(parentDirectoryPath(undefined)).toBeNull();
  });
});
