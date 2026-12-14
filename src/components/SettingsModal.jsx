import { useEffect, useRef, useState } from 'react';
import { useSettings, DEFAULT_SETTINGS } from '../hooks/useSettings';
import { TERMINAL_THEMES } from '../settings/themes';
import {
  SHORTCUT_ACTIONS,
  DEFAULT_SHORTCUTS,
  eventToBinding,
  bindingToLabel,
  conflictingBindings,
} from '../platform/shortcuts';

function actionLabel(id) {
  return SHORTCUT_ACTIONS.find((a) => a.id === id)?.label ?? id;
}

/**
 * Click-to-capture accelerator field. Clicking starts listening; the next
 * non-modifier key commits (the parent decides validity), Escape cancels.
 * `onCommit` is async and may resolve to `{ok:false, error}` — the error is
 * shown under the field.
 */
function ShortcutCapture({ value, onCommit }) {
  const [capturing, setCapturing] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!capturing) return undefined;
    const handler = (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') {
        setCapturing(false);
        return;
      }
      const binding = eventToBinding(e);
      if (!binding) return; // modifier-only press: keep listening
      setCapturing(false);
      Promise.resolve(onCommit(binding)).then((result) => {
        setError(result && !result.ok ? result.error : null);
      });
    };
    // Capture phase, so the app-wide handlers never see the key.
    window.addEventListener('keydown', handler, true);
    return () => window.removeEventListener('keydown', handler, true);
  }, [capturing, onCommit]);

  return (
    <div className="shortcut-capture">
      <button
        type="button"
        className={`shortcut-capture__button${capturing ? ' is-capturing' : ''}`}
        onClick={() => {
          setError(null);
          setCapturing(true);
        }}
      >
        {capturing ? 'Press a key…' : bindingToLabel(value)}
      </button>
      {capturing && <span className="shortcut-capture__hint">Esc cancels</span>}
      {error && <span className="shortcut-capture__error">{error}</span>}
    </div>
  );
}

/** Text input that commits on blur / Enter; syncs with external changes. */
function CommittedInput({ value, onCommit, ...rest }) {
  const [draft, setDraft] = useState(value);
  const focused = useRef(false);

  // External change (reset button, server echo): adopt it unless the field
  // is being edited right now.
  useEffect(() => {
    if (!focused.current) setDraft(value);
  }, [value]);

  const commit = () => {
    focused.current = false;
    const trimmed = draft.trim();
    if (trimmed && trimmed !== value) onCommit(trimmed);
    else setDraft(value);
  };

  return (
    <input
      {...rest}
      className="settings-input"
      value={draft}
      onFocus={() => {
        focused.current = true;
      }}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.target.blur();
      }}
    />
  );
}

/**
 * Font-size number field (stepper). Commits on blur/Enter like the
 * font-family field, but — unlike the old uncontrolled `defaultValue`
 * version — tracks external `value` changes while the user is not typing,
 * so stepper clicks, reset and the server echo all show up in the field
 * (the reported "font size decoupled from the input" bug). Out-of-range
 * values are clamped here for immediate feedback; the backend clamps too
 * and its echo is authoritative.
 */
function FontSizeInput({ value, min, max, onCommit, ...rest }) {
  const [draft, setDraft] = useState(String(value));
  const focused = useRef(false);

  useEffect(() => {
    if (!focused.current) setDraft(String(value));
  }, [value]);

  const commit = () => {
    focused.current = false;
    const trimmed = draft.trim();
    const v = trimmed === '' ? Number.NaN : Number(trimmed);
    if (Number.isNaN(v)) {
      setDraft(String(value)); // empty or garbage: revert to the live value
      return;
    }
    const clamped = Math.min(max, Math.max(min, v));
    setDraft(String(clamped));
    if (clamped !== value) onCommit(clamped);
  };

  return (
    <input
      {...rest}
      className="settings-input settings-input--number"
      type="number"
      min={min}
      max={max}
      value={draft}
      onFocus={() => {
        focused.current = true;
      }}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.target.blur();
      }}
    />
  );
}

