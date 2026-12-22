import React, { useEffect, useRef, useState } from 'react';
import '../scss/status-bar.scss';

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

  return (
    <footer className="status-bar" aria-label="Status bar">
      <span className="status-bar__pwd">{pwd}</span>
    </footer>
  );
};

export default StatusBar;
