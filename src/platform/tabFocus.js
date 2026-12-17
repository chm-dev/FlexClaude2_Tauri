// Tab-click focus fix (post-M6, 2026-12-17): clicking a tab with the mouse
// selected it but left keyboard focus on the body (or the tab button) instead
// of the component inside the tab, so the user could not type until they
// clicked into the component.
//
// The fix funnels every tab selection through flexlayout's `SELECT_TAB` model
// change. All three selection paths dispatch `Actions.selectTab` and therefore
// end in the same `onModelChange(model, action)` call:
//   - a tab-button click (`TabButton.onClick` → `layout.doAction(selectTab)`),
//   - the Ctrl+Tab / Ctrl+Shift+Tab cycle (`cycleTab` → `model.doAction`),
//   - the command palette's "Jump to" (`model.doAction`).
// `handleModelChange` (App.jsx) calls `focusComponent(tabId)` on that action,
// which is the single funnel — the Ctrl+Tab cycle and the palette no longer
// call `focusComponent` themselves (that would focus twice).
//
// Two facts about the library make this safe (verified against the real
// flexlayout-react 0.7.15 in tabFocus.test.js):
//   - `SELECT_TAB` carries the selected tab id in `action.data.tabNode`
//     (`Actions.selectTab` → `new Action(SELECT_TAB, { tabNode })`), and the
//     change listener fires even when the tab was already selected — so a click
//     on the current tab still reaches the funnel.
//   - `DELETE_TAB` does NOT dispatch a nested `SELECT_TAB` when flexlayout
//     reveals the adjacent tab (`TabSetNode._remove` → `adjustSelectedIndex`
//     mutates the selection directly). So the close-focus fix is not
//     double-focused by this hook.
//
// These helpers are the pure decision halves; the DOM-timing halves (deferring
// the actual `.focus()` across frames until React commits the selection
// re-render, and the already-focused no-op) live in `useFocusManager`'s
// `focusComponent` and are not unit-testable without a DOM — see PROGRESS.md.
// Pure (no DOM, no flexlayout import) so they are unit-testable in the
// node-only vitest suite; the model/node arguments are the real flexlayout
// objects at runtime.

/**
 * Resolve the tab whose component should receive focus for a `SELECT_TAB`
 * model change.
 *
 * The caller (App.jsx `handleModelChange`) has already checked
 * `action.type === Actions.SELECT_TAB`; this reads the selected tab id out of
 * the action and sanity-checks it against the post-change model.
 *
 * @param {Object|null|undefined} model flexlayout `Model` in its post-change
 *   state (the same object `onModelChange` receives).
 * @param {Object|null|undefined} action the model-change action; the tab id is
 *   read from `action.data.tabNode`.
 * @returns {string|null} the tab id to focus, or `null` when there is nothing
 *   to focus: no model / no action, no tab id in the action, or the id does
 *   not resolve to a real tab node (defensive — `SELECT_TAB` always carries a
 *   real tab id, but a stale/unknown id must never reach `focusComponent`).
 */
export function resolveTabFocusTarget(model, action) {
  if (!model || !action) return null;
  const tabId = action.data?.tabNode;
  if (!tabId) return null;
  const node = model.getNodeById?.(tabId);
  if (!node || node.getType?.() !== 'tab') return null;
  return tabId;
}

/**
 * True when a component already has focus — its registered root element
 * contains the currently focused element.
 *
 * `focusComponent` uses this to no-op when the user clicks the tab of the
 * component they are already in: re-focusing would be a no-op that still burns
 * the retry loop and ends in a "never took focus" warn, and the task is to
 * leave focus alone (don't re-focus / don't steal). A component whose root is
 * registered as a ref (`{ current }`) or a bare DOM node both work; an
 * unregistered root (older callers) simply never reports "focused", so the
 * normal focus path runs — backward compatible.
 *
 * @param {Object|null|undefined} component the `focusableComponents` entry
 *   (`{ focus, type, id, root }`); `root` is the component's container ref.
 * @param {Element|null|undefined} activeEl `document.activeElement`.
 * @returns {boolean} true when the component already contains focus.
 */
export function isComponentFocused(component, activeEl) {
  if (!component || !activeEl) return false;
  const root = component.root;
  const rootEl = root ? (root.current !== undefined ? root.current : root) : null;
  if (!rootEl || typeof rootEl.contains !== 'function') return false;
  return rootEl.contains(activeEl);
}