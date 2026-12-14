// Pure settings defaults + merge (plan §7 P9: extracted from
// hooks/useSettings.jsx so the merge/normalisation logic can be unit-tested
// headlessly). The React context/provider stays in the hook.

import { DEFAULT_SHORTCUTS } from './shortcuts';

// Mirror of `Settings::default()` in src-tauri/src/settings.rs. Used as the
// initial value (so consumers never see `null`) and as the fallback when the
// backend cannot be reached.
export const DEFAULT_SETTINGS = {
  schemaVersion: 1,
  theme: 'default',
  fontFamily: '"FiraCode Nerd Font",Consolas, "Courier New", monospace',
  fontSize: 14,
  cursorBlink: true,
  defaultShell: null,
  quakeShortcut: 'alt+`',
  quakeEdge: 'top',
  quakeHeightPercent: 50,
  editorMinimap: true,
  shortcuts: { ...DEFAULT_SHORTCUTS },
};

/** Shallow merge with a nested merge for `shortcuts`. */
export function mergeSettings(prev, patch) {
  if (!patch || typeof patch !== 'object') return prev ?? DEFAULT_SETTINGS;
  const next = { ...(prev ?? DEFAULT_SETTINGS) };
  for (const [key, value] of Object.entries(patch)) {
    if (key === 'shortcuts' && value && typeof value === 'object') {
      const merged = { ...(prev?.shortcuts ?? DEFAULT_SHORTCUTS), ...value };
      // The backend stores the tab-jump bindings as one `tabJump` array
      // (Rust `Shortcuts::tab_jump`); the renderer keys them flat
      // (`tabJump1`…`tabJump9`) to match SHORTCUT_ACTIONS. Normalise here so
      // a rebind survives an app restart instead of reverting to the default.
      if (Array.isArray(merged.tabJump)) {
        merged.tabJump.forEach((binding, i) => {
          merged[`tabJump${i + 1}`] = binding;
        });
        delete merged.tabJump;
      }
      next.shortcuts = merged;
    } else {
      next[key] = value;
    }
  }
  return next;
}