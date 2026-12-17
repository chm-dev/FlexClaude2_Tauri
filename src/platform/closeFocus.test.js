// Close-focus fix: unit tests for the pre-delete capture and the post-delete
// reveal decision. Pure logic — mock flexlayout model/node stand-ins plus the
// real flexlayout Model (node env, no DOM). The DOM-timing half of the fix
// (deferring `.focus()` across frames until React commits) lives in
// `useFocusManager.focusComponent` and is not unit-testable without a DOM.

import { describe, it, expect } from 'vitest';
import { Model, Actions } from 'flexlayout-react';
import { captureCloseFocusContext, resolveCloseFocusTarget } from './closeFocus';

// Minimal flexlayout Model stand-in.
const makeModel = (nodes) => ({
  getNodeById: (id) => (id in nodes ? nodes[id] : undefined),
});

const makeTabset = (id, selectedNode) => ({
  getType: () => 'tabset',
  getId: () => id,
  getSelectedNode: () => selectedNode,
});

const makeTab = (id, parent) => ({
  getType: () => 'tab',
  getId: () => id,
  getParent: () => parent,
});

describe('captureCloseFocusContext (pre-delete capture)', () => {
  it('captures the parent tabset and wasSelected=true for the selected tab', () => {
    const tabset = makeTabset('ts-1');
    const tab = makeTab('t1', tabset);
    tabset.getSelectedNode = () => tab; // selected
    const model = makeModel({ t1: tab });
    expect(captureCloseFocusContext(model, 't1')).toEqual({
      tabsetId: 'ts-1',
      wasSelected: true,
    });
  });

  it('captures wasSelected=false for a non-selected tab', () => {
    const tabset = makeTabset('ts-1');
    const selected = makeTab('t2', tabset);
    const tab = makeTab('t1', tabset);
    tabset.getSelectedNode = () => selected;
    const model = makeModel({ t1: tab, t2: selected });
    expect(captureCloseFocusContext(model, 't1')).toEqual({
      tabsetId: 'ts-1',
      wasSelected: false,
    });
  });

  it('returns null when the tab is not a tabset child (border node)', () => {
    const border = { getType: () => 'border', getId: () => 'b-1' };
    const tab = makeTab('t1', border);
    const model = makeModel({ t1: tab });
    expect(captureCloseFocusContext(model, 't1')).toBeNull();
  });

  it('returns null for an unknown tab id', () => {
    const model = makeModel({});
    expect(captureCloseFocusContext(model, 'nope')).toBeNull();
  });

  it('returns null with no model or no tab id', () => {
    const model = makeModel({});
    expect(captureCloseFocusContext(null, 't1')).toBeNull();
    expect(captureCloseFocusContext(undefined, 't1')).toBeNull();
    expect(captureCloseFocusContext(model, null)).toBeNull();
    expect(captureCloseFocusContext(model, undefined)).toBeNull();
    expect(captureCloseFocusContext(model, '')).toBeNull();
  });

  it('tolerates a model missing the optional accessors (defensive)', () => {
    expect(captureCloseFocusContext({}, 't1')).toBeNull();
  });
});

describe('resolveCloseFocusTarget (post-delete decision)', () => {
  it('returns the revealed tab id when the closed tab was the selection', () => {
    const revealed = makeTab('t2');
    const tabset = makeTabset('ts-1', revealed);
    const model = makeModel({ ts1: tabset, t2: revealed });
    expect(resolveCloseFocusTarget(model, { tabsetId: 'ts1', wasSelected: true })).toBe('t2');
  });

  it('returns null when the closed tab was not the selection (focus stays put)', () => {
    const tabset = makeTabset('ts-1', makeTab('t2'));
    const model = makeModel({ ts1: tabset });
    expect(resolveCloseFocusTarget(model, { tabsetId: 'ts1', wasSelected: false })).toBeNull();
  });

  it('returns null when the tabset is gone (last tab closed → _tidy deleted it)', () => {
    const model = makeModel({});
    expect(resolveCloseFocusTarget(model, { tabsetId: 'ts-1', wasSelected: true })).toBeNull();
  });

  it('returns null when the tabset has no selection (nothing revealed)', () => {
    const tabset = makeTabset('ts-1', undefined);
    const model = makeModel({ ts1: tabset });
    expect(resolveCloseFocusTarget(model, { tabsetId: 'ts1', wasSelected: true })).toBeNull();
  });

  it('returns null with no context or no model', () => {
    const model = makeModel({});
    expect(resolveCloseFocusTarget(model, null)).toBeNull();
    expect(resolveCloseFocusTarget(model, undefined)).toBeNull();
    expect(resolveCloseFocusTarget(null, { tabsetId: 'ts1', wasSelected: true })).toBeNull();
  });

  it('tolerates a model missing the optional accessors (defensive)', () => {
    expect(resolveCloseFocusTarget({}, { tabsetId: 'ts1', wasSelected: true })).toBeNull();
  });
});

