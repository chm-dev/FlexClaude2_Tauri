// Focus-after-move fix (BACKLOG bug 4, 2026-12-23): dragging a tab (or a whole
// tabset) to a new position selects it and activates the destination tabset,
// but flexlayout does both *inside* `TabSetNode.drop` — `_setSelected` and
// `Model._setActiveTabset` are plain field mutations that dispatch no model
// change. So `handleModelChange` (App.jsx) never sees a SELECT_TAB or
// SET_ACTIVE_TABSET for a drag-move, and the moved component never receives
// focus: the user lands on the new position but must click into the component
// before they can type.
//
// The only action a drag-move dispatches is MOVE_NODE (`Layout.onDrop` →
// `Actions.moveNode(dragNode.getId(), dropInfo.node.getId(), location, index)`
// — no `select` argument, so `drop` auto-selects via `isAutoSelectTab()`).
// `data.fromNode` is the dragged node's id: a tab, or an entire tabset when
// the user drags the tabset header. This helper resolves the component that
// should receive focus after the move:
//   - tab drag  → the tab itself;
//   - tabset drag → the destination tabset's selected tab — the one flexlayout
//     just made visible. (`drop` only touches the selection when it was -1, so
//     for a tabset drop into an existing tabset this is the destination's own
//     selection, not the dragged tabset's first tab.)
//
// Pure (no DOM, no flexlayout import) so it is unit-testable in the node-only
// vitest suite; the model/node arguments are the real flexlayout objects at
// runtime. The DOM-timing half (deferring `.focus()` across frames until React
// commits the re-render, and the already-focused no-op) lives in
// `useFocusManager`'s `focusComponent` — same split as tabFocus.js.

/**
 * Resolve the tab whose component should receive focus for a `MOVE_NODE`
 * model change (a drag-and-drop move).
 *
 * The caller (App.jsx `handleModelChange`) has already checked
 * `action.type === Actions.MOVE_NODE`; this reads the dragged node id out of
 * the action and sanity-checks it against the post-change model.
 *
 * @param {Object|null|undefined} model flexlayout `Model` in its post-change
 *   state (the same object `onModelChange` receives).
 * @param {Object|null|undefined} action the model-change action; the dragged
 *   node id is read from `action.data.fromNode`.
 * @returns {string|null} the tab id to focus, or `null` when there is nothing
 *   to focus: no model / no action, no dragged id, the id does not resolve to
 *   a real node (defensive — a stale/unknown id must never reach
 *   `focusComponent`), or the node is neither a tab nor a tabset.
 */
export function resolveMoveFocusTarget(model, action) {
  if (!model || !action) return null;
  const fromId = action.data?.fromNode;
  // Tab drag: the moved tab is the focus target. It stays in the tree (moved
  // into the destination tabset) and — with `tabSetAutoSelectTab` on, the
  // library default the app runs with — is selected there, so it is the
  // visible component. Resolve it directly from the action.
  if (fromId) {
    const node = model.getNodeById?.(fromId);
    if (node?.getType?.() === 'tab') return fromId;
  }
  // Whole-tabset drag (or anything else the id branch did not resolve): the
  // drop orphans the dragged tabset — `dragParent._removeChild` takes it out
  // of the tree, so `Model._updateIdMap` no longer resolves it by id. The
  // visible component is then the selected tab of the active (destination)
  // tabset: flexlayout's `drop` sets the active tabset to the destination and
  // leaves its selection in place (it only re-selects when the selection was
  // -1). Focus that.
  const active = model.getActiveTabset?.();
  const selected = active?.getSelectedNode?.();
  if (selected?.getId) return selected.getId();
  return null;
}