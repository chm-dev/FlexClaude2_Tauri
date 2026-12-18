import React, { useState, useEffect } from 'react';
import ShellButton from './ShellButton.jsx';

// Native-DnD rewrite (phase 1): the component/shell buttons no longer use
// HTML5 `draggable`/`onDragStart`. They report mousedown to App, which gates a
// FlexLayout mouse-based drag (App's startDeferredDrag) and falls back to
// click-to-add when the pointer never moves. The counter/name/shell logic that
// used to live in handleDragStart moved to App (buildComponentDragJson /
// buildShellDragJson), so this component no longer needs the counters or the
// add/edit/spreadsheet callbacks.
const TopBar = ({ onComponentMouseDown, onShellMouseDown, onAddSplitTerminal, onOpenSettings, containerRef }) => {
  const [availableShells, setAvailableShells] = useState([]);

  // F20: Ctrl+T shows *and* focuses the top bar. The root is focusable
  // (tabIndex -1, so it is not in the Tab order but can hold focus
  // programmatically); focusing it on mount establishes the "top bar focused"
  // context that enables the single-key chords (App.jsx `handleKeyDown`).
  // Focus stays here until the user clicks/tabs elsewhere, at which point the
  // chords stand down. `containerRef` is owned by App (it also uses it to test
  // whether the chord context is active).
  useEffect(() => {
    containerRef?.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const loadShells = async () => {
      if (window.electronAPI && window.electronAPI.getAvailableShells) {
        try {
          const result = await window.electronAPI.getAvailableShells();
          if (result.success && result.shells) {
            setAvailableShells(result.shells);
          }
        } catch (error) {
          console.error('Failed to load available shells:', error);
        }
      }
    };
    loadShells();
    // F11: the Settings "Shells" editor dispatches this after saving profiles,
    // so new/removed custom shells show up without an app restart.
    window.addEventListener('shells-changed', loadShells);
    return () => window.removeEventListener('shells-changed', loadShells);
  }, []);

  // `name` is the button label (stays lowercase). The tab display name is
  // derived in App (buildComponentDragJson) via the unified layout-derived
  // naming convention.
  const componentTypes = [
    {
      type: 'terminal',
      name: 'terminal',
      icon: '🖥️',
      description: 'Terminal Component'
    },
    {
      type: 'editor',
      name: 'editor', 
      icon: '📝',
      description: 'Monaco Editor Component'
    },
    {
      type: 'spreadsheet',
      name: 'spreadsheet',
      icon: '📊',
      description: 'Spreadsheet Component'
    }
  ];

  const handleWindowControl = (action) => {
    if (window.electronAPI) {
      window.electronAPI.windowControl(action);
    }
  };

  return (
    <div className="top-bar" ref={containerRef} tabIndex={-1}>
      <div className="top-bar-left">
         <div className="component-buttons">
           {componentTypes.map((component) => (
             <div
               key={component.type}
               className="component-button"
               onMouseDown={(e) => onComponentMouseDown(component.type, e)}
               title={`Click to add or drag to place ${component.description}`}
             >
               <span className="component-icon">{component.icon}</span>
               <span className="component-name">{component.name}</span>
             </div>
           ))}
           {/* F19: the SPLIT button was removed from the top bar. The split
               feature itself stays - Ctrl+Shift+D shortcut, the terminal
               context menu and the command palette all still split; the
               `onAddSplitTerminal` prop is kept for callers/tests. */}
         </div>

<div className="shell-buttons">
            {availableShells.map((shell) => (
              <ShellButton
                key={shell.id}
                shell={shell}
                onMouseDown={(e) => onShellMouseDown(shell, e)}
              />
            ))}
          </div>
      </div>
      
      <div className="top-bar-center">
        <div className="drag-hint">
          💡 Drag components to layout or click to add
        </div>
      </div>
      
      <div className="top-bar-right">
        <button
          className="settings-button"
          onClick={onOpenSettings}
          title="Settings (Ctrl+,)"
          aria-label="Open settings"
        >
          ⚙
        </button>
        <div className="window-controls">
          <button 
            className="window-control close"
            onClick={() => handleWindowControl('close')}
            title="Close"
          >
            ✕
          </button>
        </div>
      </div>
    </div>
  );
};

export default TopBar;
