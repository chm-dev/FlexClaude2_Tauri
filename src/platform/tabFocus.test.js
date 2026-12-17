// Tab-click focus fix (post-M6, 2026-12-17): clicking a tab with the mouse
// selected it but left keyboard focus on the body instead of the component
// inside the tab. The fix funnels every tab selection through flexlayout's
// SELECT_TAB model change (a tab click, the Ctrl+Tab cycle and the palette's
// "Jump to" all dispatch Actions.selectTab) and focuses the selected tab's
// component.
//
// Two layers are tested here:
//   1. The pure decision helpers in tabFocus.js (resolveTabFocusTarget,
//      isComponentFocused) against mock stand-ins — the same pattern as
//      closeFocus.test.js / focusTabset.test.js.
//   2. The library facts the fix relies on, verified against the real
//      flexlayout-react Model: SELECT_TAB carries the tab id in
//      action.data.tabNode and fires the change listener even when the tab was
//      already selected; SELECT_TAB sets the active tabset (bug-A invariant);
//      DELETE_TAB does NOT dispatch a nested SELECT_TAB (so the close-focus
//      fix is not double-focused by the new hook).
//
// The DOM-timing halves (focusComponent's rAF retry loop and the
// already-focused containment check against document.activeElement) are not
// unit-testable without a DOM — the vitest suite is deliberately node-only
// (vitest.config.js: environment: 'node'). isComponentFocused is the pure
// decision half and IS tested below; the rAF orchestration around it is not.

import { describe, it, expect } from 'vitest';
import { Model, Actions } from 'flexlayout-react';
import { resolveTabFocusTarget, isComponentFocused } from './tabFocus';

// ---------------------------------------------------------------------------
// Mock stand-ins (no DOM, no flexlayout import in the helpers under test)
// ---------------------------------------------------------------------------

// A tab node stand-in: getType() === 'tab'.
const makeTab = (id) => ({
  getId: () => id,
  getType: () => 'tab',
});

// A non-tab node stand-in (e.g. a tabset): getType() !== 'tab'.
const makeTabset = (id) => ({
  getId: () => id,
  getType: () => 'tabset',
});

// A model stand-in: getNodeById resolves a fixed map of nodes.
const makeModel = (nodes) => ({
  getNodeById: (id) => nodes[id] ?? null,
});

// A SELECT_TAB action stand-in, shaped like flexlayout's
// `Actions.selectTab(id)` → `new Action(SELECT_TAB, { tabNode: id })`.
const selectTabAction = (tabId) => ({
  type: 'FlexLayout_SelectTab',
  data: { tabNode: tabId },
});

describe('resolveTabFocusTarget', () => {
  it('returns the tab id for a SELECT_TAB action whose tabNode is a real tab', () => {
    const model = makeModel({ t1: makeTab('t1'), t2: makeTab('t2') });
    expect(resolveTabFocusTarget(model, selectTabAction('t2'))).toBe('t2');
  });

  it('returns null when there is no model', () => {
    expect(resolveTabFocusTarget(null, selectTabAction('t1'))).toBeNull();
    expect(resolveTabFocusTarget(undefined, selectTabAction('t1'))).toBeNull();
  });

  it('returns null when there is no action', () => {
    const model = makeModel({ t1: makeTab('t1') });
    expect(resolveTabFocusTarget(model, null)).toBeNull();
    expect(resolveTabFocusTarget(model, undefined)).toBeNull();
  });

  it('returns null when the action carries no tabNode', () => {
    const model = makeModel({ t1: makeTab('t1') });
    expect(resolveTabFocusTarget(model, { type: 'FlexLayout_SelectTab', data: {} })).toBeNull();
    expect(resolveTabFocusTarget(model, { type: 'FlexLayout_SelectTab' })).toBeNull();
    expect(resolveTabFocusTarget(model, { type: 'FlexLayout_SelectTab', data: null })).toBeNull();
  });

  it('returns null when the tabNode id is unknown to the model', () => {
    const model = makeModel({ t1: makeTab('t1') });
    expect(resolveTabFocusTarget(model, selectTabAction('nope'))).toBeNull();
  });

  it('returns null when the resolved node is not a tab (defensive)', () => {
    const model = makeModel({ ts1: makeTabset('ts1') });
    expect(resolveTabFocusTarget(model, selectTabAction('ts1'))).toBeNull();
  });

  it('tolerates a model without the optional accessors', () => {
    // A bare object: no getNodeById at all.
    expect(resolveTabFocusTarget({}, selectTabAction('t1'))).toBeNull();
    // A model whose node has no getType.
    const model = { getNodeById: () => ({ getId: () => 't1' }) };
    expect(resolveTabFocusTarget(model, selectTabAction('t1'))).toBeNull();
  });
});

