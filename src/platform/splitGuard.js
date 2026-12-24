// Bug 7 (BACKLOG, 2026-12-24): splitting a tabset that is maximized is a
// no-op. FlexLayout shows only the maximized tabset, so a split inside it
// would create a sibling tabset the user cannot see — the BACKLOG asks for
// the split affordance to be disabled while the terminal's tabset is
// maximized and to work again after restore.
//
// Every split trigger funnels through one decision: is the tabset the split
// would target the maximized one?
//   - terminal right-click context menu  → App factory passes `splitDisabled`
//     (this terminal's tabset) to TerminalComponent;
//   - Ctrl+Shift+D / top-bar chord / command palette / direct callback →
//     `addSplitTerminal` early-returns here, before allocating an id,
//     spawning a PTY or bumping the terminal counter.
//
// The decision is pure (no DOM, no flexlayout import) so it is unit-testable
// in the node-only vitest suite; the model/node arguments are the real
// flexlayout objects at runtime. Two library facts it relies on, both
// verified against the real Model in splitGuard.test.js:
//   - `model.getMaximizedTabset()` returns the maximized TabSetNode, or
//     `undefined` when nothing is maximized (flexlayout 0.7.15);
//   - a TabNode's `getParent()` is its TabSetNode.
//
// The guard reads the live model on every call, so there is no cached state
// to go stale: after a restore `getMaximizedTabset()` is `undefined` again
// and every trigger re-enables by itself.

/**
 * True when `tabsetId` names the currently maximized tabset.
 *
 * @param {Object|null|undefined} model flexlayout `Model` (live state).
 * @param {string|null|undefined} tabsetId a tabset node id.
 * @returns {boolean} true only when a tabset is maximized AND it is `tabsetId`.
 */
export function isTabsetMaximized(model, tabsetId) {
  if (!model || !tabsetId) return false;
  const maximized = model.getMaximizedTabset?.();
  if (!maximized) return false;
  return maximized.getId?.() === tabsetId;
}

/**
 * True when a split originating from `tabId` must be blocked because the
 * tabset it would split — the tabset containing `tabId` — is maximized.
 *
 * This is the per-terminal decision (the context-menu item and the factory's
 * `splitDisabled` prop). `addSplitTerminal` resolves its target tabset
 * directly and calls `isTabsetMaximized` instead.
 *
 * @param {Object|null|undefined} model flexlayout `Model` (live state).
 * @param {string|null|undefined} tabId the terminal id the split targets.
 * @returns {boolean} true → the split is a no-op (the control is disabled).
 */
export function isSplitBlocked(model, tabId) {
  if (!model || !tabId) return false;
  const node = model.getNodeById?.(tabId);
  const tabset = node?.getParent?.();
  return isTabsetMaximized(model, tabset?.getId?.());
}