// Bug 12 (BACKLOG, 2026-12-24): the status-bar dirty dot (●) stayed on
// forever once any editor had unsaved changes, no matter which component held
// focus. Root cause: the 500 ms refresh in StatusBar.jsx computed `isDirty`
// only in its editor branch — the terminal branch set kind/path/activeRef but
// never cleared `isDirty`, so a dirty editor's dot persisted after focus moved
// to a terminal (and the "other component" branch was the only one resetting
// it).
//
// The rule the status bar must enforce: the dot reflects the FOCUSED component
// only — an editor tab with unsaved changes shows it; a terminal, a
// spreadsheet, or no focus at all never does. This module is the pure decision
// half (node-only vitest, no DOM); StatusBar.jsx computes the dirty flag for
// EVERY branch through it, so no branch can leave a stale dot behind.

/**
 * Whether the status bar should show the dirty dot (●) for the currently
 * focused component.
 *
 * @param {string|null|undefined} component the focused node's component kind
 *   (`node.getComponent()` — 'editor' | 'terminal' | 'spreadsheet' | …;
 *   null/undefined when there is no selected node).
 * @param {*|boolean} isDirty whether that editor tab has unsaved changes
 *   (App.jsx `isEditorDirty(id)`; only meaningful for 'editor').
 * @returns {boolean} true only when the focused component is an editor with
 *   unsaved changes. Every other focus — terminal, spreadsheet, none — is
 *   false, regardless of `isDirty` (bug 12: a stale dirty flag from a
 *   previously focused editor must never keep the dot on).
 */
export function statusBarDirtyFor(component, isDirty) {
  return component === 'editor' ? Boolean(isDirty) : false;
}