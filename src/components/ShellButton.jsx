import React from 'react';
import '../scss/shell-button.scss';

/**
 * ShellButton - A drag-only button for creating a terminal with a specific shell.
 * Reports mousedown to App, which gates a FlexLayout mouse-based drag (see
 * App's startDeferredDrag); a click does nothing, matching the previous HTML5
 * behaviour. Dragging onto the grid creates a split terminal with this shell.
 */
const ShellButton = ({ shell, onMouseDown }) => {
  return (
    <button
      className="shell-button"
      onMouseDown={(e) => onMouseDown?.(e)}
      title={`Drag to create split terminal with ${shell.name}`}
    >
      <span className="shell-button-icon">{getIconForShell(shell.id)}</span>
      <span className="shell-button-label">{shell.name}</span>
    </button>
  );
};

/**
 * Get icon/emoji for a shell based on its ID
 */
function getIconForShell(shellId) {
  const iconMap = {
    cmd: '⌘',
    powershell: '⚡',
    wps: '⚡',
    bash: '🐚',
    zsh: '🐚',
    fish: '🐠',
  };
  return iconMap[shellId] || '▶️';
}

export default ShellButton;
