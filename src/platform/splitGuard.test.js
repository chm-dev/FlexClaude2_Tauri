import { describe, it, expect } from 'vitest';
import { Model, Actions } from 'flexlayout-react';
import { isTabsetMaximized, isSplitBlocked } from './splitGuard';

// ---------------------------------------------------------------------------
// Unit: the pure decision against mock stand-ins (no DOM, no library)
// ---------------------------------------------------------------------------

describe('isTabsetMaximized (mock stand-ins)', () => {
  const makeTabset = (id) => ({ getId: () => id });

  it('is true only when the maximized tabset id matches', () => {
    const model = { getMaximizedTabset: () => makeTabset('tsB') };
    expect(isTabsetMaximized(model, 'tsB')).toBe(true);
    expect(isTabsetMaximized(model, 'tsA')).toBe(false);
  });

  it('is false when nothing is maximized', () => {
    const model = { getMaximizedTabset: () => undefined };
    expect(isTabsetMaximized(model, 'tsA')).toBe(false);
  });

  it('is false for a null/undefined model or tabset id', () => {
    const model = { getMaximizedTabset: () => makeTabset('tsA') };
    expect(isTabsetMaximized(null, 'tsA')).toBe(false);
    expect(isTabsetMaximized(undefined, 'tsA')).toBe(false);
    expect(isTabsetMaximized(model, null)).toBe(false);
    expect(isTabsetMaximized(model, undefined)).toBe(false);
    expect(isTabsetMaximized(model, '')).toBe(false);
  });

  it('is defensive when the model lacks the optional accessors', () => {
    // A bare {} stand-in must degrade to false, not throw.
    expect(isTabsetMaximized({}, 'tsA')).toBe(false);
    // A maximized stand-in without getId degrades to false too.
    const model = { getMaximizedTabset: () => ({}) };
    expect(isTabsetMaximized(model, 'tsA')).toBe(false);
  });
});

