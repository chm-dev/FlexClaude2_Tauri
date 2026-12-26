// Unit tests for the tab-naming helpers (unified naming convention):
// custom-shell lowercasing, generic capitalization, suffix scheme and the
// load-time migration pattern. Pure functions only.

import { describe, it, expect } from 'vitest';
import {
  SHELL_TAB_NAMES,
  terminalTabBaseName,
  nextFreeSuffixedName,
  nextGenericTabName,
  GENERIC_COMPONENT_BASE_NAMES,
  capitalizeGenericTabName,
} from './tabNaming';

describe('terminalTabBaseName', () => {
  it('maps built-in shell ids to their SHELL_TAB_NAMES values', () => {
    expect(terminalTabBaseName('cmd', {})).toBe('cmd');
    expect(terminalTabBaseName('powershell', {})).toBe('powershell');
    expect(terminalTabBaseName('wps', {})).toBe('windows powershell');
    expect(terminalTabBaseName('wsl', {})).toBe('wsl');
  });

  it('maps the Linux built-in shell ids to their own names', () => {
    expect(terminalTabBaseName('bash', {})).toBe('bash');
    expect(terminalTabBaseName('zsh', {})).toBe('zsh');
    expect(terminalTabBaseName('fish', {})).toBe('fish');
    expect(terminalTabBaseName('sh', {})).toBe('sh');
    // The built-in map wins over the profile name from get_available_shells
    // (e.g. a backend display name "Bash" or "Z shell").
    expect(terminalTabBaseName('bash', { bash: 'Bash' })).toBe('bash');
    expect(terminalTabBaseName('zsh', { zsh: 'Z shell' })).toBe('zsh');
    // Shells beyond the built-ins ($SHELL / /etc/shells extras) take the
    // lowercased profile name; until the list loads they fall back to the
    // generic name, as before.
    expect(terminalTabBaseName('dash', { dash: 'Dash' })).toBe('dash');
    expect(terminalTabBaseName('dash', {})).toBe('Terminal');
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

// F22: generic editor/spreadsheet tab names are layout-derived — the base
// name is used when free, the " N" suffix only when a tab with that base
// name is actually on the layout (no per-session counter).
describe('nextGenericTabName', () => {
  it('names a generic tab after its component when the base is free', () => {
    expect(nextGenericTabName('editor', new Set())).toBe('Editor');
    expect(nextGenericTabName('spreadsheet', new Set())).toBe('Spreadsheet');
    expect(nextGenericTabName('editor', undefined)).toBe('Editor');
  });

  it('appends the first free suffix only when the base is taken', () => {
    expect(nextGenericTabName('editor', new Set(['Editor']))).toBe('Editor 2');
    expect(nextGenericTabName('editor', new Set(['Editor', 'Editor 2']))).toBe('Editor 3');
    expect(nextGenericTabName('spreadsheet', new Set(['Spreadsheet', 'Spreadsheet 2', 'Spreadsheet 3']))).toBe('Spreadsheet 4');
  });

  it('create → close → create yields the bare base name again (F22)', () => {
    // The old session-counter behaviour named the second editor "Editor 2"
    // even after the first was closed; the layout-derived name does not.
    const afterFirstCreate = nextGenericTabName('editor', new Set());
    expect(afterFirstCreate).toBe('Editor');
    // … the tab is closed, so the layout holds no editor tab anymore:
    const afterClose = nextGenericTabName('editor', new Set());
    expect(afterClose).toBe('Editor');
    // With the first tab still open, the second one is "Editor 2":
    expect(nextGenericTabName('editor', new Set(['Editor']))).toBe('Editor 2');
  });

  it('ignores file-backed and shell-named tabs when picking the base', () => {
    // File-backed editor tabs are named after the file; they never block the
    // generic base name.
    expect(nextGenericTabName('editor', new Set(['notes.txt', 'README.md']))).toBe('Editor');
    // Shell-named terminal tabs are irrelevant to the editor base name.
    expect(nextGenericTabName('editor', new Set(['cmd', 'git bash']))).toBe('Editor');
  });

  it('maps the known components and capitalizes unknown ids as a fallback', () => {
    expect(GENERIC_COMPONENT_BASE_NAMES.editor).toBe('Editor');
    expect(GENERIC_COMPONENT_BASE_NAMES.spreadsheet).toBe('Spreadsheet');
    expect(nextGenericTabName('widget', new Set())).toBe('Widget');
    expect(nextGenericTabName('widget', new Set(['Widget']))).toBe('Widget 2');
    expect(nextGenericTabName(undefined, new Set())).toBe('Tab');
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
