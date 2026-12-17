import React, { useState, useRef, useEffect } from 'react';
import Editor, { loader } from '@monaco-editor/react';
import * as monaco from 'monaco-editor';
// F18: trim the navigation group (Go to Definition / References / Peek …) from
// Monaco's right-click context menu. Side-effect import — patches
// MenuRegistry.getMenuItems before any editor/menu is built. See the module.
import '../platform/monacoContextMenuTrimPatch.js';
import { editor_bg, editor_fg, editor_line_highlight } from '../scss/colors.module.scss';
import { useSettings } from '../hooks/useSettings.jsx';
// F14: external-change detection — pure mtime comparison + poll cadence.
import { isExternallyModified, MTIME_POLL_INTERVAL_MS } from '../platform/fileChangeDetection.js';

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

// F9: file extension → Monaco language id for file-backed tabs. Unknown
// extensions open as plaintext; the dropdown below can override for the
// session (file-backed tabs persist nothing but the path — the extension
// decides the language on every load).
const EXT_LANGUAGE_MAP = {
  rs: 'rust',
  js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'javascript',
  ts: 'typescript', tsx: 'typescript',
  json: 'json', md: 'markdown', markdown: 'markdown',
  py: 'python', toml: 'ini', ini: 'ini', cfg: 'ini',
  yaml: 'yaml', yml: 'yaml',
  html: 'html', htm: 'html', css: 'css', scss: 'scss',
  xml: 'xml', sql: 'sql', php: 'php', go: 'go', java: 'java',
  c: 'c', h: 'c', cpp: 'cpp', cxx: 'cpp', cc: 'cpp', hpp: 'cpp',
  cs: 'csharp', sh: 'shell', bash: 'shell', ps1: 'shell',
};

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
  onExternalChange
}) => {
  const [code, setCode] = useState(initialContent !== undefined ? initialContent : (filePath ? '' : WELCOME_CONTENT));
  const [language, setLanguage] = useState(initialLanguage || 'javascript');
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

  // Effect to update code when initialContent changes (e.g. loading from store after component is already mounted)
  useEffect(() => {
    if (initialContent !== undefined && initialContent !== code) {
      setCode(initialContent);
    }
  }, [initialContent]);

  useEffect(() => {
    if (initialLanguage && initialLanguage !== language) {
      setLanguage(initialLanguage);
    }
  }, [initialLanguage]);

  // F9: file-backed tab load — runs once (mount). `initialContent !==
  // undefined` means App.jsx pre-read the file on the open-file path — skip
  // the re-read; on app start (restore from layout) it reads here. Language:
  // extension map, else plaintext. Later `filePath` changes (Save As
  // binding) must NOT re-read: the in-memory buffer is the source of truth.
  const loadedRef = useRef(initialContent !== undefined);
  useEffect(() => {
    if (!filePath || loadedRef.current) return;
    let cancelled = false;
    (async () => {
      loadedRef.current = true;
      if (initialContent === undefined) {
        const res = await window.electronAPI.readTextFile(filePath);
        if (cancelled) return;
        if (res?.success) {
          setCode(res.content ?? '');
        } else {
          console.error('F9: cannot read', filePath, res?.error);
        }
      }
      const ext = filePath.split('.').pop()?.toLowerCase() ?? '';
      setLanguage(initialLanguageRef.current || EXT_LANGUAGE_MAP[ext] || 'plaintext');
    })();
    return () => {
      cancelled = true;
    };
    // `initialContent` is deliberately not a dep: it is only consulted for
    // the mount-time decision above (the pre-read content must not bounce).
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
  };

  // F15: reveal the bound file in Windows Explorer ("Open File location"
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
      
      registerFocusable(editorId, focusFunction, 'editor');
      
      return () => {
        if (unregisterFocusable) {
          unregisterFocusable(editorId);
        }
      };
    }
  }, [editorId, registerFocusable, unregisterFocusable, isEditorReady]);

  const languages = [
    'javascript', 'typescript', 'python', 'java', 'csharp', 'cpp', 'c',
    'html', 'css', 'json', 'xml', 'markdown', 'sql', 'php', 'go', 'rust',
    // F9: values the extension map can produce, so the dropdown shows them.
    'plaintext', 'ini', 'yaml', 'shell', 'scss',
  ];

  return (
    <div className="editor-container">
     
      <div className="editor-wrapper">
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
                  title={`Reveal ${filePath} in Explorer`}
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
          {languages.map(lang => (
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
