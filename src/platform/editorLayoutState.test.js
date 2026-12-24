// Unit tests for the bug-10 layout persistence transforms (pure logic + a real
// flexlayout Model round-trip). The rule under test: a file-backed tab
// (config.filePath) persists its LANGUAGE but never its CONTENT — content
// lives in the file (R10) and seeding it back at restore would skip
// EditorComponent's mount read (bug 9). In-memory tabs keep persisting and
// restoring {editorContent, editorLanguage} unchanged.

import { describe, it, expect } from 'vitest';
import { Model } from 'flexlayout-react';
import {
  effectiveFileLanguage,
  editorConfigForLayout,
  editorStateForLayout,
} from './editorLayoutState';

// ── fixtures ────────────────────────────────────────────────────────────────

// A minimal layout JSON with the given tabs in one tabset (the shape
// `Model.toJson()` produces and `applyLayoutJson` walks).
const layoutWith = (tabs) => ({
  global: {},
  borders: [],
  layout: {
    type: 'row',
    weight: 100,
    children: [{ type: 'tabset', weight: 100, children: tabs }],
  },
});

// Collect the editor tabs of a layout JSON (mirrors App.jsx's traversal).
const editorTabsOf = (json) => {
  const tabs = [];
  const walk = (node) => {
    if (node.type === 'tab' && node.component === 'editor') tabs.push(node);
    if (node.children) node.children.forEach(walk);
  };
  if (json.layout && json.layout.children) {
    json.layout.children.forEach(walk);
  } else if (json.layout) {
    walk(json.layout);
  }
  return tabs;
};

// The persist side of App.jsx's `buildLayoutJson`: apply the pure transform to
// every editor tab of a freshly serialized model.
const persistEditorConfigs = (json, editorStates) => {
  for (const tab of editorTabsOf(json)) {
    const next = editorConfigForLayout(tab.config, editorStates[tab.id]);
    if (next !== undefined) tab.config = next;
  }
  return json;
};

// The restore side of App.jsx's `applyLayoutJson`: seed editorStates from the
// pure transform for every editor tab.
const restoreEditorStates = (json) => {
  const states = {};
  for (const tab of editorTabsOf(json)) {
    const seeded = editorStateForLayout(tab.config);
    if (seeded) states[tab.id] = seeded;
  }
  return states;
};

// ── effectiveFileLanguage ───────────────────────────────────────────────────

describe('effectiveFileLanguage', () => {
  it('prefers the chosen/seeded language from editorStates', () => {
    expect(effectiveFileLanguage('C:\\x\\build.bat', { language: 'python' })).toBe('python');
    expect(effectiveFileLanguage('C:\\x\\build.bat', { content: 'x', language: 'json' })).toBe('json');
  });

  it('falls back to the extension when there is no language (bug 8 map)', () => {
    expect(effectiveFileLanguage('C:\\x\\build.bat', undefined)).toBe('bat');
    expect(effectiveFileLanguage('C:\\x\\main.rs', { content: 'x' })).toBe('rust');
    expect(effectiveFileLanguage('C:\\x\\run.ps1', {})).toBe('powershell');
  });

  it('falls back to plaintext for unknown extensions', () => {
    expect(effectiveFileLanguage('C:\\x\\notes.txt', undefined)).toBe('plaintext');
    expect(effectiveFileLanguage('C:\\x\\README', undefined)).toBe('plaintext');
  });
});

// ── editorConfigForLayout (persist side) ────────────────────────────────────

describe('editorConfigForLayout — file-backed tabs', () => {
  it('persists the chosen language and excludes content (bug 10)', () => {
    const config = editorConfigForLayout(
      { filePath: 'C:\\x\\build.bat' },
      { content: 'echo hi', language: 'python' },
    );
    expect(config).toEqual({ filePath: 'C:\\x\\build.bat', editorLanguage: 'python' });
    expect('editorContent' in config).toBe(false);
  });

  it('persists the extension-derived language when the tab has no state entry', () => {
    // Restored tab the user never touched: the effective (derived) language is
    // still persisted, so the next restore is explicit.
    const config = editorConfigForLayout({ filePath: 'C:\\x\\build.bat' }, undefined);
    expect(config).toEqual({ filePath: 'C:\\x\\build.bat', editorLanguage: 'bat' });
  });

  it('persists plaintext for an unknown extension with no state entry', () => {
    const config = editorConfigForLayout({ filePath: 'C:\\x\\notes.txt' }, undefined);
    expect(config.editorLanguage).toBe('plaintext');
  });

  it('strips a stale legacy editorContent from the config', () => {
    // Legacy/pre-fix layouts carried file content in the config; the save path
    // must drop it (the layout never holds file content).
    const config = editorConfigForLayout(
      { filePath: 'C:\\x\\old.bat', editorContent: 'stale content', editorLanguage: 'bat' },
      undefined,
    );
    expect(config).toEqual({ filePath: 'C:\\x\\old.bat', editorLanguage: 'bat' });
    expect('editorContent' in config).toBe(false);
  });

  it('keeps other config keys (helpText etc.) untouched', () => {
    const config = editorConfigForLayout(
      { filePath: 'C:\\x\\a.rs', note: 'keep me' },
      { language: 'rust' },
    );
    expect(config.note).toBe('keep me');
    expect(config.editorLanguage).toBe('rust');
  });
});

