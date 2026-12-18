import React, { useEffect } from 'react';

// F5: process-exit notification, generalized to any short notification (the
// file-drop feature reuses it for rejection toasts). Hand-rolled, no library
// (roadmap F5). The stack anchors bottom-right; toasts render newest-first so
// the newest sits on top and the stack grows upward from the corner. Each
// toast auto-dismisses after TOAST_TTL_MS; clicking one dismisses it early.
// App caps the stack at MAX_TOASTS by dropping the oldest.

export const TOAST_TTL_MS = 5000;
export const MAX_TOASTS = 5;

const ExitToast = ({ toast, onDismiss }) => {
  useEffect(() => {
    const timer = setTimeout(() => onDismiss(toast.id), TOAST_TTL_MS);
    return () => clearTimeout(timer);
  }, [toast.id, onDismiss]);

  // `detail` is an explicit message (file-drop rejections etc.). Exit toasts
  // omit it and derive the detail from `exitCode` — null when the shell died
  // without one (e.g. killed); any number — including 0 — is shown as-is.
  const detail =
    toast.detail !== undefined
      ? toast.detail
      : toast.exitCode === null || toast.exitCode === undefined
        ? 'exited without an exit code'
        : `exited with code ${toast.exitCode}`;

  return (
    <div
      className="exit-toast"
      role="status"
      title="Click to dismiss"
      onClick={() => onDismiss(toast.id)}
    >
      <div className="exit-toast-title">{toast.name}</div>
      <div className="exit-toast-detail">{detail}</div>
    </div>
  );
};

const ToastStack = ({ toasts, onDismiss }) => {
  if (!toasts || toasts.length === 0) return null;
  return (
    <div className="toast-stack" aria-live="polite">
      {[...toasts].reverse().map((toast) => (
        <ExitToast key={toast.id} toast={toast} onDismiss={onDismiss} />
      ))}
    </div>
  );
};

export default ToastStack;