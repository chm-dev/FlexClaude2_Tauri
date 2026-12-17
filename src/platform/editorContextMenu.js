// F22: copy the editor-fab (⋮) toggle-menu options into Monaco's right-click
// editor context menu — Open, Save, Save As, Open File location (file-backed
// tabs only) and Minimap — laid out as:
//
//   Open File location / Open / Save / Save As   ← group '0_file', on top
//   ───────────────────────────────────────────   (Monaco auto-inserts the
//   … built-in groups …                            separator after the group)
//   Minimap                                      ← group 'z_commands', order 0
//   Command Palette                            (built-in, order 1)
//
// The fab menu itself stays in place (the user asked to keep it).
//
// This module holds the PURE state only (no monaco import) so it is
// unit-testable in the node vitest environment; the registration that wires
// it into Monaco lives in `editorContextMenuActions.js` (side-effect import).
//
// Why a registry keyed by the Monaco editor instance: `monaco.editor
// .addEditorAction` registers ONE global command per id, but Save / Save As /
// Open File location must act on the editor the menu was opened in. The
// command's `run(editor, …)` receives the focused-or-active editor (the same
// resolution Monaco's own Cut/Copy context-menu items use), so the editor
// instance is the bridge back to that tab's callbacks.

// Context key set per editor (EditorComponent) — "this tab is bound to a
// file". Used as the `when`/precondition of "Open File location" so plain
// in-memory tabs don't show it (mirrors the fab menu, which only renders the
// button when `filePath` is set).
export const FILE_BACKED_CONTEXT_KEY = 'flexclaudeFileBacked';

// Command ids. Prefixed `flexclaude.` so they can never collide with Monaco's
// built-in ids, and so the F18 trim blocklist (navigation commands) never
// touches them.
export const EDITOR_CONTEXT_COMMANDS = {
  open: 'flexclaude.editor.open',
  save: 'flexclaude.editor.save',
  saveAs: 'flexclaude.editor.saveAs',
  revealFile: 'flexclaude.editor.revealFile',
  toggleMinimap: 'flexclaude.editor.toggleMinimap',
};

// Menu groups. Monaco sorts groups lexically (`compareMenuItems`), inserting a
// separator between different non-empty groups. '0_file' sorts before every
// built-in group ('11_share', '1_modification', '9_cutcopypaste', 'z_commands')
// — '0' < '1'/'9'/'z' — so the file actions land on top with the auto divider
// under them. 'z_commands' is the built-in Command Palette group; order 0 puts
// Minimap directly before Command Palette (order 1) with no separator between.
export const FILE_ACTIONS_GROUP = '0_file';
export const MINIMAP_GROUP = 'z_commands';

// Monaco editor instance → per-tab entry { save, saveAs, reveal }.
const editorContexts = new Map();

// Global (app-level) actions supplied by App.jsx: { openFile, toggleMinimap }.
let globalActions = {};

/**
 * Register the per-tab callbacks for one editor instance (called by
 * EditorComponent when the Monaco instance is ready; re-registered whenever
 * the bound file changes so the callbacks stay fresh).
 */
export function registerEditorContext(editor, entry) {
  editorContexts.set(editor, entry);
}

/** Remove one editor's entry (called on unmount / editor disposal). */
export function unregisterEditorContext(editor) {
  editorContexts.delete(editor);
}

/** Look up an editor's entry (used by the registered commands). */
export function getEditorContext(editor) {
  return editorContexts.get(editor);
}

/**
 * Merge app-level actions in (App.jsx supplies `openFile` + `toggleMinimap`).
 * Merged, not replaced, so the two halves can be set independently.
 */
export function setEditorContextMenuGlobalActions(actions) {
  globalActions = { ...globalActions, ...actions };
}

/** Read the app-level actions (used by the registered commands). */
export function getEditorContextMenuGlobalActions() {
  return globalActions;
}