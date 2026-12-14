import React, { useState, useRef, useEffect, useCallback, lazy, Suspense } from 'react';
import { listen } from '@tauri-apps/api/event';
import { open as openNativeDialog, save as saveNativeDialog } from '@tauri-apps/plugin-dialog';
import { Layout, Model, TabNode, Actions, DockLocation } from 'flexlayout-react';
import { useFocusManager } from './hooks/useFocusManager.js';
import { useSettings } from './hooks/useSettings.jsx';
import { matchesBinding } from './platform/shortcuts';
import {
  terminalTabBaseName,
  nextFreeSuffixedName,
  capitalizeGenericTabName,
} from './platform/tabNaming';
// F5: tiny, always-mountable; imported directly (not lazy) so a toast can
// appear the instant a PTY exits.
import ToastStack, { MAX_TOASTS } from './components/ToastStack.jsx';
import './scss/style.scss';

const TerminalComponent = lazy(() => import('./components/TerminalComponent.jsx'));
const EditorComponent = lazy(() => import('./components/EditorComponent.jsx'));
const SpreadsheetComponent = lazy(() => import('./components/SpreadsheetComponent.jsx'));
const TopBar = lazy(() => import('./components/TopBar.jsx'));
const SettingsModal = lazy(() => import('./components/SettingsModal.jsx'));
const CommandPalette = lazy(() => import('./components/CommandPalette.jsx'));

// Global FlexLayout options the app runs with (plan §1.8.4 / roadmap P6).
// Hoisted out of `defaultJson` so the save path can re-apply them: FlexLayout
// serializes only global options that differ from its own library defaults,
// so a model built from these values writes an empty `global: {}` — and on
// the next load `Model.fromJson` resets every option to the library default,
// silently dropping the app's choices. `withGlobalOptions` below merges them
// back in on every save.
const DEFAULT_GLOBAL_OPTIONS = {
  tabEnableClose: true,
  tabEnableRename: true,
  tabSetEnableClose: false,
  tabSetEnableDrop: true,
  tabSetEnableDrag: true,
  tabSetEnableRename: false,
  borderEnableDrop: true,
};

const withGlobalOptions = (json) => ({
  ...json,
  global: { ...DEFAULT_GLOBAL_OPTIONS, ...(json?.global ?? {}) },
});

const normalizeSpreadsheetData = (rawData) => {
  if (!Array.isArray(rawData) || rawData.length === 0) {
    return [{ name: 'Sheet1' }];
  }

  return rawData.map((sheet, index) => ({
    ...sheet,
    name: sheet?.name || `Sheet${index + 1}`,
    data: Array.isArray(sheet?.data) ? sheet.data : [],
  }));
};

