import React, { useState, useRef, useEffect } from 'react';
import Editor, { loader } from '@monaco-editor/react';
import * as monaco from 'monaco-editor';
// F18: trim the navigation group (Go to Definition / References / Peek …) from
// Monaco's right-click context menu. Side-effect import — patches
// MenuRegistry.getMenuItems before any editor/menu is built. See the module.
import '../platform/monacoContextMenuTrimPatch.js';
// F22: copy the fab (⋮) menu options into Monaco's right-click context menu.
// Side-effect import registers the five context-menu items (Open / Save /
// Save As / Open File location / Minimap) via monaco.editor.addEditorAction;
// the per-tab callbacks + context key are wired below. See the modules.
import '../platform/editorContextMenuActions.js';
import {
  FILE_BACKED_CONTEXT_KEY,
  registerEditorContext,
  unregisterEditorContext,
} from '../platform/editorContextMenu.js';
import { editor_bg, editor_fg, editor_line_highlight } from '../scss/colors.module.scss';
import { useSettings } from '../hooks/useSettings.jsx';
// F14: external-change detection — pure mtime comparison + poll cadence.
import { isExternallyModified, MTIME_POLL_INTERVAL_MS } from '../platform/fileChangeDetection.js';
// Dirty-buffer (unsaved-changes) tracking — pure buffer-vs-baseline comparison.
import { isBufferDirty, initialDirtyBaseline } from '../platform/dirtyBuffer.js';
// Bug 9: the editorStates ↔ editor-component contract — the `initialContent`
// sync gate that stops a language change from clobbering a restored
// file-backed tab's buffer (pure, unit-tested) — see the module note.
import { shouldSyncInitialContent } from '../platform/initialContentSync.js';
// Bug 11: the editor-mount readiness gate — a restored file-backed tab defers
// its <Editor> mount until the mount read settles, so the initial file load
// never lands on Monaco's undo stack (pure, unit-tested) — see the module.
import { needsInitialFileRead, shouldMountEditor } from '../platform/editorLoading.js';
// F15 reveal tooltip wording is platform-dependent (Explorer on Windows,
// File Manager elsewhere) — platform/explorerPath.js. The visible menu
// label itself ("Open File location") is neutral and unchanged.
import { revealFileLabel } from '../platform/explorerPath.js';
// Bug 11: placeholder text — the file name from a path (shared with the drop path).
import { fileBaseName } from '../platform/fileDrop.js';
// F9: file extension → Monaco language id (shared with App's file-open paths).
// Bug 8: `editorLanguageOptions` feeds the dropdown so every id the map can
// produce is selectable; `languageForFileName` resolves a path's language.
import { editorLanguageOptions, languageForFileName } from '../platform/editorLanguage.js';

// Provide a no-op blob worker so Monaco can "create" workers without erroring.
// In Electron + Vite dev mode, the real worker bundles are served as HTML (404),
// causing Monaco to emit Worker error events. A no-op blob worker accepts the
// connection silently; Monaco gracefully degrades to main-thread processing.
const _noopWorkerUrl = URL.createObjectURL(new Blob([''], { type: 'application/javascript' }));
self.MonacoEnvironment = {
  getWorker: () => new Worker(_noopWorkerUrl),
};

// Use locally bundled monaco-editor instead of CDN to avoid AMD loader conflicts
// with fortune-sheet's numeral.js (which detects window.define.amd and then clashes).
loader.config({ monaco });

// F9: file extension → Monaco language id lives in platform/editorLanguage.js
// (shared with App's file-open paths). Unknown extensions open as plaintext;
// the dropdown below can override. Bug 10: the override is persisted — App.jsx
// stores the effective language as `config.editorLanguage` for file-backed
// tabs (content stays out of the layout) and seeds it back as `initialLanguage`
// on restore, so the choice survives restarts; with no saved language the
// extension decides (bug 8's map).
// Bug 8: the dropdown is built from `editorLanguageOptions()`, which appends
// every id the extension map can produce to the curated base list, so a
// restored language (e.g. `bat` for a .bat tab) is always a selectable option.
const EDITOR_LANGUAGES = editorLanguageOptions();

