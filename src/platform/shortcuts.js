// Keyboard-shortcut helpers shared by the settings UI, the focus manager,
// the top-bar toggle and the terminal search (plan §7 backlog, D23).
//
// Bindings are accelerator strings in the same syntax the Rust side parses
// (`ctrl+shift+f`), so one string serves both the in-app matcher below and
// the global-shortcut plugin. Keys are matched against `KeyboardEvent.key`
// (lower-cased), which is why `tab`, `escape`, `,` and `` ` `` all work as
// literals.

export const SHORTCUT_ACTIONS = [
  { id: 'toggleTopBar', label: 'Toggle top bar' },
  { id: 'focusNext', label: 'Focus next component' },
  { id: 'focusPrevious', label: 'Focus previous component' },
  { id: 'splitTerminal', label: 'Split terminal' },
  { id: 'terminalSearch', label: 'Terminal search' },
  { id: 'openSettings', label: 'Open settings' },
  // F3: close the selected tab, copy/paste.
  { id: 'closeTab', label: 'Close tab' },
  { id: 'copySelection', label: 'Copy selection' },
  { id: 'paste', label: 'Paste' },
  // F8: the command palette itself.
  { id: 'openCommandPalette', label: 'Open command palette' },
  // Post-M6: dynamic quake-window height (adjust_quake_height).
  { id: 'quakeHeightUp', label: 'Increase console height' },
  { id: 'quakeHeightDown', label: 'Decrease console height' },
];

// Must match `Shortcuts::default()` in src-tauri/src/settings.rs.
export const DEFAULT_SHORTCUTS = {
  toggleTopBar: 'ctrl+t',
  focusNext: 'ctrl+tab',
  focusPrevious: 'ctrl+shift+tab',
  splitTerminal: 'ctrl+shift+d',
  terminalSearch: 'ctrl+f',
  openSettings: 'ctrl+,',
  closeTab: 'ctrl+w',
  copySelection: 'ctrl+shift+c',
  paste: 'ctrl+v',
  openCommandPalette: 'ctrl+shift+p',
  // Must match `Shortcuts::default()` in src-tauri/src/settings.rs. Arrow
  // keys arrive as `KeyboardEvent.key` = 'ArrowUp'/'ArrowDown'; the matcher
  // lower-cases both sides, so `arrowup` is the canonical token.
  // Inverted direction on purpose (2026-12-14, user preference): ArrowUp
  // decreases console height, ArrowDown increases it.
  quakeHeightUp: 'ctrl+alt+arrowdown',
  quakeHeightDown: 'ctrl+alt+arrowup',
};

// `KeyboardEvent.key` values that are modifiers, not "the pressed key".
const MODIFIER_KEYS = new Set(['control', 'shift', 'alt', 'meta', 'os', 'altgraph']);

/**
 * Parse an accelerator string into its parts.
 * "ctrl+shift+f" -> { ctrl, shift, alt, meta, key: 'f' }
 * Unknown modifier spellings (`control`, `win`, `super`, `cmd`, `option`)
 * normalise to the canonical four.
 */
export function parseBinding(binding) {
  const out = { ctrl: false, shift: false, alt: false, meta: false, key: '' };
  for (const raw of String(binding || '').toLowerCase().split('+')) {
    const part = raw.trim();
    if (!part) continue;
    if (part === 'ctrl' || part === 'control') out.ctrl = true;
    else if (part === 'shift') out.shift = true;
    else if (part === 'alt' || part === 'option') out.alt = true;
    else if (part === 'meta' || part === 'win' || part === 'super' || part === 'cmd') out.meta = true;
    else out.key = part; // last non-modifier token wins
  }
  return out;
}

/**
 * Does `event` press exactly this binding? Modifier state must match exactly
 * (no partial matches), and a bare modifier press never matches.
 */
export function matchesBinding(event, binding) {
  const b = typeof binding === 'string' ? parseBinding(binding) : binding;
  if (!b.key) return false;
  const key = event.key.toLowerCase();
  if (MODIFIER_KEYS.has(key)) return false;
  if (key !== b.key) return false;
  return (
    event.ctrlKey === b.ctrl &&
    event.shiftKey === b.shift &&
    event.altKey === b.alt &&
    event.metaKey === b.meta
  );
}

/**
 * Turn a `KeyboardEvent` into a binding string for the capture input.
 * Returns '' for modifier-only presses so the capture keeps listening.
 */
export function eventToBinding(event) {
  if (MODIFIER_KEYS.has(event.key.toLowerCase())) return '';
  const parts = [];
  if (event.ctrlKey) parts.push('ctrl');
  if (event.shiftKey) parts.push('shift');
  if (event.altKey) parts.push('alt');
  if (event.metaKey) parts.push('meta');
  parts.push(event.key.toLowerCase());
  return parts.join('+');
}

// Display overrides for multi-character key tokens whose native casing reads
// better than plain capitalisation ("arrowup" → "ArrowUp"). Everything else
// is capitalised as-is ("tab" → "Tab").
const KEY_LABELS = { arrowup: 'ArrowUp', arrowdown: 'ArrowDown' };

/** "ctrl+shift+f" -> "Ctrl+Shift+F" for display. */
export function bindingToLabel(binding) {
  const b = parseBinding(binding);
  const names = [];
  if (b.ctrl) names.push('Ctrl');
  if (b.shift) names.push('Shift');
  if (b.alt) names.push('Alt');
  if (b.meta) names.push('Win');
  if (b.key) {
    names.push(
      KEY_LABELS[b.key] ??
        (b.key.length === 1 ? b.key.toUpperCase() : b.key[0].toUpperCase() + b.key.slice(1))
    );
  }
  return names.join('+');
}

/**
 * Ids of the in-app actions whose bindings collide with `binding`
 * (excluding `excludeId`). The settings UI uses this to warn about
 * duplicates before they are committed.
 */
export function conflictingBindings(shortcuts, binding, excludeId) {
  const target = typeof binding === 'string' ? parseBinding(binding) : binding;
  const same = (other) => {
    const o = parseBinding(other);
    return (
      o.key === target.key &&
      o.ctrl === target.ctrl &&
      o.shift === target.shift &&
      o.alt === target.alt &&
      o.meta === target.meta
    );
  };
  return SHORTCUT_ACTIONS.filter(
    (a) => a.id !== excludeId && same(shortcuts[a.id] ?? '')
  ).map((a) => a.id);
}