import { useRef, useEffect, useCallback } from 'react';
import { matchesBinding, DEFAULT_SHORTCUTS } from '../platform/shortcuts';
// Tab-click focus fix: the already-focused no-op decision (pure, unit-tested)
// — see the module note. focusComponent consults it before re-focusing.
import { isComponentFocused } from '../platform/tabFocus';
// Launch-focus fix: the "user hasn't moved focus yet" decision (pure,
// unit-tested) — see the module note. focusFirstVisible consults it before
// taking focus on launch.
import { shouldTakeInitialFocus } from '../platform/initialFocus';
// Top-bar focus restore: the "which component holds focus" decision (pure,
// unit-tested) — see the module note. The focusin listener below uses it to
// remember the last focused component; restoreLastFocus returns focus to it
// when the top bar toggle closes the bar.
import { findFocusedComponentId } from '../platform/topBarFocus';

/**
 * Hook to manage focus cycling between components
 * @param {Object} model - The FlexLayout model
 * @param {number} [revision] - Bumped by the caller on every FlexLayout
 *   structural change; re-traverses the layout when it changes. Replaces
 *   the old 1 s `setInterval` poll.
 * @param {Object} [options] - `{ shortcuts: {focusNext, focusPrevious},
 *   enabled, onFocusChange }`. Bindings are accelerator strings (default
 *   `ctrl+tab` / `ctrl+shift+tab`); `enabled:false` detaches the listeners
 *   while a modal owns the keyboard. `onFocusChange(componentId)` fires after
 *   the cycle moves focus to a component (bug A) so the caller can keep
 *   flexlayout's active tabset in sync with keyboard focus.
 * @returns {Object} Focus management functions and state. `focusComponent(id)`
 *   focuses an already-registered component (deferring across frames until the
 *   element is focusable) or marks it for focus-on-registration when it is not
 *   mounted yet — used by the Ctrl+Tab tab cycle to focus the component on the
 *   tab being switched to. `focusFirstVisible()` is the launch-focus fix: it
 *   retries across frames until the layout's components have registered, then
 *   focuses the first visible one; it stands down if the user has already moved
 *   focus (no focus stealing). Called once on app launch by App.jsx.
 *   `restoreLastFocus()` is the top-bar focus restore: it returns focus to the
 *   component that held it before the top bar was opened (no-op when nothing
 *   was remembered or the component is gone). Called by App.jsx when the
 *   top-bar toggle closes the bar.
 */
