import React, { useState, useRef, useEffect } from 'react';
import Editor, { loader } from '@monaco-editor/react';
import * as monaco from 'monaco-editor';
import { editor_bg, editor_fg, editor_line_highlight } from '../scss/colors.module.scss';
import { useSettings } from '../hooks/useSettings.jsx';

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
  onSaveAs
}) => {
  const [code, setCode] = useState(initialContent !== undefined ? initialContent : (filePath ? '' : WELCOME_CONTENT));
  const [language, setLanguage] = useState(initialLanguage || 'javascript');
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

  // F9: write the current buffer back to the file (Save button / Ctrl+S).
  const saveFile = async () => {
    const res = await window.electronAPI.writeTextFile(filePath, codeRef.current);
    if (!res?.success) {
      console.error('F9: cannot save', filePath, res?.error);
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
  }, [editorId, registerFocusable, unregisterFocusable, editorRef.current]);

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
