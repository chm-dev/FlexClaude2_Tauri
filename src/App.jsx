import React, { useState, useRef, useEffect, useCallback, lazy, Suspense } from 'react';
import { listen } from '@tauri-apps/api/event';
import { open as openNativeDialog, save as saveNativeDialog, confirm as confirmNativeDialog } from '@tauri-apps/plugin-dialog';
import { Layout, Model, TabNode, Actions, DockLocation, DragDrop } from 'flexlayout-react';
import { useFocusManager } from './hooks/useFocusManager.js';
import { useSettings } from './hooks/useSettings.jsx';
import { matchesBinding, matchesChord, cycleTabIndex } from './platform/shortcuts';
import {
  terminalTabBaseName,
  nextFreeSuffixedName,
  nextGenericTabName,
  capitalizeGenericTabName,
} from './platform/tabNaming';
// Bug A: active-tabset sync decision (pure, unit-tested) — see the module note.
import { resolveFocusTabsetSync } from './platform/focusTabset';
// Close-focus fix: pre-delete capture + post-delete reveal decision (pure,
// unit-tested) — see the module note.
import { captureCloseFocusContext, resolveCloseFocusTarget } from './platform/closeFocus';
// Tab-click focus fix: SELECT_TAB target resolution (pure, unit-tested) — see
// the module note.
import { resolveTabFocusTarget } from './platform/tabFocus';
// Focus-after-move fix (BACKLOG bug 4): MOVE_NODE target resolution (pure,
// unit-tested) — see the module note.
import { resolveMoveFocusTarget } from './platform/moveFocus';
// Maximize/restore focus fix (BACKLOG bug 6): MAXIMIZE_TOGGLE target
// resolution (pure, unit-tested) — see the module note.
import { resolveMaximizeFocusTarget } from './platform/maximizeFocus';
// Split-while-maximized guard (BACKLOG bug 7): is the tabset a split would
// target the maximized one? (pure, unit-tested) — see the module note.
import { isTabsetMaximized, isSplitBlocked } from './platform/splitGuard';
// Dirty-buffer (unsaved-changes) tracking: buffer-vs-baseline comparison +
// close-prompt decision (pure, unit-tested) — see the module note.
import { resolveEditorClosePrompt } from './platform/dirtyBuffer';
// Bug 9: the editorStates ↔ editor-component contract — the language-change
// merge that never fabricates content for a tab with no entry (pure,
// unit-tested) — see the module note.
import { mergeLanguageState } from './platform/initialContentSync';
// Bug 10: layout persistence for editor tabs — file-backed tabs persist their
// language (never their content) and restore language-only (pure, unit-tested)
// — see the module note.
import { editorConfigForLayout, editorStateForLayout } from './platform/editorLayoutState';
// Bug 10: the extension → language map, used to seed the effective language
// when a file is opened (Open dialog / native drag-drop) so the tab mounts
// with it and `buildLayoutJson` can persist it.
import { languageForFileName } from './platform/editorLanguage';
// File-drop (drag a text file from the OS file manager onto the layout opens
// it in an editor): the native Tauri drag-drop handler supplies the real
// path; these helpers classify a read failure and derive the tab name (pure,
// unit-tested).
import { classifyReadError, fileBaseName } from './platform/fileDrop';
// #42: native file drag-and-drop — the mirrored-drag state machine (sync
// drag start, parallel read gate, guarded cancel, race-free sessioning).
// The pure lifecycle lives in fileDrag.js (unit-tested); this file only
// adapts it to the Tauri events, the layout, and editor state.
import {
  createNativeFileDragController,
  cancelMirroredDrag,
  suppressGlassDomDrag,
  toCssPosition,
} from './platform/fileDrag';
// F22: editor context-menu global actions (Open / Minimap) — the registry the
// context-menu commands read from; per-tab callbacks are registered by
// EditorComponent. See src/platform/editorContextMenu.js.
import { setEditorContextMenuGlobalActions } from './platform/editorContextMenu';
// F5: tiny, always-mountable; imported directly (not lazy) so a toast can
// appear the instant a PTY exits.
import ToastStack, { MAX_TOASTS } from './components/ToastStack.jsx';
import './scss/style.scss';

const TerminalComponent = lazy(() => import('./components/TerminalComponent.jsx'));
const EditorComponent = lazy(() => import('./components/EditorComponent.jsx'));
const SpreadsheetComponent = lazy(() => import('./components/SpreadsheetComponent.jsx'));
const TopBar = lazy(() => import('./components/TopBar.jsx'));
const StatusBar = lazy(() => import('./components/StatusBar.jsx'));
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

// F20: true when `el` is a text-entry element (input / textarea / select, or a
// contenteditable region). Top-bar chords must not fire while the user is
// typing into one, so the chord handler stands down for these.
const isTextEntryTarget = (el) => {
  if (!el) return false;
  const tag = el.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    el.isContentEditable === true
  );
};

// Native OS file drag (Tauri drag-drop) delivers cursor positions but no DOM
// mouse events. FlexLayout's drag engine (drop zones, edge-dock indicators, the
// outline rect, and the final Actions.addNode) is driven entirely by document
// mousemove/mouseup, so we feed it synthesised events at the OS drag position.
// Coordinates are viewport CSS px; the caller converts the physical position.
const synthesizeMouse = (type, clientX, clientY) => {
  document.dispatchEvent(new MouseEvent(type, {
    clientX,
    clientY,
    bubbles: true,
    cancelable: true,
    view: window,
  }));
};

