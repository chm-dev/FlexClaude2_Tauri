import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { DEFAULT_SHORTCUTS } from '../platform/shortcuts';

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
function mergeSettings(prev, patch) {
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

const SettingsContext = createContext(null);

export function SettingsProvider({ children }) {
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [ready, setReady] = useState(false);

  // Load once on mount. A failed load keeps the defaults — the app stays
  // fully usable, the settings UI just cannot persist until the backend
  // answers again.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const result = await window.electronAPI?.getSettings?.();
        if (cancelled) return;
        if (result?.success && result.settings) {
          setSettings((prev) => mergeSettings(prev, result.settings));
        }
      } catch (e) {
        console.error('settings load failed, using defaults:', e);
      } finally {
        if (!cancelled) setReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  /**
   * Apply a partial settings object optimistically, then persist. The backend
   * normalises (clamps font size, validates theme/shell) and echoes the
   * stored document back, which replaces the optimistic value.
   * Resolves to `{ok}` or `{ok:false, error}` — never throws.
   */
  const applyPatch = useCallback(async (patch) => {
    setSettings((prev) => mergeSettings(prev, patch));
    try {
      const result = await window.electronAPI?.saveSettings?.(patch);
      if (result?.success && result.settings) {
        setSettings((prev) => mergeSettings(prev, result.settings));
        return { ok: true };
      }
      const error = result?.error ?? 'Failed to save settings';
      console.error('saveSettings:', error);
      return { ok: false, error };
    } catch (e) {
      console.error('saveSettings:', e);
      return { ok: false, error: String(e) };
    }
  }, []);

  /**
   * Rebind the global quake toggle. Unlike `applyPatch` this goes through the
   * dedicated command (the backend re-registers the hotkey) and only updates
   * local state once the new binding is confirmed live.
   */
  const applyQuakeShortcut = useCallback(async (shortcut) => {
    try {
      const result = await window.electronAPI?.setQuakeShortcut?.(shortcut);
      if (result?.success) {
        setSettings((prev) => ({ ...prev, quakeShortcut: shortcut }));
        return { ok: true };
      }
      const error = result?.error ?? 'Failed to register shortcut';
      console.error('setQuakeShortcut:', error);
      return { ok: false, error };
    } catch (e) {
      console.error('setQuakeShortcut:', e);
      return { ok: false, error: String(e) };
    }
  }, []);

  const value = useMemo(
    () => ({ settings, ready, applyPatch, applyQuakeShortcut }),
    [settings, ready, applyPatch, applyQuakeShortcut]
  );

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings() {
  const ctx = useContext(SettingsContext);
  if (ctx) return ctx;
  // Outside the provider (tests, stray components): defaults, no-ops.
  return {
    settings: DEFAULT_SETTINGS,
    ready: true,
    applyPatch: async () => ({ ok: false, error: 'settings provider missing' }),
    applyQuakeShortcut: async () => ({ ok: false, error: 'settings provider missing' }),
  };
}