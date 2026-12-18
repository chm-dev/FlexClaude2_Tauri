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
// the delete runs. These pure helpers are that capture + the post-delete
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
//     the empty tabset (`tabSetEnableDeleteWhenEmpty` defaults to true).
//
// Last-tab close (2026-12-18 follow-up): the old decision was "tabset gone →
// do not steal focus", which left focus on the body — the closed component
// unmounts and nothing takes its place (user report: "when last tab in tabset
// is closed focus is lost"). The tabset deletion itself stays (it is the
// layout behaviour the app wants); only the focus decision changes: when the
// closed tab was the selection and nothing is revealed in its place, focus
// falls back to a remaining component — the nearest surviving sibling tabset's
// selected tab (left first, then right), else the first remaining tabset with
// a selection in model visit order. When nothing remains (the closed tabset
// was the only one → flexlayout creates a fresh empty tabset), there is
// genuinely nothing to focus and the decision stays `null`.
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
 * @returns {Object|null} `{ tabsetId, wasSelected, siblings, index }` when the
 *   tab is a child of a tabset (`tabsetId` its id, `wasSelected` whether it was
 *   that tabset's selected node, `siblings` the ids of the tabset's parent-row
 *   children in order, `index` the tabset's position among them), or `null`
 *   when there is nothing to capture: no model / no id, unknown id, or the tab
 *   is not a tabset child (e.g. a border node).
 */
export function captureCloseFocusContext(model, tabId) {
  if (!model || !tabId) return null;
  const node = model.getNodeById?.(tabId);
  if (!node) return null;
  const parent = node.getParent?.();
  if (!parent || parent.getType?.() !== 'tabset') return null;
  const selected = parent.getSelectedNode?.();
  // Last-tab-close fallback: the tabset's siblings (its parent row's children,
  // in order) and its own index among them. Captured now because the tree is
  // gone by the time the decision runs — and a sibling row that becomes empty
  // is tidied away with it, so the post-delete model alone cannot answer
  // "what was next to the closed tabset".
  const row = parent.getParent?.();
  const siblings = (row?.getChildren?.() ?? [])
    .map((child) => child.getId?.())
    .filter(Boolean);
  const index = siblings.indexOf(parent.getId?.());
  return {
    tabsetId: parent.getId?.(),
    wasSelected: !!selected && selected.getId?.() === tabId,
    siblings,
    index,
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
 *   flexlayout auto-selected in the closed tab's place — or, when the closed
 *   tab was the last of its tabset (tabset gone/empty, nothing revealed), the
 *   selected tab of a remaining tabset (nearest sibling first). `null` when
 *   there is nothing to focus: no context, the closed tab was not the
 *   selection (selection unchanged → do not move focus), or no component
 *   remains at all (last tab of the only tabset → fresh empty tabset).
 */
export function resolveCloseFocusTarget(model, ctx) {
  if (!model || !ctx) return null;
  // Closing a non-selected tab leaves the selection (and thus focus) alone.
  if (!ctx.wasSelected) return null;
  // The tabset may itself be gone (last tab closed → `_tidy` deleted it).
  const tabset = model.getNodeById?.(ctx.tabsetId);
  const revealed = tabset?.getSelectedNode?.();
  if (revealed) return revealed.getId?.() ?? null;
  // Last tab closed: nothing is revealed in the closed tab's place (the
  // tabset is gone, or — `enableDeleteWhenEmpty: false` — left empty). Fall
  // back to a remaining component so focus is not lost.
  return resolveFallbackFocusTarget(model, ctx);
}

/**
 * Last-tab-close fallback: the selected tab of a remaining tabset, or `null`
 * when no component remains.
 *
 * Order of preference:
 *   1. the nearest surviving sibling tabset with a selection — the tabset to
 *      the LEFT of the closed one first, then the one to the RIGHT, then the
 *      rest in row order. Siblings that no longer exist (their row was tidied
 *      away) or have no selection are skipped; non-tabset siblings (nested
 *      rows) are skipped here and covered by step 2.
 *   2. the first remaining tabset with a selection in model visit order
 *      (left-to-right, top-to-bottom) — covers nested rows and the case where
 *      the closed tabset's whole row was tidied away.
 *
 * @param {Object} model post-delete flexlayout `Model`.
 * @param {Object} ctx the pre-delete capture (has `siblings` + `index`).
 * @returns {string|null} the fallback tab's id, or `null` when nothing remains.
 */
function resolveFallbackFocusTarget(model, ctx) {
  const siblings = ctx.siblings ?? [];
  const index = ctx.index ?? -1;
  // Nearest-first order: left sibling, right sibling, then the rest.
  const order = [];
  if (index > 0) order.push(index - 1);
  if (index >= 0 && index + 1 < siblings.length) order.push(index + 1);
  for (let i = 0; i < siblings.length; i++) {
    if (i === index) continue; // the closed tabset itself
    // Skip the two neighbours already queued above — but only when the closed
    // tabset was actually found (`index >= 0`); with `index === -1` (defensive:
    // id not among the captured siblings) every sibling is a candidate.
    if (index >= 0 && (i === index - 1 || i === index + 1)) continue;
    order.push(i);
  }
  for (const i of order) {
    const sibling = model.getNodeById?.(siblings[i]);
    if (sibling?.getType?.() !== 'tabset') continue;
    const selected = sibling.getSelectedNode?.();
    if (selected) return selected.getId?.() ?? null;
  }
  // No surviving sibling qualifies: first remaining tabset with a selection,
  // in model visit order. `visitNodes` is optional on the mock stand-ins.
  let fallbackId = null;
  if (typeof model.visitNodes === 'function') {
    model.visitNodes((node) => {
      if (fallbackId) return;
      if (node.getType?.() === 'tabset') {
        const selected = node.getSelectedNode?.();
        if (selected) fallbackId = selected.getId?.() ?? null;
      }
    });
  }
  return fallbackId;
}