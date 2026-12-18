// Unit tests for the shared extension → Monaco language map and the
// file-name language helper. Used by the editor's file-backed load and by the
// file-drop fallback (which has a file name but no path).

import { describe, it, expect } from 'vitest';
import { EXT_LANGUAGE_MAP, languageForFileName } from './editorLanguage';

describe('languageForFileName', () => {
  it('maps known extensions to their Monaco language id', () => {
    expect(languageForFileName('main.rs')).toBe('rust');
    expect(languageForFileName('app.js')).toBe('javascript');
    expect(languageForFileName('component.tsx')).toBe('typescript');
    expect(languageForFileName('notes.md')).toBe('markdown');
    expect(languageForFileName('config.toml')).toBe('ini');
    expect(languageForFileName('script.ps1')).toBe('shell');
    expect(languageForFileName('style.scss')).toBe('scss');
  });

  it('is case-insensitive on the extension', () => {
    expect(languageForFileName('Main.RS')).toBe('rust');
    expect(languageForFileName('APP.JS')).toBe('javascript');
    expect(languageForFileName('Data.YAML')).toBe('yaml');
  });

  it('uses the last dot-segment for multi-extension names', () => {
    expect(languageForFileName('data.backup.json')).toBe('json');
    expect(languageForFileName('archive.tar.gz')).toBeUndefined(); // gz not mapped
  });

  it('returns undefined for unknown extensions', () => {
    expect(languageForFileName('file.xyz')).toBeUndefined();
    expect(languageForFileName('image.png')).toBeUndefined();
    expect(languageForFileName('notes.txt')).toBeUndefined(); // plaintext is the default
  });

  it('returns undefined when there is no extension', () => {
    expect(languageForFileName('README')).toBeUndefined();
    expect(languageForFileName('makefile')).toBeUndefined();
  });

  it('returns undefined for empty / non-string input', () => {
    expect(languageForFileName('')).toBeUndefined();
    expect(languageForFileName(null)).toBeUndefined();
    expect(languageForFileName(undefined)).toBeUndefined();
    expect(languageForFileName(42)).toBeUndefined();
  });

  it('handles a full path (uses the file-name segment)', () => {
    expect(languageForFileName('C:/dev/project/src/main.rs')).toBe('rust');
    expect(languageForFileName('C:/Users/test/notes.txt')).toBeUndefined();
  });
});

describe('EXT_LANGUAGE_MAP', () => {
  it('is a non-empty object of extension → language pairs', () => {
    expect(typeof EXT_LANGUAGE_MAP).toBe('object');
    expect(Object.keys(EXT_LANGUAGE_MAP).length).toBeGreaterThan(0);
    expect(EXT_LANGUAGE_MAP.rs).toBe('rust');
    expect(EXT_LANGUAGE_MAP.js).toBe('javascript');
  });
});