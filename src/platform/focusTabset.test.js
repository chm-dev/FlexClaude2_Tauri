// Bug A (post-M6): unit tests for the active-tabset sync decision.
// Pure logic — mock flexlayout model/node stand-ins, no DOM (node env).

import { describe, it, expect } from 'vitest';
import { Model, Actions } from 'flexlayout-react';
import { resolveFocusTabsetSync } from './focusTabset';

// Minimal flexlayout Model stand-in.
const makeModel = ({ activeTabset, nodes }) => ({
  getNodeById: (id) => (id in nodes ? nodes[id] : undefined),
  getActiveTabset: () => activeTabset,
});

const makeTabset = (id) => ({
  getType: () => 'tabset',
  getId: () => id,
});

const makeTab = (id, parent) => ({
  getType: () => 'tab',
  getId: () => id,
  getParent: () => parent,
});

describe('resolveFocusTabsetSync (bug A: active-tabset sync on keyboard focus)', () => {
  it('returns the focused component\'s parent tabset when it differs from the active one', () => {
    // The reported repro: focus cycled into tabset B while tabset A is still
    // the (stale, last mouse-clicked) active tabset → B must win.
    const tabsetA = makeTabset('ts-a');
    const tabsetB = makeTabset('ts-b');
    const model = makeModel({
      activeTabset: tabsetA,
      nodes: { 'terminal-1': makeTab('terminal-1', tabsetB) },
    });
    expect(resolveFocusTabsetSync(model, 'terminal-1')).toBe(tabsetB);
  });

  it('returns null when the focused component\'s tabset is already active (no dispatch)', () => {
    const tabsetA = makeTabset('ts-a');
    const model = makeModel({
      activeTabset: tabsetA,
      nodes: { 'terminal-1': makeTab('terminal-1', tabsetA) },
    });
    expect(resolveFocusTabsetSync(model, 'terminal-1')).toBeNull();
  });

  it('returns null when the component id is unknown (stale focus mark)', () => {
    const tabsetA = makeTabset('ts-a');
    const model = makeModel({ activeTabset: tabsetA, nodes: {} });
    expect(resolveFocusTabsetSync(model, 'terminal-99')).toBeNull();
  });

  it('returns null when the component is not a tab child of a tabset (border node)', () => {
    const border = { getType: () => 'border', getId: () => 'b-1' };
    const model = makeModel({
      activeTabset: null,
      nodes: { 'terminal-1': makeTab('terminal-1', border) },
    });
    expect(resolveFocusTabsetSync(model, 'terminal-1')).toBeNull();
  });

  it('returns null when the tab has no parent (defensive)', () => {
    const model = makeModel({
      activeTabset: null,
      nodes: { 'terminal-1': makeTab('terminal-1', null) },
    });
    expect(resolveFocusTabsetSync(model, 'terminal-1')).toBeNull();
  });

  it('returns null with no model or no component id', () => {
    const tabsetA = makeTabset('ts-a');
    const model = makeModel({ activeTabset: tabsetA, nodes: {} });
    expect(resolveFocusTabsetSync(null, 'terminal-1')).toBeNull();
    expect(resolveFocusTabsetSync(undefined, 'terminal-1')).toBeNull();
    expect(resolveFocusTabsetSync(model, null)).toBeNull();
    expect(resolveFocusTabsetSync(model, undefined)).toBeNull();
    expect(resolveFocusTabsetSync(model, '')).toBeNull();
  });

  it('null result means the caller keeps the active tabset (fallback contract)', () => {
    // When nothing relevant is focused the add paths must fall back to
    // flexlayout's active tabset — document that the helper signals this with
    // null and the active tabset is what remains.
    const tabsetA = makeTabset('ts-a');
    const model = makeModel({ activeTabset: tabsetA, nodes: {} });
    expect(resolveFocusTabsetSync(model, null)).toBeNull();
    expect(model.getActiveTabset()).toBe(tabsetA);
  });

  it('tolerates a model missing the optional accessors (defensive)', () => {
    // A bare object without getNodeById/getActiveTabset must not throw.
    expect(resolveFocusTabsetSync({}, 'terminal-1')).toBeNull();
  });
});

// Integration: the same decision against the real flexlayout-react Model, so
// the node→tabset mapping (getParent/getType/getId) is verified against the
// actual library API, not just the mock stand-ins above.
describe('resolveFocusTabsetSync against the real flexlayout Model', () => {
  const buildModel = () =>
    Model.fromJson({
      global: {},
      borders: [],
      layout: {
        type: 'row',
        weight: 100,
        children: [
          { type: 'tabset', weight: 50, children: [{ type: 'tab', name: 'a', component: 'terminal', id: 't1' }] },
          { type: 'tabset', weight: 50, children: [{ type: 'tab', name: 'b', component: 'terminal', id: 't2' }] },
        ],
      },
    });

  it('resolves the focused tab\'s parent tabset (real node→tabset mapping)', () => {
    const model = buildModel();
    const tabsetA = model.getNodeById('t1').getParent();
    const tabsetB = model.getNodeById('t2').getParent();
    // Simulate the stale state: tabset A is the last mouse-clicked (active)
    // tabset, but focus has cycled into t2 (tabset B).
    model.doAction(Actions.setActiveTabset(tabsetA.getId()));
    expect(model.getActiveTabset().getId()).toBe(tabsetA.getId());
    expect(resolveFocusTabsetSync(model, 't2')).toBe(tabsetB);
  });

  it('returns null when the focused tab\'s tabset is already active', () => {
    const model = buildModel();
    const tabsetB = model.getNodeById('t2').getParent();
    model.doAction(Actions.setActiveTabset(tabsetB.getId()));
    expect(resolveFocusTabsetSync(model, 't2')).toBeNull();
  });

  it('resolves the tabset even when no tabset is active yet', () => {
    const model = buildModel();
    const tabsetB = model.getNodeById('t2').getParent();
    expect(model.getActiveTabset()).toBeUndefined();
    expect(resolveFocusTabsetSync(model, 't2')).toBe(tabsetB);
  });

  it('returns null for an unknown component id', () => {
    const model = buildModel();
    expect(resolveFocusTabsetSync(model, 'nope')).toBeNull();
  });
});