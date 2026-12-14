import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { DEFAULT_SETTINGS, mergeSettings } from '../platform/settings';

// P9: defaults + merge moved to platform/settings.js (pure, unit-tested);
// re-exported here so existing importers keep working.
export { DEFAULT_SETTINGS };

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

  /**
   * Update the settings state only — no backend round-trip, no side effects.
   * For values another command already persisted (e.g. `adjust_quake_height`
   * writes `quakeHeightPercent` itself); the settings UI then reflects the
   * change without reopening.
   */
  const applyLocalPatch = useCallback((patch) => {
    setSettings((prev) => mergeSettings(prev, patch));
  }, []);

  const value = useMemo(
    () => ({ settings, ready, applyPatch, applyQuakeShortcut, applyLocalPatch }),
    [settings, ready, applyPatch, applyQuakeShortcut, applyLocalPatch]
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
    applyLocalPatch: () => {},
  };
}