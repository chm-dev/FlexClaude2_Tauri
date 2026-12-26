import { describe, it, expect } from 'vitest';
import {
  currentPlatform,
  fileManagerName,
  isExplorerOpenablePath,
  openCurrentPathLabel,
  parentDirectoryPath,
  revealFileLabel,
} from './explorerPath.js';

// The gate is platform-aware. Every assertion names the platform explicitly
// so the suite behaves the same on Windows, Linux and macOS CI hosts; the
// default (`currentPlatform()`) is covered separately at the end.
const WIN32 = 'win32';
const LINUX = 'linux';

describe('isExplorerOpenablePath', () => {
  describe('on Windows (win32)', () => {
    it('accepts drive-letter paths with either separator', () => {
      expect(isExplorerOpenablePath('C:\\dev\\AI', WIN32)).toBe(true);
      expect(isExplorerOpenablePath('C:/dev/AI', WIN32)).toBe(true);
      expect(isExplorerOpenablePath('e:\\msys64\\home', WIN32)).toBe(true);
      expect(isExplorerOpenablePath('  D:\\folder with spaces  ', WIN32)).toBe(true);
    });

    it('accepts UNC paths', () => {
      expect(isExplorerOpenablePath('\\\\server\\share\\dir', WIN32)).toBe(true);
      expect(isExplorerOpenablePath('\\\\fileserver\\share', WIN32)).toBe(true);
    });

    it('keeps rejecting Linux / WSL paths (no Windows regression)', () => {
      expect(isExplorerOpenablePath('/home/user', WIN32)).toBe(false);
      expect(isExplorerOpenablePath('/mnt/c/dev', WIN32)).toBe(false);
      expect(isExplorerOpenablePath('/', WIN32)).toBe(false);
    });

    it('rejects relative, drive-relative and malformed paths', () => {
      expect(isExplorerOpenablePath('relative\\dir', WIN32)).toBe(false);
      expect(isExplorerOpenablePath('C:foo', WIN32)).toBe(false);
      expect(isExplorerOpenablePath('C:', WIN32)).toBe(false);
      expect(isExplorerOpenablePath('\\\\server', WIN32)).toBe(false);
      expect(isExplorerOpenablePath('\\\\server\\', WIN32)).toBe(false);
    });

    it('rejects empty and non-string values', () => {
      expect(isExplorerOpenablePath('', WIN32)).toBe(false);
      expect(isExplorerOpenablePath('   ', WIN32)).toBe(false);
      expect(isExplorerOpenablePath(null, WIN32)).toBe(false);
      expect(isExplorerOpenablePath(undefined, WIN32)).toBe(false);
      expect(isExplorerOpenablePath(42, WIN32)).toBe(false);
    });
  });

  describe('on POSIX (linux)', () => {
    it('accepts absolute POSIX paths, including the root', () => {
      expect(isExplorerOpenablePath('/', LINUX)).toBe(true);
      expect(isExplorerOpenablePath('/home/user', LINUX)).toBe(true);
      expect(isExplorerOpenablePath('/mnt/c/dev', LINUX)).toBe(true);
      expect(isExplorerOpenablePath('  /home/user  ', LINUX)).toBe(true);
    });

    it('rejects drive-letter and UNC paths (both slash spellings)', () => {
      expect(isExplorerOpenablePath('C:\\dev\\AI', LINUX)).toBe(false);
      expect(isExplorerOpenablePath('C:/dev/AI', LINUX)).toBe(false);
      expect(isExplorerOpenablePath('\\\\server\\share\\dir', LINUX)).toBe(false);
      expect(isExplorerOpenablePath('//server/share', LINUX)).toBe(false);
    });

    it('rejects relative, relative-drive and root-relative Windows paths', () => {
      expect(isExplorerOpenablePath('home/user', LINUX)).toBe(false);
      expect(isExplorerOpenablePath('./home/user', LINUX)).toBe(false);
      expect(isExplorerOpenablePath('../home/user', LINUX)).toBe(false);
      expect(isExplorerOpenablePath('C:foo', LINUX)).toBe(false);
      expect(isExplorerOpenablePath('C:', LINUX)).toBe(false);
      expect(isExplorerOpenablePath('\\home\\user', LINUX)).toBe(false);
    });

    it('rejects empty and non-string values', () => {
      expect(isExplorerOpenablePath('', LINUX)).toBe(false);
      expect(isExplorerOpenablePath('   ', LINUX)).toBe(false);
      expect(isExplorerOpenablePath(null, LINUX)).toBe(false);
      expect(isExplorerOpenablePath(undefined, LINUX)).toBe(false);
      expect(isExplorerOpenablePath(42, LINUX)).toBe(false);
    });

    it('applies the POSIX gate to any non-Windows platform', () => {
      expect(isExplorerOpenablePath('/Users/chm/dev', 'darwin')).toBe(true);
      expect(isExplorerOpenablePath('C:\\dev\\AI', 'darwin')).toBe(false);
    });
  });

  describe('platform detection', () => {
    it('reports the platform the app was built for', () => {
      // vite.config.js/vitest.config.js define __APP_PLATFORM__ as
      // process.platform, so this is deterministic on any CI host.
      expect(currentPlatform()).toBe(process.platform);
    });

    it('defaults the gate to the running platform', () => {
      const windows = process.platform === 'win32';
      expect(isExplorerOpenablePath(windows ? 'C:\\dev\\AI' : '/home/user')).toBe(true);
      expect(isExplorerOpenablePath(windows ? '/home/user' : 'C:\\dev\\AI')).toBe(false);
    });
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

  it('leaves the POSIX root and nested POSIX paths alone', () => {
    expect(parentDirectoryPath('/')).toBe('/');
    expect(parentDirectoryPath('/mnt/c/Users/chm/dev')).toBe('/mnt/c/Users/chm');
    expect(parentDirectoryPath('/home/user/')).toBe('/home/user');
  });

  it('returns null when there is no parent', () => {
    expect(parentDirectoryPath('file.txt')).toBeNull();
    expect(parentDirectoryPath('C:file.txt')).toBeNull();
    expect(parentDirectoryPath('')).toBeNull();
    expect(parentDirectoryPath(null)).toBeNull();
    expect(parentDirectoryPath(undefined)).toBeNull();
  });
});

describe('file-manager labels', () => {
  describe('on Windows (win32)', () => {
    it('keeps the exact pre-#29 Explorer wording', () => {
      expect(fileManagerName(WIN32)).toBe('Explorer');
      expect(openCurrentPathLabel(WIN32)).toBe('Open current path in Explorer');
      expect(revealFileLabel('C:\\dev\\AI\\file.txt', WIN32)).toBe(
        'Reveal C:\\dev\\AI\\file.txt in Explorer'
      );
    });

    it('matches win32 case-insensitively', () => {
      expect(fileManagerName('WIN32')).toBe('Explorer');
      expect(openCurrentPathLabel('Win32')).toBe('Open current path in Explorer');
    });
  });

  describe('on non-Windows platforms', () => {
    it('uses File Manager wording on Linux', () => {
      expect(fileManagerName(LINUX)).toBe('File Manager');
      expect(openCurrentPathLabel(LINUX)).toBe('Open in File Manager');
      expect(revealFileLabel('/home/user/file.txt', LINUX)).toBe(
        'Reveal /home/user/file.txt in File Manager'
      );
    });

    it('uses File Manager wording on other non-Windows platforms', () => {
      for (const platform of ['darwin', 'freebsd', 'unknown', '']) {
        expect(fileManagerName(platform)).toBe('File Manager');
        expect(openCurrentPathLabel(platform)).toBe('Open in File Manager');
      }
      expect(revealFileLabel('/Users/chm/file.txt', 'darwin')).toBe(
        'Reveal /Users/chm/file.txt in File Manager'
      );
    });

    it('never says Explorer for non-string platforms', () => {
      // `undefined` is deliberately not in this list: it invokes the default
      // parameter (the running platform), so on Windows it means Explorer.
      // The no-arg / undefined default is covered in the defaults block.
      for (const platform of [null, 42, {}]) {
        expect(fileManagerName(platform)).toBe('File Manager');
        expect(openCurrentPathLabel(platform)).toBe('Open in File Manager');
      }
    });
  });

  describe('defaults', () => {
    it('default to the running platform', () => {
      const windows = process.platform === 'win32';
      expect(fileManagerName()).toBe(windows ? 'Explorer' : 'File Manager');
      expect(fileManagerName(undefined)).toBe(
        windows ? 'Explorer' : 'File Manager'
      );
      expect(openCurrentPathLabel()).toBe(
        windows ? 'Open current path in Explorer' : 'Open in File Manager'
      );
      expect(revealFileLabel('some/file.txt')).toBe(
        windows ? 'Reveal some/file.txt in Explorer' : 'Reveal some/file.txt in File Manager'
      );
    });
  });
});
