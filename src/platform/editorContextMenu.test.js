import { describe, it, expect } from 'vitest';
import {
  FILE_BACKED_CONTEXT_KEY,
  EDITOR_CONTEXT_COMMANDS,
  FILE_ACTIONS_GROUP,
  MINIMAP_GROUP,
  registerEditorContext,
  unregisterEditorContext,
  getEditorContext,
  setEditorContextMenuGlobalActions,
  getEditorContextMenuGlobalActions,
} from './editorContextMenu.js';

// Each test registers its own fresh editor objects, so the module-level
// registry needs no reset between cases.

describe('F22 editor context-menu registry', () => {
  it('stores and looks up a per-editor entry', () => {
    const editor = { id: 'editor-a' };
    const entry = { save: () => {}, saveAs: () => {}, reveal: () => {} };
    registerEditorContext(editor, entry);
    expect(getEditorContext(editor)).toBe(entry);
  });

  it('keeps entries for different editors separate', () => {
    const a = { id: 'a' };
    const b = { id: 'b' };
    const entryA = { save: () => 'a' };
    const entryB = { save: () => 'b' };
    registerEditorContext(a, entryA);
    registerEditorContext(b, entryB);
    expect(getEditorContext(a)).toBe(entryA);
    expect(getEditorContext(b)).toBe(entryB);
  });

  it('replaces the entry when re-registered (Save As rebind path)', () => {
    const editor = { id: 'editor-c' };
    registerEditorContext(editor, { save: () => 'first' });
    registerEditorContext(editor, { save: () => 'second' });
    expect(getEditorContext(editor).save()).toBe('second');
  });

  it('removes the entry on unregister', () => {
    const editor = { id: 'editor-d' };
    registerEditorContext(editor, { save: () => {} });
    unregisterEditorContext(editor);
    expect(getEditorContext(editor)).toBeUndefined();
  });

  it('returns undefined for an unknown editor', () => {
    expect(getEditorContext({ id: 'never-registered' })).toBeUndefined();
  });

  it('is defensive about a null/undefined editor key', () => {
    // The command's run() may receive no editor (nothing focused); the lookup
    // must not throw.
    expect(() => getEditorContext(undefined)).not.toThrow();
    expect(getEditorContext(undefined)).toBeUndefined();
  });
});

describe('F22 editor context-menu global actions', () => {
  it('merges actions in', () => {
    setEditorContextMenuGlobalActions({ openFile: () => 'open' });
    setEditorContextMenuGlobalActions({ toggleMinimap: () => 'minimap' });
    const actions = getEditorContextMenuGlobalActions();
    expect(actions.openFile()).toBe('open');
    expect(actions.toggleMinimap()).toBe('minimap');
  });

  it('replaces a previously set action of the same key', () => {
    setEditorContextMenuGlobalActions({ openFile: () => 'first' });
    setEditorContextMenuGlobalActions({ openFile: () => 'second' });
    expect(getEditorContextMenuGlobalActions().openFile()).toBe('second');
  });
});

describe('F22 editor context-menu constants', () => {
  it('uses flexclaude-prefixed command ids (no collision with Monaco built-ins)', () => {
    for (const id of Object.values(EDITOR_CONTEXT_COMMANDS)) {
      expect(id.startsWith('flexclaude.')).toBe(true);
    }
  });

  it('places file actions in a group that sorts before the built-in groups', () => {
    // '0_file' must sort before '11_share' / '1_modification' /
    // '9_cutcopypaste' / 'z_commands' so the file actions land on top.
    expect(FILE_ACTIONS_GROUP.localeCompare('11_share')).toBeLessThan(0);
    expect(FILE_ACTIONS_GROUP.localeCompare('1_modification')).toBeLessThan(0);
    expect(FILE_ACTIONS_GROUP.localeCompare('9_cutcopypaste')).toBeLessThan(0);
    expect(FILE_ACTIONS_GROUP.localeCompare('z_commands')).toBeLessThan(0);
  });

  it('places Minimap in the Command Palette group, ordered before it', () => {
    // Same group as the built-in Command Palette item (order 1); order 0 puts
    // Minimap directly before it with no separator between.
    expect(MINIMAP_GROUP).toBe('z_commands');
  });

  it('names the file-backed context key', () => {
    expect(FILE_BACKED_CONTEXT_KEY).toBe('flexclaudeFileBacked');
  });
});