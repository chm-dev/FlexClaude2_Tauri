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
      // Text (not number): WebKitGTK draws native number spinners next to the
      // custom -/+ stepper buttons, which gives two sets of controls (#35).
      // inputMode keeps the numeric keyboard on touch while commit() still
      // parses + clamps the draft.
      type="text"
      inputMode="numeric"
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
 * F12: quake window height, 10–100 % of the monitor height. The slider
 * tracks a local draft while dragging and commits on release (pointerup /
 * keyup / blur), so a drag does not fire a save per pixel. The backend
 * clamps too and its echo is authoritative; external changes (reset, server
 * echo) are adopted while not dragging.
 */
function QuakeHeightInput({ value, onCommit }) {
  const [draft, setDraft] = useState(value);
  const dragging = useRef(false);

  useEffect(() => {
    if (!dragging.current) setDraft(value);
  }, [value]);

  const commit = () => {
    dragging.current = false;
    if (draft !== value) onCommit(draft);
  };

  return (
    <div className="settings-stepper settings-quake-height">
      <input
        id="settings-quake-height"
        type="range"
        min={10}
        max={100}
        step={1}
        value={draft}
        aria-label="Quake window height percent"
        onPointerDown={() => {
          dragging.current = true;
        }}
        onChange={(e) => setDraft(Number(e.target.value))}
        onPointerUp={commit}
        onKeyUp={commit}
        onBlur={commit}
      />
      <span className="settings-label settings-quake-height__value">{draft}%</span>
    </div>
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
 * F11: custom shell profiles (plan §7 F11). Inline add/edit/remove of
 * `{name, executable, args}` rows — no `prompt()` — saved as a whole list
 * through `saveShells`; the backend validates, assigns missing ids and echoes
 * the normalised records back. Custom shells appear alongside the built-ins
 * in every shell picker; built-ins themselves are not editable here. Note:
 * custom shells get no cwd-tracking hook, so splits from them start in home.
 */
function CustomShellsSection() {
  const [profiles, setProfiles] = useState(null); // null = not loaded yet
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  const refresh = () => {
    window.electronAPI?.getCustomShells?.().then((result) => {
      setProfiles(result?.success ? (result.shells ?? []) : []);
    });
  };

  // Fresh list on every mount (the modal mounts on open, like the shell list).
  useEffect(() => {
    refresh();
  }, []);

  const update = (index, patch) => {
    setProfiles((rows) =>
      rows.map((row, i) => (i === index ? { ...row, ...patch } : row)),
    );
  };

  const save = async () => {
    setError(null);
    // Drop rows the user never filled in; args are one space-separated
    // string in the field, a list on the wire.
    const payload = profiles
      .map((row) => ({
        id: row.id ?? '',
        name: row.name,
        executable: row.executable,
        args: String(row.args ?? '')
          .split(/\s+/)
          .filter(Boolean),
      }))
      .filter(
        (row) =>
          row.name.trim() !== '' ||
          row.executable.trim() !== '' ||
          row.args.length > 0,
      );
    setSaving(true);
    const result = await window.electronAPI?.saveShells?.(payload);
    setSaving(false);
    if (!result?.success) {
      setError(result?.error ?? 'Could not save shell profiles');
      return;
    }
    refresh();
    // The TopBar and the default-shell dropdown reload on this event.
    window.dispatchEvent(new Event('shells-changed'));
  };

  return (
    <section className="settings-section">
      <h3>Shells</h3>
      <div className="settings-note">
        Custom shells appear next to the built-ins in the shell pickers. They
        do not report their working directory, so new tabs split from them
        start in your home folder.
      </div>
      {profiles === null && (
        <div className="settings-row">
          <span className="settings-label">Loading…</span>
        </div>
      )}
      {profiles !== null &&
        profiles.map((profile, index) => (
          <div
            className="settings-row shell-profile-row"
            key={profile.id || `new-${index}`}
          >
            <input
              className="settings-input"
              type="text"
              spellCheck={false}
              placeholder="Name"
              aria-label="Shell name"
              value={profile.name}
              onChange={(e) => update(index, { name: e.target.value })}
            />
            <input
              className="settings-input"
              type="text"
              spellCheck={false}
              placeholder="Executable (e.g. C:\\Program Files\\Git\\bin\\bash.exe)"
              aria-label="Shell executable"
              value={profile.executable}
              onChange={(e) => update(index, { executable: e.target.value })}
            />
            <input
              className="settings-input"
              type="text"
              spellCheck={false}
              placeholder="Args (space-separated)"
              aria-label="Shell arguments"
              value={Array.isArray(profile.args) ? profile.args.join(' ') : profile.args}
              onChange={(e) => update(index, { args: e.target.value })}
            />
            <button
              type="button"
              className="preset-btn"
              aria-label="Remove shell profile"
              onClick={() =>
                setProfiles((rows) => rows.filter((_, i) => i !== index))
              }
            >
              Remove
            </button>
          </div>
        ))}
      {error && <div className="settings-note settings-note--error">{error}</div>}
      <div className="settings-row">
        <button type="button" className="preset-btn" onClick={() => setProfiles((rows) => [...rows, { id: '', name: '', executable: '', args: '' }])}>
          Add shell
        </button>
        <button type="button" className="preset-btn" disabled={saving} onClick={save}>
          Save
        </button>
      </div>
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

  // F11: the Shells editor dispatches this after saving profiles — reload the
  // default-shell dropdown so new/removed profiles show up without a reopen.
  useEffect(() => {
    if (!open) return undefined;
    const handler = () => {
      window.electronAPI?.getAvailableShells?.().then((result) => {
        if (result?.success) setShells(result.shells ?? []);
      });
    };
    window.addEventListener('shells-changed', handler);
    return () => window.removeEventListener('shells-changed', handler);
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
      quakeEdge: DEFAULT_SETTINGS.quakeEdge,
      quakeHeightPercent: DEFAULT_SETTINGS.quakeHeightPercent,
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

          <CustomShellsSection />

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

          <section className="settings-section">
            <h3>Quake window</h3>
            <div className="settings-note">
              Which screen edge the quake window slides from and how tall it
              is, as a percentage of the monitor height. Applies the next time
              the window is toggled; side edges keep the window's current
              width, centred vertically.
            </div>
            <div className="settings-row">
              <label className="settings-label" htmlFor="settings-quake-edge">
                Slide from
              </label>
              <select
                id="settings-quake-edge"
                className="settings-select"
                value={settings.quakeEdge}
                onChange={(e) => setField({ quakeEdge: e.target.value })}
              >
                <option value="top">Top</option>
                <option value="bottom">Bottom</option>
                <option value="left">Left</option>
                <option value="right">Right</option>
              </select>
            </div>
            <div className="settings-row">
              <label className="settings-label" htmlFor="settings-quake-height">
                Height
              </label>
              <QuakeHeightInput
                value={settings.quakeHeightPercent}
                onCommit={(quakeHeightPercent) =>
                  setField({ quakeHeightPercent })
                }
              />
            </div>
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
