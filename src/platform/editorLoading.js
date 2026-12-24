// Bug 11: when a file-backed editor tab may mount its <Editor> (pure,
// unit-tested).
//
// @monaco-editor/react applies a `value` prop change *after* mount via
// `editor.executeEdits("", [full-range replace])` + `editor.pushUndoStop()`
// (node_modules/@monaco-editor/react/dist/index.mjs, the Editor's value
// effect) — an **undoable** edit. A restored file-backed tab used to mount
// <Editor value=""> immediately (App.jsx seeds a language-only editorStates
// entry on restore — bug 10 — so `initialContent` is undefined) and let the
// mount read's `setCode(res.content)` change the prop afterwards. The initial
// file load therefore landed on Monaco's undo stack as an "empty → file"
// entry: Ctrl+Z after launch undid the whole load (buffer cleared) and the
// dirty baseline (still the file content) no longer matched the buffer, so
// the unsaved-changes state broke too.
//
// The fix: defer the <Editor> mount until the tab's initial content is in
// hand, so the model's *initial* value is the disk content — there is no
// undoable "empty → file" entry, and undo stays user-only. These two pure
// decisions are the component's mount gate:
//
// 1. `needsInitialFileRead` — evaluated once at first render: does this tab
//    start without content and therefore have to wait for its file read?
// 2. `shouldMountEditor` — the per-render gate: mount now, or show the
//    placeholder while the read is in flight.

// Whether a tab's FIRST mount must wait for its file content before mounting
// <Editor>. True only for a file-backed tab that starts without pre-read
// content — the layout-restore path: App.jsx seeds a language-only
// `editorStates` entry there (bug 10), so `initialContent` is undefined and
// EditorComponent's mount read owns the buffer. The Open-dialog / drag-drop
// path pre-reads and passes `initialContent` (the component skips its own
// read), and in-memory tabs have no file at all — both mount immediately.
//
// Evaluated once per component instance (first render): a tab that starts
// mounted (in-memory, or pre-read) is never unmounted later — e.g. a Save As
// rebind (`filePath` appears after mount) must not tear down a live editor.
export const needsInitialFileRead = ({ filePath, initialContent }) =>
  Boolean(filePath) && initialContent === undefined;

// Whether <Editor> should mount now.
//
// - In-memory tab (no `filePath`): always — there is no read to wait for.
// - Pre-read content (`initialContent` defined — Open dialog / drag-drop):
//   yes — the content is already in hand at mount.
// - Restored file-backed tab: only once the mount read has settled
//   (`initialReadDone`), success or failure. On failure the editor mounts
//   empty, matching the pre-fix behaviour (the read error is logged; the user
//   can still type / Save As). `initialReadDone` is seeded true when no
//   initial read is required, which is also what keeps a Save As rebind on an
//   already-mounted in-memory tab from unmounting the editor.
export const shouldMountEditor = ({ filePath, initialContent, initialReadDone }) => {
  if (!filePath) return true;
  if (initialContent !== undefined) return true;
  return initialReadDone;
};