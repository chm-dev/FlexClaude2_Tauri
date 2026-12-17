// Close-focus fix (post-M6, 2026-12-17): after a tab is closed — Ctrl+W or the
// tab's X button — keyboard focus used to fall to the body. It now moves to the
// tab flexlayout reveals in the closed tab's place.
//
// Both close paths end in `Actions.DELETE_TAB` on the model:
//   - Ctrl+W / context-menu "Close" / PTY exit → `handleTerminalProcessExit`
//     → direct `model.doAction` (bypasses `onAction`);
//   - X button (and the single-tab-stretch close) → flexlayout's
//     `layout.doAction` → the app's `onAction` hook → `model.doAction`.
// `Model.doAction` always ends with its change listener, so both funnel through
// flexlayout's `onModelChange` — the single place the fix consumes. But by then
// the deleted node is gone from the tree (`_updateIdMap` rebuilds without it),
// so the parent tabset and the pre-delete selection must be captured *before*
// the delete runs. These two pure helpers are that capture + the post-delete
// decision; App.jsx stores the capture in a ref between the two moments.
//
// What flexlayout does to the selection on DELETE_TAB (`TabSetNode._remove` →
// `adjustSelectedIndex`, verified against the real library in the tests):
//   - closed tab was the selection, not last → the selection index stays, so
//     the NEXT tab slides into it and becomes the selection;
//   - closed tab was the selection and last → the new last tab is selected;
//   - closed tab was NOT the selection → the selection is unchanged (or shifts
//     down by one to the same tab) — focus must NOT move;
//   - closed tab was the only tab → selection becomes -1 and `_tidy` deletes
//     the empty tabset (`tabSetEnableDeleteWhenEmpty` defaults to true) —
//     nothing is revealed, focus must NOT be stolen.
//
// Pure (no DOM, no React) so it is unit-testable in the node-only vitest suite;
// the model/node arguments are the real flexlayout objects at runtime. The
// DOM-timing half of the fix (deferring the actual `.focus()` across frames
// until React commits the selection re-render) lives in `useFocusManager`'s
// `focusComponent` and is not unit-testable without a DOM — see PROGRESS.md.

/**
 * Capture what the close-focus fix needs to know about a tab BEFORE its
 * DELETE_TAB removes it from the tree.
 *
 * @param {Object|null|undefined} model flexlayout `Model` (null before the
 *   layout loads).
 * @param {string|null|undefined} tabId id of the tab about to be deleted.
 * @returns {Object|null} `{ tabsetId, wasSelected }` when the tab is a child
 *   of a tabset (`tabsetId` its id, `wasSelected` whether it was that tabset's
 *   selected node), or `null` when there is nothing to capture: no model / no
 *   id, unknown id, or the tab is not a tabset child (e.g. a border node).
 */
export function captureCloseFocusContext(model, tabId) {
  if (!model || !tabId) return null;
  const node = model.getNodeById?.(tabId);
  if (!node) return null;
  const parent = node.getParent?.();
  if (!parent || parent.getType?.() !== 'tabset') return null;
  const selected = parent.getSelectedNode?.();
  return {
    tabsetId: parent.getId?.(),
    wasSelected: !!selected && selected.getId?.() === tabId,
  };
}

/**
 * After DELETE_TAB: the id of the tab that should receive focus, or `null`
 * when focus must be left alone.
 *
 * @param {Object|null|undefined} model flexlayout `Model` in its post-delete
 *   state (the same object `onModelChange` receives).
 * @param {Object|null|undefined} ctx the capture from
 *   `captureCloseFocusContext` (null when nothing was captured).
 * @returns {string|null} the revealed tab's id — the adjacent/last tab
 *   flexlayout auto-selected in the closed tab's place — or `null` when there
 *   is nothing to focus: no context, the closed tab was not the selection
 *   (selection unchanged → do not move focus), or the tabset is gone/empty
 *   (last tab closed → do not steal focus).
 */
export function resolveCloseFocusTarget(model, ctx) {
  if (!model || !ctx) return null;
  // Closing a non-selected tab leaves the selection (and thus focus) alone.
  if (!ctx.wasSelected) return null;
  // The tabset may itself be gone (last tab closed → `_tidy` deleted it).
  const tabset = model.getNodeById?.(ctx.tabsetId);
  const revealed = tabset?.getSelectedNode?.();
  if (!revealed) return null;
  return revealed.getId?.() ?? null;
}