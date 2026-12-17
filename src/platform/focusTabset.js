// Bug A (post-M6, 2026-12-17): keep flexlayout's "active tabset" in sync with
// keyboard/DOM focus so the add paths target the focused part.
//
// flexlayout-react 0.7.15 tracks an active tabset (`Model._activeTabSet`) that
// is updated only by mouse-driven actions:
//   - `SELECT_TAB`      — a tab-button click (also sets the active tabset),
//   - `SET_ACTIVE_TABSET` — a mousedown inside a tab's content or on its tab
//     strip (`Tab.onMouseDown` / `TabSet.onMouseDown`),
//   - `MAXIMIZE_TOGGLE`.
// A programmatic `element.focus()` — which is exactly what the F23
// component-focus cycle (alt+arrowleft/right, `useFocusManager`) does — fires
// none of those, so after the cycle moves focus into another tabset the active
// tabset is stale (still the last mouse-clicked one). Every "add to active
// tabset" path (new terminal / editor / spreadsheet, split) and every other
// active-tabset consumer (Ctrl+W, Ctrl+S, Ctrl+Tab cycling, cwd inheritance)
// then targets the wrong part.
//
// The fix does not replace the active tabset — it keeps it honest: when the
// focus cycle lands on a component, App resolves that component's tabset with
// `resolveFocusTabsetSync` below and, when it differs from the current active
// tabset, dispatches `Actions.setActiveTabset`. Mouse behaviour is untouched
// (flexlayout already updates the active tabset on click), and the active
// tabset remains the single source of truth for every consumer.
//
// Pure (no DOM, no flexlayout import) so it is unit-testable in the node-only
// vitest suite; the model/node arguments are the real flexlayout objects at
// runtime.

/**
 * The tabset node that should become active when `componentId` receives focus.
 *
 * @param {Object|null|undefined} model flexlayout `Model` (null before the
 *   layout loads).
 * @param {string|null|undefined} componentId id of the tab node the focus
 *   cycle just focused (terminal/editor/spreadsheet id).
 * @returns {Object|null} the parent `TabSetNode` to activate, or `null` when
 *   there is nothing to do: no model / no component id, the component is not a
 *   tab child of a tabset (e.g. a border node), or its tabset is already the
 *   active one (no dispatch needed).
 */
export function resolveFocusTabsetSync(model, componentId) {
  if (!model || !componentId) return null;
  const parent = model.getNodeById?.(componentId)?.getParent?.();
  if (!parent || parent.getType?.() !== 'tabset') return null;
  if (model.getActiveTabset?.()?.getId?.() === parent.getId?.()) return null;
  return parent;
}