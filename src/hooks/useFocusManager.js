import { useRef, useEffect, useCallback } from 'react';
import { matchesBinding, DEFAULT_SHORTCUTS } from '../platform/shortcuts';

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
 *   tab being switched to.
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
  // registers itself ready. Restored layouts (app start, preset apply) never
  // mark, so they keep whatever focus the browser gives — no focus stealing.
  const pendingFocusRef = useRef(new Set());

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
  // two cases have to be told apart, and neither can be focused synchronously
  // right after `Actions.selectTab` (React has not committed the re-render yet,
  // and `.focus()` on a `display:none` element is a no-op):
  //   - not registered yet (first visit): the component is not mounted. Mark it
  //     via `requestFocus`; `registerFocusable` consumes the mark when the
  //     component mounts — by then it is the selected (visible) tab, so the
  //     focus lands. Same mechanism F21 uses for newly created components.
  //   - already registered (revisit): call the registered focus function on the
  //     next frame(s). The first attempt can still hit the pre-commit DOM (the
  //     element is hidden, focus is a no-op), so retry while `document
  //     .activeElement` does not move — that is the signal the element became
  //     focusable. `currentFocusIndex` is only advanced once focus actually
  //     moved, so the alt+arrow cycle never starts from a component that is not
  //     focused.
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

  // Register a focusable component
  const registerFocusable = useCallback((componentId, focusFunction, componentType = 'unknown') => {
    focusableComponents.current.set(componentId, {
      focus: focusFunction,
      type: componentType,
      id: componentId
    });
    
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
    focusNext,
    focusPrevious,
    getVisibleComponents
  };
};
