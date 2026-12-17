// F18: trim Monaco's built-in right-click context menu — remove the first
// group (the "navigation" group): Go to Definition, Go to Declaration, Go to
// Type Definition, Go to Implementations, Go to References, and the "Peek"
// submenu (Peek Definition / Declaration / Type Definition / Implementations /
// References). Only the context-menu entries go; the underlying commands and
// keybindings (F12, Shift+F12, …) keep working.
//
// This module holds the PURE filter logic only (no monaco import) so it is
// unit-testable in the node vitest environment; the monkey-patch that applies
// it lives in `monacoContextMenuTrimPatch.js`.
//
// Why these items appear at all: the app's `import * as monaco from
// 'monaco-editor'` entry (esm/vs/index.js) pulls in
// languages/features/typescript/register.js, which calls
// `languages.onLanguage('typescript'/'javascript', …)` and sets up the TS
// language service with `definitions/references/documentSymbols: true`
// (tsMode.js registers the providers). That makes `hasDefinitionProvider` /
// `hasReferenceProvider` true for .ts/.js files, so Monaco's precondition
// filtering no longer hides the navigation group for the languages the user
// actually edits. (For provider-less file types the group was already hidden.)

// MenuId instances carry their id string (`.id`); compare on that so this
// module stays free of any monaco import. These strings are Monaco-internal
// but stable across 0.5x.
export const EDITOR_CONTEXT_MENU_ID = 'EditorContext';
export const EDITOR_CONTEXT_PEEK_MENU_ID = 'EditorContextPeek';

// Command ids of the context menu's first ("navigation") group
// (contrib/gotoSymbol/browser/goToCommands.js). The "Peek" submenu entry
// carries no command (it points at EditorContextPeek), so it is matched by
// its group instead — see isTrimmedContextMenuItem.
export const TRIMMED_COMMAND_IDS = new Set([
  'editor.action.revealDefinition', // Go to Definition
  'editor.action.revealDeclaration', // Go to Declaration
  'editor.action.goToTypeDefinition', // Go to Type Definition
  'editor.action.goToImplementation', // Go to Implementations
  'editor.action.goToReferences', // Go to References
]);

// Command ids inside the "Peek" submenu (EditorContextPeek). Removing the
// submenu entry from EditorContext already stops the submenu from rendering;
// this is belt-and-braces in case anything ever references EditorContextPeek
// directly.
export const TRIMMED_PEEK_COMMAND_IDS = new Set([
  'editor.action.peekDefinition',
  'editor.action.peekDeclaration',
  'editor.action.peekTypeDefinition',
  'editor.action.peekImplementation',
  'editor.action.referenceSearch.trigger', // Peek References
]);

/**
 * Decide whether a context-menu item should be removed.
 *
 * @param {object} menuId a Monaco MenuId instance (compared via its `.id`)
 * @param {object} item a menu item from MenuRegistry.getMenuItems
 * @returns {boolean} true to drop the item
 */
export function isTrimmedContextMenuItem(menuId, item) {
  if (!item) return false;
  const menuKey = menuId && menuId.id;
  if (menuKey === EDITOR_CONTEXT_MENU_ID) {
    // The whole first group is the "navigation" group — dropping it by group
    // name also catches the Peek submenu entry (group 'navigation', no
    // command) and any future navigation items.
    if (item.group === 'navigation') return true;
    // Safety net: also drop the blocklisted commands by id, in case a future
    // Monaco moves them out of the 'navigation' group.
    if (item.command && TRIMMED_COMMAND_IDS.has(item.command.id)) return true;
    return false;
  }
  if (menuKey === EDITOR_CONTEXT_PEEK_MENU_ID) {
    if (item.command && TRIMMED_PEEK_COMMAND_IDS.has(item.command.id)) return true;
    return false;
  }
  // Every other menu (command palette, menubar, …) is untouched.
  return false;
}