/**
 * F10: named layout presets. Lists saved presets (name → layout JSON) with
 * Apply/Delete, plus an inline "save current layout as…" field — no
 * `prompt()`, which is unreliable in WebView2. Saving a name that already
 * exists overwrites it (documented decision); applying swaps the layout and
 * closes the modal so the result is visible.
 */
function LayoutPresetsSection({ onSavePreset, onApplyPreset }) {
  const [presets, setPresets] = useState(null); // null = not loaded yet
  const [name, setName] = useState('');
  const [error, setError] = useState(null);

  const refresh = () => {
    window.electronAPI?.listPresets?.().then((result) => {
      setPresets(result?.success ? (result.presets ?? {}) : {});
    });
  };

  // Fresh list on every mount (the modal mounts on open, like the shell list).
  useEffect(() => {
    refresh();
  }, []);

  const save = async () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    setError(null);
    const result = await onSavePreset?.(trimmed);
    if (result && !result.ok) {
      setError(result.error);
      return;
    }
    setName('');
    refresh();
  };

  const remove = async (presetName) => {
    await window.electronAPI?.deletePreset?.(presetName);
    refresh();
  };

  const entries = presets === null ? [] : Object.entries(presets);

  return (
    <section className="settings-section">
      <h3>Layout presets</h3>
      {presets === null && (
        <div className="settings-row">
          <span className="settings-label">Loading…</span>
        </div>
      )}
      {presets !== null && entries.length === 0 && (
        <div className="settings-row">
          <span className="settings-label">No presets saved yet.</span>
        </div>
      )}
      {entries.map(([presetName, layoutJson]) => (
        <div className="settings-row" key={presetName}>
          <span className="settings-label">{presetName}</span>
          <span className="preset-actions">
            <button
              type="button"
              className="preset-btn"
              onClick={() => onApplyPreset?.(layoutJson)}
            >
              Apply
            </button>
            <button
              type="button"
              className="preset-btn"
              onClick={() => remove(presetName)}
            >
              Delete
            </button>
          </span>
        </div>
      ))}
      <div className="settings-row">
        <input
          className="settings-input"
          type="text"
          spellCheck={false}
          placeholder="Save current layout as…"
          aria-label="New preset name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') save();
          }}
        />
        <button type="button" className="preset-btn" onClick={save}>
          Save
        </button>
      </div>
      <div className="settings-note">
        Saving an existing name replaces that preset. Applying one closes open
        terminals.
      </div>
      {error && <div className="settings-note settings-note--error">{error}</div>}
    </section>
  );
}

/**
 * The preferences surface (plan §7 backlog, D23). Every control commits
 * immediately through `applyPatch` (theme select, checkbox, steppers) or on
 * blur/Enter (font family), so there is no Save button. The quake shortcut
 * goes through `applyQuakeShortcut`, which re-registers the global hotkey in
 * Rust first and only persists on success.
 */
