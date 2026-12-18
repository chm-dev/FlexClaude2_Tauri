// Top-bar focus restore (post-M6, 2026-12-18): Ctrl+T shows the top bar and
// focuses it (F20); Ctrl+T again hides it — the bar's root unmounts and the
// browser drops focus to the body, leaving no focused component. The fix
// remembers the last component that held focus (a document-level `focusin`
// listener in useFocusManager) and returns focus to it when the toggle closes
// the bar.
//
// The pure decision helper tested here is `findFocusedComponentId` — which
// registered component contains the focused element. The DOM-timing halves
// (the focusin listener and the rAF retry inside `focusComponent`) are not
// unit-testable without a DOM — the vitest suite is deliberately node-only
// (vitest.config.js: environment: 'node'). Same pattern as tabFocus.test.js /
// closeFocus.test.js / initialFocus.test.js.

import { describe, it, expect } from 'vitest';
import { findFocusedComponentId } from './topBarFocus';

// ---------------------------------------------------------------------------
// Mock stand-ins (no DOM — the helpers under test are pure)
// ---------------------------------------------------------------------------

// A DOM-node stand-in: contains(el) is true only for the registered active
// element. Mirrors Element.contains semantics closely enough for the check
// (same pattern as tabFocus.test.js).
const makeRoot = (activeEl) => ({
  contains: (el) => el === activeEl,
});

// A focusableComponents registry stand-in: Map of id → entry.
const makeRegistry = (entries) => new Map(entries);

describe('findFocusedComponentId', () => {
  it('returns the id of the component whose ref root contains the active element', () => {
    const active = { tag: 'xterm' };
    const registry = makeRegistry([
      ['terminal-1', { focus: () => {}, type: 'terminal', id: 'terminal-1', root: { current: makeRoot(active) } }],
    ]);
    expect(findFocusedComponentId(registry, active)).toBe('terminal-1');
  });

  it('returns the id of the component whose bare-node root contains the active element', () => {
    const active = { tag: 'monaco' };
    const registry = makeRegistry([
      ['editor-1', { focus: () => {}, type: 'editor', id: 'editor-1', root: makeRoot(active) }],
    ]);
    expect(findFocusedComponentId(registry, active)).toBe('editor-1');
  });

  it('returns null when the active element is outside every root (body, top bar, modal)', () => {
    const registry = makeRegistry([
      ['terminal-1', { root: { current: makeRoot({ tag: 'xterm' }) } }],
      ['editor-1', { root: { current: makeRoot({ tag: 'monaco' }) } }],
    ]);
    expect(findFocusedComponentId(registry, { tag: 'body' })).toBeNull();
    expect(findFocusedComponentId(registry, { tag: 'top-bar' })).toBeNull();
  });

  it('returns null when there is no active element', () => {
    const registry = makeRegistry([
      ['terminal-1', { root: { current: makeRoot({ tag: 'xterm' }) } }],
    ]);
    expect(findFocusedComponentId(registry, null)).toBeNull();
    expect(findFocusedComponentId(registry, undefined)).toBeNull();
  });

  it('returns null for an empty or missing registry', () => {
    expect(findFocusedComponentId(new Map(), { tag: 'x' })).toBeNull();
    expect(findFocusedComponentId(null, { tag: 'x' })).toBeNull();
    expect(findFocusedComponentId(undefined, { tag: 'x' })).toBeNull();
  });

  it('picks the right component among several', () => {
    const active = { tag: 'spreadsheet' };
    const registry = makeRegistry([
      ['terminal-1', { root: { current: makeRoot({ tag: 'xterm' }) } }],
      ['editor-1', { root: { current: makeRoot({ tag: 'monaco' }) } }],
      ['spreadsheet-1', { root: { current: makeRoot(active) } }],
    ]);
    expect(findFocusedComponentId(registry, active)).toBe('spreadsheet-1');
  });

  it('skips components without a usable root and finds the one that matches', () => {
    const active = { tag: 'xterm' };
    const registry = makeRegistry([
      ['terminal-1', { root: null }], // older registerFocusable callers pass no root
      ['terminal-2', { root: { current: null } }], // ref not mounted yet
      ['terminal-3', { root: { current: makeRoot(active) } }],
    ]);
    expect(findFocusedComponentId(registry, active)).toBe('terminal-3');
  });

  it('returns null when every root is unusable', () => {
    const registry = makeRegistry([
      ['terminal-1', { root: null }],
      ['terminal-2', { root: { current: null } }],
    ]);
    expect(findFocusedComponentId(registry, { tag: 'xterm' })).toBeNull();
  });
});