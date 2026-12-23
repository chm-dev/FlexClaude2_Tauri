// Focus-after-move fix (BACKLOG bug 4, 2026-12-23): a drag-move selects the
// moved tab and activates the destination tabset inside flexlayout's drop
// handler, but those are plain field mutations — no SELECT_TAB /
// SET_ACTIVE_TABSET model change is dispatched, so the app's focus funnel
// never runs and the moved component never receives focus. The fix hooks the
// one action a drag-move DOES dispatch (MOVE_NODE) and focuses the moved
// component.
//
// Two layers are tested here, same pattern as tabFocus.test.js:
//   1. The pure decision helper in moveFocus.js (resolveMoveFocusTarget)
//      against mock stand-ins.
//   2. The library facts the fix relies on, verified against the real
//      flexlayout-react Model: MOVE_NODE carries the dragged id in
//      action.data.fromNode and dispatches NO nested SELECT_TAB (so the new
//      hook is the only focus path for a drag-move); a CENTER drop selects the
//      moved tab (tabSetAutoSelectTab defaults to true) and activates the
//      destination tabset; a whole-tabset drag orphans the dragged tabset (it
//      leaves the tree, so it no longer resolves by id) and the helper falls
//      back to the active tabset's selected tab.
//
// The DOM-timing half (focusComponent's rAF retry / already-focused no-op) is
// not unit-testable without a DOM — the vitest suite is deliberately node-only
// (vitest.config.js: environment: 'node').

import { describe, it, expect } from 'vitest';
import { Model, Actions, DockLocation } from 'flexlayout-react';
import { resolveMoveFocusTarget } from './moveFocus';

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

// A MOVE_NODE action stand-in, shaped like flexlayout's
// `Actions.moveNode(fromNodeId, toNodeId, location, index, select)` →
// `new Action(MOVE_NODE, { fromNode, toNode, location, index, select })`.
const moveNodeAction = (fromId) => ({
  type: 'FlexLayout_MoveNode',
  data: { fromNode: fromId, toNode: 'tsB', location: 'center', index: -1 },
});