describe('editorConfigForLayout — in-memory tabs (unchanged behaviour)', () => {
  it('persists editorContent + editorLanguage from the state entry', () => {
    const config = editorConfigForLayout(undefined, { content: 'mem', language: 'json' });
    expect(config).toEqual({ editorContent: 'mem', editorLanguage: 'json' });
  });

  it('overwrites a stale editorContent in the config', () => {
    const config = editorConfigForLayout(
      { editorContent: 'old', editorLanguage: 'javascript' },
      { content: 'new', language: 'python' },
    );
    expect(config).toEqual({ editorContent: 'new', editorLanguage: 'python' });
  });

  it('returns undefined when the tab has no state entry (config left untouched)', () => {
    expect(editorConfigForLayout(undefined, undefined)).toBeUndefined();
    expect(editorConfigForLayout({ shellId: 'cmd' }, undefined)).toBeUndefined();
  });
});

// ── editorStateForLayout (restore side) ─────────────────────────────────────

describe('editorStateForLayout — file-backed tabs', () => {
  it('seeds language only — never content (bug 9/10 invariant)', () => {
    const seeded = editorStateForLayout({ filePath: 'C:\\x\\build.bat', editorLanguage: 'python' });
    expect(seeded).toEqual({ language: 'python' });
    expect('content' in seeded).toBe(false);
  });

  it('falls back to the extension when no language was saved', () => {
    // Pre-bug-10 layouts stored only filePath for file-backed tabs.
    const seeded = editorStateForLayout({ filePath: 'C:\\x\\build.bat' });
    expect(seeded).toEqual({ language: 'bat' });
    expect('content' in seeded).toBe(false);
  });

  it('falls back to plaintext for an unknown extension', () => {
    expect(editorStateForLayout({ filePath: 'C:\\x\\notes.txt' })).toEqual({ language: 'plaintext' });
  });

  it('ignores a legacy config that carries both content and filePath', () => {
    // The legacy shape the old applyLayoutJson would have seeded as
    // { content, language } — the content must NOT be seeded (it would skip
    // the mount read and blank the buffer).
    const seeded = editorStateForLayout({
      filePath: 'C:\\x\\old.bat',
      editorContent: 'stale content',
      editorLanguage: 'bat',
    });
    expect(seeded).toEqual({ language: 'bat' });
    expect('content' in seeded).toBe(false);
  });

  it('ignores a legacy config with content but no language', () => {
    const seeded = editorStateForLayout({
      filePath: 'C:\\x\\old.bat',
      editorContent: 'stale content',
    });
    expect(seeded).toEqual({ language: 'bat' });
    expect('content' in seeded).toBe(false);
  });
});

describe('editorStateForLayout — in-memory tabs (unchanged behaviour)', () => {
  it('seeds {content, language} as before', () => {
    expect(editorStateForLayout({ editorContent: 'mem', editorLanguage: 'json' })).toEqual({
      content: 'mem',
      language: 'json',
    });
  });

  it('defaults a content-only config to the javascript language', () => {
    expect(editorStateForLayout({ editorContent: 'mem' })).toEqual({
      content: 'mem',
      language: 'javascript',
    });
  });

  it('defaults a language-only config to empty content', () => {
    expect(editorStateForLayout({ editorLanguage: 'json' })).toEqual({
      content: '',
      language: 'json',
    });
  });

  it('returns undefined for a tab with no editor state', () => {
    expect(editorStateForLayout(undefined)).toBeUndefined();
    expect(editorStateForLayout({})).toBeUndefined();
    expect(editorStateForLayout({ shellId: 'cmd' })).toBeUndefined();
  });
});

