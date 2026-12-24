// Maximize/restore focus fix (BACKLOG bug 6, 2026-12-24): clicking a tabset's
// maximize button (or double-clicking its header) and restoring it left the
// affected component without keyboard focus — the button click moves DOM focus
// to the toolbar button, and flexlayout dispatches no tab selection for the
// toggle, so the app's focus funnel never ran. The fix hooks the one action a
// maximize/restore DOES dispatch (MAXIMIZE_TOGGLE) and focuses the toggled
// tabset's selected tab.
//
// Two layers are tested here, same pattern as moveFocus.test.js:
//   1. The pure decision helper in maximizeFocus.js
//      (resolveMaximizeFocusTarget) against mock stand-ins.
//   2. The library facts the fix relies on, verified against the real
//      flexlayout-react Model: MAXIMIZE_TOGGLE carries the tabset id in
//      action.data.node and dispatches NO nested SELECT_TAB (so the new hook
//      is the only focus path for a toggle — not a double-focus with the
//      tab-click funnel); maximizing sets the maximized AND active tabset and
//      leaves the selection untouched; restoring clears the maximized tabset,
//      keeps it active, and leaves the selection untouched — so the resolver
//      returns the same selected tab in both directions.
//
// The DOM-timing half (focusComponent's rAF retry / already-focused no-op) is
// not unit-testable without a DOM — the vitest suite is deliberately node-only
// (vitest.config.js: environment: 'node').

import { describe, it, expect } from 'vitest';
import { Model, Actions } from 'flexlayout-react';
import { resolveMaximizeFocusTarget } from './maximizeFocus';

// ---------------------------------------------------------------------------
// Mock stand-ins (no DOM, no flexlayout import in the helper under test)
// ---------------------------------------------------------------------------

// A tab node stand-in: getType() === 'tab'.
const makeTab = (id) => ({
  getId: () => id,
  getType: () => 'tab',
});

// A tabset node stand-in: getType() === 'tabset', with a selected child.
const makeTabset = (id, selected) => ({
  getId: () => id,
  getType: () => 'tabset',
  getSelectedNode: () => selected,
});

// A MAXIMIZE_TOGGLE action stand-in, shaped like flexlayout's
// `Actions.maximizeToggle(tabsetNodeId)` →
// `new Action(MAXIMIZE_TOGGLE, { node: tabsetNodeId })`.
const maximizeToggleAction = (tabsetId) => ({
  type: 'FlexLayout_MaximizeToggle',
  data: { node: tabsetId },
});

