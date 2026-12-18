// Top-bar focus restore (post-M6, 2026-12-18): Ctrl+T shows the top bar and
// focuses it (F20); Ctrl+T again hides it — the bar's root unmounts, the
// browser drops focus to the body, and no component is left focused (the user
// cannot type until they click into one). The fix remembers the last component
// that held focus and returns focus to it when the toggle closes the bar.
//
// Tracking lives in `useFocusManager`: a document-level `focusin` listener
// asks this helper which registered component (if any) contains the focused
// element and stores that id. The bar's root is NOT a registered component, so
// focusing the bar never overwrites the memory — the remembered id is always
// the component that was in use when the bar was opened (or the last one the
// user clicked into while it was open). The restore (`restoreLastFocus`)
// re-focuses the remembered id through `focusComponent`, which already carries
// the already-focused no-op (a component the user clicked into while the bar
// was open keeps focus) and the rAF retry (the bar's removal commits in the
// same frame).
//
// The chord path (Bug B: a top-bar chord closes the bar after running) does
// NOT restore — its own actions place focus (the add paths requestFocus the
// new component; the settings/palette chords focus their modal/input).
//
// Pure (no DOM access inside — the active element is passed in) so it is
// unit-testable in the node-only vitest suite, same as tabFocus.js /
// closeFocus.js / initialFocus.js. The DOM-timing half (the focusin listener
// and the rAF retry) lives in `useFocusManager` and is not unit-testable
// without a DOM.

import { isComponentFocused } from './tabFocus.js';

/**
 * The id of the registered component that contains the focused element, or
 * `null` when no component does (focus is on the body, the top bar, a modal,
 * the palette, …).
 *
 * @param {Map<string, Object>|null|undefined} components the
 *   `focusableComponents` registry (id → `{ focus, type, id, root }`); the
 *   same Map `useFocusManager` keeps.
 * @param {Element|null|undefined} activeEl `document.activeElement`.
 * @returns {string|null} the component id whose root contains the focused
 *   element, or `null` when there is no registry, no active element, or no
 *   component contains it.
 */
export function findFocusedComponentId(components, activeEl) {
  if (!components || !activeEl) return null;
  for (const [id, component] of components) {
    if (isComponentFocused(component, activeEl)) return id;
  }
  return null;
}