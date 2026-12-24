// Bug 10: layout persistence for editor tabs (pure, unit-tested).
//
// One rule drives both transforms: a file-backed tab (tab config `filePath`)
// persists its LANGUAGE but never its CONTENT. The content lives in the file
// (R10 write-amplification rule), and seeding it back at restore would skip
// EditorComponent's mount read and clobber the live buffer (bug 9). An
// in-memory tab keeps the pre-bug-10 behaviour: `{editorContent, editorLanguage}`
// are both persisted and restored.
//
// The two transforms are the pure cores of App.jsx's `buildLayoutJson`
// (persist side — `editorConfigForLayout`) and `applyLayoutJson` (restore
// side — `editorStateForLayout`); the extension fallback comes from
// platform/editorLanguage.js (bug 8's map).

import { languageForFileName } from './editorLanguage';

// The language a file-backed tab shows: the chosen/seeded one from
// `editorStates` (dropdown change or open-path seed), else the
// extension-derived one, else plaintext (the editor's default).
export const effectiveFileLanguage = (filePath, editorState) =>
  editorState?.language || languageForFileName(filePath) || 'plaintext';

// The config to persist for an editor tab (`buildLayoutJson` side).
//
// - File-backed: `filePath` kept, `editorLanguage` set to the effective
//   language, and any stale `editorContent` stripped (legacy layouts and
//   pre-fix saves carried it — the layout must never hold file content).
// - In-memory: unchanged — `editorContent` + `editorLanguage` from the state
//   entry. Returns `undefined` when the tab has no state entry, so the caller
//   leaves the config untouched (the pre-bug-10 behaviour).
export const editorConfigForLayout = (config, editorState) => {
  const base = { ...(config || {}) };
  if (base.filePath) {
    base.editorLanguage = effectiveFileLanguage(base.filePath, editorState);
    delete base.editorContent;
    return base;
  }
  if (editorState) {
    base.editorContent = editorState.content;
    base.editorLanguage = editorState.language;
    return base;
  }
  return undefined;
};

// The `editorStates` entry to seed for a restored tab (`applyLayoutJson`
// side), or `undefined` when the tab carries no editor state.
//
// - File-backed: language only — never `content`. The mount read owns the
//   buffer (seeding content would skip it and blank the tab); a legacy
//   config's `editorContent` is ignored, not seeded. Language fallback:
//   saved `editorLanguage`, else the extension, else plaintext.
// - In-memory: `{content, language}` exactly as before the fix.
export const editorStateForLayout = (config) => {
  if (!config) return undefined;
  if (config.filePath) {
    return {
      language: config.editorLanguage || languageForFileName(config.filePath) || 'plaintext',
    };
  }
  if (config.editorContent !== undefined || config.editorLanguage !== undefined) {
    return {
      content: config.editorContent || '',
      language: config.editorLanguage || 'javascript',
    };
  }
  return undefined;
};