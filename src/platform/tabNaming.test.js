// Unit tests for the tab-naming helpers (unified naming convention):
// custom-shell lowercasing, generic capitalization, suffix scheme and the
// load-time migration pattern. Pure functions only.

import { describe, it, expect } from 'vitest';
import {
  SHELL_TAB_NAMES,
  terminalTabBaseName,
  nextFreeSuffixedName,
  capitalizeGenericTabName,
} from './tabNaming';

describe('terminalTabBaseName', () => {
  it('maps built-in shell ids to their SHELL_TAB_NAMES values', () => {
    expect(terminalTabBaseName('cmd', {})).toBe('cmd');
    expect(terminalTabBaseName('powershell', {})).toBe('powershell');
    expect(terminalTabBaseName('wps', {})).toBe('windows powershell');
    expect(terminalTabBaseName('wsl', {})).toBe('wsl');
  });

  it('lowercases custom shell profile names (trimmed)', () => {
    const names = { 'custom-1': 'Git Bash', 'my-shell': '  ConEmu  ' };
    expect(terminalTabBaseName('custom-1', names)).toBe('git bash');
    expect(terminalTabBaseName('my-shell', names)).toBe('conemu');
  });

  it('prefers built-in names over the profile map (reserved ids)', () => {
    expect(terminalTabBaseName('cmd', { cmd: 'Command Prompt' })).toBe('cmd');
  });

  it('falls back to "Terminal" for unknown/absent ids or blank names', () => {
    expect(terminalTabBaseName(undefined, {})).toBe('Terminal');
    expect(terminalTabBaseName(null, {})).toBe('Terminal');
    expect(terminalTabBaseName('custom-9', {})).toBe('Terminal'); // list not loaded yet
    expect(terminalTabBaseName('custom-9', { 'custom-9': '   ' })).toBe('Terminal');
    expect(terminalTabBaseName('custom-9', { 'custom-9': undefined })).toBe('Terminal');
  });
});

describe('nextFreeSuffixedName', () => {
  it('returns the base when unused', () => {
    expect(nextFreeSuffixedName('git bash', new Set(['cmd']))).toBe('git bash');
  });

  it('appends the first free suffix', () => {
    expect(nextFreeSuffixedName('cmd', new Set(['cmd']))).toBe('cmd 2');
    expect(nextFreeSuffixedName('cmd', new Set(['cmd', 'cmd 2', 'cmd 3']))).toBe('cmd 4');
  });

  it('handles an empty/missing used set', () => {
    expect(nextFreeSuffixedName('Terminal', new Set())).toBe('Terminal');
    expect(nextFreeSuffixedName('Terminal', undefined)).toBe('Terminal');
  });
});

describe('capitalizeGenericTabName', () => {
  it('capitalizes generic lowercase seed names', () => {
    expect(capitalizeGenericTabName('terminal')).toBe('Terminal');
    expect(capitalizeGenericTabName('editor')).toBe('Editor');
    expect(capitalizeGenericTabName('editor 2')).toBe('Editor 2');
    expect(capitalizeGenericTabName('spreadsheet')).toBe('Spreadsheet');
    expect(capitalizeGenericTabName('spreadsheet 12')).toBe('Spreadsheet 12');
  });

  it('leaves user-named and shell-named tabs untouched', () => {
    expect(capitalizeGenericTabName('git bash')).toBe('git bash');
    expect(capitalizeGenericTabName('notes.txt')).toBe('notes.txt');
    expect(capitalizeGenericTabName('cmd')).toBe('cmd');
    expect(capitalizeGenericTabName('windows powershell')).toBe('windows powershell');
    expect(capitalizeGenericTabName('my terminal')).toBe('my terminal');
    expect(capitalizeGenericTabName('terminal2')).toBe('terminal2'); // suffix needs a space
    expect(capitalizeGenericTabName('terminal 2x')).toBe('terminal 2x');
  });

  it('does not touch already-capitalized or non-lowercase variants', () => {
    expect(capitalizeGenericTabName('Terminal')).toBe('Terminal');
    expect(capitalizeGenericTabName('Editor 2')).toBe('Editor 2');
    expect(capitalizeGenericTabName('TERMINAL')).toBe('TERMINAL');
  });

  it('passes non-strings through', () => {
    expect(capitalizeGenericTabName(undefined)).toBe(undefined);
    expect(capitalizeGenericTabName(null)).toBe(null);
    expect(capitalizeGenericTabName(42)).toBe(42);
  });

  it('keeps SHELL_TAB_NAMES values stable through the migration', () => {
    for (const name of Object.values(SHELL_TAB_NAMES)) {
      expect(capitalizeGenericTabName(name)).toBe(name);
    }
  });
});