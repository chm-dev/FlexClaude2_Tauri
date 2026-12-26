import React, { useEffect, useRef, useState } from 'react';
import '../scss/status-bar.scss';
import { isExplorerOpenablePath, openCurrentPathLabel, parentDirectoryPath } from '../platform/explorerPath';
import { formatDisplayPath } from '../platform/displayPath';
// Bug 12: the dirty-dot decision (pure, unit-tested) — see the module note.
import { statusBarDirtyFor } from '../platform/statusBar';

// F17: a one-line status bar at the bottom of the window. It shows the
// path of the currently focused component — the selected tab of the
// active tabset, the same definition of "active" the split/cwd-inheritance
// paths use (App.jsx `getActiveTerminalCwd`):
//
//   - terminal: its working directory, polled via `get_terminal_cwd`
//     (the backend has no cwd-changed push channel, so a `cd` shows up
//     within one poll interval; the poll is skipped while a previous
//     request is in flight, and a response is dropped when focus has
//     moved since the request started).
//   - editor: its bound file path, read synchronously from the tab's
//     `config.filePath` (no IPC; in-memory tabs have no filePath and
//     leave the bar empty). A dirty (unsaved-changes) buffer shows the
//     same blue ● the tab title does (App.jsx `iconFactory`), refreshed
//     immediately via `dirtyTick` rather than waiting for the poll.
//   - anything else (spreadsheet, …): empty.
//
// Bug 12: the dirty ● reflects the FOCUSED component only — an editor with
// unsaved changes shows it; a terminal, spreadsheet, or no focus never does.
// The refresh below computes it once for every branch through
// platform/statusBar.js (`statusBarDirtyFor`), so no branch can leave a stale
// dot behind (the old code set `isDirty` only in the editor branch, and the
// dot persisted after focus moved to a terminal).
//
// A folder icon precedes the path when the path's directory is a local
// directory the OS file manager can open: for a terminal, the cwd itself;
// for an editor, the file's containing directory. The gate is platform-
// aware (Windows drive/UNC paths, POSIX absolute paths elsewhere), so WSL
// terminals on Windows stay hidden while Linux terminals get the icon
// (platform/explorerPath.js). Clicking it re-reads the current path at click
// time (a `cd` / Save As that just landed opens the new location, not the
// last polled one) and opens it in the file manager (Explorer on Windows).
const POLL_INTERVAL_MS = 500;