const WELCOME_CONTENT = '// Welcome to FlexClaude Terminal Editor\n// Start typing your code here...\n\nfunction hello() {\n  console.log("Hello, World!");\n}\n\nhello();';

const EditorComponent = ({
  editorId,
  registerFocusable,
  unregisterFocusable,
  initialContent,
  onContentChange,
  initialLanguage,
  onLanguageChange,
  // F9: file-backed tab — path bound at open time (tab config `filePath`);
  // content lives in the file, not the layout JSON (R10).
  filePath,
  registerSaveHandler,
  // F9: floating-control actions (App.jsx owns the dialogs/model).
  onOpenFile,
  onSaveAs,
  // F14: external-change detection — App.jsx owns the tab star + the
  // close-time confirmation; this component reports the flag (true when the
  // bound file's mtime diverges from the recorded baseline, false otherwise).
  onExternalChange,
  // Dirty-buffer (unsaved-changes) tracking — App.jsx owns the tab star + the
  // close-time confirmation; this component reports the dirty state (true when
  // the live buffer differs from the load/save baseline, false otherwise).
  onDirtyChange
}) => {
  const [code, setCode] = useState(initialContent !== undefined ? initialContent : (filePath ? '' : WELCOME_CONTENT));
  const [language, setLanguage] = useState(initialLanguage || 'javascript');
  // Bug 11: has the tab's initial content settled? A restored file-backed tab
  // (filePath set, no pre-read `initialContent`) starts false and defers its
  // <Editor> mount until the mount read below resolves: @monaco-editor/react
  // applies a post-mount `value` change via executeEdits + pushUndoStop (an
  // undoable edit), so mounting empty first would put the initial file load on
  // the undo stack — Ctrl+Z after launch cleared the buffer and broke the
  // dirty state. Seeded true when no initial read is required (in-memory tab,
  // or pre-read content), which also keeps a later Save As rebind from
  // unmounting a live editor. See platform/editorLoading.js.
  const [initialReadDone, setInitialReadDone] = useState(
    () => !needsInitialFileRead({ filePath, initialContent })
  );
  // F21: Monaco readiness. `onMount` fires outside React's render cycle (the
  // loader resolves asynchronously), so the focus-manager registration effect
  // below needs this state to re-run once the editor instance exists —
  // otherwise a newly created editor would only register on a later unrelated
  // re-render, and its pending "focus me" request (App.jsx) could fire late
  // and steal focus from whatever the user opened in the meantime.
  const [isEditorReady, setIsEditorReady] = useState(false);
  // Minimap visibility is a persisted setting (mirrors `Settings` in
  // settings.rs); default on, matching Monaco's own default.
  const { settings, applyPatch } = useSettings();
  const minimapEnabled = settings.editorMinimap !== false;
  const editorRef = useRef(null);
  // F22: per-editor context key "flexclaudeFileBacked" — drives the "Open File
  // location (if applicable)" context-menu item (hidden for in-memory tabs).
  // Created on the Monaco instance in the effect below; kept in a ref so the
  // filePath-change effect can update it without re-creating it.
  const fileBackedKeyRef = useRef(null);
  // Tab-click focus fix: the component's root DOM node, registered with the
  // focus manager so focusComponent can detect "already focused" (root
  // contains document.activeElement) and no-op when this tab is clicked again.
  // editorRef holds the Monaco *instance* (not a DOM node), so a separate ref
  // on the container div is needed for the containment check.
  const containerRef = useRef(null);
  const codeRef = useRef(code);
  const initialLanguageRef = useRef(initialLanguage);
  // F9: round file-actions button — expands upward; collapses on outside
  // click or when the round button is toggled again.
  const [fileMenuOpen, setFileMenuOpen] = useState(false);
  const fileMenuRef = useRef(null);
  // F14: the bound file's mtime (ms since epoch) when the buffer was loaded
  // from disk, or re-recorded after the app's own Save wrote it. The poll
  // below compares the file's current mtime against this baseline; a
  // difference means the file changed on disk (external change). null until
  // the first stat resolves.
  const baselineMtimeRef = useRef(null);
  // Dirty-buffer (unsaved-changes) tracking. `baselineContentRef` holds the
  // content the buffer was loaded from / last saved to; the tab is dirty when
  // the live buffer differs from it (exact comparison — undoing back to the
  // original clears the flag). File-backed tabs only: null until the file
  // content is known (pre-read path seeds it from `initialContent`; the
  // restore read seeds it on resolve). In-memory editors never seed a
  // baseline — their content auto-persists to the layout, so there is no
  // unsaved state to track (see `initialDirtyBaseline`).
  const baselineContentRef = useRef(initialDirtyBaseline(filePath, initialContent));
  // Last dirty value reported up to App.jsx — `reportDirty` only fires on a
  // transition so a keystroke-per-change stream does not churn the parent.
  const lastDirtyReportedRef = useRef(false);
  // Previous `filePath` — the Save As rebind effect below fires only on an
  // actual change (not on mount), so it never clobbers the initial baseline.
  const prevFilePathRef = useRef(filePath);

  // Report a dirty-state transition up to App.jsx (tab star + close prompt).
  // No-op when the value is unchanged from the last report.
  const reportDirty = (isDirty) => {
    if (isDirty !== lastDirtyReportedRef.current) {
      lastDirtyReportedRef.current = isDirty;
      onDirtyChange?.(editorId, isDirty);
    }
  };

  useEffect(() => {
    if (!fileMenuOpen) return undefined;
    const onDocMouseDown = (e) => {
      if (fileMenuRef.current && !fileMenuRef.current.contains(e.target)) {
        setFileMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocMouseDown, true);
    return () => document.removeEventListener('mousedown', onDocMouseDown, true);
  }, [fileMenuOpen]);

  useEffect(() => {
    codeRef.current = code;
  }, [code]);

  // Effect to update code when initialContent changes (e.g. loading from store after component is already mounted).
  // Bug 9: file-backed tabs never sync — their content lives in the file,
  // not in the parent's `editorStates`. The useState initializer consumes a
  // pre-read at mount, and the mount read below re-reads the file when no
  // pre-read landed by mount, so a later `initialContent` change must not
  // overwrite the live buffer or re-baseline the dirty state. Before the
  // fix, changing the language dropdown on a restored file-backed tab seeded
  // `editorStates[id] = { content: '' }` (App.jsx), which fed `initialContent
  // = ''` into this effect and wiped the buffer + baseline. In-memory tabs
  // keep syncing: `initialContent` is their layout-persisted source of truth.
  // See platform/initialContentSync.js.
  useEffect(() => {
    if (!shouldSyncInitialContent({ filePath, initialContent, currentContent: code })) return;
    setCode(initialContent);
    // Keep `codeRef` in sync immediately: effects that baseline the dirty
    // state from `codeRef` (e.g. the Save-As rebind below) must see the new
    // content in the same commit, not a stale ref.
    codeRef.current = initialContent;
  }, [initialContent]);

  useEffect(() => {
    if (initialLanguage && initialLanguage !== language) {
      setLanguage(initialLanguage);
    }
  }, [initialLanguage]);

  // F9: file-backed tab load — runs once (mount). `initialContent !==
  // undefined` means App.jsx pre-read the file on the open-file path — skip
  // the re-read; on app start (restore from layout) it reads here. Later
  // `filePath` changes (Save As binding) must NOT re-read: the in-memory
  // buffer is the source of truth.
  // Bug 11: when this read owns the buffer (restored tab), it also flips
  // `initialReadDone` on settle — success or failure — so the deferred
  // <Editor> mount starts from the disk content instead of being populated by
  // a later `value` prop change (an undoable edit).
  const loadedRef = useRef(initialContent !== undefined);
  useEffect(() => {
    if (!filePath || loadedRef.current) return;
    let cancelled = false;
    (async () => {
      loadedRef.current = true;
      if (initialContent === undefined) {
        let res;
        try {
          res = await window.electronAPI.readTextFile(filePath);
        } catch (err) {
          // A thrown IPC error is a read failure too: log it and still mark
          // the tab ready so the editor mounts (empty) instead of hanging on
          // the bug-11 placeholder.
          if (!cancelled) {
            console.error('F9: cannot read', filePath, err);
            setInitialReadDone(true);
          }
          return;
        }
        if (cancelled) return;
        if (res?.success) {
          setCode(res.content ?? '');
          // Dirty baseline: the freshly-read file content is what the buffer
          // started from, so the tab is clean until the user edits.
          baselineContentRef.current = res.content ?? '';
        } else {
          console.error('F9: cannot read', filePath, res?.error);
        }
        // Success or failure: the initial content has settled — mount the
        // editor now (empty on failure, matching the pre-fix behaviour). The
        // setCode above and this flip batch into one render, so the
        // <Editor>'s first render already carries the disk content as
        // `value` — the model starts from the file, no undoable load entry.
        setInitialReadDone(true);
      }
    })();
    return () => {
      cancelled = true;
    };
    // `initialContent` is deliberately not a dep: it is only consulted for
    // the mount-time decision above (the pre-read content must not bounce).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filePath]);

  // Bug 8: the syntax language of a file-backed tab comes from its file
  // extension (EXT_LANGUAGE_MAP via `languageForFileName`), applied once per
  // mount — including when the read above is skipped because App.jsx pre-read
  // the content (Open dialog / native drag-drop), which previously left the
  // tab on the 'javascript' default. Mount-only on purpose: a Save As rebind
  // must not re-derive (the tab keeps the language it already shows), matching
  // the pre-bug-8 behaviour. An explicit `initialLanguage` wins; an unknown
  // extension falls back to plaintext, the editor's default.
  // Bug 10: `initialLanguage` now carries the persisted choice — App.jsx seeds
  // it from `config.editorLanguage` on restore (language-only entry, no
  // content) or from the extension when the file is opened — so a restored tab
  // starts with the language the user last chose instead of re-deriving it.
  useEffect(() => {
    if (!filePath) return;
    setLanguage(initialLanguageRef.current || languageForFileName(filePath) || 'plaintext');
    // `filePath` / `initialLanguageRef` are mount-time inputs only — see above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Dirty: Save As rebinds the tab to a new file (`filePath` changes) after
  // App.jsx has written the current buffer there, so the buffer is clean
  // against the new file. Re-baseline and clear the flag. Fires only on an
  // actual change (prevFilePathRef guard) — never on mount, so it cannot
  // clobber the initial baseline set from `initialContent` / the restore read.
  useEffect(() => {
    if (prevFilePathRef.current === filePath) return;
    prevFilePathRef.current = filePath;
    if (filePath) {
      baselineContentRef.current = codeRef.current;
      reportDirty(false);
    }
    // `reportDirty`/`codeRef` are stable-enough (refs + a stable callback);
    // `filePath` is the only meaningful dep.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filePath]);

  // F14: external-change detection for file-backed tabs. On mount (and again
  // whenever `filePath` changes — the Save As binding) record the file's
  // current mtime as the baseline, then poll it: a mtime that diverges from
  // the baseline means the file changed on disk after the buffer was loaded,
  // so report the flag up (App.jsx shows the tab star + confirms before
  // closing). The app's own Save re-records the baseline (see `saveFile`) so
  // its write never reads as an external change. A failed stat (file deleted /
  // unreadable) is "unknown" and never flags. Re-runs only on `filePath` /
  // `editorId` / callback identity — `onExternalChange` is a stable useCallback
  // in App.jsx, so this does not restart on unrelated re-renders.
  useEffect(() => {
    if (!filePath) return undefined;
    let cancelled = false;
    let timer = null;
    (async () => {
      // Baseline for this path (fresh open or Save As rebind): the file as it
      // is right now is the buffer's source of truth, so no flag yet.
      const base = await window.electronAPI.getFileMtime(filePath);
      if (cancelled) return;
      if (base?.success) {
        baselineMtimeRef.current = base.mtimeMs;
        onExternalChange?.(editorId, false);
      }
      timer = setInterval(async () => {
        const res = await window.electronAPI.getFileMtime(filePath);
        if (cancelled) return;
        if (!res?.success) return; // unknown → leave the flag as-is
        onExternalChange?.(editorId, isExternallyModified(baselineMtimeRef.current, res.mtimeMs));
      }, MTIME_POLL_INTERVAL_MS);
    })();
    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
    };
  }, [filePath, editorId, onExternalChange]);

  // F9: write the current buffer back to the file (Save button / Ctrl+S).
  const saveFile = async () => {
    const res = await window.electronAPI.writeTextFile(filePath, codeRef.current);
    if (!res?.success) {
      console.error('F9: cannot save', filePath, res?.error);
      return;
    }
    // F14: re-record the baseline after the app's own write so it does not
    // read as an external change on the next poll, and clear the star — the
    // buffer and the file are identical again.
    const mtime = await window.electronAPI.getFileMtime(filePath);
    if (mtime?.success) {
      baselineMtimeRef.current = mtime.mtimeMs;
    }
    onExternalChange?.(editorId, false);
    // Dirty: the buffer was just written to the file, so it is the new
    // baseline — the tab is clean until the next edit.
    baselineContentRef.current = codeRef.current;
    reportDirty(false);
  };

  // F15: reveal the bound file in the OS file manager ("Open File location"
  // menu item). File-backed tabs only — the item is not rendered for plain
  // in-memory tabs, so `filePath` is always set here.
  const handleRevealFile = async () => {
    const res = await window.electronAPI.revealFileInExplorer(filePath);
    if (!res?.success) {
      console.error('F15: cannot reveal', filePath, res?.error);
    }
  };

  // Ctrl+S path — App.jsx looks the handler up by editor id for any editor
  // tab. File-backed: write the buffer back to the file. Plain in-memory:
  // hand the freshest buffer (codeRef) to the Save As flow. It closes over
  // `codeRef`, so it always saves the latest content without re-registering
  // per keystroke.
  useEffect(() => {
    if (!registerSaveHandler) return undefined;
    const handler = filePath
      ? saveFile
      : () => onSaveAs?.(editorId, codeRef.current);
    registerSaveHandler(editorId, handler);
    return () => registerSaveHandler(editorId, null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filePath, editorId, registerSaveHandler, onSaveAs]);

  // F22: context-menu wiring for this editor tab.
  //
  // (a) "Open File location (if applicable)" — a per-editor context key that
  //     tracks whether the tab is bound to a file. Monaco evaluates the menu
  //     item's `when` against the editor's scoped context-key service (the
  //     same service `editor.createContextKey` writes to), so the item hides
  //     for plain in-memory tabs — mirroring the fab menu, which only renders
  //     the button when `filePath` is set. Created once, updated on rebind.
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor || !isEditorReady) return undefined;
    if (!fileBackedKeyRef.current) {
      fileBackedKeyRef.current = editor.createContextKey(FILE_BACKED_CONTEXT_KEY, false);
    }
    fileBackedKeyRef.current.set(!!filePath);
  }, [isEditorReady, filePath]);

  // (b) Save / Save As / Open File location — per-tab callbacks registered in
  //     the platform registry, keyed by the Monaco editor instance. The
  //     registered commands receive the focused editor (Monaco's own
  //     Cut/Copy items resolve it the same way) and look the callbacks up.
  //     Re-registered when the bound file changes (Save As rebind) so the
  //     closures stay fresh; `handleSave`/`handleRevealFile` close over
  //     `filePath` + refs, so this is the only dep that matters.
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor || !isEditorReady) return undefined;
    registerEditorContext(editor, {
      save: () => handleSave(),
      saveAs: () => onSaveAs?.(editorId, codeRef.current),
      reveal: () => handleRevealFile(),
    });
    return () => unregisterEditorContext(editor);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isEditorReady, editorId, filePath, onSaveAs]);

  const handleEditorDidMount = (editor, monaco) => {
    editorRef.current = editor;
    // F21: signal readiness so the focus-manager registration effect re-runs
    // now that `editorRef.current` is set (see the state declaration above).
    setIsEditorReady(true);
    
    // Set up the dark theme
    monaco.editor.defineTheme('vs-dark-custom', {
      base: 'vs-dark',
      inherit: true,
      rules: [],
      colors: {
        'editor.background': editor_bg,
        'editor.foreground': editor_fg,
        'editorCursor.foreground': '#ffffff',
        'editor.lineHighlightBackground': editor_line_highlight,
        'editor.selectionBackground': editor_line_highlight,
        'editor.inactiveSelectionBackground': '#3a3d41'
      }
    });
    
    monaco.editor.setTheme('vs-dark-custom');
    
    // Set up auto-resize
    const resizeEditor = () => {
      editor.layout();
    };
    
    window.addEventListener('resize', resizeEditor);
    
    // Clean up event listener
    return () => {
      window.removeEventListener('resize', resizeEditor);
    };
  };

  const handleEditorChange = (value) => {
    const newCode = value || '';
    setCode(newCode);
    if (onContentChange) {
      onContentChange(editorId, newCode);
    }
    // Dirty tracking: file-backed tabs only. In-memory editors (top-bar
    // created, never opened from a file) never report — their content is
    // auto-saved to the layout on every keystroke, so there is no unsaved
    // state. Gating on `filePath` (not on a non-null baseline) matters after
    // a restart: a restored in-memory editor's content round-trips through
    // `initialContent`, and that must not turn its edits into a dirty flag.
    // For file-backed tabs a null baseline (pre-read) makes `isBufferDirty`
    // return false, so nothing is reported until the file content is known.
    if (filePath) {
      reportDirty(isBufferDirty(baselineContentRef.current, newCode));
    }
  };

  const handleLanguageChange = (newLanguage) => {
    setLanguage(newLanguage);
    if (onLanguageChange) {
      onLanguageChange(editorId, newLanguage);
    }
  };

  const handleMinimapToggle = () => {
    applyPatch({ editorMinimap: !minimapEnabled });
  };

  // F9: Save button — file-backed tab writes back; a plain in-memory tab
  // falls into the Save As flow (App owns the dialog and the path binding).
  const handleSave = () => {
    if (filePath) {
      saveFile();
    } else {
      onSaveAs?.(editorId, codeRef.current);
    }
  };

  // Handle layout changes by triggering editor resize
  useEffect(() => {
    const handleLayoutResize = () => {
      setTimeout(() => {
        if (editorRef.current) {
          editorRef.current.layout();
        }
      }, 100);
    };

    window.addEventListener('resize', handleLayoutResize);
    
    // Also trigger on component mount
    handleLayoutResize();

    return () => {
      window.removeEventListener('resize', handleLayoutResize);    };
  }, []);

  // Register/unregister with focus manager
  // (F21: `isEditorReady` — not `editorRef.current` — is the dep that makes
  // this effect re-run once Monaco has created the instance; a ref change
  // alone never re-renders.)
  useEffect(() => {
    if (registerFocusable && editorRef.current) {
      const focusFunction = () => {
        if (editorRef.current) {
          editorRef.current.focus();
        }
      };
      
      // 4th arg (tab-click focus fix): the container ref, so focusComponent can
      // detect "already focused" and no-op when this tab is clicked again.
      registerFocusable(editorId, focusFunction, 'editor', containerRef);
      
      return () => {
        if (unregisterFocusable) {
          unregisterFocusable(editorId);
        }
      };
    }
  }, [editorId, registerFocusable, unregisterFocusable, isEditorReady]);

  // Bug 8: the option list lives in `EDITOR_LANGUAGES` (module scope, built
  // from `editorLanguageOptions()`) so it is computed once and always contains
  // every language id the extension map can produce.

  return (
    <div className="editor-container" ref={containerRef}>
     
      <div className="editor-wrapper">
        {shouldMountEditor({ filePath, initialContent, initialReadDone }) ? (
          <Editor
            height="100%"
            language={language}
            value={code}
            onChange={handleEditorChange}
            onMount={handleEditorDidMount}
            theme="vs-dark-custom"
            options={{
              fontSize: 14,
              fontFamily: 'Consolas, "Courier New", monospace',
              minimap: { enabled: minimapEnabled },
              scrollBeyondLastLine: false,
              automaticLayout: true,
              wordWrap: 'on',
              lineNumbers: 'on',
              folding: true,
              renderLineHighlight: 'all',
              selectOnLineNumbers: true,
              roundedSelection: false,
              readOnly: false,
              cursorStyle: 'line'
            }}
          />
        ) : (
          // Bug 11: placeholder while the restored file-backed tab's initial
          // read is in flight. Mounting <Editor> empty first would let the
          // read's setCode() change the `value` prop, which @monaco-editor/react
          // applies via executeEdits + pushUndoStop — an undoable edit that
          // Ctrl+Z after launch would undo (clearing the buffer and breaking
          // the dirty state). See platform/editorLoading.js.
          <div
            className="editor-loading-placeholder"
            style={{
              padding: '12px 16px',
              color: 'var(--text-secondary, #969696)',
              fontSize: 13,
              userSelect: 'none',
            }}
          >
            Loading {fileBaseName(filePath)}…
          </div>
        )}
      </div>
      {/* Floating controls pinned bottom-left over the editor: a round
          file-actions button that expands upward (Open / Save / Save As,
          collapses on outside click or toggle) + language selector +
          minimap toggle. */}
      <div className="editor-floating-controls">
        <div className="editor-fab" ref={fileMenuRef}>
          {fileMenuOpen && (
            <div className="editor-fab-menu" role="menu">
              <button
                type="button"
                className="editor-action-btn"
                role="menuitem"
                onClick={() => {
                  setFileMenuOpen(false);
                  onOpenFile?.();
                }}
                title="Open file in a new editor tab (Ctrl+O)"
              >
                Open
              </button>
              <button
                type="button"
                className="editor-action-btn"
                role="menuitem"
                onClick={() => {
                  setFileMenuOpen(false);
                  handleSave();
                }}
                title={filePath ? `Save ${filePath} (Ctrl+S)` : 'Save file… (Ctrl+S)'}
              >
                Save
              </button>
              <button
                type="button"
                className="editor-action-btn"
                role="menuitem"
                onClick={() => {
                  setFileMenuOpen(false);
                  onSaveAs?.(editorId, codeRef.current);
                }}
                title="Save a copy to a file…"
              >
                Save As
              </button>
              {/* F15: file-backed tabs only — plain in-memory tabs have no
                  file to reveal. */}
              {filePath && (
                <button
                  type="button"
                  className="editor-action-btn"
                  role="menuitem"
                  onClick={() => {
                    setFileMenuOpen(false);
                    handleRevealFile();
                  }}
                  title={revealFileLabel(filePath)}
                >
                  Open File location
                </button>
              )}
              <button
                type="button"
                className={`editor-action-btn${minimapEnabled ? ' is-on' : ''}`}
                role="menuitem"
                aria-pressed={minimapEnabled}
                onClick={() => {
                  setFileMenuOpen(false);
                  handleMinimapToggle();
                }}
                title={minimapEnabled ? 'Hide minimap' : 'Show minimap'}
              >
                Minimap
              </button>
            </div>
          )}
          <button
            type="button"
            className={`editor-fab-toggle${fileMenuOpen ? ' is-open' : ''}`}
            onClick={() => setFileMenuOpen((v) => !v)}
            aria-haspopup="menu"
            aria-expanded={fileMenuOpen}
            aria-label="File actions"
            title="File actions"
          >
            ⋮
          </button>
        </div>
      </div>
      {/* Language dropdown pinned bottom-right (moved out of the bottom-left
          cluster so the file-actions menu has the whole corner to itself). */}
      <div className="editor-lang-controls">
        <select
          value={language}
          onChange={(e) => handleLanguageChange(e.target.value)}
          className="language-selector"
          aria-label="Language"
          title="Language"
        >
          {EDITOR_LANGUAGES.map(lang => (
            <option key={lang} value={lang}>
              {lang.charAt(0).toUpperCase() + lang.slice(1)}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
};

export default EditorComponent;