// ── real flexlayout Model round-trip ────────────────────────────────────────

describe('layout round-trip through a real flexlayout Model', () => {
  it('persists language and excludes content for file-backed tabs; in-memory keeps both', () => {
    const json = layoutWith([
      {
        type: 'tab', name: 'build.bat', component: 'editor', id: 'editor-1',
        helpText: 'C:\\x\\build.bat', enableRename: false,
        config: { filePath: 'C:\\x\\build.bat' },
      },
      { type: 'tab', name: 'Editor', component: 'editor', id: 'editor-2' },
    ]);
    const editorStates = {
      'editor-1': { content: 'echo hi', language: 'python' },
      'editor-2': { content: 'mem content', language: 'json' },
    };

    // Save: model → JSON → persist transform (what buildLayoutJson does).
    const saved = persistEditorConfigs(Model.fromJson(json).toJson(), editorStates);
    const savedTabs = Object.fromEntries(editorTabsOf(saved).map((t) => [t.id, t.config]));

    expect(savedTabs['editor-1']).toEqual({
      filePath: 'C:\\x\\build.bat',
      editorLanguage: 'python',
    });
    expect('editorContent' in savedTabs['editor-1']).toBe(false);
    expect(savedTabs['editor-2']).toEqual({
      editorContent: 'mem content',
      editorLanguage: 'json',
    });

    // Restore: JSON → model → JSON → seed transform (what applyLayoutJson does).
    const restored = restoreEditorStates(Model.fromJson(saved).toJson());
    expect(restored['editor-1']).toEqual({ language: 'python' });
    expect('content' in restored['editor-1']).toBe(false);
    expect(restored['editor-2']).toEqual({ content: 'mem content', language: 'json' });
  });

  it('a file-backed tab with no state entry still persists its derived language', () => {
    const json = layoutWith([
      {
        type: 'tab', name: 'main.rs', component: 'editor', id: 'editor-1',
        config: { filePath: 'C:\\x\\main.rs' },
      },
    ]);
    const saved = persistEditorConfigs(Model.fromJson(json).toJson(), {});
    expect(editorTabsOf(saved)[0].config).toEqual({
      filePath: 'C:\\x\\main.rs',
      editorLanguage: 'rust',
    });
  });

  it('an in-memory tab with no state entry is left untouched', () => {
    const json = layoutWith([
      { type: 'tab', name: 'Editor', component: 'editor', id: 'editor-1' },
    ]);
    const saved = persistEditorConfigs(Model.fromJson(json).toJson(), {});
    // No config key was added (the pre-bug-10 behaviour for stateless tabs).
    expect('config' in editorTabsOf(saved)[0]).toBe(false);
  });

  it('a legacy config with content + filePath loses its content on save', () => {
    const json = layoutWith([
      {
        type: 'tab', name: 'old.bat', component: 'editor', id: 'editor-1',
        config: { filePath: 'C:\\x\\old.bat', editorContent: 'stale', editorLanguage: 'bat' },
      },
    ]);
    const saved = persistEditorConfigs(Model.fromJson(json).toJson(), {});
    const config = editorTabsOf(saved)[0].config;
    expect(config).toEqual({ filePath: 'C:\\x\\old.bat', editorLanguage: 'bat' });
    expect('editorContent' in config).toBe(false);
    // …and the restore seeds language only.
    expect(editorStateForLayout(config)).toEqual({ language: 'bat' });
  });

  it('the chosen language survives repeated save/restore cycles', () => {
    // Session 1: legacy layout (no editorLanguage) → user picks python.
    let json = layoutWith([
      {
        type: 'tab', name: 'a.bat', component: 'editor', id: 'editor-1',
        config: { filePath: 'C:\\x\\a.bat' },
      },
    ]);
    for (let cycle = 0; cycle < 3; cycle++) {
      const states = restoreEditorStates(Model.fromJson(json).toJson());
      if (cycle === 0) states['editor-1'] = { language: 'python' }; // dropdown change
      json = persistEditorConfigs(Model.fromJson(json).toJson(), states);
    }
    const config = editorTabsOf(Model.fromJson(json).toJson())[0].config;
    expect(config.editorLanguage).toBe('python');
    expect('editorContent' in config).toBe(false);
    // …and the final restore still seeds language only.
    expect(restoreEditorStates(Model.fromJson(json).toJson())['editor-1']).toEqual({
      language: 'python',
    });
  });
});