describe('isComponentFocused', () => {
  // A DOM-node stand-in: contains(el) is true only for the registered active
  // element. Mirrors Element.contains semantics closely enough for the check.
  const makeRoot = (activeEl) => ({
    contains: (el) => el === activeEl,
  });

  it('is true when the root (ref object) contains the active element', () => {
    const active = { tag: 'xterm' };
    const component = { root: { current: makeRoot(active) } };
    expect(isComponentFocused(component, active)).toBe(true);
  });

  it('is true when the root (bare DOM node) contains the active element', () => {
    const active = { tag: 'monaco' };
    const component = { root: makeRoot(active) };
    expect(isComponentFocused(component, active)).toBe(true);
  });

  it('is false when the root does not contain the active element', () => {
    const active = { tag: 'elsewhere' };
    const component = { root: { current: makeRoot({ tag: 'xterm' }) } };
    expect(isComponentFocused(component, active)).toBe(false);
  });

  it('is false when the ref current is null (component not mounted)', () => {
    const component = { root: { current: null } };
    expect(isComponentFocused(component, { tag: 'xterm' })).toBe(false);
  });

  it('is false when no root is registered (backward compatible)', () => {
    // Older registerFocusable callers pass no 4th arg → root is null.
    const component = { root: null };
    expect(isComponentFocused(component, { tag: 'xterm' })).toBe(false);
    const noRoot = { focus: () => {} };
    expect(isComponentFocused(noRoot, { tag: 'xterm' })).toBe(false);
  });

  it('is false when there is no component or no active element', () => {
    const root = makeRoot({ tag: 'xterm' });
    expect(isComponentFocused(null, { tag: 'xterm' })).toBe(false);
    expect(isComponentFocused({ root }, null)).toBe(false);
    expect(isComponentFocused({ root }, undefined)).toBe(false);
  });

  it('is false when the root has no contains method (defensive)', () => {
    const component = { root: { current: {} } };
    expect(isComponentFocused(component, { tag: 'xterm' })).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Integration: the library facts the fix relies on, against the real Model
// ---------------------------------------------------------------------------

describe('tab-click focus funnel against the real flexlayout Model', () => {
  const buildModel = (tabsets) =>
    Model.fromJson({
      global: {},
      borders: [],
      layout: {
        type: 'row',
        weight: 100,
        children: tabsets.map((ts, i) => ({
          type: 'tabset',
          weight: 100 / tabsets.length,
          ...(ts.selected !== undefined ? { selected: ts.selected } : {}),
          children: ts.tabs.map((id) => ({
            type: 'tab',
            name: id,
            component: 'terminal',
            id,
          })),
        })),
      },
    });

  it('SELECT_TAB fires the change listener with the tab id in action.data.tabNode', () => {
    // The hook reads action.data.tabNode — verify that is where the id lives.
    const model = buildModel([{ tabs: ['t1', 't2'] }]);
    const seen = [];
    model._setChangeListener((action) => seen.push(action));
    model.doAction(Actions.selectTab('t2'));
    expect(seen).toHaveLength(1);
    expect(seen[0].type).toBe(Actions.SELECT_TAB);
    expect(seen[0].data.tabNode).toBe('t2');
    // And the pure helper resolves it to the same id.
    expect(resolveTabFocusTarget(model, seen[0])).toBe('t2');
  });

  it('SELECT_TAB fires even when the tab was already selected (already-focused click)', () => {
    // t1 is selected by default; re-selecting it must still reach the funnel so
    // focusComponent can run its already-focused no-op check.
    const model = buildModel([{ tabs: ['t1', 't2'] }]);
    expect(model.getNodeById('t1').getParent().getSelectedNode().getId()).toBe('t1');
    const seen = [];
    model._setChangeListener((action) => seen.push(action));
    model.doAction(Actions.selectTab('t1'));
    expect(seen).toHaveLength(1);
    expect(seen[0].data.tabNode).toBe('t1');
    // Selection unchanged.
    expect(model.getNodeById('t1').getParent().getSelectedNode().getId()).toBe('t1');
  });

  it('SELECT_TAB sets the active tabset to the clicked tab\'s tabset (bug-A invariant)', () => {
    // Clicking a tab in a different tabset must make that tabset active — the
    // invariant the bug-A fix established for keyboard focus. flexlayout sets
    // _activeTabSet unconditionally in the SELECT_TAB case, so no extra wiring
    // is needed on this path.
    const model = buildModel([{ tabs: ['t1'] }, { tabs: ['t2', 't3'] }]);
    const ts2 = model.getNodeById('t2').getParent();
    expect(model.getActiveTabset()).not.toBe(ts2); // t1's tabset is active first
    model.doAction(Actions.selectTab('t2'));
    expect(model.getActiveTabset()).toBe(ts2);
  });

  it('DELETE_TAB does NOT dispatch a nested SELECT_TAB (close-focus safety)', () => {
    // The close-focus fix focuses the revealed tab itself. If DELETE_TAB also
    // dispatched SELECT_TAB, the new hook would focus a second time. Verify it
    // does not: only the DELETE_TAB action reaches the change listener.
    const model = buildModel([{ tabs: ['t1', 't2', 't3'] }]);
    const seen = [];
    model._setChangeListener((action) => seen.push(action.type));
    model.doAction(Actions.deleteTab('t1'));
    expect(seen).toEqual([Actions.DELETE_TAB]);
    expect(seen).not.toContain(Actions.SELECT_TAB);
  });
});