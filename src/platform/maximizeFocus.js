// Maximize/restore focus fix (BACKLOG bug 6, 2026-12-24): clicking a tabset's
// maximize button (or double-clicking its header) maximizes that tabset;
// clicking it again restores the layout. After either toggle the affected
// component — the selected tab of the toggled tabset — was left without
// keyboard focus: the button click moves DOM focus to the toolbar button, and
// flexlayout dispatches no tab selection for the toggle, so the app's focus
// funnel never ran.
//
// The only action a maximize/restore dispatches is MAXIMIZE_TOGGLE
// (`TabSet.onMaximizeToggle` / `onDoubleClick` → `Layout.maximize` →
// `layout.doAction(Actions.maximizeToggle(tabsetNode.getId()))` →
// `new Action(MAXIMIZE_TOGGLE, { node: tabsetNodeId })`). `Model.doAction`
// handles it by setting/clearing `_maximizedTabSet` (and setting
// `_activeTabSet` when maximizing) — plain field mutations, no nested
// SELECT_TAB (verified against the real library in maximizeFocus.test.js).
// `handleModelChange` (App.jsx) consumes the action here.
//
// The focus target is the same for both directions: the toggled tabset's
// selected tab — the component flexlayout shows (when maximizing, the other
// tabsets are hidden and this one stays visible; when restoring, every
// tabset is visible again and this tabset's selection is what the user was
// looking at). The selection is untouched by the toggle, so the post-change
// model resolves it directly.
//
// Pure (no DOM, no flexlayout import) so it is unit-testable in the node-only
// vitest suite; the model/node arguments are the real flexlayout objects at
// runtime. The DOM-timing half (deferring `.focus()` across frames until React
// commits the re-render, and the already-focused no-op) lives in
// `useFocusManager`'s `focusComponent` — same split as moveFocus.js.

/**
 * Resolve the tab whose component should receive focus for a `MAXIMIZE_TOGGLE`
 * model change (maximize or restore of a tabset).
 *
 * The caller (App.jsx `handleModelChange`) has already checked
 * `action.type === Actions.MAXIMIZE_TOGGLE`; this reads the toggled tabset id
 * out of the action and sanity-checks it against the post-change model.
 *
 * @param {Object|null|undefined} model flexlayout `Model` in its post-change
 *   state (the same object `onModelChange` receives).
 * @param {Object|null|undefined} action the model-change action; the toggled
 *   tabset id is read from `action.data.node`.
 * @returns {string|null} the selected tab id of the toggled tabset, or `null`
 *   when there is nothing to focus: no model / no action, no tabset id in the
 *   action, the id does not resolve to a real node (defensive — a stale/unknown
 *   id must never reach `focusComponent`), the node is not a tabset, or the
 *   tabset has no selection (empty tabset — flexlayout deletes those, so this
 *   is purely defensive).
 */
export function resolveMaximizeFocusTarget(model, action) {
  if (!model || !action) return null;
  const tabsetId = action.data?.node;
  if (!tabsetId) return null;
  const tabset = model.getNodeById?.(tabsetId);
  if (!tabset || tabset.getType?.() !== 'tabset') return null;
  const selected = tabset.getSelectedNode?.();
  if (selected?.getId) return selected.getId();
  return null;
}