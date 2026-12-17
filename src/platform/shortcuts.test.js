// P9: unit tests for the keyboard-shortcut helpers (plan §7 polish table).
// Pure functions only — synthetic event objects, no DOM.

import { describe, it, expect } from 'vitest';
import {
  parseBinding,
  matchesBinding,
  eventToBinding,
  bindingToLabel,
  conflictingBindings,
  matchesChord,
  cycleTabIndex,
  TOPBAR_CHORDS,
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

  it('no default binding conflicts with another (F23 rebind regression guard)', () => {
    // The F23 rebind moved the tab keys to tab navigation and the component
    // focus cycle to alt+arrows. Every default must stay mutually distinct —
    // this fails if a future edit reintroduces a duplicate.
    for (const [id, binding] of Object.entries(DEFAULT_SHORTCUTS)) {
      const conflicts = conflictingBindings(DEFAULT_SHORTCUTS, binding, id);
      expect(conflicts, `${id} (${binding}) conflicts with ${conflicts.join(', ')}`).toEqual([]);
    }
  });
});

describe('matchesChord (F20 top-bar chords)', () => {
  it('maps each bare chord key to its action', () => {
    expect(matchesChord(ev('t'))).toBe('newTerminal');
    expect(matchesChord(ev('e'))).toBe('newEditor');
    expect(matchesChord(ev('s'))).toBe('newSpreadsheet');
    expect(matchesChord(ev('d'))).toBe('splitTerminal');
    expect(matchesChord(ev('o'))).toBe('openSettings');
    expect(matchesChord(ev('p'))).toBe('openCommandPalette');
  });

  it('lower-cases the key before matching', () => {
    // (A real shifted 'T' arrives with shiftKey set and is rejected below;
    // this checks the matcher's own case-insensitivity.)
    expect(matchesChord(ev('T'))).toBe('newTerminal');
  });

  it('rejects any modified press — chords are bare keys', () => {
    expect(matchesChord(ev('t', { ctrlKey: true }))).toBeNull();
    expect(matchesChord(ev('t', { shiftKey: true }))).toBeNull();
    expect(matchesChord(ev('t', { altKey: true }))).toBeNull();
    expect(matchesChord(ev('t', { metaKey: true }))).toBeNull();
  });

  it('rejects the keys the top bar needs (Escape / arrows / Enter / Tab)', () => {
    expect(matchesChord(ev('Escape'))).toBeNull();
    expect(matchesChord(ev('ArrowUp'))).toBeNull();
    expect(matchesChord(ev('ArrowDown'))).toBeNull();
    expect(matchesChord(ev('Enter'))).toBeNull();
    expect(matchesChord(ev('Tab'))).toBeNull();
  });

  it('rejects modifier-only presses and empty keys', () => {
    expect(matchesChord(ev('Shift'))).toBeNull();
    expect(matchesChord(ev('Control'))).toBeNull();
    expect(matchesChord(ev(''))).toBeNull();
    expect(matchesChord({ key: undefined })).toBeNull();
  });

  it('chord keys never collide with a default modifier binding', () => {
    // A chord is a bare key; every default binding carries a modifier, so no
    // chord can ever shadow one. Guard the invariant explicitly.
    for (const key of Object.keys(TOPBAR_CHORDS)) {
      for (const binding of Object.values(DEFAULT_SHORTCUTS)) {
        const b = parseBinding(binding);
        const bare = !b.ctrl && !b.shift && !b.alt && !b.meta;
        if (bare && b.key === key) {
          throw new Error(`chord '${key}' collides with a bare default binding`);
        }
      }
    }
  });
});

describe('cycleTabIndex (F23 tab cycling within a tabset)', () => {
  it('advances and wraps forward', () => {
    expect(cycleTabIndex(0, 3, 1)).toBe(1);
    expect(cycleTabIndex(1, 3, 1)).toBe(2);
    expect(cycleTabIndex(2, 3, 1)).toBe(0); // wraps to first
  });

  it('retreats and wraps backward', () => {
    expect(cycleTabIndex(2, 3, -1)).toBe(1);
    expect(cycleTabIndex(1, 3, -1)).toBe(0);
    expect(cycleTabIndex(0, 3, -1)).toBe(2); // wraps to last
  });

  it('stays put on a single-tab tabset', () => {
    expect(cycleTabIndex(0, 1, 1)).toBe(0);
    expect(cycleTabIndex(0, 1, -1)).toBe(0);
  });

  it('starts from an end when nothing is selected', () => {
    expect(cycleTabIndex(-1, 3, 1)).toBe(0);
    expect(cycleTabIndex(-1, 3, -1)).toBe(2);
  });

  it('recovers from a stale out-of-range index', () => {
    expect(cycleTabIndex(5, 3, 1)).toBe(0);
    expect(cycleTabIndex(5, 3, -1)).toBe(2);
  });

  it('returns -1 for an empty tabset', () => {
    expect(cycleTabIndex(0, 0, 1)).toBe(-1);
    expect(cycleTabIndex(-1, 0, -1)).toBe(-1);
  });
});