// Integration: the full capture → DELETE_TAB → resolve flow against the real
// flexlayout-react Model, so the selection behaviour the fix relies on
// (`TabSetNode._remove` → `adjustSelectedIndex`, `_tidy` deleting empty
// tabsets) is verified against the actual library, not just the mocks above.
describe('close-focus flow against the real flexlayout Model', () => {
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

  const closeTab = (model, id) => {
    const ctx = captureCloseFocusContext(model, id);
    model.doAction(Actions.deleteTab(id));
    return { ctx, targetId: resolveCloseFocusTarget(model, ctx) };
  };

  it('closing the selected (non-last) tab reveals the NEXT tab', () => {
    const model = buildModel([{ tabs: ['t1', 't2', 't3'] }]);
    const tabset = model.getNodeById('t1').getParent();
    expect(tabset.getSelectedNode().getId()).toBe('t1');
    const { ctx, targetId } = closeTab(model, 't1');
    expect(ctx).toEqual({ tabsetId: tabset.getId(), wasSelected: true });
    // flexlayout keeps the selection index → t2 slid into position 0.
    expect(targetId).toBe('t2');
  });

  it('closing the selected LAST tab reveals the new last tab', () => {
    const model = buildModel([{ tabs: ['t1', 't2', 't3'] }]);
    model.doAction(Actions.selectTab('t3'));
    const { targetId } = closeTab(model, 't3');
    expect(targetId).toBe('t2');
  });

  it('closing a NON-selected tab leaves focus alone (selection unchanged)', () => {
    const model = buildModel([{ tabs: ['t1', 't2', 't3'] }]);
    // t2 selected; close t1 (before the selection).
    model.doAction(Actions.selectTab('t2'));
    const { ctx, targetId } = closeTab(model, 't1');
    expect(ctx.wasSelected).toBe(false);
    expect(targetId).toBeNull();
    // The selection stayed on t2 (index shifted down, same tab).
    expect(model.getNodeById('t2').getParent().getSelectedNode().getId()).toBe('t2');
  });

  it('closing the ONLY tab reveals nothing (tabset deleted, no focus steal)', () => {
    const model = buildModel([{ tabs: ['t1'] }]);
    const tabsetId = model.getNodeById('t1').getParent().getId();
    const { ctx, targetId } = closeTab(model, 't1');
    expect(ctx.wasSelected).toBe(true);
    // `_tidy` deleted the empty tabset (tabSetEnableDeleteWhenEmpty default).
    expect(model.getNodeById(tabsetId)).toBeUndefined();
    expect(targetId).toBeNull();
  });

  it('closing a tab in a tabset with nothing selected leaves focus alone', () => {
    const model = buildModel([{ tabs: ['t1', 't2'], selected: -1 }]);
    const { ctx, targetId } = closeTab(model, 't1');
    expect(ctx.wasSelected).toBe(false);
    expect(targetId).toBeNull();
  });

  it('scopes the capture to the closed tab\'s own tabset (two tabsets)', () => {
    const model = buildModel([{ tabs: ['t1', 't2'] }, { tabs: ['t3', 't4'] }]);
    const tabsetA = model.getNodeById('t1').getParent();
    const tabsetB = model.getNodeById('t3').getParent();
    model.doAction(Actions.setActiveTabset(tabsetA.getId()));
    // Close the selected tab of the NON-active tabset B.
    const { ctx, targetId } = closeTab(model, 't3');
    expect(ctx.tabsetId).toBe(tabsetB.getId());
    expect(ctx.wasSelected).toBe(true);
    expect(targetId).toBe('t4');
    // Tabset A is untouched.
    expect(tabsetA.getSelectedNode().getId()).toBe('t1');
  });

  it('the model change listener fires with DELETE_TAB (the onModelChange funnel)', () => {
    // Both close paths end in Model.doAction, which always ends with its
    // change listener — the single funnel the fix consumes in onModelChange.
    const model = buildModel([{ tabs: ['t1', 't2'] }]);
    const seen = [];
    model._setChangeListener((action) => seen.push(action.type));
    model.doAction(Actions.deleteTab('t1'));
    expect(seen).toContain(Actions.DELETE_TAB);
  });
});