export default function SettingsModal({ open, onClose, onSavePreset, onApplyPreset }) {
  const { settings, applyPatch, applyQuakeShortcut } = useSettings();
  const [shells, setShells] = useState([]);
  const modalRef = useRef(null);

  // Shell list for the default-shell selector (fresh on every open: shells
  // are detected at backend startup).
  useEffect(() => {
    if (!open) return undefined;
    window.electronAPI?.getAvailableShells?.().then((result) => {
      if (result?.success) setShells(result.shells ?? []);
    });
    modalRef.current?.focus();
    return undefined;
  }, [open]);

  // Escape closes — but only when no capture field is listening (its own
  // window-level capture handler stops the event before it bubbles here).
  useEffect(() => {
    if (!open) return undefined;
    const handler = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [open, onClose]);

  if (!open) return null;

  const setField = (patch) => applyPatch(patch);

  const resetDefaults = async () => {
    await applyPatch({
      theme: DEFAULT_SETTINGS.theme,
      fontFamily: DEFAULT_SETTINGS.fontFamily,
      fontSize: DEFAULT_SETTINGS.fontSize,
      cursorBlink: DEFAULT_SETTINGS.cursorBlink,
      defaultShell: null,
      shortcuts: { ...DEFAULT_SHORTCUTS },
    });
    await applyQuakeShortcut(DEFAULT_SETTINGS.quakeShortcut);
  };

  return (
    <div
      className="settings-overlay"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="settings-modal"
        ref={modalRef}
        tabIndex={-1}
        role="dialog"
        aria-label="Settings"
      >
        <div className="settings-header">
          <h2>Settings</h2>
          <button
            type="button"
            className="settings-close"
            onClick={onClose}
            aria-label="Close settings"
          >
            ×
          </button>
        </div>

        <div className="settings-body">
          <section className="settings-section">
            <h3>Appearance</h3>
            <div className="settings-row">
              <label className="settings-label" htmlFor="settings-theme">
                Terminal theme
              </label>
              <select
                id="settings-theme"
                className="settings-select"
                value={settings.theme}
                onChange={(e) => setField({ theme: e.target.value })}
              >
                {TERMINAL_THEMES.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="settings-row">
              <label className="settings-label" htmlFor="settings-font">
                Font family
              </label>
              <CommittedInput
                id="settings-font"
                type="text"
                spellCheck={false}
                value={settings.fontFamily}
                onCommit={(fontFamily) => setField({ fontFamily })}
              />
            </div>
            <div className="settings-row">
              <label className="settings-label" htmlFor="settings-fontsize">
                Font size
              </label>
              <div className="settings-stepper">
                <button
                  type="button"
                  aria-label="Decrease font size"
                  onClick={() =>
                    setField({ fontSize: Math.max(8, settings.fontSize - 1) })
                  }
                >
                  −
                </button>
                <FontSizeInput
                  id="settings-fontsize"
                  value={settings.fontSize}
                  min={8}
                  max={32}
                  onCommit={(fontSize) => setField({ fontSize })}
                />
                <button
                  type="button"
                  aria-label="Increase font size"
                  onClick={() =>
                    setField({ fontSize: Math.min(32, settings.fontSize + 1) })
                  }
                >
                  +
                </button>
              </div>
            </div>
            <div className="settings-row">
              <label className="settings-label" htmlFor="settings-cursor">
                Cursor blink
              </label>
              <input
                id="settings-cursor"
                type="checkbox"
                checked={settings.cursorBlink}
                onChange={(e) => setField({ cursorBlink: e.target.checked })}
              />
            </div>
          </section>

          <section className="settings-section">
            <h3>Shell</h3>
            <div className="settings-row">
              <label className="settings-label" htmlFor="settings-shell">
                Default shell for new terminals
              </label>
              <select
                id="settings-shell"
                className="settings-select"
                value={settings.defaultShell ?? ''}
                onChange={(e) =>
                  setField({ defaultShell: e.target.value || null })
                }
              >
                <option value="">Auto (first available)</option>
                {shells.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
          </section>

          <LayoutPresetsSection
            onSavePreset={onSavePreset}
            onApplyPreset={(layoutJson) => {
              onApplyPreset?.(layoutJson);
              onClose();
            }}
          />

          <section className="settings-section">
            <h3>Shortcuts</h3>
            <div className="settings-row">
              <label className="settings-label">Global quake toggle</label>
              <ShortcutCapture
                value={settings.quakeShortcut}
                onCommit={(binding) => applyQuakeShortcut(binding)}
              />
            </div>
            {SHORTCUT_ACTIONS.map((action) => (
              <div className="settings-row" key={action.id}>
                <label className="settings-label">{action.label}</label>
                <ShortcutCapture
                  value={settings.shortcuts[action.id] ?? ''}
                  onCommit={async (binding) => {
                    const conflicts = conflictingBindings(
                      settings.shortcuts,
                      binding,
                      action.id
                    );
                    if (conflicts.length > 0) {
                      return {
                        ok: false,
                        error: `Already used by ${conflicts
                          .map(actionLabel)
                          .join(', ')}`,
                      };
                    }
                    return applyPatch({ shortcuts: { [action.id]: binding } });
                  }}
                />
              </div>
            ))}
          </section>
        </div>

        <div className="settings-footer">
          <button type="button" className="settings-reset" onClick={resetDefaults}>
            Reset to defaults
          </button>
          <button type="button" className="settings-done" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}