describe('resolveMaximizeFocusTarget', () => {
  it('returns the selected tab id of the toggled tabset', () => {
    const tsA = makeTabset('tsA', makeTab('t1'));
    const model = { getNodeById: (id) => (id === 'tsA' ? tsA : null) };
    expect(resolveMaximizeFocusTarget(model, maximizeToggleAction('tsA'))).toBe('t1');
  });

  it('returns null when there is no model or no action', () => {
    const model = { getNodeById: () => makeTabset('tsA', makeTab('t1')) };
    expect(resolveMaximizeFocusTarget(null, maximizeToggleAction('tsA'))).toBeNull();
    expect(resolveMaximizeFocusTarget(undefined, maximizeToggleAction('tsA'))).toBeNull();
    expect(resolveMaximizeFocusTarget(model, null)).toBeNull();
    expect(resolveMaximizeFocusTarget(model, undefined)).toBeNull();
  });

  it('returns null when the action carries no node id', () => {
    const model = { getNodeById: () => makeTabset('tsA', makeTab('t1')) };
    expect(resolveMaximizeFocusTarget(model, { type: 'FlexLayout_MaximizeToggle', data: {} })).toBeNull();
    expect(resolveMaximizeFocusTarget(model, { type: 'FlexLayout_MaximizeToggle' })).toBeNull();
    expect(resolveMaximizeFocusTarget(model, { type: 'FlexLayout_MaximizeToggle', data: null })).toBeNull();
    expect(resolveMaximizeFocusTarget(model, { type: 'FlexLayout_MaximizeToggle', data: { node: '' } })).toBeNull();
  });

  it('returns null when the node id is unknown to the model', () => {
    const model = { getNodeById: () => null };
    expect(resolveMaximizeFocusTarget(model, maximizeToggleAction('nope'))).toBeNull();
  });

  it('returns null when the node is not a tabset (e.g. a tab)', () => {
    // Defensive: maximizeToggle is only ever called with a tabset id, but a
    // stale/foreign id must never reach focusComponent.
    const model = { getNodeById: () => makeTab('t1') };
    expect(resolveMaximizeFocusTarget(model, maximizeToggleAction('t1'))).toBeNull();
  });

  it('returns null when the tabset has no selection (empty tabset)', () => {
    const tsA = makeTabset('tsA', undefined);
    const model = { getNodeById: () => tsA };
    expect(resolveMaximizeFocusTarget(model, maximizeToggleAction('tsA'))).toBeNull();
  });

  it('is defensive when the model lacks the optional accessors', () => {
    // A bare {} stand-in must degrade to null, not throw.
    expect(resolveMaximizeFocusTarget({}, maximizeToggleAction('tsA'))).toBeNull();
    // A tabset stand-in without getSelectedNode degrades to null too.
    const model = { getNodeById: () => ({ getId: () => 'tsA', getType: () => 'tabset' }) };
    expect(resolveMaximizeFocusTarget(model, maximizeToggleAction('tsA'))).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Integration: the library facts the fix relies on, against the real Model
// ---------------------------------------------------------------------------

describe('maximize-focus funnel against the real flexlayout Model', () => {
  const buildModel = (tabsets) =>
    Model.fromJson({
      global: {},
      borders: [],
      layout: {
        type: 'row',
        weight: 100,
        children: tabsets.map((ts) => ({
          type: 'tabset',
          weight: 100 / tabsets.length,
          ...(ts.active ? { active: true } : {}),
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

  it('MAXIMIZE_TOGGLE carries the tabset id in action.data.node and dispatches NO nested SELECT_TAB', () => {
    // The motivating library fact: a toggle dispatches only MAXIMIZE_TOGGLE —
    // the maximized/active tabset happen as field mutations inside doAction().
    // So the app's SELECT_TAB funnel never runs for a toggle, and this hook is
    // the only focus path (not a double-focus).
    const model = buildModel([{ tabs: ['t1', 't2'], active: true }, { tabs: ['t3'] }]);
    const ts2 = model.getNodeById('t3').getParent();
    const seen = [];
    model._setChangeListener((action) => seen.push(action));
    model.doAction(Actions.maximizeToggle(ts2.getId()));
    expect(seen).toHaveLength(1);
    expect(seen[0].type).toBe(Actions.MAXIMIZE_TOGGLE);
    expect(seen[0].data.node).toBe(ts2.getId());
    expect(seen.map((a) => a.type)).not.toContain(Actions.SELECT_TAB);
    // And the pure helper resolves it to the same id against the real model.
    expect(resolveMaximizeFocusTarget(model, seen[0])).toBe('t3');
  });

  it('maximizing sets the maximized AND active tabset and leaves the selection untouched', () => {
    // Confirms the doAction() side effects the fix depends on: after the
    // toggle the tabset is maximized and active, and its selection (the
    // visible component) is unchanged — so focusing the selected tab keeps
    // the bug-A invariant (active tabset follows focus).
    const model = buildModel([{ tabs: ['t1', 't2'], active: true }, { tabs: ['t3', 't4'] }]);
    const ts1 = model.getNodeById('t1').getParent();
    const ts2 = model.getNodeById('t3').getParent();
    expect(model.getMaximizedTabset()).toBeUndefined();
    expect(model.getActiveTabset()).toBe(ts1); // t1's tabset is active first
    model.doAction(Actions.maximizeToggle(ts2.getId()));
    expect(model.getMaximizedTabset()).toBe(ts2); // maximized
    expect(model.getActiveTabset()).toBe(ts2); // active tabset follows
    expect(ts2.getSelectedNode().getId()).toBe('t3'); // selection untouched
    expect(resolveMaximizeFocusTarget(model, Actions.maximizeToggle(ts2.getId()))).toBe('t3');
  });

  it('restoring clears the maximized tabset, keeps it active, selection unchanged', () => {
    // The second toggle (restore): the maximized tabset is cleared, the
    // active tabset stays (doAction only sets it when maximizing), and the
    // selection is untouched — so the resolver returns the same selected tab
    // in both directions, and the focus target is stable across the cycle.
    const model = buildModel([{ tabs: ['t1', 't2'], active: true }, { tabs: ['t3', 't4'] }]);
    const ts2 = model.getNodeById('t3').getParent();
    model.doAction(Actions.maximizeToggle(ts2.getId()));
    expect(model.getMaximizedTabset()).toBe(ts2);
    const seen = [];
    model._setChangeListener((action) => seen.push(action));
    model.doAction(Actions.maximizeToggle(ts2.getId())); // restore
    expect(seen).toHaveLength(1);
    expect(seen[0].type).toBe(Actions.MAXIMIZE_TOGGLE);
    expect(model.getMaximizedTabset()).toBeUndefined(); // restored
    expect(model.getActiveTabset()).toBe(ts2); // stays active
    expect(ts2.getSelectedNode().getId()).toBe('t3'); // selection untouched
    expect(resolveMaximizeFocusTarget(model, seen[0])).toBe('t3');
  });

  it('the resolver resolves the selected tab for a non-first selection', () => {
    // The toggled tabset's selection need not be its first tab — the resolver
    // must return whatever tab is selected (the visible component).
    const model = buildModel([{ tabs: ['t1', 't2'], active: true, selected: 1 }, { tabs: ['t3'] }]);
    const ts1 = model.getNodeById('t1').getParent();
    expect(ts1.getSelectedNode().getId()).toBe('t2');
    model.doAction(Actions.maximizeToggle(ts1.getId()));
    expect(resolveMaximizeFocusTarget(model, Actions.maximizeToggle(ts1.getId()))).toBe('t2');
  });

  it('the full maximize → restore cycle resolves the same selected tab both times', () => {
    // The exact bug scenario: the user maximizes a tabset, then restores it.
    // Both toggles dispatch MAXIMIZE_TOGGLE for the same tabset, and the
    // resolver returns the same selected tab each time — so the focus target
    // is stable across the cycle and the component regains focus after both.
    const model = buildModel([{ tabs: ['t1', 't2'], active: true }, { tabs: ['t3', 't4'] }]);
    const ts2 = model.getNodeById('t3').getParent();
    const seen = [];
    model._setChangeListener((action) => seen.push(action));
    model.doAction(Actions.maximizeToggle(ts2.getId())); // maximize
    model.doAction(Actions.maximizeToggle(ts2.getId())); // restore
    expect(seen.map((a) => a.type)).toEqual([Actions.MAXIMIZE_TOGGLE, Actions.MAXIMIZE_TOGGLE]);
    expect(seen.map((a) => resolveMaximizeFocusTarget(model, a))).toEqual(['t3', 't3']);
    expect(model.getMaximizedTabset()).toBeUndefined(); // back to normal
  });
});