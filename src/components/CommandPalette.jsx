import { useEffect, useMemo, useRef, useState } from 'react';

/**
 * F8: command palette (Ctrl+Shift+P). Hand-rolled overlay modal — no
 * library: a text input filters the command list; Up/Down navigate, Enter
 * runs, Escape closes; clicking an item also runs it. Keyboard-first: the
 * input is focused as soon as the palette opens and every handled key is
 * stopped so nothing leaks to xterm or the layout.
 *
 * The parent supplies `commands`: `{ id, label, run }[]`, rebuilt each
 * render so tab jumps and handlers are always current. Styling follows the
 * settings-modal / context-menu patterns (app.scss), z-index 1300 — above
 * the context menu (1100) and toast stack (1200).
 */
const CommandPalette = ({ open, onClose, commands }) => {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef(null);
  const listRef = useRef(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands;
    return commands.filter((c) => c.label.toLowerCase().includes(q));
  }, [commands, query]);

  // Fresh query on every open; focus the input once it's mounted.
  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActiveIndex(0);
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [open]);

  // Keep the highlight valid as the list shrinks.
  useEffect(() => {
    setActiveIndex((i) => Math.min(i, Math.max(filtered.length - 1, 0)));
  }, [filtered.length]);

  // Scroll the highlighted row into view (arrow-key navigation).
  useEffect(() => {
    listRef.current
      ?.querySelector(`[data-index="${activeIndex}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, filtered.length]);

  if (!open) return null;

  const run = (command) => {
    onClose();
    command.run();
  };

  const handleKeyDown = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onClose();
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      event.stopPropagation();
      setActiveIndex((i) =>
        filtered.length === 0 ? 0 : (i + 1) % filtered.length
      );
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      event.stopPropagation();
      setActiveIndex((i) =>
        filtered.length === 0 ? 0 : (i - 1 + filtered.length) % filtered.length
      );
    } else if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      const command = filtered[activeIndex];
      if (command) run(command);
    }
  };

  return (
    <div
      className="command-palette-overlay"
      onMouseDown={(e) => {
        // Click outside the modal closes it (input clicks must not).
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="command-palette" onKeyDown={handleKeyDown}>
        <input
          ref={inputRef}
          className="command-palette-input"
          type="text"
          placeholder="Type a command…"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActiveIndex(0);
          }}
          spellCheck={false}
          autoComplete="off"
          aria-label="Command palette"
        />
        <div className="command-palette-list" ref={listRef}>
          {filtered.length === 0 && (
            <div className="command-palette-empty">No matching commands</div>
          )}
          {filtered.map((command, index) => (
            <button
              key={command.id}
              type="button"
              data-index={index}
              className={`command-palette-item${
                index === activeIndex ? ' is-active' : ''
              }`}
              onMouseEnter={() => setActiveIndex(index)}
              onClick={() => run(command)}
            >
              {command.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};

export default CommandPalette;