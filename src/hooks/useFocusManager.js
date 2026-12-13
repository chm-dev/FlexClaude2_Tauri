import { useRef, useEffect, useCallback } from 'react';
import { matchesBinding, DEFAULT_SHORTCUTS } from '../platform/shortcuts';

/**
 * Hook to manage focus cycling between components
 * @param {Object} model - The FlexLayout model
 * @param {number} [revision] - Bumped by the caller on every FlexLayout
 *   structural change; re-traverses the layout when it changes. Replaces
 *   the old 1 s `setInterval` poll.
 * @param {Object} [options] - `{ shortcuts: {focusNext, focusPrevious},
 *   enabled }`. Bindings are accelerator strings (default `ctrl+tab` /
 *   `ctrl+shift+tab`); `enabled:false` detaches the listeners while a modal
 *   owns the keyboard.
 * @returns {Object} Focus management functions and state
 */
export const useFocusManager = (model, revision = 0, options = {}) => {
  const {
    shortcuts = {
      focusNext: DEFAULT_SHORTCUTS.focusNext,
      focusPrevious: DEFAULT_SHORTCUTS.focusPrevious,
    },
    enabled = true,
  } = options;
  const focusableComponents = useRef(new Map());
  const currentFocusIndex = useRef(-1);
  const componentOrder = useRef([]);

  // Register a focusable component
  const registerFocusable = useCallback((componentId, focusFunction, componentType = 'unknown') => {
    focusableComponents.current.set(componentId, {
      focus: focusFunction,
      type: componentType,
      id: componentId
    });
    
    // Update the component order based on layout
    updateComponentOrder();
  }, []);

  // Unregister a focusable component
  const unregisterFocusable = useCallback((componentId) => {
    focusableComponents.current.delete(componentId);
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
    focusNext,
    focusPrevious,
    getVisibleComponents
  };
};
