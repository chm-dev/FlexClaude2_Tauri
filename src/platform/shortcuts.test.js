// P9: unit tests for the keyboard-shortcut helpers (plan §7 polish table).
// Pure functions only — synthetic event objects, no DOM.

import { describe, it, expect } from 'vitest';
import {
  parseBinding,
  matchesBinding,
  eventToBinding,
  bindingToLabel,
  conflictingBindings,
  DEFAULT_SHORTCUTS,
  SHORTCUT_ACTIONS,
} from './shortcuts';

// Minimal KeyboardEvent stand-in.
const ev = (key, mods = {}) => ({
  key,
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
  metaKey: false,
  ...mods,
});

describe('parseBinding', () => {
  it('parses modifiers and key', () => {
    expect(parseBinding('ctrl+shift+f')).toEqual({
      ctrl: true, shift: true, alt: false, meta: false, key: 'f',
    });
  });

  it('normalises unknown modifier spellings', () => {
    expect(parseBinding('control+option+cmd+x')).toEqual({
      ctrl: true, shift: false, alt: true, meta: true, key: 'x',
    });
    expect(parseBinding('win+a').meta).toBe(true);
    expect(parseBinding('super+a').meta).toBe(true);
  });

  it('is case-insensitive and trims tokens', () => {
    expect(parseBinding(' CTRL + F ')).toEqual(parseBinding('ctrl+f'));
  });

  it('last non-modifier token wins as the key', () => {
    expect(parseBinding('ctrl+ctrl+f').key).toBe('f');
    expect(parseBinding('shift+,').key).toBe(',');
    expect(parseBinding('alt+`').key).toBe('`');
  });

  it('handles empty / junk input', () => {
    expect(parseBinding('')).toEqual({ ctrl: false, shift: false, alt: false, meta: false, key: '' });
    expect(parseBinding(null).key).toBe('');
    expect(parseBinding('ctrl+++').ctrl).toBe(true); // empty tokens skipped
  });
});

describe('matchesBinding', () => {
  it('matches an exact press', () => {
    expect(matchesBinding(ev('f', { ctrlKey: true, shiftKey: true }), 'ctrl+shift+f')).toBe(true);
  });

  it('requires exact modifier state (no partial matches)', () => {
    expect(matchesBinding(ev('f', { ctrlKey: true }), 'ctrl+shift+f')).toBe(false);
    expect(matchesBinding(ev('f', { ctrlKey: true, shiftKey: true, altKey: true }), 'ctrl+shift+f')).toBe(false);
  });

  it('never matches a bare modifier press', () => {
    expect(matchesBinding(ev('shift', { ctrlKey: true }), 'ctrl+shift')).toBe(false);
    expect(matchesBinding(ev('Control'), {})).toBe(false);
  });

  it('compares keys case-insensitively', () => {
    expect(matchesBinding(ev('T', { ctrlKey: true }), 'ctrl+t')).toBe(true);
  });

  it('rejects a keyless binding and a key mismatch', () => {
    expect(matchesBinding(ev('f'), 'ctrl+')).toBe(false);
    expect(matchesBinding(ev('g', { ctrlKey: true }), 'ctrl+f')).toBe(false);
  });

  it('accepts a pre-parsed binding object', () => {
    const b = parseBinding('ctrl+tab');
    expect(matchesBinding(ev('tab', { ctrlKey: true }), b)).toBe(true);
  });

  it('matches arrow keys case-insensitively (quake height shortcuts)', () => {
    // KeyboardEvent.key arrives as 'ArrowUp'/'ArrowDown'; the binding token
    // is stored lower-cased.
    expect(matchesBinding(ev('ArrowUp', { ctrlKey: true, altKey: true }), 'ctrl+alt+arrowup')).toBe(true);
    expect(matchesBinding(ev('ArrowDown', { ctrlKey: true, altKey: true }), 'ctrl+alt+arrowup')).toBe(false);
    expect(matchesBinding(ev('arrowdown', { ctrlKey: true }), 'ctrl+alt+arrowdown')).toBe(false); // alt missing
  });

  it('defaults all match: every default binding parses to a real key', () => {
    for (const [id, binding] of Object.entries(DEFAULT_SHORTCUTS)) {
      const b = parseBinding(binding);
      expect(b.key, `${id}: ${binding} must have a key`).toBeTruthy();
      expect(matchesBinding(ev(b.key, {
        ctrlKey: b.ctrl, shiftKey: b.shift, altKey: b.alt, metaKey: b.meta,
      }), binding)).toBe(true);
    }
  });
});