describe('isSplitBlocked (mock stand-ins)', () => {
  const makeTab = (id, parentId) => ({
    getId: () => id,
    getParent: () => (parentId ? { getId: () => parentId } : undefined),
  });

  it('is true when the tab\'s parent tabset is the maximized one', () => {
    const model = {
      getNodeById: (id) => (id === 't1' ? makeTab('t1', 'tsA') : null),
      getMaximizedTabset: () => ({ getId: () => 'tsA' }),
    };
    expect(isSplitBlocked(model, 't1')).toBe(true);
  });

  it('is false when the tab\'s parent tabset is not the maximized one', () => {
    const model = {
      getNodeById: (id) => (id === 't1' ? makeTab('t1', 'tsA') : null),
      getMaximizedTabset: () => ({ getId: () => 'tsB' }),
    };
    expect(isSplitBlocked(model, 't1')).toBe(false);
  });

  it('is false when nothing is maximized', () => {
    const model = {
      getNodeById: (id) => (id === 't1' ? makeTab('t1', 'tsA') : null),
      getMaximizedTabset: () => undefined,
    };
    expect(isSplitBlocked(model, 't1')).toBe(false);
  });

  it('is false for a null/undefined model or tab id', () => {
    const model = {
      getNodeById: () => makeTab('t1', 'tsA'),
      getMaximizedTabset: () => ({ getId: () => 'tsA' }),
    };
    expect(isSplitBlocked(null, 't1')).toBe(false);
    expect(isSplitBlocked(undefined, 't1')).toBe(false);
    expect(isSplitBlocked(model, null)).toBe(false);
    expect(isSplitBlocked(model, undefined)).toBe(false);
    expect(isSplitBlocked(model, '')).toBe(false);
  });

  it('is false when the node is unknown to the model', () => {
    const model = {
      getNodeById: () => null,
      getMaximizedTabset: () => ({ getId: () => 'tsA' }),
    };
    expect(isSplitBlocked(model, 'nope')).toBe(false);
  });

  it('is defensive when the model lacks the optional accessors', () => {
    // A bare {} stand-in must degrade to false, not throw.
    expect(isSplitBlocked({}, 't1')).toBe(false);
    // A tab stand-in without getParent degrades to false too.
    const model = { getNodeById: () => ({ getId: () => 't1' }) };
    expect(isSplitBlocked(model, 't1')).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Integration: the library facts the fix relies on, against the real Model
// ---------------------------------------------------------------------------

describe('split guard against the real flexlayout Model', () => {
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

  it('getMaximizedTabset() is undefined before any toggle and the tabset id after', () => {
    // The motivating library fact: the guard reads getMaximizedTabset(), which
    // is undefined when nothing is maximized and the TabSetNode after a toggle.
    const model = buildModel([{ tabs: ['t1', 't2'], active: true }, { tabs: ['t3'] }]);
    const ts2 = model.getNodeById('t3').getParent();
    expect(model.getMaximizedTabset()).toBeUndefined();
    expect(isTabsetMaximized(model, ts2.getId())).toBe(false);
    model.doAction(Actions.maximizeToggle(ts2.getId()));
    expect(model.getMaximizedTabset()).toBe(ts2);
    expect(isTabsetMaximized(model, ts2.getId())).toBe(true);
    expect(isTabsetMaximized(model, model.getNodeById('t1').getParent().getId())).toBe(false);
  });

  it('a tab\'s getParent() is its TabSetNode, so isSplitBlocked tracks the right tabset', () => {
    const model = buildModel([{ tabs: ['t1', 't2'], active: true }, { tabs: ['t3', 't4'] }]);
    const ts1 = model.getNodeById('t1').getParent();
    const ts2 = model.getNodeById('t3').getParent();
    expect(ts1.getType()).toBe('tabset');
    expect(ts2.getType()).toBe('tabset');
    model.doAction(Actions.maximizeToggle(ts2.getId()));
    // t3/t4 live in the maximized tabset → blocked; t1/t2 do not → allowed.
    expect(isSplitBlocked(model, 't3')).toBe(true);
    expect(isSplitBlocked(model, 't4')).toBe(true);
    expect(isSplitBlocked(model, 't1')).toBe(false);
    expect(isSplitBlocked(model, 't2')).toBe(false);
  });

  it('the full maximize → restore cycle re-enables the split (no stale state)', () => {
    // The exact bug scenario: maximize a tabset (split disabled), restore it
    // (split enabled again). The guard reads the live model, so the second
    // toggle's getMaximizedTabset() === undefined re-enables every trigger.
    const model = buildModel([{ tabs: ['t1', 't2'], active: true }, { tabs: ['t3', 't4'] }]);
    const ts2 = model.getNodeById('t3').getParent();
    expect(isSplitBlocked(model, 't3')).toBe(false); // restored initially
    model.doAction(Actions.maximizeToggle(ts2.getId()));
    expect(isSplitBlocked(model, 't3')).toBe(true); // maximized → blocked
    model.doAction(Actions.maximizeToggle(ts2.getId())); // restore
    expect(model.getMaximizedTabset()).toBeUndefined();
    expect(isSplitBlocked(model, 't3')).toBe(false); // enabled again
    expect(isSplitBlocked(model, 't1')).toBe(false);
  });

  it('maximizing makes the active tabset the maximized one (shortcut/palette target)', () => {
    // Ctrl+Shift+D / the palette split the ACTIVE tabset. Maximizing sets the
    // maximized tabset as active, so the active-tabset target is blocked too —
    // the guard must not only cover the context-menu (per-terminal) path.
    const model = buildModel([{ tabs: ['t1', 't2'], active: true }, { tabs: ['t3', 't4'] }]);
    const ts2 = model.getNodeById('t3').getParent();
    model.doAction(Actions.maximizeToggle(ts2.getId()));
    expect(model.getActiveTabset()).toBe(ts2);
    const activeId = model.getActiveTabset().getSelectedNode().getId();
    expect(isSplitBlocked(model, activeId)).toBe(true);
    expect(isTabsetMaximized(model, model.getActiveTabset().getId())).toBe(true);
  });
});