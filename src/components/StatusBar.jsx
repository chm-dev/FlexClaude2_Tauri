import React, { useEffect, useRef, useState } from 'react';
import '../scss/status-bar.scss';
import { isExplorerOpenablePath } from '../platform/explorerPath';
import { formatDisplayPath } from '../platform/displayPath';

// F17 (first slice): a one-line status bar at the bottom of the window.
// For now it shows only the working directory of the focused terminal —
// the selected tab of the active tabset, the same definition of "active"
// the split/cwd-inheritance paths use (App.jsx `getActiveTerminalCwd`).
// Non-terminal components (editor, spreadsheet, …) leave it empty, as
// does a terminal that has not reported a cwd yet (cmd under Clink,
// git-bash/custom shells — see PROGRESS.md F16/pwd-tracing notes).
//
// The backend has no cwd-changed push channel, so this polls
// `get_terminal_cwd` on a timer: a `cd` inside the shell shows up within
// one poll interval, and switching focus is reflected just as promptly.
// The poll is skipped while a previous request is still in flight, and a
// response is dropped when the active terminal has changed since the
// request started.
//
// A folder icon precedes the path when it is a Windows-local directory:
// clicking it re-fetches the focused terminal's cwd (so a `cd` that just
// landed opens the new directory, not the last polled one) and opens it
// in Explorer. WSL terminals report a Linux path, which Explorer cannot
// open, so the icon stays hidden for them (platform/explorerPath.js).
const POLL_INTERVAL_MS = 500;

const StatusBar = ({ model }) => {
  const [pwd, setPwd] = useState('');
  const inFlightRef = useRef(false);
  const activeIdRef = useRef(null);

  useEffect(() => {
    const refresh = async () => {
      if (inFlightRef.current) return;
      const node = model?.getActiveTabset?.()?.getSelectedNode?.();
      const id = node?.getComponent?.() === 'terminal' ? node.getId?.() : null;
      activeIdRef.current = id;
      if (!id) {
        setPwd((prev) => (prev === '' ? prev : ''));
        return;
      }
      inFlightRef.current = true;
      try {
        const res = await window.electronAPI?.getTerminalCwd(id);
        // Stale response: focus moved (or the tab closed) while in flight.
        if (activeIdRef.current !== id) return;
        const next = res?.success ? (res.cwd ?? '') : '';
        setPwd((prev) => (prev === next ? prev : next));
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
  }, [model]);

  // Open the focused terminal's *current* directory in Explorer, re-read
  // at click time rather than trusting the last 500 ms poll. Falls back to
  // the displayed path only when the re-read itself fails; a successful
  // re-read that reports no openable cwd (WSL path, cwd lost) opens
  // nothing rather than a stale directory.
  const handleOpenInExplorer = async () => {
    const id = activeIdRef.current;
    if (!id) return;
    let cwd = null;
    try {
      const res = await window.electronAPI?.getTerminalCwd(id);
      if (res?.success) cwd = res.cwd;
      else cwd = pwd;
    } catch {
      cwd = pwd;
    }
    if (!isExplorerOpenablePath(cwd)) return;
    try {
      const res = await window.electronAPI.openPathInExplorer(cwd);
      if (res?.success === false) {
        console.warn('Status bar: open in Explorer failed:', res.error);
      }
    } catch (err) {
      console.warn('Status bar: open in Explorer failed:', err);
    }
  };

  return (
    <footer className="status-bar" aria-label="Status bar">
      {isExplorerOpenablePath(pwd) && (
        <button
          type="button"
          className="status-bar__open"
          title="Open current path in Explorer"
          aria-label="Open current path in Explorer"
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
      {/* Display only: Windows-local paths render with backslashes,
          POSIX/WSL paths keep forward slashes (platform/displayPath.js).
          The raw `pwd` above still drives the Explorer gate and click. */}
      <span className="status-bar__pwd">{formatDisplayPath(pwd)}</span>
    </footer>
  );
};

export default StatusBar;
