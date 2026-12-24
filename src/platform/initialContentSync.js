// Bug 9: the editorStates ↔ editor-component contract (pure, unit-tested).
//
// `editorStates` (App.jsx) is the parent's per-editor snapshot map: it feeds
// `initialContent`/`initialLanguage` to EditorComponent at mount and is the
// source `buildLayoutJson` reads for in-memory tabs. File-backed tabs are
// asymmetric — their content lives in the file (tab config `filePath`), and
// `buildLayoutJson` stores only the path + language (R10 write-amplification
// rule), never the content. A tab restored from the layout has a
// language-only entry here (bug 10). Two pure decisions keep that asymmetry
// from corrupting buffers:
//
// 1. `shouldSyncInitialContent` gates EditorComponent's `initialContent`
//    sync effect. Before the fix, changing the language dropdown on a
//    restored file-backed tab seeded `editorStates[id] = { content: '' }`
//    (the handler's "default content if new"), which fed `initialContent =
//    ''` into the effect and wiped the live buffer + dirty baseline — the
//    file's contents appeared deleted and the unsaved state broke.
// 2. `mergeLanguageState` is the language-change handler's entry merge: it
//    preserves an existing entry's content and never fabricates `content` for
//    a tab that has no content entry (the old `{ content: '' }` default was
//    the clobber's fuel). A restored file-backed tab starts with a
//    language-only entry (bug 10), so changing its language leaves no content
//    for the `initialContent` sync effect to act on.

// Whether the parent's `initialContent` prop should be synced into the
// editor's live buffer.
//
// - File-backed tabs (`filePath` set): never. Their content lives in the
//   file — the useState initializer consumes a pre-read at mount, and the
//   mount read re-reads the file when no pre-read landed by mount — so a
//   later parent change must not overwrite the buffer or re-baseline the
//   dirty state.
// - In-memory tabs: sync when `initialContent` is defined and differs from
//   the current buffer. `initialContent` is their layout-persisted source of
//   truth (e.g. a restored editor whose content arrives after mount).
export const shouldSyncInitialContent = ({ filePath, initialContent, currentContent }) => {
  if (filePath) return false;
  if (initialContent === undefined) return false;
  return initialContent !== currentContent;
};

// The editorStates entry to write when a tab's language changes.
//
// Merges into the existing entry — preserving its `content` (the freshest
// snapshot for in-memory tabs, the pre-read seed for in-session file-backed
// tabs) — and sets `language`. With no existing entry it creates a
// language-only entry: fabricating `content: ''` there (the pre-fix default)
// is what wiped restored file-backed tabs (bug 9).
export const mergeLanguageState = (existingState, language) => ({
  ...(existingState || {}),
  language,
});