const App = () => {
  const { settings, applyLocalPatch, applyPatch } = useSettings();
  const layoutRef = useRef(null);
  // Latest `model`, for handlers that must not re-subscribe when the model
  // swaps (the native file-drag controller, created once below).
  const modelRef = useRef(null);
  // F20: the top bar's root element. Ctrl+T shows *and* focuses it (TopBar
  // focuses itself on mount via this ref); the chord handler below checks
  // `topBarRef.current.contains(document.activeElement)` to know whether the
  // top-bar chord context is active. Null while the bar is hidden.
  const topBarRef = useRef(null);
  // F20: chord action handlers, kept in a ref so the keydown effect (defined
  // earlier in the file, before `addNewTerminal` & co.) can reach them without
  // a dep-array TDZ reference. Re-assigned every render once the handlers
  // exist (see the assignment after `addNewSpreadsheet`).
  const chordActionsRef = useRef({});
  const [terminalCounter, setTerminalCounter] = useState(1);
  const [editorCounter, setEditorCounter] = useState(1);
  // Authoritative editor-id counter for the native file-drag path: the
  // drag handler must allocate an id synchronously (before any await), so
  // it cannot read the render-scoped `editorCounter` — two enters before a
  // re-render would mint the same id. Kept in sync with the state on every
  // state-only change (layout load / reset); `allocateEditorId` below is
  // the only writer that bumps the ref directly.
  const editorCounterRef = useRef(1);
  useEffect(() => {
    editorCounterRef.current = editorCounter;
  }, [editorCounter]);
  const allocateEditorId = useCallback(() => {
    editorCounterRef.current += 1;
    setEditorCounter(editorCounterRef.current);
    return `editor-${editorCounterRef.current}`;
  }, []);
  const [spreadsheetCounter, setSpreadsheetCounter] = useState(1);
  // Native-DnD rewrite (phase 1): the top bar's component/shell buttons start a
  // FlexLayout *mouse*-based drag (see startDeferredDrag) instead of an HTML5
  // drag, so the native Tauri drag-drop handler can be enabled later without
  // killing the layout UX. Holds the pending drag's start position + listeners.
  const deferredDragRef = useRef(null);
  // Native file drag (positional drop): the mirrored-drag controller for
  // the tauri://drag-* events (created once, just above the handlers).
  // Latest `showToast`, for the controller's failure toast — `showToast`
  // is re-created each render, so the stable controller reads it via ref.
  const showToastRef = useRef(null);
  const spreadsheetStatesRef = useRef({});
  // Last-persisted JSON per spreadsheet id, so `handleSpreadsheetDataChange`
  // compares only the new serialization instead of stringifying the
  // previous data on every debounced onOp too.
  const spreadsheetJsonRef = useRef({});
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
  // F14: external-change detection. `externalChangeRef` maps editor id → true
  // for file-backed tabs whose file changed on disk after the buffer was
  // loaded (the editor polls the mtime and reports via `handleExternalChange`).
  // A ref (not state) so the tab-close interception reads it synchronously;
  // `externalChangeTick` is bumped only on an actual flag transition so the
  // tab star re-renders without churning on every poll.
  const externalChangeRef = useRef({});
  const [, setExternalChangeTick] = useState(0);
  const handleExternalChange = useCallback((editorId, flagged) => {
    const was = !!externalChangeRef.current[editorId];
    if (flagged && !was) {
      externalChangeRef.current[editorId] = true;
      setExternalChangeTick((t) => t + 1);
    } else if (!flagged && was) {
      delete externalChangeRef.current[editorId];
      setExternalChangeTick((t) => t + 1);
    }
    // No transition → no re-render (the poll calls this every tick).
  }, []);
  // Dirty-buffer (unsaved-changes) tracking for file-backed editor tabs.
  // `dirtyRef` maps editor id → true when the live buffer differs from the
  // content at the last load/save (the editor reports transitions via
  // `handleDirtyChange`). A ref (not state) so the tab-close interception
  // reads it synchronously; `dirtyTick` is bumped only on an actual transition
  // so the tab star re-renders without churning on every keystroke. Mirrors the
  // F14 `externalChangeRef`/`externalChangeTick` pattern above.
  const dirtyRef = useRef({});
  const [dirtyTick, setDirtyTick] = useState(0);
  const handleDirtyChange = useCallback((editorId, dirty) => {
    const was = !!dirtyRef.current[editorId];
    if (dirty && !was) {
      dirtyRef.current[editorId] = true;
      setDirtyTick((t) => t + 1);
    } else if (!dirty && was) {
      delete dirtyRef.current[editorId];
      setDirtyTick((t) => t + 1);
    }
    // No transition → no re-render.
  }, []);
  // Status bar: whether a given editor tab currently has unsaved changes
  // (the blue ● in the tab). Reads the ref synchronously, like
  // `isDirtyTab`; `dirtyTick` (passed alongside) re-renders the bar on
  // transitions instead of waiting for its poll.
  const isEditorDirty = useCallback((editorId) => !!dirtyRef.current[editorId], []);
  // Close-focus fix: context captured just before a DELETE_TAB removes a tab
  // from the tree (its parent tabset, whether it was that tabset's selection,
  // and the tabset's siblings + index for the last-tab-close fallback).
  // Consumed in `handleModelChange` — the single funnel both close paths pass
  // through (Ctrl+W via direct `model.doAction`, X button via flexlayout's
  // `layout.doAction`). A ref because capture and consumption are two
  // synchronous moments around the same `doAction` call.
  const closeFocusRef = useRef(null);
  // Launch-focus fix: one-shot flag so the initial focus fires exactly once —
  // when the model first becomes non-null (app launch). Later model swaps
  // (F10 preset apply goes through the same `applyLayoutJson` → `setModel`)
  // must NOT re-trigger it (that would be focus stealing; the user asked for
  // launch only).
  const initialFocusDoneRef = useRef(false);
  const [model, setModel] = useState(null); // Initialize model as null
  useEffect(() => {
    modelRef.current = model;
  }, [model]);
  const [layoutRevision, setLayoutRevision] = useState(0);
  const [editorStates, setEditorStates] = useState({}); // To store { editorId: { content: '', language: '' } }
  const [spreadsheetStates, setSpreadsheetStates] = useState({}); // To store { spreadsheetId: { data: [] } }
  const [isTopBarVisible, setIsTopBarVisible] = useState(false); // Top bar hidden by default
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false); // F8: command palette
  // F5: exit toasts — { id, name, exitCode }, oldest first.
  const [exitToasts, setExitToasts] = useState([]);
  const exitToastSeq = useRef(0);

  // Default layout configuration. The seed terminal tab deliberately carries
  // no `shellId`: the backend picks the platform default when it is absent
  // (the detected $SHELL on Linux, cmd on Windows), so the same default
  // layout works on both. `settings.defaultShell` still overrides at
  // creation time in the new-tab paths below.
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
                 id: 'terminal-1'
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

  // Bug A: keep flexlayout's active tabset in sync with the component-focus
  // cycle. flexlayout updates the active tabset on mouse interaction (tab
  // click → SELECT_TAB, mousedown in a tab's content → SET_ACTIVE_TABSET) but
  // not on a programmatic focus(), so after alt+arrows move focus into another
  // tabset the active tabset is stale and every "add to active tabset" path
  // (new terminal/editor/spreadsheet, split) plus Ctrl+W / Ctrl+S / Ctrl+Tab
  // cycling / cwd inheritance would target the last mouse-clicked part. When
  // the cycle lands on a component, point the active tabset at its tabset; the
  // active tabset stays the single source of truth and mouse behaviour is
  // untouched (flexlayout already updates it on click). `resolveFocusTabsetSync`
  // returns null when there is nothing to do (not a tabset child / already
  // active), so no redundant dispatch.
  const handleFocusChange = useCallback((componentId) => {
    const tabset = resolveFocusTabsetSync(model, componentId);
    if (tabset) {
      model.doAction(Actions.setActiveTabset(tabset.getId()));
    }
  }, [model]);

  // Initialize focus manager. `layoutRevision` bumps on every FlexLayout
  // structural change; the hook re-traverses the layout on that signal
  // instead of polling with a 1 s interval. Cycle bindings come from
  // settings; the listeners detach while the settings modal is open.
  const { registerFocusable, unregisterFocusable, requestFocus, focusComponent, focusFirstVisible, restoreLastFocus } = useFocusManager(model, layoutRevision, {
    shortcuts: settings.shortcuts,
    enabled: !settingsOpen && !paletteOpen,
    onFocusChange: handleFocusChange,
  });

  // Launch-focus fix: on app launch, focus the first visible component once.
  // Fires when `model` first becomes non-null (the startup load path sets it —
  // saved layout or default fallback); `initialFocusDoneRef` ensures it never
  // re-fires on later model swaps (F10 preset apply). `focusFirstVisible`
  // retries across frames until the layout's components have registered (they
  // register asynchronously: terminal on xterm isReady, editor on Monaco ready)
  // and stands down if the user has already moved focus.
  useEffect(() => {
    if (!model || initialFocusDoneRef.current) return;
    initialFocusDoneRef.current = true;
    focusFirstVisible();
  }, [model, focusFirstVisible]);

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
          // Bug 10: seed the editorStates entry via the pure restore transform
          // (platform/editorLayoutState.js). File-backed tabs get a
          // language-only entry — their content lives in the file, and seeding
          // `content` here would skip EditorComponent's mount read and blank
          // the buffer (bug 9); a legacy config's `editorContent` is ignored.
          // In-memory tabs keep the {editorContent, editorLanguage} seeding.
          const seededState = editorStateForLayout(node.config);
          if (seededState) {
            newEditorStates[editorId] = seededState;
          }
          // Bug 10: strip a legacy file-backed config's stale `editorContent`
          // so the restored model never carries dead file content (the save
          // path strips it too — see `editorConfigForLayout`).
          if (node.config?.filePath && node.config.editorContent !== undefined) {
            delete node.config.editorContent;
          }
          // P5: counter from the tab id (`editor-<n>`), not the name —
          // file-backed editor tabs are named after the file, so parseInt on
          // the name could pick a wrong (or colliding) counter.
          const num = parseInt(node.id?.split('-').pop());
          if (!isNaN(num) && num > maxEdit) maxEdit = num;

        } else if (node.component === 'terminal') {
          // Terminal tab names are shell-based ("cmd", "bash 2",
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
    spreadsheetJsonRef.current = Object.fromEntries(
      Object.entries(newSpreadsheetStates).map(([id, state]) => [id, JSON.stringify(state.data)])
    );
    // F14: a layout swap replaces every tab — drop all external-change flags
    // (the new model's file-backed tabs re-record their baselines on mount).
    externalChangeRef.current = {};
    // Dirty-buffer: same — a layout swap (incl. save/restore) replaces every
    // tab; the restored editors re-read their files and start clean.
    dirtyRef.current = {};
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
  // attribute). F13: file-backed tabs are named after the file, so rename is
  // disabled for them (`enableRename: false` overrides the global
  // `tabEnableRename`; flexlayout's double-click rename checks it per node).
  // Tabs opened/saved through the F9 flows carry both from creation; this
  // pass backfills tabs restored from layouts saved before it (collect first,
  // then act — doAction mutates the tree).
  useEffect(() => {
    if (!model) return;
    const patches = [];
    model.visitNodes((node) => {
      if (node.getType?.() !== 'tab' || node.getComponent?.() !== 'editor') return;
      const fp = node.getConfig?.()?.filePath;
      if (!fp) return;
      const patch = {};
      if (!node.getHelpText?.()) patch.helpText = fp;
      if (node.isEnableRename?.()) patch.enableRename = false;
      if (Object.keys(patch).length > 0) patches.push({ id: node.getId(), patch });
    });
    patches.forEach(({ id, patch }) => {
      model.doAction(Actions.updateNodeAttributes(id, patch));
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
  // F1: cwd of the terminal in the active tabset (backend-reported: /proc on
  // Linux, OSC 7 / PEB on Windows), for splits/new tabs to inherit. null when
  // unknown (the shell has not reported yet) or the active tab is not a
  // terminal — the new terminal then spawns in home, the pre-F1 behaviour.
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

  // Names of all current tabs of one component type, used to pick a free
  // layout-derived name at creation time (F22 — the " 2", " 3" … suffix only
  // appears when a tab with that base name is actually on the layout; closing
  // the last tab of a kind makes the next one take the bare base name again).
  const getComponentTabNames = (component) => {
    const names = new Set();
    model?.visitNodes?.((node) => {
      if (node.getType?.() === 'tab' && node.getComponent?.() === component) {
        const name = node.getName?.();
        if (name) names.add(name);
      }
    });
    return names;
  };

  // Shell-based base name ("cmd", "windows powershell", a custom profile's
  // lowercased name, …); append " 2", " 3", … with the first free suffix only
  // when the base is taken. Unknown/absent shellId (the backend picks the
  // platform default shell) falls back to "Terminal" — see platform/tabNaming.
  const nextTerminalTabName = (shellId) => {
    const base = terminalTabBaseName(shellId, shellsNamesRef.current);
    return nextFreeSuffixedName(base, getComponentTabNames('terminal'));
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
    // Bug 7: splitting a maximized tabset is a no-op — flexlayout shows only
    // the maximized tabset, so a split inside it would create a sibling the
    // user cannot see. Guard before allocating an id, spawning a PTY or
    // bumping the terminal counter, so no counter is consumed and no terminal
    // is created. Covers every trigger that reaches here: Ctrl+Shift+D, the
    // top-bar chord, the palette command and the context-menu callback. The
    // target tabset is the one being split (the target terminal's parent, or
    // the active tabset), so this is exactly the maximized check.
    if (isTabsetMaximized(model, activeTabset.getId())) return;

    const cwd = targetNode
      ? await getTerminalCwd(targetNode.getId())
      : await getActiveTerminalCwd();
    const newCounter = terminalCounter + 1;
    setTerminalCounter(newCounter);
    // F21: focus the split's new terminal once it is ready.
    requestFocus(`terminal-${newCounter}`);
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
  }, [model, terminalCounter, settings.defaultShell, requestFocus]);

  // F3: close the selected node in the active tabset — the same path the tab
  // context menu's "Close" uses (`handleTerminalProcessExit`). Defined before
  // the keydown effect below so the dep array can reference it.
  const closeActiveTab = useCallback(() => {
    const tabset = model?.getActiveTabset?.();
    const node = tabset?.getSelectedNode?.();
    const id = node?.getId?.();
    if (!id) return;
    // F14 + dirty-buffer: a flagged (externally modified) or dirty (unsaved
    // changes) editor tab asks before closing — same confirmation as the tab
    // close button (which flexlayout routes through `onAction`).
    // `handleTerminalProcessExit` drops the ref entries.
    if (isDirtyTab(node) || isExternallyModifiedTab(node)) {
      void (async () => {
        const okToClose = await confirmEditorTabClose(node);
        if (okToClose) handleTerminalProcessExit(id);
      })();
      return;
    }
    handleTerminalProcessExit(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model]);

  // F23: cycle the selected tab within the focused (active) tabset — scoped to
  // that tabset only, never jumping across tabsets or layout parts. `delta` is
  // +1 (next) / -1 (previous); the selection wraps around. "Focused part" is
  // flexlayout's own active tabset: a tab click (SELECT_TAB) or a mousedown
  // inside a tab's content (the Tab view dispatches SET_ACTIVE_TABSET) sets
  // it, so it tracks whatever part the user last interacted with. The index
  // math lives in `cycleTabIndex` (pure, unit-tested); the result indexes this
  // tabset's own children, so the cycle cannot escape it. Defined before the
  // keydown effect so the dep array can reference it.
  const cycleTab = useCallback((delta) => {
    const tabset = model?.getActiveTabset?.();
    if (!tabset) return;
    const tabs = tabset.getChildren?.() ?? [];
    if (tabs.length === 0) return;
    const current = tabset.getSelected?.() ?? -1;
    const next = cycleTabIndex(current, tabs.length, delta);
    const target = tabs[next];
    const targetId = target?.getId?.();
    if (targetId) {
      // The same action a tab click dispatches: selects the tab and keeps its
      // tabset active (SELECT_TAB sets `_activeTabSet`), so focus stays put.
      // Tab-click focus fix: the SELECT_TAB model change (handleModelChange)
      // focuses the component on the target tab — the single funnel shared with
      // mouse-click tab switching and the palette's "Jump to". No explicit
      // focusComponent here; calling it too would focus twice.
      model.doAction(Actions.selectTab(targetId));
    }
  }, [model]);

  // Open a file (by absolute path) in a new file-backed editor tab. Shared by
  // the F9 Open dialog and the native drag-drop file path (phase 2). Reads via
  // readTextFile (backend 20 MiB cap; invalid UTF-8 = binary → failure); on
  // failure toasts the classified reason and opens nothing. The tab config
  // carries `filePath` so the binding survives layout save/restore, the tab is
  // named after the file, helpText is the full path (tab tooltip), and the
  // Monaco content stays out of the layout JSON (R10). EditorComponent skips
  // its own mount read when content is given.
  const openFilePathInEditor = useCallback(async (path) => {
    if (!path) return;
    const res = await window.electronAPI.readTextFile(path);
    if (!res?.success) {
      showToast(fileBaseName(path), classifyReadError(res?.error));
      return;
    }

    const newCounter = editorCounter + 1;
    setEditorCounter(newCounter);
    const editorId = `editor-${newCounter}`;
    // F21: focus the new editor once Monaco is ready.
    requestFocus(editorId);
    const nextStates = {
      ...editorStatesRef.current,
      [editorId]: {
        ...(editorStatesRef.current[editorId] || {}),
        content: res.content ?? '',
        // Bug 10: seed the effective language (extension-derived, plaintext
        // fallback) so the tab mounts with it instead of the 'javascript'
        // default and `buildLayoutJson` can persist it as config.editorLanguage.
        language: languageForFileName(path) || 'plaintext',
      },
    };
    setEditorStates(nextStates);
    editorStatesRef.current = nextStates;

    layoutRef.current?.addTabToActiveTabSet({
      type: 'tab',
      name: fileBaseName(path),
      component: 'editor',
      id: editorId,
      // F9: full path as the tab tooltip (flexlayout renders helpText as
      // the tab button's title attribute); persisted with the layout.
      helpText: path,
      // F13: the tab name is the file name — rename is disabled for
      // file-backed tabs (overrides the global `tabEnableRename`).
      enableRename: false,
      config: { filePath: path },
    });
  }, [editorCounter, requestFocus]);

  // F9: open a file in a new editor tab bound to its path. Native open
  // dialog (tauri-plugin-dialog); the read + tab creation live in
  // openFilePathInEditor (shared with the native drag-drop file path).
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
    await openFilePathInEditor(path);
  }, [openFilePathInEditor]);

  // F22: Minimap toggle for the editor context menu (and the fab menu uses the
  // same setting). Global — one setting for the whole app; the editor's own
  // fab button toggles it identically.
  const toggleMinimap = useCallback(() => {
    applyPatch({ editorMinimap: !(settings.editorMinimap !== false) });
  }, [applyPatch, settings.editorMinimap]);

  // F22: hand the app-level context-menu actions (Open / Minimap) to the
  // platform registry the context-menu commands read from. Per-tab actions
  // (Save / Save As / Open File location) are registered by EditorComponent.
  useEffect(() => {
    setEditorContextMenuGlobalActions({ openFile: openFileInEditor, toggleMinimap });
  }, [openFileInEditor, toggleMinimap]);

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
      // F13: binding the tab to a file disables rename — the name is the
      // file name (overrides the global `tabEnableRename`).
      enableRename: false,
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
      // F20: top-bar chords — single unmodified keys while the top bar has
      // focus (Ctrl+T shows *and* focuses it). Checked before the modifier
      // bindings: a chord is a bare key, so it can never collide with them,
      // and the early return keeps the top bar's own keys (arrows, Enter on
      // a focused button) untouched — they are not chords. Stands down
      // while a text entry inside/around the bar is being typed into.
      if (
        topBarRef.current &&
        topBarRef.current.contains(document.activeElement) &&
        !isTextEntryTarget(document.activeElement)
      ) {
        // Escape while the top bar is focused hides it, exactly like a
        // subsequent Ctrl+T close: hide + restore focus to the component
        // that was in use before the bar opened (the chord path below
        // deliberately does NOT restore — its actions place focus).
        if (
          event.key === 'Escape' &&
          !event.ctrlKey && !event.shiftKey && !event.altKey && !event.metaKey
        ) {
          event.preventDefault();
          event.stopPropagation();
          setIsTopBarVisible(false);
          if (isTopBarVisible) restoreLastFocus();
          return;
        }
        const chordAction = matchesChord(event);
        if (chordAction) {
          event.preventDefault();
          event.stopPropagation();
          chordActionsRef.current[chordAction]?.();
          // Bug B: the top bar is a transient launcher, not a persistent
          // toolbar — close it after the chord action runs (menu-like
          // behaviour). Done for EVERY chord, not just the ones that add a
          // tab, so the bar never lingers after a keyboard action. Focus ends
          // up somewhere sensible: the add paths requestFocus the new
          // component, and the settings/palette chords focus their own modal /
          // input (which mount in the same re-render that unmounts the bar).
          setIsTopBarVisible(false);
          return;
        }
      }
      if (matchesBinding(event, settings.shortcuts.toggleTopBar)) {
        event.preventDefault();
        event.stopPropagation();
        setIsTopBarVisible((prev) => !prev);
        // Top-bar focus restore: closing the bar returns focus to the
        // component that was in use when the toggle was invoked — the bar's
        // root unmounts and the browser would otherwise drop focus to the
        // body. Opening needs nothing (TopBar focuses itself on mount). The
        // chord path above deliberately does NOT restore: its own actions
        // place focus (the add paths requestFocus the new component; the
        // settings/palette chords focus their modal/input).
        if (isTopBarVisible) restoreLastFocus();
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
      } else if (matchesBinding(event, settings.shortcuts.tabNext)) {
        // F23: next tab within the focused tabset (wraps).
        event.preventDefault();
        event.stopPropagation();
        cycleTab(1);
      } else if (matchesBinding(event, settings.shortcuts.tabPrevious)) {
        // F23: previous tab within the focused tabset (wraps).
        event.preventDefault();
        event.stopPropagation();
        cycleTab(-1);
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
  }, [settings.shortcuts, settingsOpen, paletteOpen, addSplitTerminal, closeActiveTab, openFileInEditor, model, adjustQuakeHeight, cycleTab, isTopBarVisible, restoreLastFocus]);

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

  // Native Tauri drag-drop — positional file drop (#42). The native handler
  // supplies real file paths (WebView2's HTML5 DnD gives none). Rather than
  // always dropping into the active tabset, mirror the OS drag into
  // FlexLayout's own drag engine so the user gets the same drop zones /
  // edge-dock indicators as an internal tab drag, and the file lands where
  // they release it.
  //
  // The OS drag emits no DOM mouse events, so `drag-over` positions become
  // synthesised `mousemove`s and `drag-drop` becomes a `mouseup` (FlexLayout
  // runs Actions.addNode at that target). The mirrored drag starts
  // *synchronously* on `drag-enter` — awaiting the file read first lost
  // every drop released before the IPC resolved — while the read runs in
  // parallel as a validation gate (see fileDrag.js). The controller is
  // created once: all adapters read refs / stable setters, so the event
  // handlers below never re-subscribe on counter or model churn.
  const fileDragControllerRef = useRef(null);
  if (!fileDragControllerRef.current) {
    fileDragControllerRef.current = createNativeFileDragController({
      readTextFile: (path) => window.electronAPI.readTextFile(path),
      allocateEditorId,
      seedEditorState: (editorId, path) => {
        // Language-only (Bug 10): no `content` key, so EditorComponent
        // does its own mount read for this file-backed tab.
        const nextStates = {
          ...editorStatesRef.current,
          [editorId]: { language: languageForFileName(path) || 'plaintext' },
        };
        editorStatesRef.current = nextStates;
        setEditorStates(nextStates);
      },
      removeEditorState: (editorId) => {
        if (!(editorId in editorStatesRef.current)) return;
        const nextStates = { ...editorStatesRef.current };
        delete nextStates[editorId];
        editorStatesRef.current = nextStates;
        setEditorStates(nextStates);
      },
      startDrag: (json, onDrop) => {
        if (!layoutRef.current) return false; // layout not mounted yet
        try {
          layoutRef.current.addTabWithDragAndDrop(undefined, json, onDrop);
          // Stop FlexLayout's HTML5 drag listeners (and their `_dragDepth`
          // bookkeeping) from reacting to WebKitGTK's DOM drag events while
          // the native mirror owns the drag (#42).
          suppressGlassDomDrag(DragDrop.instance);
          return true;
        } catch (e) {
          console.error('file drag start failed:', e);
          return false;
        }
      },
      synthesize: synthesizeMouse,
      cancelDrag: () => cancelMirroredDrag(DragDrop.instance),
      deleteTab: (editorId) => {
        // Direct model action (bypasses the close-confirm `onAction`):
        // a freshly dropped, unreadable file has no buffer worth keeping.
        // Guarded by existence — the user may have closed it already.
        const m = modelRef.current;
        if (m?.getNodeById?.(editorId)) m.doAction(Actions.deleteTab(editorId));
      },
      toast: (name, detail) => showToastRef.current?.(name, detail),
      requestFocus,
    });
  }

  const cssPosition = (event) =>
    toCssPosition(event?.payload?.position, window.devicePixelRatio || 1);

  const handleFileDragEnter = useCallback((event) => {
    fileDragControllerRef.current?.handleEnter({
      paths: event?.payload?.paths,
      position: cssPosition(event),
    });
  }, []);

  const handleFileDragOver = useCallback((event) => {
    fileDragControllerRef.current?.handleOver({ position: cssPosition(event) });
  }, []);

  const handleFileDragDrop = useCallback((event) => {
    fileDragControllerRef.current?.handleDrop({ position: cssPosition(event) });
  }, []);

  const handleFileDragLeave = useCallback(() => {
    fileDragControllerRef.current?.handleLeave();
  }, []);

  useEffect(() => {
    let cancelled = false;
    const unlistenFns = [];
    const register = (promise) => promise.then((fn) => {
      if (cancelled) fn();
      else unlistenFns.push(fn);
    });
    register(listen('tauri://drag-enter', handleFileDragEnter));
    register(listen('tauri://drag-over', handleFileDragOver));
    register(listen('tauri://drag-drop', handleFileDragDrop));
    register(listen('tauri://drag-leave', handleFileDragLeave));
    return () => {
      cancelled = true;
      unlistenFns.forEach((fn) => fn());
    };
  }, [handleFileDragEnter, handleFileDragOver, handleFileDragDrop, handleFileDragLeave]);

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
              // Bug 7: disable the context-menu Split item while this
              // terminal's tabset is maximized (a split there is a no-op).
              // The factory runs on every Layout render (App re-renders on
              // each model change), so this reads the live maximize state and
              // re-enables by itself after a restore.
              splitDisabled={isSplitBlocked(model, id)}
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
              onExternalChange={handleExternalChange}
              onDirtyChange={handleDirtyChange}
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
      // F14: drop any external-change flag for the closing tab (the editor
      // component unmounts and stops polling; the ref entry must not linger).
      delete externalChangeRef.current[terminalId];
      // Dirty-buffer: same — drop any unsaved-changes flag for the closing tab.
      delete dirtyRef.current[terminalId];
      // Close-focus fix: capture the parent tabset + selection state BEFORE the
      // delete removes the node from the tree; `handleModelChange` consumes it
      // to focus the tab flexlayout reveals in its place.
      closeFocusRef.current = captureCloseFocusContext(model, terminalId);
      model.doAction(Actions.deleteTab(terminalId));
    }
  };

  // F14: confirmation shown before closing a file-backed editor tab whose file
  // changed on disk after it was opened. Resolves true when the close should
  // proceed. A dialog failure fails safe (false → the tab stays open), so a
  // broken dialog can never silently discard a stale view.
  const confirmExternalChangeClose = async (node) => {
    const name = node?.getName?.() || node?.getId?.() || 'the file';
    try {
      return await confirmNativeDialog(
        `"${name}" was changed on disk after this tab was opened.\n\n` +
        `The tab shows a stale view. Closing discards the current buffer; the ` +
        `newer file on disk is not modified. Close anyway?`,
        { title: 'File changed on disk', kind: 'warning', okLabel: 'Close tab', cancelLabel: 'Keep open' }
      );
    } catch (e) {
      console.error('F14: close confirmation failed:', e);
      return false;
    }
  };

  // F14: true when the tab is a file-backed editor tab flagged as externally
  // modified (its file changed on disk after the buffer was loaded).
  const isExternallyModifiedTab = (node) =>
    !!node && node.getComponent?.() === 'editor' && !!externalChangeRef.current[node.getId()];

  // Dirty-buffer: true when the tab is a file-backed editor tab with unsaved
  // buffer changes (the live buffer differs from the last load/save content).
  const isDirtyTab = (node) =>
    !!node && node.getComponent?.() === 'editor' && !!dirtyRef.current[node.getId()];

  // Dirty-buffer + F14: confirmation shown before closing a file-backed editor
  // tab that has unsaved changes, a changed-on-disk file, or both. Resolves
  // true when the close should proceed. The two flags are independent:
  //   - dirty only      → unsaved-changes prompt.
  //   - external only   → F14's changed-on-disk prompt (unchanged behaviour).
  //   - both            → a combined prompt that mentions both (unsaved changes
  //     lead — it is the user's own work at risk).
  // A dialog failure fails safe (false → the tab stays open), matching F14, so
  // a broken dialog can never silently discard unsaved work.
  const confirmEditorTabClose = async (node) => {
    const id = node?.getId?.();
    const prompt = resolveEditorClosePrompt(
      !!dirtyRef.current[id],
      !!externalChangeRef.current[id]
    );
    if (prompt === 'none') return true; // nothing to confirm
    if (prompt === 'external') return confirmExternalChangeClose(node); // F14 unchanged
    const name = node?.getName?.() || id || 'the file';
    let message;
    if (prompt === 'both') {
      message =
        `"${name}" has unsaved changes, and the file was also changed on disk ` +
        `after this tab was opened.\n\n` +
        `Closing discards your unsaved changes; the newer file on disk is not ` +
        `modified. Close anyway?`;
    } else {
      message =
        `"${name}" has unsaved changes.\n\n` +
        `Closing the tab discards them permanently; the file on disk is not ` +
        `modified. Close anyway?`;
    }
    try {
      return await confirmNativeDialog(message, {
        title: 'Unsaved changes',
        kind: 'warning',
        okLabel: 'Close tab',
        cancelLabel: 'Keep open',
      });
    } catch (e) {
      console.error('dirty-buffer: close confirmation failed:', e);
      return false; // fail safe — keep the tab open
    }
  };

  // F14 + dirty-buffer: flexlayout routes the tab close button through
  // `layout.doAction`, which consults this `onAction` hook — returning
  // `undefined` cancels the action. For a flagged (externally modified) or
  // dirty (unsaved-changes) editor tab we cancel the immediate close, ask the
  // user, and re-dispatch the very same action directly on the model if they
  // confirm (a direct `model.doAction` bypasses `onAction`, so no re-entry).
  // Every other action passes through untouched.
  const handleLayoutAction = useCallback((action) => {
    if (action?.type === Actions.DELETE_TAB) {
      const id = action.data?.node;
      // Close-focus fix: capture before flexlayout executes the delete — the
      // node is gone from the tree by the time `onModelChange` runs. Covers the
      // X button and the single-tab-stretch close. The confirm-redispatch below
      // reuses this capture: the native dialog blocks any interleaving action,
      // and every other delete re-captures before its own dispatch, so a stale
      // capture (user cancelled) is never consumed.
      closeFocusRef.current = captureCloseFocusContext(model, id);
      const node = model?.getNodeById?.(id);
      if (isDirtyTab(node) || isExternallyModifiedTab(node)) {
        void (async () => {
          const okToClose = await confirmEditorTabClose(node);
          if (okToClose) {
            delete externalChangeRef.current[id];
            delete dirtyRef.current[id];
            model?.doAction?.(action);
          }
        })();
        return undefined; // cancel — the confirmation decides
      }
    }
    return action;
    // `isDirtyTab`/`isExternallyModifiedTab`/`confirmEditorTabClose` read only
    // the refs and the dialog plugin, so `model` is the only meaningful dep.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model]);

  // F14 + dirty-buffer: the tab indicators. flexlayout renders `iconFactory`'s
  // node as the tab button's leading content (before the name), so the
  // name = filename convention and the F13 rename-disable stay untouched.
  // Two independent, visually distinct markers:
  //   - dirty (unsaved changes): a blue ● — the user's own edits are at risk.
  //   - external (F14, changed on disk): an amber ★ — the buffer may be stale.
  // A tab that is BOTH shows both (the wrapper keeps them aligned); hiding one
  // would lose information. Everything else renders nothing.
  const iconFactory = useCallback((node) => {
    const dirty = isDirtyTab(node);
    const ext = isExternallyModifiedTab(node);
    if (!dirty && !ext) return null;
    return (
      <span className="editor-tab-indicators">
        {dirty && (
          <span
            className="editor-tab-dirty-dot"
            title="Unsaved changes — closing will discard them"
          >
            ●
          </span>
        )}
        {ext && (
          <span
            className="editor-tab-ext-star"
            title="Changed on disk — the buffer may be stale"
          >
            ★
          </span>
        )}
      </span>
    );
    // `isDirtyTab`/`isExternallyModifiedTab` read only the refs, so the stable
    // closure sees fresh state; the tick re-render refreshes the star.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // F5: dismiss one exit toast.
  const dismissExitToast = useCallback((toastId) => {
    setExitToasts((prev) => prev.filter((t) => t.id !== toastId));
  }, []);

  // Show a notification toast. `detail` is an explicit message — used for
  // non-exit notifications such as file-drop rejections. Exit toasts omit it
  // and ToastStack derives the detail from `exitCode` instead.
  const showToast = (name, detail) => {
    exitToastSeq.current += 1;
    setExitToasts((prev) => [
      ...prev.slice(-(MAX_TOASTS - 1)),
      { id: exitToastSeq.current, name, detail },
    ]);
  };
  // Keep the native file-drag controller's toast adapter current (it is
  // created once, above, before this definition exists).
  useEffect(() => {
    showToastRef.current = showToast;
  });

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

  const addNewTerminal = async () => {
    // F1: inherit the active terminal's cwd when it reports one (see
    // addSplitTerminal); null → home, the pre-F1 behaviour.
    const cwd = await getActiveTerminalCwd();
    const newCounter = terminalCounter + 1;
    setTerminalCounter(newCounter);
    // F21: focus the new terminal once it is ready.
    requestFocus(`terminal-${newCounter}`);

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
    // F21: focus the new editor once Monaco is ready.
    requestFocus(`editor-${newCounter}`);

    layoutRef.current.addTabToActiveTabSet({
      type: 'tab',
      // F22: layout-derived name — "Editor" when no other editor tab is on
      // the layout; "Editor 2"/" 3" … only when that name is taken. The id
      // stays counter-based (uniqueness); the name reflects the layout.
      name: nextGenericTabName('editor', getComponentTabNames('editor')),
      component: 'editor',
      id: `editor-${newCounter}`
    });
  };

  const addNewSpreadsheet = () => {
    const newCounter = spreadsheetCounter + 1;
    setSpreadsheetCounter(newCounter);
    // F21: focus the new spreadsheet once it is ready.
    requestFocus(`spreadsheet-${newCounter}`);

    layoutRef.current.addTabToActiveTabSet({
      type: 'tab',
      // F22: layout-derived name, same scheme as the editor above.
      name: nextGenericTabName('spreadsheet', getComponentTabNames('spreadsheet')),
      component: 'spreadsheet',
      id: `spreadsheet-${newCounter}`
    });
  };

  // ---------------------------------------------------------------------------
  // Native-DnD rewrite (phase 1): top-bar → layout drag on mouse events.
  //
  // The top bar's component/shell buttons used to be HTML5 `draggable` and
  // leaned on FlexLayout's `onExternalDrag`/`onDragEnter` path. Enabling the
  // native Tauri drag-drop handler (phase 2) replaces WebView2's internal
  // IDropTarget, which kills HTML5 drag events — so the top-bar drag is being
  // moved onto plain mouse events here, driving FlexLayout's own mouse-based
  // drag engine (`addTabWithDragAndDrop`) instead.
  //
  // A plain click (no movement) must still add the component, but FlexLayout's
  // `addTabWithDragAndDrop` starts its drag immediately with no start position
  // (DragDrop._startX/_startY = 0) and no click callback, so it cannot be
  // handed the mousedown event. We therefore gate the drag ourselves: record
  // the mousedown, and only hand off to FlexLayout once the pointer has moved
  // past the same 5px threshold FlexLayout uses. A mouseup before that is a
  // click. This also keeps `newTabJson` unset on the click path, so a stale
  // drag JSON can never hijack a later FlexLayout tab reorder.
  // ---------------------------------------------------------------------------
  const cancelDeferredDrag = () => {
    const pending = deferredDragRef.current;
    if (!pending) return;
    deferredDragRef.current = null;
    document.removeEventListener('mousemove', pending.onMouseMove);
    document.removeEventListener('mouseup', pending.onMouseUp);
  };

  const startDeferredDrag = (e, buildDrag, onClickAction) => {
    if (e.button !== 0) return; // left button only; let right/middle behave normally
    // The buttons are user-select:none, but suppress the default mousedown
    // behaviour too (matches FlexLayout's own tab drag, which preventDefaults
    // the mousedown) so no text selection / native drag can start.
    e.preventDefault();
    cancelDeferredDrag(); // a new mousedown supersedes any pending drag
    const startX = e.clientX;
    const startY = e.clientY;

    const onMouseMove = (moveEvent) => {
      if (!deferredDragRef.current) return;
      if (Math.abs(startX - moveEvent.clientX) > 5 || Math.abs(startY - moveEvent.clientY) > 5) {
        cancelDeferredDrag();
        const { json, onDrop } = buildDrag();
        layoutRef.current?.addTabWithDragAndDrop(undefined, json, onDrop);
      }
    };

    const onMouseUp = () => {
      if (!deferredDragRef.current) return; // drag already started; FlexLayout owns it
      cancelDeferredDrag();
      onClickAction?.();
    };

    deferredDragRef.current = { startX, startY, onMouseMove, onMouseUp };
    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);
  };

  // Tab JSON for a dragged top-bar component button. Mirrors the click paths
  // (addNewTerminal/addNewEditor/addNewSpreadsheet): counter-based id,
  // layout-derived name, default shell honoured for terminals. The name is
  // computed here (drag start) rather than at drop time — a single-pointer
  // drag cannot change the layout between the two.
  const buildComponentDragJson = (componentType) => {
    let json;
    if (componentType === 'terminal') {
      const newCounter = terminalCounter + 1;
      setTerminalCounter(newCounter);
      json = {
        type: 'tab',
        name: nextTerminalTabName(settings.defaultShell),
        component: 'terminal',
        id: `terminal-${newCounter}`,
      };
      if (settings.defaultShell) {
        json.config = { shellId: settings.defaultShell };
      }
    } else if (componentType === 'editor') {
      const newCounter = editorCounter + 1;
      setEditorCounter(newCounter);
      json = {
        type: 'tab',
        name: nextGenericTabName('editor', getComponentTabNames('editor')),
        component: 'editor',
        id: `editor-${newCounter}`,
      };
    } else {
      const newCounter = spreadsheetCounter + 1;
      setSpreadsheetCounter(newCounter);
      json = {
        type: 'tab',
        name: nextGenericTabName('spreadsheet', getComponentTabNames('spreadsheet')),
        component: 'spreadsheet',
        id: `spreadsheet-${newCounter}`,
      };
    }
    return {
      json,
      onDrop: (node) => {
        // F21: focus the dropped component once it is ready. `node` is
        // undefined when the drag was cancelled.
        if (node?.getId?.()) requestFocus(node.getId());
      },
    };
  };

  // Shell button drag: a terminal tab bound to the dragged shell.
  const buildShellDragJson = (shell) => {
    const newCounter = terminalCounter + 1;
    setTerminalCounter(newCounter);
    return {
      json: {
        type: 'tab',
        name: nextTerminalTabName(shell.id),
        component: 'terminal',
        id: `terminal-${newCounter}`,
        config: { shellId: shell.id },
      },
      onDrop: (node) => {
        if (node?.getId?.()) requestFocus(node.getId());
      },
    };
  };

  const handleComponentMouseDown = (componentType, e) => {
    startDeferredDrag(
      e,
      () => buildComponentDragJson(componentType),
      () => {
        if (componentType === 'terminal') addNewTerminal();
        else if (componentType === 'editor') addNewEditor();
        else if (componentType === 'spreadsheet') addNewSpreadsheet();
      }
    );
  };

  const handleShellMouseDown = (shell, e) => {
    // Drag-only (matches the previous HTML5 behaviour): a click does nothing.
    startDeferredDrag(e, () => buildShellDragJson(shell), undefined);
  };

  // F20: wire the top-bar chord actions. Assigned every render (after the
  // handlers above exist) into the ref the keydown effect reads, so the effect
  // — defined earlier in the file — never hits a TDZ dep-array reference. The
  // chord map itself (which key → which action) is fixed in
  // `TOPBAR_CHORDS` (platform/shortcuts.js).
  chordActionsRef.current = {
    newTerminal: addNewTerminal,
    newEditor: addNewEditor,
    newSpreadsheet: addNewSpreadsheet,
    splitTerminal: addSplitTerminal,
    openSettings: () => setSettingsOpen(true),
    openCommandPalette: () => setPaletteOpen(true),
  };

  // F8: command palette entries, rebuilt each render so tab jumps and
  // handlers are always current. Tab jumps reuse the same `selectTab` action
  // a tab click dispatches (works across tabsets); the SELECT_TAB model change
  // (handleModelChange) focuses the component on the target tab — the single
  // funnel shared with mouse-click tab switching and the Ctrl+Tab cycle. The
  // rest call the existing handlers verbatim — no duplicated logic.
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
        run: () => {
          // Tab-click focus fix: the SELECT_TAB model change focuses the
          // component on this tab (the palette has already closed by the time
          // `run` executes, so there is no input to steal focus back from). No
          // explicit focusComponent here — that would focus twice.
          model.doAction(Actions.selectTab(id));
        },
      });
    });
    return jumps;
  };

  // Bug 7: the palette's "Split terminal" entry splits the active tabset
  // (`addSplitTerminal()` with no target). While that tabset is maximized the
  // split is a no-op (addSplitTerminal guards it), so the entry is omitted —
  // it reappears on restore. Computed per render (the list is rebuilt each
  // render, and App re-renders on every model change) so it tracks the live
  // maximize state with no stale memo.
  const splitBlocked = isTabsetMaximized(model, model?.getActiveTabset?.()?.getId?.());

  const paletteCommands = [
    ...collectTabJumps(),
    {
      id: 'toggle-top-bar',
      label: 'Toggle top bar',
      run: () => {
        setIsTopBarVisible((prev) => !prev);
        // Top-bar focus restore: same as the Ctrl+T toggle — closing the bar
        // returns focus to the component that was in use (the palette's input
        // unmounts with it, so focus would otherwise drop to the body).
        if (isTopBarVisible) restoreLastFocus();
      },
    },
    { id: 'open-settings', label: 'Open settings', run: () => setSettingsOpen(true) },
    { id: 'new-terminal', label: 'New terminal', run: () => addNewTerminal() },
    // Bug 7: omitted while the active tabset is maximized (the split would be
    // a no-op); reappears on restore.
    ...(splitBlocked ? [] : [
      { id: 'split-terminal', label: 'Split terminal', run: () => addSplitTerminal() },
    ]),
    { id: 'close-tab', label: 'Close tab', run: () => closeActiveTab() },
    { id: 'new-editor', label: 'New editor', run: () => addNewEditor() },
    { id: 'open-file', label: 'Open file…', run: () => openFileInEditor() },
    { id: 'new-spreadsheet', label: 'New spreadsheet', run: () => addNewSpreadsheet() },
    // Quit: same path as the tray's Quit and the top-bar ✕ — window_control
    // ("close") closes the main window; the run loop then tears the PTYs down,
    // flushes the config and exits the process (lib.rs WindowEvent::Destroyed).
    {
      id: 'quit',
      label: 'Quit',
      run: () => window.electronAPI?.windowControl?.('close'),
    },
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
          // Bug 10: the pure persist transform (platform/editorLayoutState.js).
          // File-backed tabs keep `filePath` and persist the effective language
          // as `editorLanguage` (chosen dropdown value, else the extension
          // fallback) while `editorContent` stays out of the layout — content
          // lives in the file (R10 write amplification), and a stale legacy
          // `editorContent` is stripped. In-memory tabs keep persisting
          // {editorContent, editorLanguage}; a tab with no state entry is left
          // untouched (undefined → no config write).
          const nextConfig = editorConfigForLayout(nodeJson.config, editorState);
          if (nextConfig !== undefined) {
            nodeJson.config = nextConfig;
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

  const handleModelChange = (newModel, action) => {
    // Bug A: SET_ACTIVE_TABSET is runtime focus state (which part the add
    // paths / tab cycling target), not a layout change — the active tabset is
    // not part of the serialised layout (Model.toJson emits global/borders/
    // layout only), so there is nothing to persist and no structural change to
    // re-traverse. The focus-cycle sync dispatches this on every alt+arrow, so
    // skip the save + revision bump to avoid a wasteful layout write per focus
    // change. Real structural changes (add/close/move/…) still save.
    if (action?.type === Actions.SET_ACTIVE_TABSET) return;
    // Close-focus fix: a tab was deleted — move focus to the tab flexlayout
    // revealed in its place. Both close paths funnel through here (Ctrl+W via
    // direct `model.doAction`, X button via flexlayout's `layout.doAction`), so
    // this single consumer covers both. The capture ran just before the delete
    // (the node is gone from the tree now); `resolveCloseFocusTarget` returns
    // null when there is nothing to focus — the closed tab was not the
    // selection (selection unchanged → focus stays put), or no component
    // remains at all (last tab of the only tabset). When the closed tab was
    // the LAST of its tabset (tabset gone/empty, nothing revealed), the
    // resolver falls back to a remaining component — the nearest surviving
    // sibling tabset's selected tab, else the first remaining one in visit
    // order — so focus is not lost (2026-12-18 follow-up).
    if (action?.type === Actions.DELETE_TAB) {
      const ctx = closeFocusRef.current;
      closeFocusRef.current = null;
      const targetId = resolveCloseFocusTarget(newModel, ctx);
      if (targetId) {
        // `focusComponent` handles both the mounted-but-hidden (revisit) and
        // the not-yet-mounted (first visit) case — React has not committed the
        // selection re-render yet, so it defers across frames (rAF retry /
        // requestFocus mark), same as the Ctrl+Tab cycle.
        focusComponent(targetId);
        // Bug A invariant: the active tabset follows keyboard focus. No-op when
        // the tabset is already active (the Ctrl+W case).
        handleFocusChange(targetId);
      }
    }
    // Tab-click focus fix: a tab was selected — by a mouse click on the tab
    // button, by the Ctrl+Tab cycle, or by the palette's "Jump to" (all three
    // dispatch Actions.selectTab, so this is the single funnel). Focus the
    // component inside the selected tab so the user can type immediately.
    // flexlayout already set the active tabset to the clicked tab's tabset
    // (SELECT_TAB sets _activeTabSet), so the bug-A invariant holds with no
    // extra wiring; focusComponent no-ops when the component is already
    // focused. Falls through to the save/revision bump below (the selection is
    // part of the serialized layout).
    if (action?.type === Actions.SELECT_TAB) {
      const targetId = resolveTabFocusTarget(newModel, action);
      if (targetId) {
        focusComponent(targetId);
      }
    }
    // Focus-after-move fix (BACKLOG bug 4): a drag-move selects the moved tab
    // and activates the destination tabset *inside* flexlayout's drop handler
    // (`TabSetNode.drop` → `_setSelected` / `Model._setActiveTabset` are plain
    // field mutations), so this hook never sees a SELECT_TAB for it and the
    // moved component never receives focus — the user lands on the new position
    // but must click into the component before they can type. MOVE_NODE is the
    // only action a drag-move dispatches, so focus the moved component here.
    // `focusComponent` no-ops when it already has focus; `handleFocusChange`
    // is a no-op when the destination tabset is already active (flexlayout's
    // drop already set it) and syncs it otherwise (bug-A invariant).
    if (action?.type === Actions.MOVE_NODE) {
      const targetId = resolveMoveFocusTarget(newModel, action);
      if (targetId) {
        focusComponent(targetId);
        handleFocusChange(targetId);
      }
    }
    // Maximize/restore focus fix (BACKLOG bug 6): clicking a tabset's maximize
    // button (or double-clicking its header) dispatches MAXIMIZE_TOGGLE — the
    // only action a toggle dispatches (flexlayout sets/clears its maximized
    // tabset as plain field mutations, no nested SELECT_TAB), so the tab-click
    // funnel never runs and the button click leaves DOM focus on the toolbar
    // button: after both maximize and restore the affected component is left
    // without keyboard focus. The focus target is the toggled tabset's selected
    // tab — the component that is (again) the visible one — in both directions.
    // `focusComponent` no-ops when it already has focus; `handleFocusChange`
    // is a no-op when the tabset is already active (flexlayout sets the active
    // tabset on maximize and leaves it on restore) and syncs it otherwise
    // (bug-A invariant). Falls through to the save/revision bump below (the
    // maximized state is part of the serialized layout).
    if (action?.type === Actions.MAXIMIZE_TOGGLE) {
      const targetId = resolveMaximizeFocusTarget(newModel, action);
      if (targetId) {
        focusComponent(targetId);
        handleFocusChange(targetId);
      }
    }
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
    // Keystrokes update the ref only: `editorStates` state is read solely
    // for `initialContent`/`initialLanguage` at mount, and the editor's
    // sync effect guards on `!== code`, so a re-render must not re-feed
    // stale content. `buildLayoutJson` reads the ref at save flush time,
    // so the debounced save still captures the latest text. (The open-file
    // seeds above keep `setEditorStates` — they must mount with content.)
    editorStatesRef.current = {
      ...editorStatesRef.current,
      [editorId]: {
        ...(editorStatesRef.current[editorId] || { language: 'javascript' }), // Default language if new
        content
      }
    };
    scheduleSave();
  };

  const handleEditorLanguageChange = (editorId, language) => {
    // Base on the ref, not React state: the keystroke path no longer
    // updates `editorStates`, so building from state here would clobber
    // the ref's freshest content with the stale snapshot.
    // Bug 9: never fabricate `content` for a tab that has no entry. A
    // restored file-backed tab's entry is language-only (`buildLayoutJson`
    // stores `filePath` + `editorLanguage`, never content — R10), and the old
    // `{ content: '' }` default fed an empty `initialContent` into
    // EditorComponent's sync effect, wiping the live buffer and the dirty
    // baseline. `mergeLanguageState` preserves an existing entry's content and
    // creates a language-only entry otherwise (see
    // platform/initialContentSync.js). Bug 10: the merged language is what
    // `buildLayoutJson` persists as `config.editorLanguage`, so the dropdown
    // choice survives restarts.
    const newEditorStates = {
      ...editorStatesRef.current,
      [editorId]: mergeLanguageState(editorStatesRef.current[editorId], language),
    };
    setEditorStates(newEditorStates);
    editorStatesRef.current = newEditorStates;
    scheduleSave();
  };

  const handleSpreadsheetDataChange = useCallback((spreadsheetId, data) => {
    const normalizedData = normalizeSpreadsheetData(data);
    const previousData = spreadsheetStatesRef.current[spreadsheetId]?.data;
    if (previousData === normalizedData) {
      return;
    }

    // Compare against the cached last-persisted JSON only. Fall back to
    // stringifying the previous data once if the cache has no entry yet
    // (e.g. a spreadsheet seeded without going through the load path).
    const cachedJson = spreadsheetJsonRef.current[spreadsheetId];
    const previousJson = cachedJson ?? (previousData ? JSON.stringify(previousData) : '');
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
    spreadsheetJsonRef.current = {
      ...spreadsheetJsonRef.current,
      [spreadsheetId]: nextJson
    };

    scheduleSave();
  }, [scheduleSave]);

  return (
    <div className="app">
      {isTopBarVisible && (
        <Suspense fallback={null}>
          <TopBar
            onComponentMouseDown={handleComponentMouseDown}
            onShellMouseDown={handleShellMouseDown}
            onAddSplitTerminal={addSplitTerminal}
            onOpenSettings={() => setSettingsOpen(true)}
            containerRef={topBarRef}
          />
        </Suspense>
      )}
      <div className="layout-container">
        {model && (
          <Layout
            ref={layoutRef}
            model={model}
            factory={factory}
            onModelChange={handleModelChange}
            iconFactory={iconFactory}
            onAction={handleLayoutAction}
          />
        )}
      </div>
      {/* F17: one-line status bar — focused terminal's pwd, or a
          file-backed editor tab's file path (+ dirty dot). Empty for
          other focus. Lazy like the top bar so the main chunk stays
          lean; renders the same empty bar while unloaded. `layoutRevision`
          (bug 12) re-runs its refresh on structural model changes — tab
          click/select, tab close, move, maximize — so the dirty dot clears
          immediately when focus leaves a dirty editor, not up to 500 ms late. */}
      <Suspense fallback={<footer className="status-bar" aria-label="Status bar" />}>
        <StatusBar
          model={model}
          dirtyTick={dirtyTick}
          isEditorDirty={isEditorDirty}
          layoutRevision={layoutRevision}
        />
      </Suspense>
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
