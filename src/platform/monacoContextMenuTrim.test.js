import { describe, it, expect } from 'vitest';
import {
  isTrimmedContextMenuItem,
  EDITOR_CONTEXT_MENU_ID,
  EDITOR_CONTEXT_PEEK_MENU_ID,
} from './monacoContextMenuTrim.js';

// MenuId instances carry their id string; the pure filter compares on `.id`,
// so plain objects are enough here (no monaco import needed).
const editorContext = { id: EDITOR_CONTEXT_MENU_ID };
const peekContext = { id: EDITOR_CONTEXT_PEEK_MENU_ID };
const commandPalette = { id: 'CommandPalette' };

describe('F18 context-menu trim filter', () => {
  it('drops every navigation-group item from EditorContext', () => {
    // The whole first group is group:'navigation' — including the Peek submenu
    // entry, which carries no command (only a submenu id).
    const navItems = [
      { command: { id: 'editor.action.revealDefinition' }, group: 'navigation' },
      { command: { id: 'editor.action.revealDeclaration' }, group: 'navigation' },
      { command: { id: 'editor.action.goToTypeDefinition' }, group: 'navigation' },
      { command: { id: 'editor.action.goToImplementation' }, group: 'navigation' },
      { command: { id: 'editor.action.goToReferences' }, group: 'navigation' },
      { submenu: 'EditorContextPeek', group: 'navigation' }, // Peek, no command
    ];
    for (const item of navItems) {
      expect(isTrimmedContextMenuItem(editorContext, item)).toBe(true);
    }
  });

  it('drops blocklisted commands from EditorContext even outside the navigation group', () => {
    // Safety net: if a future Monaco moves one out of group:'navigation', the
    // command-id blocklist still catches it.
    const item = { command: { id: 'editor.action.goToReferences' }, group: 'someOtherGroup' };
    expect(isTrimmedContextMenuItem(editorContext, item)).toBe(true);
  });

  it('keeps non-navigation EditorContext items (clipboard, etc.)', () => {
    const kept = [
      { command: { id: 'editor.action.clipboardCutAction' }, group: '1_cut' },
      { command: { id: 'editor.action.clipboardCopyAction' }, group: '1_copy' },
      { command: { id: 'editor.action.formatDocument' }, group: '3_mod' },
    ];
    for (const item of kept) {
      expect(isTrimmedContextMenuItem(editorContext, item)).toBe(false);
    }
  });

  it('drops blocklisted Peek commands from EditorContextPeek', () => {
    const peekItems = [
      { command: { id: 'editor.action.peekDefinition' }, group: 'peek' },
      { command: { id: 'editor.action.peekDeclaration' }, group: 'peek' },
      { command: { id: 'editor.action.peekTypeDefinition' }, group: 'peek' },
      { command: { id: 'editor.action.peekImplementation' }, group: 'peek' },
      { command: { id: 'editor.action.referenceSearch.trigger' }, group: 'peek' },
    ];
    for (const item of peekItems) {
      expect(isTrimmedContextMenuItem(peekContext, item)).toBe(true);
    }
  });

  it('keeps non-blocklisted EditorContextPeek items', () => {
    const item = { command: { id: 'editor.action.someOtherPeek' }, group: 'peek' };
    expect(isTrimmedContextMenuItem(peekContext, item)).toBe(false);
  });

  it('leaves every other menu untouched', () => {
    const navItem = { command: { id: 'editor.action.revealDefinition' }, group: 'navigation' };
    expect(isTrimmedContextMenuItem(commandPalette, navItem)).toBe(false);
    expect(isTrimmedContextMenuItem({ id: 'MenubarGoMenu' }, navItem)).toBe(false);
  });

  it('is defensive about malformed input', () => {
    expect(isTrimmedContextMenuItem(editorContext, null)).toBe(false);
    expect(isTrimmedContextMenuItem(editorContext, undefined)).toBe(false);
    expect(isTrimmedContextMenuItem(null, { group: 'navigation' })).toBe(false);
    // item with no command and no group is kept (nothing to match on)
    expect(isTrimmedContextMenuItem(editorContext, {})).toBe(false);
  });
});