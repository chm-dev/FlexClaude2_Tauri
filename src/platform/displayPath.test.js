import { describe, it, expect } from 'vitest';
import { formatDisplayPath } from './displayPath.js';

describe('formatDisplayPath', () => {
  it('renders drive-letter paths with backslashes', () => {
    expect(formatDisplayPath('C:/Users/chm2')).toBe('C:\\Users\\chm2');
    expect(formatDisplayPath('e:/msys64/home')).toBe('e:\\msys64\\home');
    expect(formatDisplayPath('C:\\Users\\chm2')).toBe('C:\\Users\\chm2');
    expect(formatDisplayPath('C:/Users/chm2/')).toBe('C:\\Users\\chm2\\');
    expect(formatDisplayPath('C:/')).toBe('C:\\');
  });

  it('renders UNC paths with backslashes', () => {
    expect(formatDisplayPath('\\\\server\\share\\dir')).toBe('\\\\server\\share\\dir');
    expect(formatDisplayPath('//server/share/dir')).toBe('\\\\server\\share\\dir');
    expect(formatDisplayPath('//server/share')).toBe('\\\\server\\share');
  });

  it('leaves POSIX paths untouched (future Linux port)', () => {
    expect(formatDisplayPath('/home/user')).toBe('/home/user');
    expect(formatDisplayPath('/mnt/c/dev')).toBe('/mnt/c/dev');
    expect(formatDisplayPath('/')).toBe('/');
    expect(formatDisplayPath('/home/user/project')).toBe('/home/user/project');
  });

  it('leaves relative paths untouched', () => {
    expect(formatDisplayPath('relative/dir')).toBe('relative/dir');
    expect(formatDisplayPath('relative\\dir')).toBe('relative\\dir');
    expect(formatDisplayPath('./dir')).toBe('./dir');
  });

  it('returns empty for empty / non-string values', () => {
    expect(formatDisplayPath('')).toBe('');
    expect(formatDisplayPath(null)).toBe('');
    expect(formatDisplayPath(undefined)).toBe('');
    expect(formatDisplayPath(42)).toBe('');
  });
});
