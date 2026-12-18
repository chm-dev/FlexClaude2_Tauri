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

const makeRow = (id, children) => ({
  getType: () => 'row',
  getId: () => id,
  getChildren: () => children,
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
      siblings: [],
      index: -1,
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
      siblings: [],
      index: -1,
    });
  });

  it('captures the tabset\'s siblings and its index among them (last-tab fallback)', () => {
    const tabsetA = makeTabset('ts-a');
    const tabsetB = makeTabset('ts-b');
    const tabsetC = makeTabset('ts-c');
    const row = makeRow('row-1', [tabsetA, tabsetB, tabsetC]);
    tabsetA.getParent = () => row;
    tabsetB.getParent = () => row;
    tabsetC.getParent = () => row;
    const tab = makeTab('t1', tabsetB);
    tabsetB.getSelectedNode = () => tab;
    const model = makeModel({ t1: tab });
    expect(captureCloseFocusContext(model, 't1')).toEqual({
      tabsetId: 'ts-b',
      wasSelected: true,
      siblings: ['ts-a', 'ts-b', 'ts-c'],
      index: 1,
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

  it('returns null when the tabset is gone and nothing remains (last tab of the only tabset)', () => {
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

// Last-tab-close fallback (2026-12-18): the closed tab was the last of its
// tabset, so nothing is revealed in its place — focus must fall back to a
// remaining component instead of being lost.
describe('resolveCloseFocusTarget (last-tab-close fallback)', () => {
  const ctx = (overrides) => ({
    tabsetId: 'ts-gone',
    wasSelected: true,
    siblings: [],
    index: -1,
    ...overrides,
  });

  it('falls back to the left sibling\'s selected tab (nearest, left first)', () => {
    const left = makeTabset('ts-left', makeTab('t-left'));
    const model = makeModel({ 'ts-left': left, 't-left': left.getSelectedNode() });
    expect(
      resolveCloseFocusTarget(model, ctx({ siblings: ['ts-left', 'ts-gone'], index: 1 }))
    ).toBe('t-left');
  });

  it('falls back to the right sibling when there is no left one', () => {
    const right = makeTabset('ts-right', makeTab('t-right'));
    const model = makeModel({ 'ts-right': right, 't-right': right.getSelectedNode() });
    expect(
      resolveCloseFocusTarget(model, ctx({ siblings: ['ts-gone', 'ts-right'], index: 0 }))
    ).toBe('t-right');
  });

  it('prefers the nearest sibling in a row of three (middle closed → left)', () => {
    const left = makeTabset('ts-left', makeTab('t-left'));
    const right = makeTabset('ts-right', makeTab('t-right'));
    const model = makeModel({
      'ts-left': left,
      't-left': left.getSelectedNode(),
      'ts-right': right,
      't-right': right.getSelectedNode(),
    });
    expect(
      resolveCloseFocusTarget(
        model,
        ctx({ siblings: ['ts-left', 'ts-gone', 'ts-right'], index: 1 })
      )
    ).toBe('t-left');
  });

  it('prefers the nearest sibling in a row of three (right closed → middle, not leftmost)', () => {
    const left = makeTabset('ts-left', makeTab('t-left'));
    const middle = makeTabset('ts-middle', makeTab('t-middle'));
    const model = makeModel({
      'ts-left': left,
      't-left': left.getSelectedNode(),
      'ts-middle': middle,
      't-middle': middle.getSelectedNode(),
    });
    expect(
      resolveCloseFocusTarget(
        model,
        ctx({ siblings: ['ts-left', 'ts-middle', 'ts-gone'], index: 2 })
      )
    ).toBe('t-middle');
  });

  it('skips a sibling that is gone (its row was tidied away) and a sibling with no selection', () => {
    const empty = makeTabset('ts-empty', undefined); // no selection
    const alive = makeTabset('ts-alive', makeTab('t-alive'));
    const model = makeModel({
      'ts-empty': empty,
      'ts-alive': alive,
      't-alive': alive.getSelectedNode(),
    });
    // 'ts-vanished' is not in the model (tidied away); 'ts-empty' has no
    // selection; 'ts-alive' qualifies.
    expect(
      resolveCloseFocusTarget(
        model,
        ctx({ siblings: ['ts-vanished', 'ts-empty', 'ts-alive'], index: 0 })
      )
    ).toBe('t-alive');
  });

  it('skips non-tabset siblings (nested rows) and falls back to visit order', () => {
    const nested = makeTabset('ts-nested', makeTab('t-nested'));
    const model = {
      getNodeById: (id) =>
        ({ 'ts-nested': nested, 't-nested': nested.getSelectedNode() }[id]),
      visitNodes: (fn) => {
        fn({ getType: () => 'row', getId: () => 'row-1' }, 0);
        fn(nested, 1);
      },
    };
    expect(
      resolveCloseFocusTarget(
        model,
        ctx({ siblings: ['row-1', 'ts-gone'], index: 1 })
      )
    ).toBe('t-nested');
  });

  it('still considers every sibling when the closed tabset index is unknown (defensive)', () => {
    const first = makeTabset('ts-first', makeTab('t-first'));
    const model = makeModel({ 'ts-first': first, 't-first': first.getSelectedNode() });
    // index -1 (the tabset id was not found among the captured siblings): the
    // first sibling must still be a candidate, not skipped by the neighbour
    // exclusion.
    expect(
      resolveCloseFocusTarget(model, ctx({ siblings: ['ts-first', 'ts-gone'], index: -1 }))
    ).toBe('t-first');
  });

  it('returns null when no component remains (fresh empty tabset has no selection)', () => {
    const fresh = makeTabset('ts-fresh', undefined);
    const model = {
      getNodeById: (id) => ({ 'ts-fresh': fresh }[id]),
      visitNodes: (fn) => fn(fresh, 0),
    };
    expect(
      resolveCloseFocusTarget(model, ctx({ siblings: ['ts-gone'], index: 0 }))
    ).toBeNull();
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
    expect(ctx).toEqual({
      tabsetId: tabset.getId(),
      wasSelected: true,
      siblings: [tabset.getId()],
      index: 0,
    });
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

  it('closing the ONLY tab reveals nothing (tabset deleted, nothing remains to focus)', () => {
    const model = buildModel([{ tabs: ['t1'] }]);
    const tabsetId = model.getNodeById('t1').getParent().getId();
    const { ctx, targetId } = closeTab(model, 't1');
    expect(ctx.wasSelected).toBe(true);
    // `_tidy` deleted the empty tabset (tabSetEnableDeleteWhenEmpty default).
    expect(model.getNodeById(tabsetId)).toBeUndefined();
    // The fallback finds nothing: flexlayout created a fresh empty tabset
    // (selected -1, no children) — no component remains, so focus is left
    // alone (there is genuinely nothing to focus).
    expect(targetId).toBeNull();
  });

  it('closing the last tab of one tabset falls back to the other tabset (two tabsets)', () => {
    const model = buildModel([{ tabs: ['t1'] }, { tabs: ['t2', 't3'] }]);
    const tabsetA = model.getNodeById('t1').getParent();
    const tabsetB = model.getNodeById('t2').getParent();
    const { ctx, targetId } = closeTab(model, 't1');
    expect(ctx.tabsetId).toBe(tabsetA.getId());
    expect(ctx.wasSelected).toBe(true);
    // Tabset A is gone; focus falls back to tabset B's selected tab.
    expect(model.getNodeById(tabsetA.getId())).toBeUndefined();
    expect(targetId).toBe('t2');
  });

  it('closing the last tab of the MIDDLE tabset falls back to the LEFT sibling (three tabsets)', () => {
    const model = buildModel([{ tabs: ['t1'] }, { tabs: ['t2'] }, { tabs: ['t3'] }]);
    const { targetId } = closeTab(model, 't2');
    expect(targetId).toBe('t1');
  });

  it('closing the last tab of the RIGHTMOST tabset falls back to the NEAREST sibling, not the leftmost', () => {
    const model = buildModel([{ tabs: ['t1'] }, { tabs: ['t2'] }, { tabs: ['t3'] }]);
    const { targetId } = closeTab(model, 't3');
    // Nearest-left wins: t2 (middle), not t1 (leftmost).
    expect(targetId).toBe('t2');
  });

  it('closing the last tab of the LEFTMOST tabset falls back to the next tabset', () => {
    const model = buildModel([{ tabs: ['t1'] }, { tabs: ['t2'] }, { tabs: ['t3'] }]);
    const { targetId } = closeTab(model, 't1');
    expect(targetId).toBe('t2');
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

  it('closing the last tab of a tabset whose row-sibling is a nested row falls back via visit order', () => {
    // root → [ row(tsA=[t1], tsB=[t2]), tsC=[t3] ]. Close t3 (tsC's only tab):
    // tsC's siblings are the nested row (not a tabset → skipped) and nothing
    // else, so the visit-order fallback finds tsA's selected tab.
    const model = Model.fromJson({
      global: {},
      borders: [],
      layout: {
        type: 'row',
        weight: 100,
        children: [
          {
            type: 'row',
            weight: 50,
            children: [
              {
                type: 'tabset',
                weight: 50,
                children: [{ type: 'tab', name: 't1', component: 'terminal', id: 't1' }],
              },
              {
                type: 'tabset',
                weight: 50,
                children: [{ type: 'tab', name: 't2', component: 'terminal', id: 't2' }],
              },
            ],
          },
          {
            type: 'tabset',
            weight: 50,
            children: [{ type: 'tab', name: 't3', component: 'terminal', id: 't3' }],
          },
        ],
      },
    });
    const { ctx, targetId } = closeTab(model, 't3');
    expect(ctx.wasSelected).toBe(true);
    expect(targetId).toBe('t1');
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