import React, { useState, useEffect, useRef } from 'react';
import ShellButton from './ShellButton.jsx';

const TopBar = ({ onAddTerminal, onAddEditor, onAddSpreadsheet, onAddSplitTerminal, onOpenSettings, layoutRef, containerRef, terminalCounter, editorCounter, spreadsheetCounter, onUpdateCounters, onStartDrag, onShellDragStart }) => {
  const [draggedComponent, setDraggedComponent] = useState(null);
  const [availableShells, setAvailableShells] = useState([]);
  const lastDragEventRef = useRef(null);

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

  // `name` is the button label (stays lowercase); `tabName` is the display
  // name baked into drag-built tab JSON — capitalized per the unified
  // convention (`Editor 2`, `Spreadsheet 2`, `Terminal 2`; the terminal name
  // is re-derived shell-based in App's external-drop handler).
  const componentTypes = [
    {
      type: 'terminal',
      name: 'terminal',
      tabName: 'Terminal',
      icon: '🖥️',
      description: 'Terminal Component'
    },
    {
      type: 'editor',
      name: 'editor', 
      tabName: 'Editor',
      icon: '📝',
      description: 'Monaco Editor Component'
    },
    {
      type: 'spreadsheet',
      name: 'spreadsheet',
      tabName: 'Spreadsheet',
      icon: '📊',
      description: 'Spreadsheet Component'
    }
  ];

  const handleWindowControl = (action) => {
    if (window.electronAPI) {
      window.electronAPI.windowControl(action);
    }
  };const handleDragStart = (e, componentType) => {
    console.log('Drag started for:', componentType);
    setDraggedComponent(componentType);
    
    // Create the tab configuration for FlexLayout using the next counter values
    const newCounter = componentType.type === 'terminal' ? 
      (terminalCounter + 1) :
      componentType.type === 'editor' ?
      (editorCounter + 1) :
      (spreadsheetCounter + 1);
    
    const tabJson = {
      type: "tab",
      name: `${componentType.tabName} ${newCounter}`,
      component: componentType.type,
      id: `${componentType.type}-${newCounter}`
    };
    
    console.log('Tab JSON for drag:', tabJson);
    
    // Update counters when drag starts
    if (onUpdateCounters) {
      onUpdateCounters(componentType.type, newCounter);
    }
    
    // Store the drag data for the external drag handler
    if (onStartDrag) {
      onStartDrag(tabJson);
    }
    
    // Set drag data in the format FlexLayout expects (like the demo)
    const dragData = "FlexLayoutTab:" + JSON.stringify(tabJson);
    e.dataTransfer.setData('text/plain', dragData);
    e.dataTransfer.effectAllowed = 'copy';
    
    console.log('Drag data set:', dragData);
  };

  const handleDragEnd = () => {
    setDraggedComponent(null);
  };

  const handleClick = (componentType) => {
    if (componentType.type === 'terminal') {
      onAddTerminal();
    } else if (componentType.type === 'editor') {
      onAddEditor();
    } else if (componentType.type === 'spreadsheet') {
      onAddSpreadsheet();
    }
  };

  const handleShellDragStart = (e, shell) => {
    if (e && e.dataTransfer) {
      e.dataTransfer.effectAllowed = 'copy';
      // Set the type so onExternalDrag can detect a shell drag
      e.dataTransfer.setData('application/shellid', shell.id);
    }
    // Store the shell ID in the App ref during dragstart (getData won't work during dragover)
    if (onShellDragStart) {
      onShellDragStart(shell.id);
    }
  };

  return (
    <div className="top-bar" ref={containerRef} tabIndex={-1}>
      <div className="top-bar-left">
         <div className="component-buttons">
           {componentTypes.map((component) => (
             <div
               key={component.type}
               className={`component-button ${draggedComponent?.type === component.type ? 'dragging' : ''}`}
               draggable
               onDragStart={(e) => handleDragStart(e, component)}
               onDragEnd={handleDragEnd}
               onClick={() => handleClick(component)}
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
                onDragStart={(dragEvent, dragShell) => handleShellDragStart(dragEvent, dragShell)}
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