export const useFocusManager = (model, revision = 0, options = {}) => {
  const {
    shortcuts = {
      focusNext: DEFAULT_SHORTCUTS.focusNext,
      focusPrevious: DEFAULT_SHORTCUTS.focusPrevious,
    },
    enabled = true,
    onFocusChange,
  } = options;
  // Bug A: keep the latest onFocusChange reachable from focusNext/focusPrevious
  // without adding it to their dep arrays (App memoises it on `model`, but the
  // ref avoids any re-creation churn). Updated after every render.
  const onFocusChangeRef = useRef(onFocusChange);
  useEffect(() => {
    onFocusChangeRef.current = onFocusChange;
  });
  const focusableComponents = useRef(new Map());
  const currentFocusIndex = useRef(-1);
  const componentOrder = useRef([]);
  // F21: ids of newly created components that should receive focus once they
  // are initialized. App.jsx marks them in its add*/drop paths via
  // `requestFocus`; `registerFocusable` consumes the mark when the component
  // registers itself ready. Restored layouts never mark through this mechanism:
  // app start uses the one-shot `focusFirstVisible` (launch-focus fix) instead,
  // and preset apply keeps whatever focus the browser gives — no focus stealing.
  const pendingFocusRef = useRef(new Set());
  // Top-bar focus restore: id of the last component that held focus. The
  // focusin listener below keeps it current — it tracks EVERY focus move
  // (clicks into a component, the alt+arrow cycle, programmatic focus), not
  // just the cycle's own. The top bar's root is not a registered component,
  // so focusing the bar never overwrites the memory: the remembered id is
  // always the component that was in use when the bar was opened (or the last
  // one the user clicked into while it was open). `restoreLastFocus` returns
  // focus to it when the toggle closes the bar; `unregisterFocusable` drops
  // it when the component goes away.
  const lastFocusedComponentRef = useRef(null);

  // Top-bar focus restore: remember the component that holds focus. `focusin`
  // bubbles (unlike `focus`), so one document-level listener sees every focus
  // move; only moves INTO a registered component update the memory — focus on
  // the body, the top bar, a modal or the palette leaves it untouched.
  useEffect(() => {
    const handleFocusIn = () => {
      const id = findFocusedComponentId(focusableComponents.current, document.activeElement);
      if (id) lastFocusedComponentRef.current = id;
    };
    document.addEventListener('focusin', handleFocusIn);
    return () => document.removeEventListener('focusin', handleFocusIn);
  }, []);

  // F21: mark a component id to be focused as soon as it registers (i.e. once
  // it is initialized). Idempotent; the mark is consumed by `registerFocusable`
  // or dropped by `unregisterFocusable` if the component goes away first.
  const requestFocus = useCallback((componentId) => {
    pendingFocusRef.current.add(componentId);
  }, []);

  // Post-M6 (Ctrl+Tab focus): focus the component that sits on a tab that was
  // just selected. flexlayout-react 0.7.15 renders a tab's component lazily
  // (`tabEnableRenderOnDemand` defaults to true) and, once rendered, keeps it
  // mounted but hidden (`display:none`) when it is not the selected tab — so
  // three cases have to be told apart, and none can be focused synchronously
  // right after `Actions.selectTab` (React has not committed the re-render yet,
  // and `.focus()` on a `display:none` element is a no-op):
  //   - not registered yet (first visit): the component is not mounted. Mark it
  //     via `requestFocus`; `registerFocusable` consumes the mark when the
  //     component mounts — by then it is the selected (visible) tab, so the
  //     focus lands. Same mechanism F21 uses for newly created components.
  //   - already registered and already focused (tab-click focus fix): the
  //     component's root already contains `document.activeElement` — the user
  //     clicked the tab of the component they are in. No-op (don't re-focus /
  //     don't steal); without this guard focus() is a no-op, activeElement
  //     never moves, and the retry loop ends in a "never took focus" warn.
  //   - already registered, not focused (revisit): call the registered focus
  //     function on the next frame(s). The first attempt can still hit the
  //     pre-commit DOM (the element is hidden, focus is a no-op), so retry
  //     while `document.activeElement` does not move — that is the signal the
  //     element became focusable. `currentFocusIndex` is only advanced once
  //     focus actually moved, so the alt+arrow cycle never starts from a
  //     component that is not focused.
  // The active tabset is NOT re-synced here: every caller selects the tab first
  // (`SELECT_TAB` sets flexlayout's `_activeTabSet`), so it is already correct.
  const focusComponent = useCallback((componentId) => {
    if (!focusableComponents.current.has(componentId)) {
      requestFocus(componentId);
      return;
    }
    const MAX_ATTEMPTS = 5;
    let attempts = 0;
    const tryFocus = () => {
      const component = focusableComponents.current.get(componentId);
      if (!component) return; // unmounted in the meantime — nothing to focus
      // Tab-click focus fix: already-focused no-op. If the component's root
      // already contains the focused element, it has focus — clicking its tab
      // again must leave it alone (don't re-focus / don't steal). Without this
      // guard focus() is a no-op, document.activeElement never moves, and the
      // retry loop below would burn its attempts and end in a warn.
      if (isComponentFocused(component, document.activeElement)) {
        currentFocusIndex.current = componentOrder.current.indexOf(componentId);
        return;
      }
      const before = document.activeElement;
      try {
        component.focus();
      } catch (error) {
        console.warn(`Failed to focus component ${componentId}:`, error);
        return;
      }
      if (document.activeElement !== before) {
        // Focus moved — keep the cycle's index in sync (as focusNext does).
        currentFocusIndex.current = componentOrder.current.indexOf(componentId);
      } else if (++attempts < MAX_ATTEMPTS) {
        // Element still hidden (React has not committed the selectTab re-render
        // yet) — retry on the next frame.
        requestAnimationFrame(tryFocus);
      } else {
        console.warn(
          `focusComponent: ${componentId} never took focus after ${MAX_ATTEMPTS} attempts`
        );
      }
    };
    requestAnimationFrame(tryFocus);
  }, [requestFocus]);

  // Register a focusable component.
  // `rootElement` (tab-click focus fix) is the component's container ref — a
  // `{ current }` object or a bare DOM node — stored so `focusComponent` can
  // detect "already focused" (root contains document.activeElement) and no-op
  // instead of re-focusing/stealing. Optional: without it the already-focused
  // check simply never fires (backward compatible).
  const registerFocusable = useCallback((componentId, focusFunction, componentType = 'unknown', rootElement = null) => {
    const entry = {
      focus: focusFunction,
      type: componentType,
      id: componentId,
      root: rootElement
    };
    focusableComponents.current.set(componentId, entry);

    // Top-bar focus restore: (re-)remember the component when it registers
    // while it ALREADY holds focus. The terminal/editor registration effects
    // re-run on their ready flip (`isReady` / `isEditorReady`): the cleanup
    // unregisters (dropping the memory) and the effect registers again — but
    // the component was focused before the flip and stays focused across it,
    // so no new `focusin` fires to re-set the memory. Without this check the
    // memory would be wiped exactly when the component is still the focused
    // one, and the top-bar toggle would have nothing to restore.
    if (isComponentFocused(entry, document.activeElement)) {
      lastFocusedComponentRef.current = componentId;
    }

    // Update the component order based on layout
    updateComponentOrder();

    // F21: newly created instance — focus it now that it is ready. The mark
    // is consumed here so the focus happens exactly once, at registration;
    // later re-registrations (e.g. the terminal's isReady flip) do not
    // re-steal focus.
    if (pendingFocusRef.current.delete(componentId)) {
      try {
        focusFunction();
        currentFocusIndex.current = componentOrder.current.indexOf(componentId);
      } catch (error) {
        console.warn(`Failed to focus newly created component ${componentId}:`, error);
      }
    }
  }, []);

  // Unregister a focusable component
  const unregisterFocusable = useCallback((componentId) => {
    focusableComponents.current.delete(componentId);
    // F21: drop a pending focus request for a component that is going away
    // (e.g. closed before it finished initializing) so it cannot fire later.
    pendingFocusRef.current.delete(componentId);
    // Top-bar focus restore: a component that is going away cannot be the
    // restore target — drop the memory so a later toggle does not try to
    // focus it (and so a recreated component with the same id does not
    // inherit a stale focus request).
    if (lastFocusedComponentRef.current === componentId) {
      lastFocusedComponentRef.current = null;
    }
    updateComponentOrder();
  }, []);

  // Update component order based on current layout
  const updateComponentOrder = useCallback(() => {
    if (!model) return;

    const newOrder = [];
      // Use model.visitNodes to traverse the layout
    try {
      model.visitNodes((node) => {
        if (node.getType() === 'tab') {
          const id = node.getId();
          if (focusableComponents.current.has(id)) {
            newOrder.push(id);
          }
        }
      });
    } catch (error) {
      console.warn('Error traversing layout nodes:', error);
    }

    componentOrder.current = newOrder;
  }, [model]);

  // Get currently visible/active tabs
  const getVisibleComponents = useCallback(() => {
    if (!model) return [];    const visibleIds = [];

    try {
      // Visit all nodes to find active tabs in tabsets
      model.visitNodes((node) => {
        if (node.getType() === 'tabset') {
          const selectedTab = node.getSelectedNode ? node.getSelectedNode() : null;
          if (selectedTab && focusableComponents.current.has(selectedTab.getId())) {
            visibleIds.push(selectedTab.getId());
          }
        }
      });
    } catch (error) {
      console.warn('Error getting visible components:', error);
    }

    return visibleIds;
  }, [model]);

  // Launch-focus fix (post-M6, 2026-12-17): on app launch, focus the first
  // visible component. Components register asynchronously over several frames
  // (terminal on xterm `isReady`, editor on Monaco ready, spreadsheet on mount —
  // flexlayout's `tabEnableRenderOnDemand` mounts only each tabset's selected
  // tab), so `getVisibleComponents()` is empty for the first few frames. This
  // retries via rAF until it is non-empty, then focuses the first one via
  // `focusComponent` (already-registered path: rAF retry + already-focused
  // guard + console.warn on failure — all reused, nothing new to fail here).
  //
  // Retry budget: TIME-based, not frame-based. A frame count is unreliable —
  // rAF cadence varies with load (a cold start burned 60 frames in ~250 ms),
  // and a cold Monaco editor takes ~2 s to mount and register (measured
  // 2026-12-18: editor registered at t≈3.0 s while a 60-frame budget had
  // already expired at t≈1.5 s, so launch focus was silently lost). Retry
  // until a component registers or the wall-clock budget expires. If nothing
  // registers in time (empty layout, or a layout swap mid-window unregisters
  // everything), this is a silent no-op — an empty layout is not an error.
  //
  // Focus-stealing guard: if the user has already moved focus during the retry
  // window (clicked into a component, opened the top bar), `activeElement` is
  // no longer the body and `shouldTakeInitialFocus` returns false — stand down.
  // Called once on app launch by App.jsx (keyed on the first non-null model);
  // later model swaps (F10 preset apply) must NOT re-trigger it.
  const focusFirstVisible = useCallback(() => {
    const BUDGET_MS = 5000;
    const start = performance.now();
    const tryFocus = () => {
      const visible = getVisibleComponents();
      if (visible.length > 0) {
        // Only take focus if the user has not moved it themselves yet.
        if (!shouldTakeInitialFocus(document.activeElement, document.body)) {
          return; // user already interacted — stand down (no focus stealing)
        }
        focusComponent(visible[0]);
        // Bug 1 (BACKLOG): keep flexlayout's active tabset in sync with the
        // launch focus. `focusComponent` moves DOM focus but fires none of
        // flexlayout's mouse-driven SET_ACTIVE_TABSET/SELECT_TAB handlers, so
        // the active tabset restored from the saved layout would stay stale and
        // Ctrl+Tab (cycleTab) would cycle the wrong tabset. Same fix as the
        // alt+arrow cycle (focusNext/focusPrevious call onFocusChange).
        onFocusChangeRef.current?.(visible[0]);
        return;
      }
      if (performance.now() - start < BUDGET_MS) {
        requestAnimationFrame(tryFocus);
      }
      // Budget exhausted with nothing visible (empty layout / nothing
      // registered yet) — silent no-op.
    };
    requestAnimationFrame(tryFocus);
  }, [getVisibleComponents, focusComponent]);

  // Top-bar focus restore (post-M6, 2026-12-18): return focus to the component
  // that held it before the top bar was opened. App.jsx calls this when the
  // toggle closes the bar — the bar's root unmounts and the browser would
  // otherwise drop focus to the body. No-ops when nothing was remembered or
  // the component is gone (unregistered while the bar was open). Delegates to
  // `focusComponent`, which carries the already-focused no-op (the user clicked
  // into another component while the bar was open → focus stays there) and the
  // rAF retry (the bar's removal commits in the same frame; the component
  // itself is already mounted and visible, so the first attempt lands).
  const restoreLastFocus = useCallback(() => {
    const componentId = lastFocusedComponentRef.current;
    if (!componentId || !focusableComponents.current.has(componentId)) return;
    focusComponent(componentId);
  }, [focusComponent]);

  // Focus next component
  const focusNext = useCallback(() => {
    const visibleIds = getVisibleComponents();
    if (visibleIds.length === 0) return;

    // Find current focus index in visible components
    let nextIndex;
    if (currentFocusIndex.current === -1 || !visibleIds.includes(componentOrder.current[currentFocusIndex.current])) {
      // No current focus or current focus not visible, start from first visible
      nextIndex = 0;
    } else {
      // Find next visible component (round-robin)
      const currentId = componentOrder.current[currentFocusIndex.current];
      const currentVisibleIndex = visibleIds.indexOf(currentId);
      nextIndex = (currentVisibleIndex + 1) % visibleIds.length; // This already implements round-robin
    }

    const targetId = visibleIds[nextIndex];
    const component = focusableComponents.current.get(targetId);
    
    if (component && component.focus) {
      try {
        component.focus();
        currentFocusIndex.current = componentOrder.current.indexOf(targetId);
        // Bug A: report the newly focused component so the caller can point
        // flexlayout's active tabset at it — a programmatic focus() fires none
        // of flexlayout's mouse-driven SET_ACTIVE_TABSET/SELECT_TAB handlers,
        // which is why the active tabset went stale after alt+arrows.
        onFocusChangeRef.current?.(targetId);
        console.log(`Focused component: ${targetId} (${component.type})`);
      } catch (error) {
        console.warn(`Failed to focus component ${targetId}:`, error);
      }
    }
  }, [getVisibleComponents]);

  // Focus previous component
  const focusPrevious = useCallback(() => {
    const visibleIds = getVisibleComponents();
    if (visibleIds.length === 0) return;

    // Find current focus index in visible components
    let prevIndex;
    if (currentFocusIndex.current === -1 || !visibleIds.includes(componentOrder.current[currentFocusIndex.current])) {
      // No current focus or current focus not visible, start from last visible
      prevIndex = visibleIds.length - 1;
    } else {
      // Find previous visible component (round-robin)
      const currentId = componentOrder.current[currentFocusIndex.current];
      const currentVisibleIndex = visibleIds.indexOf(currentId);
      prevIndex = currentVisibleIndex === 0 ? visibleIds.length - 1 : currentVisibleIndex - 1; // This already implements round-robin
    }

    const targetId = visibleIds[prevIndex];
    const component = focusableComponents.current.get(targetId);
    
    if (component && component.focus) {
      try {
        component.focus();
        currentFocusIndex.current = componentOrder.current.indexOf(targetId);
        // Bug A: see focusNext — keep the active tabset in sync with focus.
        onFocusChangeRef.current?.(targetId);
        console.log(`Focused component: ${targetId} (${component.type})`);
      } catch (error) {
        console.warn(`Failed to focus component ${targetId}:`, error);
      }
    }
  }, [getVisibleComponents]);

  // Handle keyboard shortcuts. Bindings come from settings; `enabled` is
  // false while the settings modal is open so its own key handling is not
  // stolen by the focus cycle.
  useEffect(() => {
    if (!enabled) return undefined;
    const handleKeyDown = (event) => {
      if (matchesBinding(event, shortcuts.focusNext)) {
        event.preventDefault();
        event.stopPropagation();
        focusNext();
      } else if (matchesBinding(event, shortcuts.focusPrevious)) {
        event.preventDefault();
        event.stopPropagation();
        focusPrevious();
      }
    };

    // Use capture phase to intercept events before they reach the terminal
    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [focusNext, focusPrevious, shortcuts.focusNext, shortcuts.focusPrevious, enabled]);

  // Re-traverse the layout when FlexLayout reports a structural change.
  // Component registration also re-traverses (register/unregister call
  // updateComponentOrder), so the order is fresh on mount too — the old
  // 1 s setInterval poll is gone.
  useEffect(() => {
    updateComponentOrder();
  }, [revision, updateComponentOrder]);

  return {
    registerFocusable,
    unregisterFocusable,
    requestFocus,
    focusComponent,
    focusFirstVisible,
    restoreLastFocus,
    focusNext,
    focusPrevious,
    getVisibleComponents
  };
};
