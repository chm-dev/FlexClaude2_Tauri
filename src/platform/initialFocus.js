// Launch-focus fix (post-M6, 2026-12-17): on app launch nothing was focused —
// the browser left focus on the body, so the user had to click into a component
// before they could type. The fix focuses the first visible component once the
// layout's components have registered. They register asynchronously over several
// frames (terminal on xterm `isReady`, editor on Monaco ready, spreadsheet on
// mount — flexlayout's `tabEnableRenderOnDemand` mounts only each tabset's
// selected tab), so `useFocusManager.focusFirstVisible` retries via rAF until
// `getVisibleComponents()` is non-empty, then focuses the first one.
//
// The pure decision half is `shouldTakeInitialFocus`: the launch focus must not
// steal focus from the user. During the retry window the user may already have
// clicked into a component or opened the top bar — if `document.activeElement`
// is no longer the body (or null), the launch focus stands down.
//
// The DOM-timing half (the rAF retry loop and the actual `.focus()` via
// `focusComponent`) lives in `useFocusManager` and is not unit-testable without
// a DOM — the vitest suite is deliberately node-only (vitest.config.js:
// environment: 'node'). `shouldTakeInitialFocus` is the pure decision half and
// IS tested in initialFocus.test.js. Pure (no DOM access inside — `document.body`
// is passed in) so it is unit-testable in the node-only vitest suite.

/**
 * True when the launch focus may still take effect — i.e. the user has not
 * moved focus themselves during the retry window.
 *
 * "Focus untouched" means `document.activeElement` is null/undefined (no
 * focused element) or the document body (the browser's default when nothing is
 * focused). Anything else — a terminal's xterm textarea, a Monaco editor, the
 * top bar's input — means the user (or the app) already moved focus, and the
 * launch focus must stand down (no focus stealing).
 *
 * `bodyEl` is passed in (rather than read from `document.body`) so the helper
 * stays pure and unit-testable in the node-only vitest suite.
 *
 * @param {Element|null|undefined} activeEl `document.activeElement`.
 * @param {Element|null|undefined} bodyEl `document.body`.
 * @returns {boolean} true when the launch focus may proceed.
 */
export function shouldTakeInitialFocus(activeEl, bodyEl) {
  if (activeEl == null) return true;
  if (bodyEl != null && activeEl === bodyEl) return true;
  return false;
}