const App = () => {
  const { settings, applyLocalPatch } = useSettings();
  const layoutRef = useRef(null);
  const [terminalCounter, setTerminalCounter] = useState(1);
  const [editorCounter, setEditorCounter] = useState(1);
  const [spreadsheetCounter, setSpreadsheetCounter] = useState(1);
  const [currentDragData, setCurrentDragData] = useState(null);
  const currentShellDragIdRef = useRef(null); // Stores shell ID during drag (getData() is restricted during dragover)
  const spreadsheetStatesRef = useRef({});
  // Unified tab naming: shell id → profile name map (built-ins + custom F11
  // profiles) so `nextTerminalTabName` can name custom-shell tabs after the
  // profile ("Git Bash" → `git bash`). Filled on mount, refreshed on the
  // Settings "Shells" editor's `shells-changed` event (see effect below).
  const shellsNamesRef = useRef({});
  const editorStatesRef = useRef({}); // Mirror of `editorStates` — read at layout-save flush time
  // F9: file-backed editor tabs register their save function here (keyed by
  // editor id); the Ctrl+S branch below calls it for the active editor tab.
  const editorSaveHandlersRef = useRef({});
  const registerSaveHandler = useCallback((editorId, handler) => {
    if (handler) editorSaveHandlersRef.current[editorId] = handler;
    else delete editorSaveHandlersRef.current[editorId];
  }, []);
  const [model, setModel] = useState(null); // Initialize model as null
  const [layoutRevision, setLayoutRevision] = useState(0);
  const [editorStates, setEditorStates] = useState({}); // To store { editorId: { content: '', language: '' } }
  const [spreadsheetStates, setSpreadsheetStates] = useState({}); // To store { spreadsheetId: { data: [] } }
  const [isTopBarVisible, setIsTopBarVisible] = useState(false); // Top bar hidden by default
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false); // F8: command palette
  // F5: exit toasts — { id, name, exitCode }, oldest first.
  const [exitToasts, setExitToasts] = useState([]);
  const exitToastSeq = useRef(0);

  // Default layout configuration
  const defaultJson = {
    global: { ...DEFAULT_GLOBAL_OPTIONS },
      borders: [],
      layout: {
        type: 'row',
        weight: 100,
        children: [
          {
            type: 'tabset',
            weight: 70,
            children: [
               {
                 type: 'tab',
                 name: 'Terminal',
                 component: 'terminal',
                 id: 'terminal-1',
                 config: {
                   shellId: 'cmd'
                 }
               }
            ]
          },
          {
            type: 'tabset',
            weight: 30,
            children: [
              {
                type: 'tab',
                name: 'Editor',
                component: 'editor',
                id: 'editor-1'
              }
            ]
          }
        ]
      }    };
    // Don't create model fromJson here yet
  // }); REMOVE THIS

  // Initialize focus manager. `layoutRevision` bumps on every FlexLayout
  // structural change; the hook re-traverses the layout on that signal
  // instead of polling with a 1 s interval. Cycle bindings come from
  // settings; the listeners detach while the settings modal is open.
  const { registerFocusable, unregisterFocusable } = useFocusManager(model, layoutRevision, {
    shortcuts: settings.shortcuts,
    enabled: !settingsOpen && !paletteOpen,
  });

  // Applies a saved layout JSON object: extracts per-tab editor/spreadsheet
  // state, resets the per-component counters from the tab ids, and swaps in
  // the new FlexLayout model. Shared by the startup load and F10 preset
  // apply. Terminals in the previous model unmount with it — their PTYs
  // close (expected behaviour for a layout swap).
  const applyLayoutJson = useCallback((loadedModelJson) => {
    const newEditorStates = {};
    const newSpreadsheetStates = {};
    let maxTerm = 0;
    let maxEdit = 0;
    let maxSpreadsheet = 0;

    // Recursive function to traverse the layout JSON
    const processNodeConfig = (node) => {
      if (node.type === 'tab') { // In JSON, it's 'type', not getNodeType()
        // Unified naming migration: capitalize the generic lowercase seed
        // names ("terminal", "editor 2", "spreadsheet 3") written before the
        // convention. Anything else — file names, shell-named "git bash",
        // already-capitalized "Terminal" — does not match and stays.
        if (typeof node.name === 'string') {
          node.name = capitalizeGenericTabName(node.name);
        }
        if (node.component === 'editor') {
          const editorId = node.id;
          // Ensure config exists and has the properties before trying to access them
          if (node.config && (node.config.editorContent !== undefined || node.config.editorLanguage !== undefined)) {
            newEditorStates[editorId] = {
              content: node.config.editorContent || '', // Default to empty string if undefined
              language: node.config.editorLanguage || 'javascript' // Default language
            };
          }
          // P5: counter from the tab id (`editor-<n>`), not the name —
          // file-backed editor tabs are named after the file, so parseInt on
          // the name could pick a wrong (or colliding) counter.
          const num = parseInt(node.id?.split('-').pop());
          if (!isNaN(num) && num > maxEdit) maxEdit = num;

        } else if (node.component === 'terminal') {
          // Terminal tab names are shell-based ("cmd", "cmd 2",
          // "windows powershell"), so the load-time counter must come
          // from the tab id (`terminal-<n>`), not parseInt on the
          // name (P5 guard — ids, not names, stay numeric).
          const num = parseInt(node.id?.split('-').pop());
          if (!isNaN(num) && num > maxTerm) maxTerm = num;
        } else if (node.component === 'spreadsheet') {
          const spreadsheetId = node.id;
          if (node.config && node.config.spreadsheetData !== undefined) {
            newSpreadsheetStates[spreadsheetId] = {
              data: normalizeSpreadsheetData(node.config.spreadsheetData)
            };
          }

          // P5: same id-based counter derivation as editor/terminal —
          // spreadsheet tab ids are `spreadsheet-<n>`.
          const num = parseInt(node.id?.split('-').pop());
          if (!isNaN(num) && num > maxSpreadsheet) maxSpreadsheet = num;
        }
      }
      if (node.children) {
        node.children.forEach(processNodeConfig);
      }
    };

    // Start processing from the main layout children or root
    if (loadedModelJson.layout && loadedModelJson.layout.children) {
      loadedModelJson.layout.children.forEach(processNodeConfig);
    } else if (loadedModelJson.layout) { // Handle cases where layout might be a single tabset/tab
        processNodeConfig(loadedModelJson.layout)
    }


    setEditorStates(newEditorStates);
    editorStatesRef.current = newEditorStates;
    setSpreadsheetStates(newSpreadsheetStates);
    spreadsheetStatesRef.current = newSpreadsheetStates;
    setModel(Model.fromJson(loadedModelJson)); // Create the model instance for FlexLayout

    setTerminalCounter(maxTerm || 1); // Fallback to 1 if no tabs found or numbers are weird
    setEditorCounter(maxEdit || 1);
    setSpreadsheetCounter(maxSpreadsheet || 1);   // Fallback to 1
  }, []);

  useEffect(() => {
    const loadLayout = async () => {
      if (window.electronAPI && window.electronAPI.loadLayout) {
        try {
          const result = await window.electronAPI.loadLayout();
          if (result.success && result.layoutJson) {
            console.log('Loaded layout from store:', result.layoutJson);
            applyLayoutJson(result.layoutJson);
            return;
          } else if (result.error) {
            console.error('Failed to load layout:', result.error);
          }
        } catch (err) {
          console.error('Error calling loadLayout:', err);
        }
      }
      // If load failed or no saved layout, use default
      console.log('Using default layout');
      setModel(Model.fromJson(defaultJson));
      setTerminalCounter(1); // Reset counters for default layout
      setEditorCounter(1);   // Reset counters for default layout
    };
    loadLayout();
  }, []); // Empty dependency array ensures this runs only once on mount

  // Unified tab naming: fill `shellsNamesRef` (id → name) with every available
  // shell — built-ins and custom F11 profiles — so `nextTerminalTabName` can
  // name custom-shell tabs after the profile ("Git Bash" → `git bash`).
  // Mirrors TopBar's loader, including the `shells-changed` refresh from the
  // Settings "Shells" editor. Race note: a terminal created before this IPC
  // resolves falls back to `Terminal` — acceptable, it resolves in ms.
  useEffect(() => {
    let cancelled = false;
    const loadShells = async () => {
      if (!window.electronAPI?.getAvailableShells) return;
      try {
        const result = await window.electronAPI.getAvailableShells();
        if (cancelled) return;
        if (result?.success && Array.isArray(result.shells)) {
          const map = {};
          for (const shell of result.shells) {
            if (shell?.id) map[shell.id] = shell.name;
          }
          shellsNamesRef.current = map;
        }
      } catch (error) {
        console.error('Failed to load shell names for tab naming:', error);
      }
    };
    loadShells();
    window.addEventListener('shells-changed', loadShells);
    return () => {
      cancelled = true;
      window.removeEventListener('shells-changed', loadShells);
    };
  }, []);

  // F9: tab tooltip — file-backed editor tabs show their full file path on
  // hover (flexlayout renders the node's helpText as the tab button's title
  // attribute). Tabs opened/saved through the F9 flows carry helpText from
  // creation; this pass backfills tabs restored from layouts saved before it
  // (collect first, then act — doAction mutates the tree).
  useEffect(() => {
    if (!model) return;
    const missing = [];
    model.visitNodes((node) => {
      if (node.getType?.() !== 'tab' || node.getComponent?.() !== 'editor') return;
      const fp = node.getConfig?.()?.filePath;
      if (fp && !node.getHelpText?.()) missing.push({ id: node.getId(), fp });
    });
    missing.forEach(({ id, fp }) => {
      model.doAction(Actions.updateNodeAttributes(id, { helpText: fp }));
    });
  }, [model]);

  // Split the active pane (F2): drops a fresh terminal into a new tabset
  // beside the active one. flexlayout-react 0.7.15 has no
  // `addSplitToActiveNode`; `Actions.addNode` with a non-center
  // DockLocation is the same code path drag-to-split uses
  // (`TabSetNode.drop` → sibling tabset in the parent row). The new
  // terminal inherits the source terminal's shell (explicit shellId first,
  // then the source tab's config, then the default-shell setting D23).
  // Defined before the keydown
  // effect below: the effect's dep array evaluates this binding during
  // render (a later `const` would be a TDZ ReferenceError), and the dep
  // on `terminalCounter` keeps the counter fresh for the shortcut path.
  // F1: cwd of the terminal in the active tabset (OSC 7 reporting), for
  // splits/new tabs to inherit. null when unknown (cmd.exe/wsl never report)
  // or the active tab is not a terminal — the new terminal then spawns in
  // home, the pre-F1 behaviour.
  const getTerminalCwd = async (terminalId) => {
    try {
      const res = await window.electronAPI.getTerminalCwd(terminalId);
      return res?.success ? (res.cwd ?? null) : null;
    } catch {
      return null;
    }
  };

  const getActiveTerminalCwd = async () => {
    const tabset = model?.getActiveTabset?.();
    const id = tabset?.getSelectedNode?.()?.getId?.();
    return id ? getTerminalCwd(id) : null;
  };

  // Terminal tab naming (user request): names of all current terminal tabs,
  // used to pick a free shell-based name at creation time.
  const getTerminalTabNames = () => {
    const names = new Set();
    model?.visitNodes?.((node) => {
      if (node.getType?.() === 'tab' && node.getComponent?.() === 'terminal') {
        const name = node.getName?.();
        if (name) names.add(name);
      }
    });
    return names;
  };

  // Shell-based base name ("cmd", "windows powershell", a custom profile's
  // lowercased name, …); append " 2", " 3", … with the first free suffix only
  // when the base is taken. Unknown/absent shellId (backend picks the first
  // shell) falls back to "Terminal" — see platform/tabNaming.
  const nextTerminalTabName = (shellId) => {
    const base = terminalTabBaseName(shellId, shellsNamesRef.current);
    return nextFreeSuffixedName(base, getTerminalTabNames());
  };

  // Split: `targetTerminalId` (terminal context menu) splits the tabset of
  // that terminal; omitted (F2 shortcut / TopBar) keeps the active-tabset
  // behaviour. The new pane spawns the *source* terminal's shell ("split
  // should spawn shell from which split was done"): an explicit shellId
  // (shell-drag callers) wins first, then the source tab's config.shellId,
  // then the default-shell setting (D23) as fallback.
  const addSplitTerminal = useCallback(async (shellId, targetTerminalId) => {
    if (!model) return;
    const targetNode = targetTerminalId ? model.getNodeById(targetTerminalId) : null;
    const activeTabset = targetNode?.getParent?.() ?? model.getActiveTabset();
    if (!activeTabset) return;

    const cwd = targetNode
      ? await getTerminalCwd(targetNode.getId())
      : await getActiveTerminalCwd();
    const newCounter = terminalCounter + 1;
    setTerminalCounter(newCounter);
    // Source terminal whose shell the split inherits: the target node when
    // splitting from a specific terminal, else the active tabset's selected
    // tab (shortcut / TopBar / palette paths). Non-terminal tabs contribute
    // nothing and fall through to the default-shell setting.
    const sourceNode = targetNode ?? activeTabset.getSelectedNode?.() ?? null;
    const sourceShell = sourceNode?.getComponent?.() === 'terminal'
      ? sourceNode.getConfig?.()?.shellId
      : undefined;
    const shell = shellId ?? sourceShell ?? settings.defaultShell;

    const tab = {
      type: 'tab',
      name: nextTerminalTabName(shell),
      component: 'terminal',
      id: `terminal-${newCounter}`
    };
    const config = {};
    if (shell) config.shellId = shell;
    if (cwd) config.cwd = cwd;
    if (Object.keys(config).length > 0) {
      tab.config = config;
    }

    model.doAction(
      Actions.addNode(tab, activeTabset.getId(), DockLocation.RIGHT, -1, true)
    );
  }, [model, terminalCounter, settings.defaultShell]);

  // F3: close the selected node in the active tabset — the same path the tab
  // context menu's "Close" uses (`handleTerminalProcessExit`). Defined before
  // the keydown effect below so the dep array can reference it.
  const closeActiveTab = useCallback(() => {
    const tabset = model?.getActiveTabset?.();
    const id = tabset?.getSelectedNode?.()?.getId?.();
    if (id) handleTerminalProcessExit(id);
  }, [model]);

  // F9: open a file in a new editor tab bound to its path. Native open
  // dialog (tauri-plugin-dialog); the tab config carries `filePath` so the
  // binding survives layout save/restore, the tab is named after the file,
  // and the Monaco content stays out of the layout JSON (R10 — content
  // lives in the file; only the path and a possible language override are
  // persisted). The pre-read below is fail-fast (no tab for unreadable
  // files); EditorComponent skips its own mount read when content is given.
  // Defined before the keydown effect (Ctrl+O) like closeActiveTab above.
  const openFileInEditor = useCallback(async () => {
    let selected;
    try {
      selected = await openNativeDialog({ title: 'Open file', multiple: false });
    } catch (e) {
      console.error('F9: open dialog failed:', e);
      return;
    }
    const path = Array.isArray(selected) ? selected[0] : selected;
    if (!path) return;

    const res = await window.electronAPI.readTextFile(path);
    if (!res?.success) {
      console.error('F9: cannot read', path, res?.error);
      return;
    }

    const newCounter = editorCounter + 1;
    setEditorCounter(newCounter);
    const editorId = `editor-${newCounter}`;
    const nextStates = {
      ...editorStatesRef.current,
      [editorId]: {
        ...(editorStatesRef.current[editorId] || {}),
        content: res.content ?? '',
      },
    };
    setEditorStates(nextStates);
    editorStatesRef.current = nextStates;

    layoutRef.current?.addTabToActiveTabSet({
      type: 'tab',
      name: path.split(/[\\/]/).pop() || path,
      component: 'editor',
      id: editorId,
      // F9: full path as the tab tooltip (flexlayout renders helpText as
      // the tab button's title attribute); persisted with the layout.
      helpText: path,
      config: { filePath: path },
    });
  }, [editorCounter]);

  // F9: Save As — native save dialog; writes the editor's current content
  // to the chosen path and binds the tab to the file (`config.filePath` +
  // tab name via updateNodeAttributes), so subsequent Save / Ctrl+S writes
  // go there. `content` comes from EditorComponent (freshest Monaco
  // buffer); for plain in-memory tabs the caller passes editorStates.
  const saveAsInEditor = useCallback(async (editorId, content) => {
    const node = model?.getNodeById?.(editorId);
    let path;
    try {
      path = await saveNativeDialog({
        title: 'Save file',
        defaultPath: node?.getConfig?.()?.filePath,
      });
    } catch (e) {
      console.error('F9: save dialog failed:', e);
      return;
    }
    if (!path) return;

    const res = await window.electronAPI.writeTextFile(path, content ?? '');
    if (!res?.success) {
      console.error('F9: cannot save', path, res?.error);
      return;
    }

    const name = path.split(/[\\/]/).pop() || path;
    model?.doAction?.(Actions.updateNodeAttributes(editorId, {
      name,
      // F9: full path as the tab tooltip; persisted with the layout.
      helpText: path,
      config: { ...(node?.getConfig?.() || {}), filePath: path },
    }));
  }, [model]);

  // Post-M6: dynamic console height (quakeHeightUp/Down shortcuts). The
  // command clamps to 10–100, persists through the debounced writer and
  // live-resizes the window when visible; holding the key repeats keydown,
  // so the height changes continuously. On success only the local settings
  // state is patched (the backend already persisted it) so the settings UI
  // reflects the new percent without reopening — no side effects re-run.
  const adjustQuakeHeight = useCallback(async (delta) => {
    try {
      const res = await window.electronAPI?.adjustQuakeHeight?.(delta);
      if (res?.success && typeof res.quakeHeightPercent === 'number') {
        applyLocalPatch({ quakeHeightPercent: res.quakeHeightPercent });
      } else if (res?.error) {
        console.error('adjustQuakeHeight:', res.error);
      }
    } catch (e) {
      console.error('adjustQuakeHeight:', e);
    }
  }, [applyLocalPatch]);

  // App-level keyboard shortcuts, bindings from settings (D23): the top-bar
  // toggle, opening the settings modal and the command palette (F8).
  // Document-level capture phase so the events never reach xterm or the
  // layout. While the settings modal or the palette is open it owns the
  // keyboard and these bindings stand down.
  useEffect(() => {
    const handleKeyDown = (event) => {
      if (settingsOpen || paletteOpen) return;
      if (matchesBinding(event, settings.shortcuts.toggleTopBar)) {
        event.preventDefault();
        event.stopPropagation();
        setIsTopBarVisible((prev) => !prev);
      } else if (matchesBinding(event, settings.shortcuts.openSettings)) {
        event.preventDefault();
        event.stopPropagation();
        setSettingsOpen(true);
      } else if (matchesBinding(event, settings.shortcuts.openCommandPalette)) {
        event.preventDefault();
        event.stopPropagation();
        setPaletteOpen(true);
      } else if (matchesBinding(event, settings.shortcuts.splitTerminal)) {
        event.preventDefault();
        event.stopPropagation();
        addSplitTerminal();
      } else if (matchesBinding(event, settings.shortcuts.quakeHeightUp)) {
        event.preventDefault();
        event.stopPropagation();
        adjustQuakeHeight(5);
      } else if (matchesBinding(event, settings.shortcuts.quakeHeightDown)) {
        event.preventDefault();
        event.stopPropagation();
        adjustQuakeHeight(-5);
      } else if (matchesBinding(event, settings.shortcuts.closeTab)) {
        event.preventDefault();
        event.stopPropagation();
        closeActiveTab();
      } else if (
        // F9: Ctrl+O — open a file in a new editor tab (the palette's
        // "Open file…" flow). Global like the other app shortcuts.
        event.ctrlKey && !event.shiftKey && !event.altKey && !event.metaKey &&
        event.key.toLowerCase() === 'o'
      ) {
        event.preventDefault();
        event.stopPropagation();
        openFileInEditor();
      } else if (
        // F9: save the active editor tab. The tab's registered handler
        // (EditorComponent) decides: file-backed → write back; plain
        // in-memory → the Save As flow (dialog → bind → write). Terminals
        // have no Ctrl+S action, so elsewhere the key passes through
        // untouched (terminal shortcuts unaffected).
        event.ctrlKey && !event.shiftKey && !event.altKey && !event.metaKey &&
        event.key.toLowerCase() === 's'
      ) {
        const node = model?.getActiveTabset?.()?.getSelectedNode?.();
        if (node?.getComponent?.() === 'editor') {
          event.preventDefault();
          event.stopPropagation();
          editorSaveHandlersRef.current[node.getId()]?.();
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown, true);

    return () => {
      document.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [settings.shortcuts, settingsOpen, paletteOpen, addSplitTerminal, closeActiveTab, openFileInEditor, model, adjustQuakeHeight]);

  // Tray menu "Settings" (roadmap F6): the tray is the always-reachable
  // entry point while the TopBar — and its gear — is hidden by default.
  useEffect(() => {
    let cancelled = false;
    let unlisten;
    listen('open-settings', () => {
      setSettingsOpen(true);
    }).then((fn) => {
      if (cancelled) fn();
      else unlisten = fn;
    });
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);

  const factory = node => {
    if (!model) return null; // Model might not be ready yet
    const component = node.getComponent();
    const id = node.getId();
    const config = node.getConfig();

    switch (component) {
      case 'terminal':
        return (
          <Suspense fallback={<div className="terminal-container" />}>
            <TerminalComponent
              key={id}
              terminalId={id}
              shellId={config?.shellId}
              initialCwd={config?.cwd}
              onResize={(cols, rows) => handleTerminalResize(id, cols, rows)}
              onProcessExit={handleTerminalExitEvent}
              onSplitTerminal={() => addSplitTerminal(undefined, id)}
              onCloseTerminal={() => handleTerminalProcessExit(id)}
              registerFocusable={registerFocusable}
              unregisterFocusable={unregisterFocusable}
            />
          </Suspense>
        );
      case 'editor':
        return (
          <Suspense fallback={<div className="editor-container" />}>
            <EditorComponent
              key={id}
              editorId={id}
              registerFocusable={registerFocusable}
              unregisterFocusable={unregisterFocusable}
              initialContent={editorStates[id]?.content}
              initialLanguage={editorStates[id]?.language}
              onContentChange={handleEditorContentChange}
              onLanguageChange={handleEditorLanguageChange}
              filePath={config?.filePath}
              registerSaveHandler={registerSaveHandler}
              onOpenFile={openFileInEditor}
              onSaveAs={saveAsInEditor}
            />
          </Suspense>
        );
      case 'spreadsheet':
        return (
          <Suspense fallback={<div className="spreadsheet-container" />}>
            <SpreadsheetComponent
              key={id}
              spreadsheetId={id}
              layoutRevision={layoutRevision}
              initialData={spreadsheetStates[id]?.data}
              onDataChange={handleSpreadsheetDataChange}
              registerFocusable={registerFocusable}
              unregisterFocusable={unregisterFocusable}
            />
          </Suspense>
        );
      default:
        return <div>Unknown component: {component}</div>;
    }
  };
  const handleTerminalResize = (terminalId, cols, rows) => {
    if (window.electronAPI) {
      window.electronAPI.resizeTerminal(terminalId, cols, rows);
    }
  };

  const handleTerminalProcessExit = (terminalId) => {
    if (!model) return;
    const node = model.getNodeById(terminalId);
    if (node) {
      model.doAction(Actions.deleteTab(terminalId));
    }
  };

  // F5: dismiss one exit toast.
  const dismissExitToast = useCallback((toastId) => {
    setExitToasts((prev) => prev.filter((t) => t.id !== toastId));
  }, []);

  // F5: unexpected process exit. The `terminal-exit` event fires only for
  // this case — explicit closes (context menu, shortcut) set the backend
  // `closing` flag, which suppresses the event (session.rs `emit_exit`) — so
  // every event here gets a toast. The tab name is captured before the node
  // is removed; the toast lives at app level, independent of tab removal.
  const handleTerminalExitEvent = (terminalId, exitCode) => {
    const name = model?.getNodeById(terminalId)?.getName?.() || terminalId;
    handleTerminalProcessExit(terminalId);
    exitToastSeq.current += 1;
    const toast = { id: exitToastSeq.current, name, exitCode };
    setExitToasts((prev) => [...prev.slice(-(MAX_TOASTS - 1)), toast]);
  };
  const onExternalDrag = e => {
    // Check if this is a shell button drag
    if (e.dataTransfer.types.includes('application/shellid')) {
      e.dataTransfer.dropEffect = 'copy';

      // NOTE: dataTransfer.getData() returns empty string during dragover (browser security restriction).
      // We use currentShellDragIdRef which was populated during the dragstart event instead.
      const shellId = currentShellDragIdRef.current;

      const tabJson = {
        type: 'tab',
        name: nextTerminalTabName(shellId),
        component: 'terminal',
        id: `terminal-${Date.now()}`,
        config: {
          shellId: shellId
        }
      };

      return {
        json: tabJson,
        onDrop: (node, event) => {
          currentShellDragIdRef.current = null;
        }
      };
    }

    // Check if this is our FlexLayout tab drag
    if (e.dataTransfer.types.includes('text/plain') && currentDragData) {
      console.log('Using stored drag data:', currentDragData);

      // Set the drop effect
      e.dataTransfer.dropEffect = 'copy';

      // Honour the configured default shell (D23) for dragged terminal
      // components — same as the click path in `addNewTerminal`. The top bar
      // builds the tab JSON without a shellId, so without this a dragged
      // terminal always fell back to cmd regardless of the setting.
      let json = currentDragData;
      if (
        json.component === 'terminal' &&
        !json.config?.shellId &&
        settings.defaultShell
      ) {
        json = {
          ...json,
          config: {
            ...(json.config ?? {}),
            shellId: settings.defaultShell,
          },
        };
      }
      // Name dragged-in terminal tabs after their shell too (TopBar builds
      // the JSON with a generic "Terminal N" name before the shell is known).
      if (json.component === 'terminal') {
        json = { ...json, name: nextTerminalTabName(json.config?.shellId) };
      }

      // Return the configuration for FlexLayout
      return {
        json,
        onDrop: (node, event) => {
          console.log('External drag completed:', node);
          setCurrentDragData(null); // Clear the drag data
        }
      };
    }

    return undefined;
  };
  const onUpdateCounters = (componentType, newCounter) => {
    if (componentType === 'terminal') {
      setTerminalCounter(newCounter);
    } else if (componentType === 'editor') {
      setEditorCounter(newCounter);
    } else if (componentType === 'spreadsheet') {
      setSpreadsheetCounter(newCounter);
    }
  };

  const onStartDrag = dragData => {
    console.log('Setting current drag data:', dragData);
    setCurrentDragData(dragData);
  };

  const addNewTerminal = async () => {
    // F1: inherit the active terminal's cwd when it reports one (see
    // addSplitTerminal); null → home, the pre-F1 behaviour.
    const cwd = await getActiveTerminalCwd();
    const newCounter = terminalCounter + 1;
    setTerminalCounter(newCounter);

    const tab = {
      type: 'tab',
      name: nextTerminalTabName(settings.defaultShell),
      component: 'terminal',
      id: `terminal-${newCounter}`
    };
    // Honour the configured default shell (D23); no config means the backend
    // picks the first available shell, as before.
    const config = {};
    if (settings.defaultShell) config.shellId = settings.defaultShell;
    if (cwd) config.cwd = cwd;
    if (Object.keys(config).length > 0) {
      tab.config = config;
    }

    layoutRef.current.addTabToActiveTabSet(tab);
  };

  const addNewEditor = () => {
    const newCounter = editorCounter + 1;
    setEditorCounter(newCounter);

    layoutRef.current.addTabToActiveTabSet({
      type: 'tab',
      name: `Editor ${newCounter}`,
      component: 'editor',
      id: `editor-${newCounter}`
    });
  };

  const addNewSpreadsheet = () => {
    const newCounter = spreadsheetCounter + 1;
    setSpreadsheetCounter(newCounter);

    layoutRef.current.addTabToActiveTabSet({
      type: 'tab',
      name: `Spreadsheet ${newCounter}`,
      component: 'spreadsheet',
      id: `spreadsheet-${newCounter}`
    });
  };

  // F8: command palette entries, rebuilt each render so tab jumps and
  // handlers are always current. Tab jumps reuse the same `selectTab` action
  // a tab click dispatches (works across tabsets); the rest call the
  // existing handlers verbatim — no duplicated logic.
  const collectTabJumps = () => {
    const jumps = [];
    model?.visitNodes?.((node) => {
      if (node.getType?.() !== 'tab') return;
      const id = node.getId?.();
      if (!id) return;
      const name = node.getName?.() || id;
      jumps.push({
        id: `jump-${id}`,
        label: `Jump to: ${name}`,
        run: () => model.doAction(Actions.selectTab(id)),
      });
    });
    return jumps;
  };

  const paletteCommands = [
    ...collectTabJumps(),
    {
      id: 'toggle-top-bar',
      label: 'Toggle top bar',
      run: () => setIsTopBarVisible((prev) => !prev),
    },
    { id: 'open-settings', label: 'Open settings', run: () => setSettingsOpen(true) },
    { id: 'new-terminal', label: 'New terminal', run: () => addNewTerminal() },
    { id: 'split-terminal', label: 'Split terminal', run: () => addSplitTerminal() },
    { id: 'close-tab', label: 'Close tab', run: () => closeActiveTab() },
    { id: 'new-editor', label: 'New editor', run: () => addNewEditor() },
    { id: 'open-file', label: 'Open file…', run: () => openFileInEditor() },
    { id: 'new-spreadsheet', label: 'New spreadsheet', run: () => addNewSpreadsheet() },
  ];

  // ── Layout persistence ─────────────────────────────────────────────────
  // Per-keystroke updates (editor content, spreadsheet cells) used to
  // serialize and save the whole layout JSON on every keystroke. They now
  // schedule a trailing save (250 ms) that rebuilds the JSON at flush time
  // from the latest state. Structural changes via onModelChange (tab
  // add/move/close) stay immediate — they are rare, and losing one would be
  // a real regression. Pending saves are also flushed on unmount and on
  // pagehide (app quit / navigation) so the last keystroke is not lost.
  const saveTimerRef = useRef(null);
  const saveNowRef = useRef(null);

  const buildLayoutJson = useCallback((currentModel) => {
    const jsonOutput = currentModel.toJson();

    const updateNodeInJson = (nodeJson) => {
      if (nodeJson.type === 'tab') {
        if (nodeJson.component === 'editor') {
          const editorState = editorStatesRef.current[nodeJson.id];
          if (nodeJson.config?.filePath) {
            // F9: file-backed tab — the layout stores only `filePath`
            // (already in the config). Content lives in the file and the
            // language is derived from the extension on load, so neither
            // goes into the layout (R10 write amplification). A dropdown
            // language override is session-only.
          } else if (editorState) {
            nodeJson.config = {
              ...(nodeJson.config || {}),
              editorContent: editorState.content,
              editorLanguage: editorState.language
            };
          }
        } else if (nodeJson.component === 'spreadsheet') {
          const spreadsheetState = spreadsheetStatesRef.current[nodeJson.id];
          if (spreadsheetState) {
            nodeJson.config = {
              ...(nodeJson.config || {}),
              spreadsheetData: spreadsheetState.data
            };
          }
        }
        // Note: shellId is already in the config from when we create the
        // terminal — it is preserved from creation, nothing to do here.
      }
      if (nodeJson.children) {
        nodeJson.children.forEach(updateNodeInJson);
      }
    };

    if (jsonOutput.layout && jsonOutput.layout.children) {
      jsonOutput.layout.children.forEach(updateNodeInJson);
    } else if (jsonOutput.layout) {
      updateNodeInJson(jsonOutput.layout);
    }
    // P6: keep the app's global options in the saved file (see the constant
    // above — an empty `global: {}` would drop them on the next load).
    return withGlobalOptions(jsonOutput);
  }, []);

  const saveNow = useCallback(() => {
    if (model && window.electronAPI && window.electronAPI.saveLayout) {
      window.electronAPI.saveLayout(buildLayoutJson(model));
    }
  }, [model, buildLayoutJson]);

  // F10: layout presets. Save snapshots the current layout (the same JSON
  // the debounced autosave writes); apply swaps the FlexLayout model through
  // the startup load path and persists the applied layout, so the next
  // launch restores it even without a further structural change (a pure
  // `setModel` swap does not trigger `onModelChange`). Duplicate preset
  // names overwrite (map semantics, documented). Terminals in the old
  // layout close with the swap — expected.
  const handleSavePreset = useCallback(async (name) => {
    if (!model || !window.electronAPI?.savePreset) {
      return { ok: false, error: 'No layout available' };
    }
    const res = await window.electronAPI.savePreset(name, buildLayoutJson(model));
    return res?.success ? { ok: true } : { ok: false, error: res?.error ?? 'Save failed' };
  }, [model, buildLayoutJson]);

  const handleApplyPreset = useCallback((layoutJson) => {
    applyLayoutJson(layoutJson);
    // P6: same global-option merge as the autosave path, so a preset saved
    // before the fix does not re-introduce an empty `global: {}`.
    window.electronAPI?.saveLayout?.(withGlobalOptions(layoutJson));
  }, [applyLayoutJson]);

  // Keep the latest `saveNow` reachable from the stable timer/pagehide
  // callbacks without re-subscribing them on every model change.
  useEffect(() => {
    saveNowRef.current = saveNow;
  }, [saveNow]);

  const scheduleSave = useCallback(() => {
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      saveTimerRef.current = null;
      saveNowRef.current?.();
    }, 250);
  }, []);

  const flushPendingSave = useCallback(() => {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    saveNowRef.current?.();
  }, []);

  useEffect(() => {
    window.addEventListener('pagehide', flushPendingSave);
    return () => {
      window.removeEventListener('pagehide', flushPendingSave);
      flushPendingSave();
    };
  }, [flushPendingSave]);

  const handleModelChange = (newModel) => {
    // Structural change: save immediately (see note above).
    if (model && window.electronAPI && window.electronAPI.saveLayout) {
      window.electronAPI.saveLayout(buildLayoutJson(newModel));
    }

    setLayoutRevision(prevRevision => prevRevision + 1);
  };

  const handleEditorContentChange = (editorId, content) => {
    // F9: file-backed tabs keep their content in the file — no state churn,
    // no debounced layout save per keystroke (R10). The editor's own state
    // already holds the text; Ctrl+S writes it to disk.
    if (model?.getNodeById(editorId)?.getConfig?.()?.filePath) return;
    setEditorStates(prevStates => {
      const newEditorStates = {
        ...prevStates,
        [editorId]: {
          ...(prevStates[editorId] || { language: 'javascript' }), // Default language if new
          content
        }
      };
      editorStatesRef.current = newEditorStates; // Freshest snapshot for the debounced save
      return newEditorStates;
    });
    scheduleSave();
  };

  const handleEditorLanguageChange = (editorId, language) => {
    setEditorStates(prevStates => {
      const newEditorStates = {
        ...prevStates,
        [editorId]: {
          ...(prevStates[editorId] || { content: '' }), // Default content if new
          language
        }
      };
      editorStatesRef.current = newEditorStates;
      return newEditorStates;
    });
    scheduleSave();
  };

  const handleSpreadsheetDataChange = useCallback((spreadsheetId, data) => {
    const normalizedData = normalizeSpreadsheetData(data);
    const previousData = spreadsheetStatesRef.current[spreadsheetId]?.data;
    if (previousData === normalizedData) {
      return;
    }

    const previousJson = previousData ? JSON.stringify(previousData) : '';
    const nextJson = JSON.stringify(normalizedData);
    if (previousJson === nextJson) {
      return;
    }

    spreadsheetStatesRef.current = {
      ...spreadsheetStatesRef.current,
      [spreadsheetId]: {
        data: normalizedData
      }
    };

    scheduleSave();
  }, [scheduleSave]);

  return (
    <div className={`app ${isTopBarVisible ? 'top-bar-visible' : 'top-bar-hidden'}`}>
      {isTopBarVisible && (
        <Suspense fallback={null}>
          <TopBar
            onAddTerminal={addNewTerminal}
            onAddEditor={addNewEditor}
            onAddSpreadsheet={addNewSpreadsheet}
            onAddSplitTerminal={addSplitTerminal}
            onOpenSettings={() => setSettingsOpen(true)}
            layoutRef={layoutRef}
            terminalCounter={terminalCounter}
            editorCounter={editorCounter}
            spreadsheetCounter={spreadsheetCounter}
            onUpdateCounters={onUpdateCounters}
            onStartDrag={onStartDrag}
            onShellDragStart={(shellId) => { currentShellDragIdRef.current = shellId; }}
          />
        </Suspense>
      )}
      <div className="layout-container">
        {model && (
          <Layout
            ref={layoutRef}
            model={model}
            factory={factory}
            onExternalDrag={onExternalDrag}
            onModelChange={handleModelChange}
          />
        )}
      </div>
      {settingsOpen && (
        <Suspense fallback={null}>
          <SettingsModal
            open={settingsOpen}
            onClose={() => setSettingsOpen(false)}
            onSavePreset={handleSavePreset}
            onApplyPreset={handleApplyPreset}
          />
        </Suspense>
      )}
      {/* F8: always mounted (renders null while closed) so the chunk is
          warm before Ctrl+Shift+P; works with the TopBar hidden. */}
      <Suspense fallback={null}>
        <CommandPalette
          open={paletteOpen}
          onClose={() => setPaletteOpen(false)}
          commands={paletteCommands}
        />
      </Suspense>
      <ToastStack toasts={exitToasts} onDismiss={dismissExitToast} />
    </div>
  );
};

export default App;