const StatusBar = ({ model, dirtyTick, isEditorDirty, layoutRevision }) => {
  // Raw path (cwd or filePath) — the display form is derived at render
  // time (platform/displayPath.js), and the raw form is what the
  // file-manager gate / click handler consume.
  const [path, setPath] = useState('');
  const [kind, setKind] = useState(null); // 'terminal' | 'editor' | null
  const [isDirty, setIsDirty] = useState(false);
  const inFlightRef = useRef(false);
  // Latest polled focus, read by the click handler. `kind` is 'terminal'
  // or 'editor'; `id` is the terminal's id for a terminal focus.
  const activeRef = useRef(null);

  useEffect(() => {
    const refresh = async () => {
      const node = model?.getActiveTabset?.()?.getSelectedNode?.();
      const component = node?.getComponent?.();
      // Bug 12: the dirty dot is a function of the FOCUSED component only —
      // an editor with unsaved changes shows it, every other focus (terminal,
      // spreadsheet, none) never does. Computed once here for every branch
      // (platform/statusBar.js) so no branch can leave a stale dot behind.
      // `isEditorDirty` is a pure ref read (App.jsx), so calling it for any
      // id is side-effect-free; the helper ignores the flag for non-editors.
      const dirty = statusBarDirtyFor(component, isEditorDirty?.(node?.getId?.()));
      setIsDirty((prev) => (prev === dirty ? prev : dirty));
      if (component === 'editor') {
        // Synchronous: the tab config is the source of truth.
        const filePath = node.getConfig?.()?.filePath || '';
        activeRef.current = { kind: 'editor', id: node.getId?.(), path: filePath };
        setKind((prev) => (prev === 'editor' ? prev : 'editor'));
        setPath((prev) => (prev === filePath ? prev : filePath));
        return;
      }
      if (component !== 'terminal') {
        activeRef.current = null;
        setKind((prev) => (prev === null ? prev : null));
        setPath((prev) => (prev === '' ? prev : ''));
        return;
      }
      const id = node.getId?.();
      activeRef.current = { kind: 'terminal', id, path: '' };
      setKind((prev) => (prev === 'terminal' ? prev : 'terminal'));
      if (!id || inFlightRef.current) return;
      inFlightRef.current = true;
      try {
        const res = await window.electronAPI?.getTerminalCwd(id);
        // Stale response: focus moved (or the tab closed) while in flight.
        if (activeRef.current?.id !== id || activeRef.current?.kind !== 'terminal') return;
        const next = res?.success ? (res.cwd ?? '') : '';
        activeRef.current.path = next;
        setPath((prev) => (prev === next ? prev : next));
      } catch {
        // Commands never reject (IPC contract); stay silent on any
        // unexpected failure and keep the last known value.
      } finally {
        inFlightRef.current = false;
      }
    };

    refresh();
    const timer = setInterval(refresh, POLL_INTERVAL_MS);
    return () => clearInterval(timer);
    // `dirtyTick` re-runs the poll immediately on a dirty transition so the
    // ● appears/disappears with the tab, not up to one interval late;
    // `layoutRevision` (App.jsx bumps it on every structural model change —
    // tab click/select, tab close, move, maximize) re-runs it immediately on
    // focus changes too, so editor→terminal clears the dot without waiting
    // for the poll. (The alt+arrow cycle dispatches only SET_ACTIVE_TABSET,
    // which App.jsx deliberately does not bump — that path clears within one
    // poll interval.)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model, dirtyTick, layoutRevision]);

  const openInExplorer = async (target) => {
    try {
      const res = await window.electronAPI.openPathInExplorer(target);
      if (res?.success === false) {
        console.warn('Status bar: open in file manager failed:', res.error);
      }
    } catch (err) {
      console.warn('Status bar: open in file manager failed:', err);
    }
  };

  // Open the focused component's current directory in the file manager,
  // re-read
  // at click time rather than trusting the last 500 ms poll. A terminal
  // falls back to the displayed path only when the re-read itself fails;
  // a successful re-read that reports no openable cwd (WSL path, cwd
  // lost) opens nothing rather than a stale directory. An editor
  // re-reads the tab config (Save As rebinds it synchronously).
  const handleOpenInExplorer = async () => {
    const active = activeRef.current;
    if (!active) return;
    if (active.kind === 'editor') {
      const node = model?.getActiveTabset?.()?.getSelectedNode?.();
      const current = node?.getComponent?.() === 'editor' ? node.getConfig?.()?.filePath : undefined;
      const target = parentDirectoryPath(current ?? active.path);
      if (isExplorerOpenablePath(target)) await openInExplorer(target);
      return;
    }
    if (!active.id) return;
    let cwd = null;
    try {
      const res = await window.electronAPI?.getTerminalCwd(active.id);
      if (res?.success) cwd = res.cwd;
      else cwd = active.path;
    } catch {
      cwd = active.path;
    }
    if (isExplorerOpenablePath(cwd)) await openInExplorer(cwd);
  };

  const showFolderIcon = isExplorerOpenablePath(
    kind === 'editor' ? parentDirectoryPath(path) : path
  );

  return (
    <footer className="status-bar" aria-label="Status bar">
      {showFolderIcon && (
        <button
          type="button"
          className="status-bar__open"
          title={openCurrentPathLabel()}
          aria-label={openCurrentPathLabel()}
          onClick={handleOpenInExplorer}
        >
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path
              d="M1.5 3.5a1 1 0 0 1 1-1h3.4l1.6 2h5a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-10a1 1 0 0 1-1-1v-8Z"
              fill="currentColor"
            />
          </svg>
        </button>
      )}
      {isDirty && (
        <span className="status-bar__dirty" title="Unsaved changes" aria-label="Unsaved changes">
          ●
        </span>
      )}
      {/* Display only: Windows-local paths render with backslashes,
          POSIX/WSL paths keep forward slashes (platform/displayPath.js).
          The raw `path` above still drives the Explorer gate and click. */}
      <span className="status-bar__pwd">{formatDisplayPath(path)}</span>
    </footer>
  );
};

export default StatusBar;