describe('resolveMoveFocusTarget', () => {
  it('returns the dragged tab id for a tab drag', () => {
    const model = { getNodeById: (id) => (id === 't2' ? makeTab('t2') : null) };
    expect(resolveMoveFocusTarget(model, moveNodeAction('t2'))).toBe('t2');
  });

  it('falls back to the active tabset selected tab for a whole-tabset drag', () => {
    // After a whole-tabset drag the dragged tabset is orphaned (removed from
    // the tree, so getNodeById no longer resolves it) and the destination
    // tabset is active with its own selection visible.
    const tsB = makeTabset('tsB', makeTab('b1'));
    const model = {
      getNodeById: () => null, // tsA orphaned → nothing resolves
      getActiveTabset: () => tsB,
    };
    expect(resolveMoveFocusTarget(model, moveNodeAction('tsA'))).toBe('b1');
  });

  it('returns null when there is no model or no action', () => {
    const model = { getNodeById: () => makeTab('t1') };
    expect(resolveMoveFocusTarget(null, moveNodeAction('t1'))).toBeNull();
    expect(resolveMoveFocusTarget(undefined, moveNodeAction('t1'))).toBeNull();
    expect(resolveMoveFocusTarget(model, null)).toBeNull();
    expect(resolveMoveFocusTarget(model, undefined)).toBeNull();
  });

  it('falls back to the active tabset when the action carries no fromNode', () => {
    // MOVE_NODE always carries fromNode, but a malformed action must not throw;
    // it degrades to the active-tabset fallback.
    const tsB = makeTabset('tsB', makeTab('b1'));
    const model = { getNodeById: () => null, getActiveTabset: () => tsB };
    expect(resolveMoveFocusTarget(model, { type: 'FlexLayout_MoveNode', data: {} })).toBe('b1');
    expect(resolveMoveFocusTarget(model, { type: 'FlexLayout_MoveNode' })).toBe('b1');
  });

  it('falls back to the active tabset when fromNode does not resolve to a tab', () => {
    // Stale id, or a non-tab node (row/border): skip the id branch, use the
    // active tabset's selected tab.
    const tsB = makeTabset('tsB', makeTab('b1'));
    const model = {
      getNodeById: (id) => (id === 'r1' ? { getId: () => 'r1', getType: () => 'row' } : null),
      getActiveTabset: () => tsB,
    };
    expect(resolveMoveFocusTarget(model, moveNodeAction('gone'))).toBe('b1');
    expect(resolveMoveFocusTarget(model, moveNodeAction('r1'))).toBe('b1');
  });

  it('returns null when the active tabset has no selected tab (defensive)', () => {
    const model = {
      getNodeById: () => null,
      getActiveTabset: () => makeTabset('tsB', undefined),
    };
    expect(resolveMoveFocusTarget(model, moveNodeAction('tsA'))).toBeNull();
  });

  it('returns null when there is no active tabset (defensive)', () => {
    const model = { getNodeById: () => null, getActiveTabset: () => undefined };
    expect(resolveMoveFocusTarget(model, moveNodeAction('tsA'))).toBeNull();
  });

  it('is defensive when the model lacks getActiveTabset (older stand-in)', () => {
    const model = { getNodeById: () => makeTab('t1') };
    // Tab drag still resolves via the id branch even without getActiveTabset.
    expect(resolveMoveFocusTarget(model, moveNodeAction('t1'))).toBe('t1');
    // A non-tab drag with no getActiveTabset degrades to null, not a throw.
    const noActive = { getNodeById: () => null };
    expect(resolveMoveFocusTarget(noActive, moveNodeAction('tsA'))).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Integration: the library facts the fix relies on, against the real Model
// ---------------------------------------------------------------------------

describe('move-focus funnel against the real flexlayout Model', () => {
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

  it('MOVE_NODE carries the dragged id in action.data.fromNode and dispatches NO nested SELECT_TAB', () => {
    // The motivating library fact: a drag-move dispatches only MOVE_NODE —
    // selection + active-tabset happen as field mutations inside drop(). So
    // the app's SELECT_TAB funnel never runs for a drag-move, and this hook
    // is the only focus path (not a double-focus).
    const model = buildModel([{ tabs: ['t1', 't2'], active: true }, { tabs: ['t3'] }]);
    const ts2 = model.getNodeById('t3').getParent();
    const seen = [];
    model._setChangeListener((action) => seen.push(action));
    model.doAction(Actions.moveNode('t2', ts2.getId(), DockLocation.CENTER, -1));
    expect(seen).toHaveLength(1);
    expect(seen[0].type).toBe(Actions.MOVE_NODE);
    expect(seen[0].data.fromNode).toBe('t2');
    expect(seen.map((a) => a.type)).not.toContain(Actions.SELECT_TAB);
    // And the pure helper resolves it to the same id against the real model.
    expect(resolveMoveFocusTarget(model, seen[0])).toBe('t2');
  });

  it('a CENTER drop selects the moved tab and activates the destination tabset', () => {
    // Confirms the drop() side effects the fix depends on: after the move the
    // moved tab is the destination's selection (tabSetAutoSelectTab defaults to
    // true) and the destination is the active tabset — so focusing the moved
    // tab keeps the bug-A invariant (active tabset follows focus).
    const model = buildModel([{ tabs: ['t1', 't2'], active: true }, { tabs: ['t3'] }]);
    const ts1 = model.getNodeById('t1').getParent();
    const ts2 = model.getNodeById('t3').getParent();
    expect(model.getActiveTabset()).toBe(ts1); // t1's tabset is active first
    model.doAction(Actions.moveNode('t2', ts2.getId(), DockLocation.CENTER, -1));
    expect(ts2.getSelectedNode().getId()).toBe('t2'); // moved tab selected
    expect(model.getActiveTabset()).toBe(ts2); // destination active
    expect(model.getNodeById('t2').getParent()).toBe(ts2); // actually moved
    expect(resolveMoveFocusTarget(model, Actions.moveNode('t2', ts2.getId(), DockLocation.CENTER, -1))).toBe('t2');
  });

  it('a whole-tabset drag orphans the dragged tabset and resolves to the destination selected tab', () => {
    // Dragging tabset tsA (tabs a1/a2) into tsB (tab b1, selected): drop adds
    // a1/a2 after b1 and leaves b1 selected (selection only changes when -1).
    // The dragged tabset is removed from the tree, so it no longer resolves by
    // id — the helper falls back to the active (destination) tabset's selected
    // tab, b1, the tab now visible.
    const model = buildModel([{ tabs: ['a1', 'a2'], active: true }, { tabs: ['b1'] }]);
    const tsA = model.getNodeById('a1').getParent();
    const tsB = model.getNodeById('b1').getParent();
    const seen = [];
    model._setChangeListener((action) => seen.push(action));
    model.doAction(Actions.moveNode(tsA.getId(), tsB.getId(), DockLocation.CENTER, -1));
    expect(seen).toHaveLength(1);
    expect(seen[0].type).toBe(Actions.MOVE_NODE);
    // The dragged tabset is orphaned: it no longer resolves by id.
    expect(model.getNodeById(tsA.getId())).toBeUndefined();
    expect(tsB.getSelectedNode().getId()).toBe('b1');
    expect(model.getActiveTabset()).toBe(tsB);
    expect(resolveMoveFocusTarget(model, seen[0])).toBe('b1');
  });

  it('a split drop (non-center) still resolves the moved tab', () => {
    // Dropping a tab to the right of another tabset creates a new tabset
    // around it and activates it; the moved tab is still the focus target.
    const model = buildModel([{ tabs: ['t1', 't2'], active: true }]);
    const ts1 = model.getNodeById('t1').getParent();
    const seen = [];
    model._setChangeListener((action) => seen.push(action));
    model.doAction(Actions.moveNode('t2', ts1.getId(), DockLocation.RIGHT, 0));
    expect(seen).toHaveLength(1);
    expect(resolveMoveFocusTarget(model, seen[0])).toBe('t2');
    // The moved tab now lives in its own new tabset.
    const newParent = model.getNodeById('t2').getParent();
    expect(newParent.getType()).toBe('tabset');
    expect(newParent.getId()).not.toBe(ts1.getId());
  });
});