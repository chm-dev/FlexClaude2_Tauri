// Dirty-buffer (unsaved-changes) tracking for file-backed editor tabs — pure
// logic, no DOM / no IPC, so it is unit-testable in the node vitest env.
//
// A file-backed editor tab is *dirty* when its live buffer differs from the
// content it was loaded from / last saved to (the "baseline"). The editor
// component owns the buffer and reports dirty transitions up to App.jsx, which
// mirrors them in a ref (read synchronously by the close interception) plus a
// tick (so the tab star re-renders). Dirty is cleared on save, Save As, and
// initial load / layout restore.
//
// Dirty definition (decision record): an EXACT buffer-vs-baseline comparison,
// not an "edited once" latch. Undoing back to the original content therefore
// clears the flag — no false "unsaved changes" prompt for a buffer that matches
// the file again. A null/undefined baseline (file not loaded yet, or the read
// failed) never flags: there is no reference to compare against, so a transient
// "unknown" cannot raise a false "unsaved".

// True when the live buffer differs from the load/save baseline. A null /
// undefined baseline (not loaded yet, or the read failed) never flags — there
// is nothing to compare against, so we must not raise a false "unsaved changes".
export const isBufferDirty = (baselineContent, currentContent) => {
  if (baselineContent === null || baselineContent === undefined) {
    return false;
  }
  return currentContent !== baselineContent;
};

// The dirty baseline to seed from `initialContent` at mount, or null when there
// is nothing to seed from. Only a *file-backed* tab can be dirty — there is a
// file on disk to compare against. An in-memory editor (created from the top
// bar, never opened from / saved to a file) auto-persists its content into the
// layout, so after a restart its content round-trips back through
// `initialContent` — seeding a baseline from that would make every later edit
// look like an unsaved change, even though nothing is unsaved. In-memory tabs
// therefore always seed null. A file-backed tab whose content was pre-read by
// the open/drop path seeds from it; a restored file-backed tab
// (`initialContent === undefined`) seeds null and takes its baseline from the
// mount read instead.
export const initialDirtyBaseline = (filePath, initialContent) =>
  filePath && initialContent !== undefined ? initialContent : null;

// Which close-time confirmation a file-backed editor tab needs, given its two
// independent flags:
//   `dirty`      — the buffer has unsaved changes (this feature).
//   `extModified`— the file changed on disk after the buffer was loaded (F14).
// Returns:
//   'none'     — no prompt; the close proceeds immediately.
//   'dirty'    — unsaved-changes prompt only.
//   'external' — F14's changed-on-disk prompt only (behaviour unchanged).
//   'both'     — a combined prompt that mentions both.
// When both are set the unsaved-changes state leads the message (it is the
// user's own work at risk), but both are surfaced so nothing is hidden.
export const resolveEditorClosePrompt = (dirty, extModified) => {
  if (dirty && extModified) return 'both';
  if (dirty) return 'dirty';
  if (extModified) return 'external';
  return 'none';
};