// P9: unit tests for the settings merge/normalisation (plan §7 polish table).
// Pure functions only — the React provider is exercised through these.

import { describe, it, expect } from 'vitest';
import { DEFAULT_SETTINGS, mergeSettings } from './settings';
import { DEFAULT_SHORTCUTS } from './shortcuts';

describe('mergeSettings', () => {
  it('falls back to defaults when prev and patch are both missing', () => {
    expect(mergeSettings(undefined, undefined)).toBe(DEFAULT_SETTINGS);
    expect(mergeSettings(null, 42)).toBe(DEFAULT_SETTINGS);
    expect(mergeSettings(undefined, 'junk')).toBe(DEFAULT_SETTINGS);
  });

  it('shallow-merges top-level keys over defaults', () => {
    const prev = { ...DEFAULT_SETTINGS };
    const next = mergeSettings(prev, { fontSize: 18, theme: 'dark' });
    expect(next.fontSize).toBe(18);
    expect(next.theme).toBe('dark');
    expect(next.fontFamily).toBe(DEFAULT_SETTINGS.fontFamily); // untouched keys kept
    expect(prev.fontSize).toBe(14); // prev not mutated
  });

  it('merges F12 quake keys and the editorMinimap key', () => {
    const next = mergeSettings(DEFAULT_SETTINGS, {
      editorMinimap: false,
      quakeEdge: 'bottom',
      quakeHeightPercent: 70,
      quakeShortcut: 'ctrl+shift+`',
    });
    expect(next.editorMinimap).toBe(false);
    expect(next.quakeEdge).toBe('bottom');
    expect(next.quakeHeightPercent).toBe(70);
    expect(next.quakeShortcut).toBe('ctrl+shift+`');
    expect(DEFAULT_SETTINGS.editorMinimap).toBe(true); // defaults untouched
  });

  it('merges shortcuts over the defaults without losing siblings', () => {
    const next = mergeSettings(DEFAULT_SETTINGS, {
      shortcuts: { toggleTopBar: 'ctrl+y' },
    });
    expect(next.shortcuts.toggleTopBar).toBe('ctrl+y');
    expect(next.shortcuts.openSettings).toBe(DEFAULT_SHORTCUTS.openSettings);
    expect(DEFAULT_SHORTCUTS.toggleTopBar).toBe('ctrl+t'); // global defaults untouched
  });

  it('does not mutate prev', () => {
    const prev = { ...DEFAULT_SETTINGS, shortcuts: { ...DEFAULT_SHORTCUTS } };
    const snapshot = JSON.stringify(prev);
    mergeSettings(prev, { shortcuts: { paste: 'ctrl+shift+v' }, fontSize: 20 });
    expect(JSON.stringify(prev)).toBe(snapshot);
  });
});