describe('eventToBinding', () => {
  it('serialises a press in canonical order', () => {
    expect(eventToBinding(ev('F', { ctrlKey: true, shiftKey: true }))).toBe('ctrl+shift+f');
    expect(eventToBinding(ev('`', { altKey: true }))).toBe('alt+`');
  });

  it('returns empty string for modifier-only presses', () => {
    expect(eventToBinding(ev('Shift', { ctrlKey: true }))).toBe('');
  });

  it('captures arrow keys for the settings capture input (quake height)', () => {
    // The rebind capture must survive arrow keys: 'ArrowUp' + ctrl/alt must
    // serialise to the same token the defaults use.
    expect(eventToBinding(ev('ArrowUp', { ctrlKey: true, altKey: true }))).toBe('ctrl+alt+arrowup');
    expect(eventToBinding(ev('ArrowDown', { ctrlKey: true, altKey: true }))).toBe('ctrl+alt+arrowdown');
  });

  it('round-trips through parseBinding', () => {
    const pressed = ev('p', { ctrlKey: true, metaKey: true });
    expect(parseBinding(eventToBinding(pressed))).toEqual(parseBinding('ctrl+meta+p'));
  });
});

describe('bindingToLabel', () => {
  it('capitalises for display', () => {
    expect(bindingToLabel('ctrl+shift+f')).toBe('Ctrl+Shift+F');
    expect(bindingToLabel('alt+`')).toBe('Alt+`');
    expect(bindingToLabel('meta+tab')).toBe('Win+Tab');
    expect(bindingToLabel('ctrl+tab')).toBe('Ctrl+Tab');
  });

  it('renders arrow keys with native casing', () => {
    expect(bindingToLabel('ctrl+alt+arrowup')).toBe('Ctrl+Alt+ArrowUp');
    expect(bindingToLabel('ctrl+alt+arrowdown')).toBe('Ctrl+Alt+ArrowDown');
  });

  it('leaves keyless bindings as the modifier list', () => {
    expect(bindingToLabel('ctrl+')).toBe('Ctrl');
  });
});

describe('conflictingBindings', () => {
  it('finds duplicate bindings and honours excludeId', () => {
    const shortcuts = { ...DEFAULT_SHORTCUTS };
    // 'ctrl+shift+p' is openCommandPalette by default.
    expect(conflictingBindings(shortcuts, 'ctrl+shift+p', 'toggleTopBar'))
      .toEqual(['openCommandPalette']);
    expect(conflictingBindings(shortcuts, 'ctrl+shift+p', 'openCommandPalette'))
      .toEqual([]);
  });

  it('detects conflicts after normalisation (ctrl+control+f === ctrl+f)', () => {
    const shortcuts = { ...DEFAULT_SHORTCUTS, terminalSearch: 'ctrl+control+f' };
    expect(conflictingBindings(shortcuts, 'ctrl+f', 'openSettings'))
      .toContain('terminalSearch');
  });

  it('reports no conflict for a free binding', () => {
    expect(conflictingBindings(DEFAULT_SHORTCUTS, 'ctrl+alt+k', null)).toEqual([]);
  });

  it('covers every action id in SHORTCUT_ACTIONS (regression guard)', () => {
    // If an action id is added without a default binding, the settings UI
    // would show an empty capture; the list and defaults must stay in sync.
    const ids = SHORTCUT_ACTIONS.map((a) => a.id);
    expect(Object.keys(DEFAULT_SHORTCUTS).sort()).toEqual([...ids].sort());
  });
});