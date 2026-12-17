// F22: register the editor context-menu items (side-effect import — imported
// once by EditorComponent.jsx, before any editor is created).
//
// Uses the public `monaco.editor.addEditorAction` API: it registers a command
// (whose `run(editor, …)` receives the focused-or-active editor — the same
// resolution Monaco's own Cut/Copy context-menu items use) AND appends an
// EditorContext menu item with the given group/order/precondition.
//
// The per-tab callbacks live in `editorContextMenu.js` (keyed by editor
// instance); the app-level actions (Open / Minimap) are supplied by App.jsx.
//
// Deep import of MenuRegistry/MenuId is only for the double-registration guard
// below (a dev HMR re-evaluation of this module would otherwise append the
// items twice); it resolves to the same singleton the editor reads, exactly
// like the F18 trim patch.
import * as monaco from 'monaco-editor';
import { MenuRegistry, MenuId } from 'monaco-editor/platform/actions/common/actions.js';
import {
  FILE_BACKED_CONTEXT_KEY,
  EDITOR_CONTEXT_COMMANDS,
  FILE_ACTIONS_GROUP,
  MINIMAP_GROUP,
  getEditorContext,
  getEditorContextMenuGlobalActions,
} from './editorContextMenu.js';

// Idempotence guard: skip if our items are already in the EditorContext menu
// (e.g. this module was re-evaluated by a dev HMR edit).
const alreadyRegistered = MenuRegistry.getMenuItems(MenuId.EditorContext)
  .some((item) => item.command && item.command.id === EDITOR_CONTEXT_COMMANDS.open);

if (!alreadyRegistered) {
  // "Open File location" — file-backed tabs only. The bare context key
  // deserializes to `ContextKeyExpr.has('flexclaudeFileBacked')` (truthiness),
  // evaluated against the focused editor's scoped context-key service — the
  // same service `editor.createContextKey` writes to, so the item hides for
  // plain in-memory tabs.
  monaco.editor.addEditorAction({
    id: EDITOR_CONTEXT_COMMANDS.revealFile,
    label: 'Open File location',
    precondition: FILE_BACKED_CONTEXT_KEY,
    contextMenuGroupId: FILE_ACTIONS_GROUP,
    contextMenuOrder: 1,
    run: (editor) => {
      getEditorContext(editor)?.reveal?.();
    },
  });

  // "Open" — global: opens the native file dialog and adds a new tab (App.jsx).
  monaco.editor.addEditorAction({
    id: EDITOR_CONTEXT_COMMANDS.open,
    label: 'Open',
    contextMenuGroupId: FILE_ACTIONS_GROUP,
    contextMenuOrder: 2,
    run: () => {
      getEditorContextMenuGlobalActions().openFile?.();
    },
  });

  // "Save" — per tab: file-backed writes back; in-memory falls into Save As
  // (mirrors the fab menu's Save button and the Ctrl+S handler).
  monaco.editor.addEditorAction({
    id: EDITOR_CONTEXT_COMMANDS.save,
    label: 'Save',
    contextMenuGroupId: FILE_ACTIONS_GROUP,
    contextMenuOrder: 3,
    run: (editor) => {
      getEditorContext(editor)?.save?.();
    },
  });

  // "Save As" — per tab: native save dialog + rebind (App.jsx).
  monaco.editor.addEditorAction({
    id: EDITOR_CONTEXT_COMMANDS.saveAs,
    label: 'Save As',
    contextMenuGroupId: FILE_ACTIONS_GROUP,
    contextMenuOrder: 4,
    run: (editor) => {
      getEditorContext(editor)?.saveAs?.();
    },
  });

  // "Minimap" — global setting toggle, placed directly before the built-in
  // Command Palette item (same 'z_commands' group, order 0 vs 1).
  monaco.editor.addEditorAction({
    id: EDITOR_CONTEXT_COMMANDS.toggleMinimap,
    label: 'Minimap',
    contextMenuGroupId: MINIMAP_GROUP,
    contextMenuOrder: 0,
    run: () => {
      getEditorContextMenuGlobalActions().toggleMinimap?.();
    },
  });
}