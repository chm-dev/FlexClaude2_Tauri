import React, { useEffect, useRef, useState } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { WebglAddon } from '@xterm/addon-webgl';
import { SearchAddon } from '@xterm/addon-search';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { openUrl } from '@tauri-apps/plugin-opener';
import TerminalSearch from './TerminalSearch.jsx';
import { useSettings } from '../hooks/useSettings.jsx';
import { getTheme } from '../settings/themes.js';
import { matchesBinding } from '../platform/shortcuts';
import '@xterm/xterm/css/xterm.css';

// Highlight colours for the search decorations. These mirror the editor's
// (Monaco / VS Code) find widget: the current match is the blue-grey
// `editor.findMatchBackground`, the other matches are `editor.findMatchHighlightBackground`
// (#EA5C00 at 33% alpha) pre-blended over the terminal background #1e1e1e, because
// xterm decorations only accept opaque #RRGGBB. The overview-ruler colours are
// required by the addon's options but are not rendered by xterm.js.
const SEARCH_DECORATIONS = {
  matchBackground: '#623314',
  matchOverviewRuler: '#EA5C00',
  activeMatchBackground: '#515C6A',
  activeMatchColorOverviewRuler: '#515C6A',
};

// ---------------------------------------------------------------------------
// Scrollback persistence (P7: backend file store)
// ---------------------------------------------------------------------------
//
// The buffer of an *alive* terminal is kept across app restarts in a backend
// file — history only, no cwd/cursor/job state, no session resumption. Each
// terminal gets `<app config dir>/terminal-history/<terminalId>.json`
// (commands/history.rs); the file is dropped a grace period after the tab
// closes (FlexLayout keeps inactive tabs mounted, so component unmount ==
// tab close; the delay lets HMR/remounts cancel the removal — see
// pendingScrollbackRemovals).
//
// Writes happen on a multi-second timer and on lifecycle events (page hidden
// / pagehide), never per keystroke. The per-terminal text cap is
// SCROLLBACK_MAX_TEXT, as before; the old localStorage store's ~5 MB origin
// quota and oldest-first eviction are gone — files are per terminal, uncapped
// in count, and the backend enforces a hard per-file size safety net.
// Best-effort — a failed write is logged, never fatal.
//
// History is stored as PLAIN TEXT only (version 3). An earlier colored design
// (v2) stored per-line attribute runs and rebuilt them as an SGR stream; that
// proved fragile — literal-SGR fossils, marker stacking, and escape-state
// desync — and the user opted to drop color for robustness. Plain text has no
// escape state, so there is nothing for the parser to desync on. Version-2 and
// legacy version-1 entries are still read (downgraded to text): pre-P7
// localStorage entries are migrated into the backend file on first read
// (see loadScrollbackHistory), and the backend stores whatever envelope the
// renderer writes, so old shapes keep working.

const SCROLLBACK_MAX_TEXT = 128 * 1024; // cap per terminal (~100–150 KB per design)
// xterm scrollback: how many lines the buffer keeps above the viewport. The
// window is fixed at 40 rows, so 800 lines ≈ 20 screens of scroll-up history.
// This bounds BOTH live scrolling and the persisted/restored history — capture
// reads from the buffer, so it can never exceed this. SCROLLBACK_MAX_TEXT above
// stays as a separate storage safety net.
const SCROLLBACK_LINES = 800;
const SCROLLBACK_FLUSH_INTERVAL_MS = 5000;
const SCROLLBACK_VERSION = 3;
// Historical: older builds wrote a '--- previous session ---' marker line at
// the top of restored history. It is no longer written; it is stripped from
// old saved entries on read so it doesn't linger after the upgrade.
const LEGACY_SESSION_MARKER = '--- previous session ---';
// Pre-P7 builds persisted to localStorage under this key prefix. The keys are
// drained into the backend file store once (loadScrollbackHistory) and never
// written again.
const LEGACY_SCROLLBACK_KEY_PREFIX = 'scrollback:';

// Unmount means "tab closed" (FlexLayout keeps inactive tabs mounted), so
// cleanup drops the history file — but *deferred*. Vite HMR (dev) also
// unmounts and remounts the component, and a delete there destroys the
// history the remount's restore is about to read. A remount restores within
// milliseconds and cancels the pending removal; a real tab close has no
// remount, so the file is dropped after the grace period.
const SCROLLBACK_REMOVE_GRACE_MS = 1500;
const pendingScrollbackRemovals = new Map(); // terminalId -> timeout id

// Walk the buffer newest→oldest, keeping the most recent lines up to the cap.
// `normal` rather than `active`: full-screen apps (vim/less) switch `active`
// to the alternate screen, which is scratch space with nothing worth keeping.
// Each physical line is captured with `BufferLine.translateToString(true)` —
// trailing no-content cells trimmed — as a plain string.

// Drop trailing blank lines from the captured array. The rows below the cursor
// in the viewport are empty, and persisting them restores dead space beneath
// the prompt — the live session's output then lands above that gap instead of
// at the bottom. Applied at capture (so the garbage never enters storage) and
// at restore (so entries polluted by an earlier build are cleaned on read).
const trimTrailingBlankLines = (lines) => {
  let end = lines.length;
  while (end > 0 && !(lines[end - 1] && lines[end - 1].trim())) end--;
  return end === lines.length ? lines : lines.slice(0, end);
};

const captureScrollbackLines = (terminal) => {
  const buffer = terminal.buffer.normal;
  // Collect physical lines newest→oldest so the byte cap can stop us while
  // still keeping the most recent content. Remember which are wrap
  // continuations; we stitch them back together below.
  const physical = [];
  let bytes = 0;
  let hasContent = false;
  for (let y = buffer.length - 1; y >= 0; y--) {
    const line = buffer.getLine(y);
    if (!line) continue;
    const text = line.translateToString(true);
    if (text) hasContent = true;
    const lineBytes = text.length + 1; // text + '\n' separator
    if (physical.length > 0 && bytes + lineBytes > SCROLLBACK_MAX_TEXT) {
      break; // cap reached: keep the most recent lines only
    }
    physical.push({ text, wrapped: line.isWrapped === true });
    bytes += lineBytes;
  }
  if (!hasContent) return null;
  // Reverse to oldest→newest, then re-join wrap continuations into their
  // logical lines. Without this, a line wider than the terminal is stored as
  // separate fragments; the restore writes them as independent short lines and
  // xterm's reflow can never merge them again (reflow only joins lines flagged
  // isWrapped, and text written fresh is not flagged). The result is restored
  // history stuck at fragment width no matter how wide the terminal gets.
  physical.reverse();
  const lines = [];
  for (const { text, wrapped } of physical) {
    if (wrapped && lines.length > 0) {
      lines[lines.length - 1] += text;
    } else {
      lines.push(text);
    }
  }
  const trimmed = trimTrailingBlankLines(lines);
  if (trimmed.length === 0) return null; // nothing but viewport garbage
  return trimmed;
};

const persistScrollback = (terminalId, terminal) => {
  let lines;
  try {
    lines = captureScrollbackLines(terminal);
  } catch (e) {
    console.warn('Scrollback capture failed:', e);
    return;
  }
  if (!lines || lines.length === 0) {
    // Fresh or cleared buffer: drop the stored file rather than keep it stale.
    window.electronAPI.deleteTerminalHistory(terminalId).catch((e) => {
      console.warn('Scrollback remove failed:', e);
    });
    return;
  }
  const payload = { t: Date.now(), v: SCROLLBACK_VERSION, lines };
  window.electronAPI.saveTerminalHistory(terminalId, payload).then((res) => {
    if (res?.success === false) console.warn('Scrollback persist failed:', res.error);
  }).catch((e) => {
    console.warn('Scrollback persist failed:', e);
  });
};

// Parse a stored history envelope — the backend file's payload or a pre-P7
// localStorage entry — into `{savedAt, lines}`: plain text, oldest→newest,
// ready to write. Returns null when there is nothing to restore. Handles the
// current v3 shape plus the retired v1/v2 designs and the historical session
// marker (see the section comment).
const parseHistoryEntry = (parsed) => {
  const savedAt = parsed && typeof parsed.t === 'number' ? parsed.t : 0;
  // Version 3 (current): plain-text lines, restored verbatim.
  if (parsed && Array.isArray(parsed.lines) && typeof parsed.lines[0] === 'string') {
    // Strip the historical marker line from entries saved by older builds.
    const sourceLines =
      parsed.lines[0] === LEGACY_SESSION_MARKER ? parsed.lines.slice(1) : parsed.lines;
    // Defensive trim: entries polluted by an earlier build carry the empty
    // viewport rows below the cursor; drop them so the restore ends at real
    // content and the next capture persists a clean entry. An all-blank entry
    // (nothing but viewport garbage) restores nothing at all.
    const trimmed = trimTrailingBlankLines(sourceLines);
    return trimmed.length > 0 ? { savedAt, lines: trimmed } : null;
  }
  // Version 2 (retired): per-line {t, r} colored runs. Colors are gone, so
  // downgrade to the plain text of each line; the next flush persists v3.
  if (parsed && Array.isArray(parsed.lines)) {
    const texts = parsed.lines
      .map((l) => (l && typeof l.t === 'string' ? l.t : ''))
      .filter((t) => t.trim() !== '');
    if (texts.length > 0) {
      const trimmed = trimTrailingBlankLines(texts);
      return trimmed.length > 0 ? { savedAt, lines: trimmed } : null;
    }
    return null;
  }
  // Legacy version 1: plain text only (raw string or {text}).
  let text = '';
  if (typeof parsed === 'string') text = parsed;
  else if (parsed && typeof parsed.text === 'string') text = parsed.text;
  if (!text) return null;
  // Strip the historical marker line from entries saved by older builds.
  if (text.startsWith(`${LEGACY_SESSION_MARKER}\n`)) {
    text = text.slice(LEGACY_SESSION_MARKER.length + 1);
  }
  const trimmed = trimTrailingBlankLines(text.split('\n'));
  return trimmed.length > 0 ? { savedAt, lines: trimmed } : null;
};

// Load one terminal's history from the backend file store. Resolves to
// `{savedAt, lines}` (restorable) or null (nothing / failure). When the
// backend has no file, a pre-P7 localStorage entry for this terminal is
// migrated into it once — read, saved to the backend, and removed, so the
// old store is drained, not dual-written.
const loadScrollbackHistory = async (terminalId) => {
  // Cancel a removal scheduled by a previous unmount (HMR remount): this
  // remount is restoring the very entry that was queued for deletion.
  const pending = pendingScrollbackRemovals.get(terminalId);
  if (pending !== undefined) {
    clearTimeout(pending);
    pendingScrollbackRemovals.delete(terminalId);
  }
  try {
    const res = await window.electronAPI.loadTerminalHistory(terminalId);
    if (res?.success && res.exists && res.payload) {
      return parseHistoryEntry(res.payload);
    }
  } catch (e) {
    console.warn('Scrollback load failed:', e);
  }
  // One-time migration of the pre-P7 localStorage entry (if any).
  const legacyKey = `${LEGACY_SCROLLBACK_KEY_PREFIX}${terminalId}`;
  let raw = null;
  try {
    raw = localStorage.getItem(legacyKey);
  } catch {
    raw = null; // storage unavailable: nothing to migrate
  }
  if (raw === null) return null;
  let parsed = null;
  try {
    parsed = JSON.parse(raw);
  } catch {
    parsed = null;
  }
  try {
    localStorage.removeItem(legacyKey);
  } catch (e) {
    console.warn('Scrollback legacy cleanup failed:', e);
  }
  const migrated = parseHistoryEntry(parsed);
  if (!migrated) return null;
  // Persist the entry as-is (old envelope shapes parse on every later read);
  // a failed migration save leaves the localStorage copy already removed —
  // the entry is lost only if the backend write fails, logged below.
  try {
    await window.electronAPI.saveTerminalHistory(terminalId, parsed);
  } catch (e) {
    console.warn('Scrollback migration save failed:', e);
  }
  return migrated;
};

// Write the history back as PLAIN TEXT (no escape sequences at all).
// `\r\n`, not `\n`: xterm's LF moves the cursor down but does not reset it to
// column 0, so a bare `\n` would stair-step every line by the length of the
// one before it. The shell always sends CRLF, so this matches it.
const restorePlainLines = (terminal, lines, terminalId) => {
  let out = '';
  for (const text of lines) {
    if (typeof text !== 'string') continue;
    out += text + '\r\n';
  }
  // Blank-line filler + cursor-home. The new shell's startup output uses
  // ABSOLUTE cursor moves: PowerShell's version notice is `\x1b[3;1H`, and
  // PSReadLine redraws the prompt at `\x1b[<row>;<col>H`. In xterm those are
  // viewport-relative, so they only land correctly while the viewport mirrors
  // the shell's screen. Restored history sitting in the viewport breaks that
  // invariant: the notice CUP overwrites a history line mid-buffer and strands
  // the cursor there (the reproduced "fused lines / cursor jumps into history"
  // bug). So: fill `rows` blank lines to push the history entirely above the
  // viewport, then move the cursor up `rows-1` lines to park it at the
  // viewport top — matching the shell's cleared screen (line 1). Every CUP now
  // lands on blank filler instead of history. The filler is blank like the
  // shell's screen, and session output consumes it in order as it grows, so no
  // permanent gap remains. `rows` is read at write time, after the settle
  // re-fit, so it is the final row count.
  const rows = terminal.rows;
  out += '\r\n'.repeat(rows);
  if (rows > 1) out += `\x1b[${rows - 1}A`;
  terminal.write(out);
  console.log('Scrollback restored for terminal:', terminalId, 'lines=', lines.length);
};

// The WebGL renderer draws to a canvas without `preserveDrawingBuffer`, so
// screen captures (and tauri-pilot's `screenshot`) come out blank. In dev and
// test sessions — i.e. whatever the Vite dev server serves — use the DOM
// renderer so the terminal stays visible to screenshots and accessibility
// tooling. Shipped builds (vite build, DEV=false) keep WebGL for performance.
const ENABLE_WEBGL = !import.meta.env.DEV;

const TerminalComponent = ({ terminalId, shellId, initialCwd, onResize, onProcessExit, onSplitTerminal, onCloseTerminal, registerFocusable, unregisterFocusable }) => {
  const terminalRef = useRef(null);
  const xtermRef = useRef(null);
  const fitAddonRef = useRef(null);
  const containerRef = useRef(null);
  const [isReady, setIsReady] = useState(false);
  // P4: spawn-failure state. `create_terminal` resolves to
  // `{success:false, error}` (never rejects), so a failure used to slip past
  // the `.catch` and leave a blank tab. The message + Retry button render as
  // an overlay in this tab instead.
  const [spawnError, setSpawnError] = useState(null);
  // Latest spawn attempt, re-runnable from the Retry button. Set inside the
  // mount effect (same closure as terminalId/shellId/initialCwd).
  const spawnAttemptRef = useRef(null);

  // Right-click context menu. xterm.js registers no contextmenu listener of
  // its own, so the browser default (suppressed by preventDefault below) is
  // all we are replacing. The menu acts on *this* terminal — Split targets
  // the tabset the right-clicked terminal lives in, not the active one.
  const [contextMenu, setContextMenu] = useState(null);
  const contextMenuRef = useRef(null);

  const handleContextMenu = (event) => {
    event.preventDefault();
    event.stopPropagation();
    // Flip near the screen edges: clamp so the menu stays fully visible.
    // Sizes approximate the rendered menu (6 items + separators).
    const menuWidth = 200;
    const menuHeight = 250;
    const x = Math.max(4, Math.min(event.clientX, window.innerWidth - menuWidth - 4));
    const y = Math.max(4, Math.min(event.clientY, window.innerHeight - menuHeight - 4));
    setContextMenu({
      x,
      y,
      hasSelection: Boolean(xtermRef.current?.getSelection()),
    });
  };

  // Close on click-outside / Escape / any other contextmenu. Capture-phase
  // listeners so they run before the container's bubble handler: a right-click
  // over another terminal closes this menu first, then that terminal's handler
  // reopens its own. Clicks inside the menu are excluded — the items' onClick
  // closes it after the action runs.
  useEffect(() => {
    if (!contextMenu) return;
    const closeOnOutside = (event) => {
      if (contextMenuRef.current?.contains(event.target)) return;
      setContextMenu(null);
    };
    const closeOnContextMenu = () => setContextMenu(null);
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') setContextMenu(null);
    };
    document.addEventListener('mousedown', closeOnOutside, true);
    document.addEventListener('contextmenu', closeOnContextMenu, true);
    document.addEventListener('keydown', closeOnEscape, true);
    return () => {
      document.removeEventListener('mousedown', closeOnOutside, true);
      document.removeEventListener('contextmenu', closeOnContextMenu, true);
      document.removeEventListener('keydown', closeOnEscape, true);
    };
  }, [contextMenu]);

  const closeContextMenu = () => setContextMenu(null);

  // P4: Retry on the spawn-failure overlay — re-runs the same spawn attempt
  // the mount effect made (same terminalId/shell/cwd).
  const handleRetrySpawn = () => {
    setSpawnError(null);
    spawnAttemptRef.current?.();
  };

  const copySelection = () => {
    const selection = xtermRef.current?.getSelection();
    if (!selection) return;
    navigator.clipboard?.writeText(selection).catch((err) => {
      console.warn('Terminal context menu: copy failed:', err);
    });
  };

  // F3 paste: the web clipboard API hangs in this WebView2
  // (`navigator.clipboard.readText()` never settles), so read the OS
  // clipboard through the Rust `read_clipboard_text` command and feed xterm's
  // `paste()` — the same input path (bracketed paste included) the native
  // Ctrl+V paste event takes.
  const pasteFromClipboard = async () => {
    try {
      const res = await window.electronAPI.readClipboardText();
      if (res?.success && res.text) {
        xtermRef.current?.paste(res.text);
      }
    } catch (err) {
      console.warn('Terminal: paste failed:', err);
    }
  };


  const { settings } = useSettings();

  // Latest search binding for the (mount-once) document key handler, plus a
  // handle to the debounced resize flow so the live-apply effect can refit
  // and re-sync the PTY size after a font change.
  const searchBindingRef = useRef(settings.shortcuts.terminalSearch);
  // F3: copy/paste bindings, same latest-ref pattern as the search binding.
  const copyBindingRef = useRef(settings.shortcuts.copySelection);
  const pasteBindingRef = useRef(settings.shortcuts.paste);
  const handleResizeRef = useRef(null);
  useEffect(() => {
    searchBindingRef.current = settings.shortcuts.terminalSearch;
    copyBindingRef.current = settings.shortcuts.copySelection;
    pasteBindingRef.current = settings.shortcuts.paste;
  }, [settings.shortcuts]);

  // Terminal search (Monaco-style find widget)
  const searchAddonRef = useRef(null);
  const searchInputRef = useRef(null);
  const searchDebounceRef = useRef(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [wholeWord, setWholeWord] = useState(false);
  const [useRegex, setUseRegex] = useState(false);
  const [resultIndex, setResultIndex] = useState(-1);
  const [resultCount, setResultCount] = useState(0);

  // Latest search state, readable from stable callbacks / key handlers without
  // re-subscribing on every keystroke.
  const searchOpenRef = useRef(false);
  const searchTermRef = useRef('');
  const searchOptionsRef = useRef({ caseSensitive: false, wholeWord: false, regex: false });
  const openSearchRef = useRef(null);
  
  // Refs to hold latest values to avoid stale closures in ResizeObserver
  const isReadyRef = useRef(false);
  const onResizeRef = useRef(onResize);
  const onProcessExitRef = useRef(onProcessExit);

  useEffect(() => {
    isReadyRef.current = isReady;
  }, [isReady]);

  useEffect(() => {
    onResizeRef.current = onResize;
  }, [onResize]);

  useEffect(() => {
    onProcessExitRef.current = onProcessExit;
  }, [onProcessExit]);

  // ---------------------------------------------------------------------------
  // Terminal search (Monaco-style find widget)
  // ---------------------------------------------------------------------------

  // Keep the "latest state" refs in sync so stable callbacks and the key
  // handler never read stale values.
  useEffect(() => {
    searchOpenRef.current = searchOpen;
  }, [searchOpen]);

  useEffect(() => {
    searchOptionsRef.current = { caseSensitive, wholeWord, regex: useRegex };
  }, [caseSensitive, wholeWord, useRegex]);

  // Run one search step against the xterm search addon. `onDidChangeResults`
  // (subscribed when the addon is created) keeps resultIndex/resultCount in
  // sync, so this only has to trigger the search itself.
  const performSearch = useRef((direction, term, config) => {
    const addon = searchAddonRef.current;
    if (!addon) return;

    if (!term) {
      addon.clearDecorations();
      setResultIndex(-1);
      setResultCount(0);
      return;
    }

    const options = {
      caseSensitive: config.caseSensitive,
      wholeWord: config.wholeWord,
      regex: config.regex,
      noScroll: false,
      decorations: SEARCH_DECORATIONS,
    };

    try {
      if (direction === 'prev') addon.findPrevious(term, options);
      else addon.findNext(term, options);
    } catch (error) {
      // Most likely an invalid regular expression: the addon throws while
      // building the RegExp. Clear any partial highlights and report no
      // results rather than crashing the terminal.
      console.warn('Terminal search failed:', error);
      addon.clearDecorations();
      setResultIndex(-1);
      setResultCount(0);
    }
  }).current;

  // Drop any debounced incremental search that has not fired yet. Called before
  // every manual search (Enter / arrows / buttons / option toggles / prefill) so
  // a pending keystroke search cannot fire afterwards and skip a match.
  const cancelPendingSearch = () => {
    if (searchDebounceRef.current) {
      clearTimeout(searchDebounceRef.current);
      searchDebounceRef.current = null;
    }
  };

  const openSearch = () => {
    if (searchOpenRef.current) {
      // Already open: just put the cursor back in the box (Monaco behaviour).
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
      return;
    }

    // Prefill from the current selection when it is single-line, like Monaco.
    let initial = searchTermRef.current;
    const terminal = xtermRef.current;
    if (terminal && terminal.hasSelection()) {
      const selection = terminal.getSelection();
      if (selection && !/[\r\n]/.test(selection)) {
        initial = selection;
      }
    }

    setSearchTerm(initial);
    searchTermRef.current = initial;
    setSearchOpen(true);
    cancelPendingSearch();

    if (initial) {
      performSearch('next', initial, searchOptionsRef.current);
    }
  };
  openSearchRef.current = openSearch;

  const closeSearch = () => {
    setSearchOpen(false);
    cancelPendingSearch();
    searchAddonRef.current?.clearDecorations();
    setResultIndex(-1);
    setResultCount(0);
    // Hand focus back to the shell.
    xtermRef.current?.focus();
  };

  const handleTermChange = (newTerm) => {
    setSearchTerm(newTerm);
    searchTermRef.current = newTerm;

    // Debounce the incremental search so fast typing does not re-scan the whole
    // buffer on every keystroke.
    cancelPendingSearch();
    searchDebounceRef.current = setTimeout(() => {
      searchDebounceRef.current = null;
      performSearch('next', searchTermRef.current, searchOptionsRef.current);
    }, 120);
  };

  const handleToggleOption = (name) => {
    const next = { ...searchOptionsRef.current };
    if (name === 'caseSensitive') next.caseSensitive = !next.caseSensitive;
    else if (name === 'wholeWord') next.wholeWord = !next.wholeWord;
    else if (name === 'regex') next.regex = !next.regex;

    setCaseSensitive(next.caseSensitive);
    setWholeWord(next.wholeWord);
    setUseRegex(next.regex);
    searchOptionsRef.current = next;

    // Re-run immediately with the new options.
    cancelPendingSearch();
    if (searchTermRef.current) {
      performSearch('next', searchTermRef.current, next);
    }
  };

  const handleNext = () => {
    cancelPendingSearch();
    performSearch('next', searchTermRef.current, searchOptionsRef.current);
  };
  const handlePrev = () => {
    cancelPendingSearch();
    performSearch('prev', searchTermRef.current, searchOptionsRef.current);
  };

  // Focus the search box as soon as the widget is shown.
  useEffect(() => {
    if (searchOpen && searchInputRef.current) {
      searchInputRef.current.focus();
      searchInputRef.current.select();
    }
  }, [searchOpen]);

  // The configured search binding (default Ctrl+F) opens the find widget, and
  // the F3 copy/paste bindings act on this terminal's selection / input. The
  // listener is document-level (so it works regardless of how xterm routes
  // keystrokes) but only acts when this terminal or its own search box holds
  // focus, so multiple terminals never fight. The settings modal owns the
  // keyboard while open, so the bindings stand down then.
  useEffect(() => {
    const handleKeyDown = (event) => {
      if (!containerRef.current || !containerRef.current.contains(document.activeElement)) {
        return;
      }
      if (document.querySelector('.settings-overlay')) {
        return;
      }
      if (matchesBinding(event, searchBindingRef.current)) {
        event.preventDefault();
        event.stopPropagation();
        openSearchRef.current?.();
      } else if (matchesBinding(event, copyBindingRef.current)) {
        // F3: copy this terminal's selection (same code as the context menu).
        event.preventDefault();
        event.stopPropagation();
        copySelection();
      } else if (
        matchesBinding(event, pasteBindingRef.current) &&
        // …but not while typing in the find widget: that input pastes natively.
        document.activeElement !== searchInputRef.current
      ) {
        event.preventDefault();
        event.stopPropagation();
        pasteFromClipboard();
      }
    };

    // Capture phase, matching the app's other global shortcuts, so the event is
    // intercepted before xterm or the layout can act on it.
    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.removeEventListener('keydown', handleKeyDown, true);
    };
  }, []);

  // Live-apply appearance settings (D23): theme / font / size / blink changes
  // from the settings UI reach open terminals immediately. A font-size change
  // alters the character grid, so refit and re-run the debounced resize flow
  // (it no-ops when the PTY dimensions did not actually change).
  useEffect(() => {
    const terminal = xtermRef.current;
    if (!terminal) return;
    try {
      terminal.options.theme = getTheme(settings.theme).theme;
      terminal.options.fontFamily = settings.fontFamily;
      terminal.options.cursorBlink = settings.cursorBlink;
      if (terminal.options.fontSize !== settings.fontSize) {
        terminal.options.fontSize = settings.fontSize;
        fitAddonRef.current?.fit();
      }
      terminal.refresh(0, Math.max(0, terminal.rows - 1));
      handleResizeRef.current?.();
    } catch (e) {
      // Container may be gone (tab closing); nothing to apply to.
      console.warn('Live-apply terminal options failed:', e);
    }
  }, [settings.theme, settings.fontFamily, settings.fontSize, settings.cursorBlink]);

  useEffect(() => {
    if (!terminalRef.current) return;

    // Set by cleanup: the scrollback load is async (backend IPC) and can
    // resolve after this effect has torn down, so every async write path
    // checks it before touching the terminal.
    let disposed = false;

    // Create terminal instance. Appearance comes from settings (D23); the
    // live-apply effect below keeps it in sync when the user changes it.
    const terminal = new Terminal({
      theme: getTheme(settings.theme).theme,
      fontFamily: settings.fontFamily,
      fontSize: settings.fontSize,
      cursorBlink: settings.cursorBlink,
      allowProposedApi: true,
      scrollback: SCROLLBACK_LINES
    });

    const fitAddon = new FitAddon();
    terminal.loadAddon(fitAddon);
    
    // Load WebGL addon for better performance (with fallback). Skipped in dev
    // and test sessions (ENABLE_WEBGL) so screenshots and accessibility
    // tooling can see the terminal.
    let webglAddon = null;
    if (ENABLE_WEBGL) {
      try {
        webglAddon = new WebglAddon();
        webglAddon.onContextLoss(() => {
          webglAddon.dispose();
        });
        terminal.loadAddon(webglAddon);
        console.log('WebGL renderer loaded successfully for terminal:', terminalId);
      } catch (error) {
        console.warn('WebGL renderer not supported, falling back to canvas renderer:', error);
      }
    }

    // Search addon (drives the Monaco-style find widget). Loaded before the
    // terminal is opened; searching only happens on user action, by which time
    // the terminal has a viewport for the match decorations.
    const searchAddon = new SearchAddon();
    terminal.loadAddon(searchAddon);
    searchAddonRef.current = searchAddon;
    const searchResultsDisposable = searchAddon.onDidChangeResults((results) => {
      setResultIndex(results.resultIndex);
      setResultCount(results.resultCount);
    });

    // Web links (F4). The addon's default handler opens via `window.open`,
    // which would not reach the system browser from this webview, so route to
    // the OS default handler through the opener plugin. The xterm 5.x core
    // activates a link on a plain mouseup (no modifier check in the core or
    // the addon), so the handler gates on Ctrl/Cmd to keep the usual
    // ctrl+click convention — a plain click must not open the link. Disposal
    // follows the terminal like the other addons.
    const webLinksAddon = new WebLinksAddon((event, uri) => {
      if (!event.ctrlKey && !event.metaKey) return;
      openUrl(uri).catch((err) => console.warn('Failed to open link:', err));
    });
    terminal.loadAddon(webLinksAddon);

    // Debounced resize handler using refs to avoid stale closures
    let resizeTimeout;
    const lastDimensions = { cols: 0, rows: 0 };
    
    const handleResize = () => {
      // Clear existing timer
      if (resizeTimeout) clearTimeout(resizeTimeout);
      
      // Set new timer (100ms debounce)
      resizeTimeout = setTimeout(() => {
        if (!terminal || !fitAddonRef.current) return;
        
        // Guard against zero dimensions (happens when tab is hidden/dragged)
        // Check if element is attached to DOM and has dimensions
        const element = terminalRef.current;
        if (!element || element.offsetWidth === 0 || element.offsetHeight === 0) {
          return;
        }
        
        try {
          // Fit to container
          fitAddon.fit();

          const { cols, rows } = terminal;
          
          // Don't resize to 0/invalid dimensions
          if (cols <= 0 || rows <= 0 || isNaN(cols) || isNaN(rows)) {
            return;
          }

          // Check if dimensions actually changed to prevent loops and unnecessary updates
          if (cols === lastDimensions.cols && rows === lastDimensions.rows) {
            // Even if dimensions are same, we might need a refresh if coming from hidden state
            // but usually we can skip the heavy IPC call
            return;
          }
          
          lastDimensions.cols = cols;
          lastDimensions.rows = rows;

          // Use ref.current to see if we are ready to send resize events
          if (window.electronAPI && isReadyRef.current) {
            window.electronAPI.resizeTerminal(terminalId, cols, rows);
          }

          // Force a redraw to fix any rendering artifacts
          // Renders from top (0) to bottom (rows-1)
          terminal.refresh(0, rows - 1);

          // Invoke parent callback if available
          if (onResizeRef.current) {
            onResizeRef.current(cols, rows);
          }
        } catch (e) {
          console.warn('Resize error:', e);
        }
      }, 100);
    };

    // Scrollback persistence state. The restore is written only after the
    // terminal is opened AND fitted to its final size, so the restored block is
    // laid out in a single pass at the real width — no reflow of an 80-column
    // block. Live PTY output is gated (dataHandler) until the restore has been
    // written, so it can never be ordered above the restored history. This
    // removes the race between the restore write, the debounced first fit /
    // reflow, and the shell's first output — the source of the "new session
    // rendered above the restored history" bug.
    // One history load per mount, shared by the restore write below and the
    // R12 `sinceMs` spawn handshake (attemptSpawn).
    const historyPromise = loadScrollbackHistory(terminalId);

    let restoreWritten = false;
    let restoreStarted = false;
    let pendingOutput = [];
    const writeRestoreOnce = () => {
      if (restoreStarted) return;
      restoreStarted = true;
      // The load is async; live output stays gated in pendingOutput until it
      // lands, so the ordering guarantee above is unchanged.
      const writeRestored = (history) => {
        if (disposed) return; // unmounted while loading: nothing to write
        if (history) {
          restorePlainLines(terminal, history.lines, terminalId);
        }
        restoreWritten = true;
        for (const out of pendingOutput) terminal.write(out);
        pendingOutput = [];
      };
      // The gate must open even if the load misbehaves — a stuck gate would
      // freeze live output forever.
      historyPromise.then(writeRestored, () => writeRestored(null));
    };

    // xterm pads the buffer with empty rows whenever `rows` INCREASES (the
    // new viewport height is appended below the cursor). If the restore is
    // written while the container is still settling at a small height and the
    // debounced fit later raises rows, those padded rows become dead space
    // below the prompt. So we do not write the restore on the first fit; we
    // wait for the layout to settle, re-fit to the final size, and only then
    // write — guaranteeing no rows increase follows the restore.
    let restoreSettleTimer = null;
    const scheduleRestoreAfterSettle = () => {
      if (restoreSettleTimer !== null || restoreWritten) return;
      restoreSettleTimer = setTimeout(() => {
        restoreSettleTimer = null;
        try {
          fitAddon.fit(); // re-fit to the now-settled container
        } catch (e) {
          // keep last good size if the container went away
        }
        writeRestoreOnce();
      }, 250);
    };

    // Wait for the container to be properly sized before opening terminal
    const openTerminal = () => {
      if (terminalRef.current && terminalRef.current.offsetWidth > 0 && terminalRef.current.offsetHeight > 0) {
        try {
          terminal.open(terminalRef.current);
          fitAddon.fit(); // Synchronous first fit to get a sane size
          scheduleRestoreAfterSettle(); // write the restore once size settles
          handleResize(); // Schedule the PTY resize + normal resize flow
        } catch (error) {
          console.warn('Error opening terminal:', error);
          // Retry after a short delay
          setTimeout(openTerminal, 100);
        }
      } else {
        // If container isn't ready, try again in a few milliseconds
        setTimeout(openTerminal, 10);
      }
    };

    openTerminal();

    xtermRef.current = terminal;

    fitAddonRef.current = fitAddon;
    handleResizeRef.current = handleResize;

    // Set up event handlers
    let dataHandler = null;
    let exitHandler = null;
    let dataListener = null;
    let exitListener = null;
    let inputDisposable = null;

    if (window.electronAPI) {
      // Create handlers with proper closure
      dataHandler = (id, data) => {
        if (id !== terminalId || !terminal) return;
        const out = data;
        if (!out || out.length === 0) return;
        if (!restoreWritten) {
          // Gate: hold live output until the restore has been written, so it can
          // never be ordered above the restored history. Flushed by
          // writeRestoreOnce once open + fit + restore have completed.
          pendingOutput.push(out);
          return;
        }
        terminal.write(out);
      };

      exitHandler = (id, exitCode) => {
        if (id === terminalId && terminal) {
          if (onProcessExitRef.current) {
            onProcessExitRef.current(terminalId, exitCode);
          }
        }
      };

      // Set up listeners and store the actual listener functions for proper cleanup
      dataListener = window.electronAPI.onTerminalData(dataHandler);
      exitListener = window.electronAPI.onTerminalExit(exitHandler);

      // Create terminal in main process first. The third argument is the R12
      // handshake: unix ms of the last persisted scrollback capture (0 = none
      // stored). If the PTY survived this page reload, the backend replays
      // everything produced after that timestamp — the gap this reload left
      // (see `Terminal::reattach` in session.rs). Restored history and replay
      // are complementary by construction, so nothing duplicates or is lost.
      // `initialCwd` (F1): spawn directory inherited from the terminal this
      // tab was split off / added next to. null → home (backend default).
      // P4: one spawn attempt, re-runnable via Retry. The IPC contract
      // resolves to `{success:false, error}` on failure (never rejects), so
      // the resolved value is checked too — only transport errors land in
      // `.catch`.
      const attemptSpawn = () => {
        return historyPromise
          .then((history) => {
            // R12 handshake: unix ms of the last persisted capture, from the
            // same load the restore write uses (0 = none stored).
            const sinceMs = history ? history.savedAt : 0;
            return window.electronAPI.createTerminal(terminalId, shellId, sinceMs, initialCwd);
          })
          .then((result) => {
            if (result && result.success === false) {
              console.error('Failed to create terminal:', terminalId, result.error);
              setSpawnError(result.error || 'Failed to create terminal');
              return;
            }
            console.log('Terminal created successfully:', terminalId);
            setSpawnError(null);
            setIsReady(true);
            isReadyRef.current = true; // Update ref immediately for any pending resize

            // Set up user input handler after terminal is created
            inputDisposable = terminal.onData((data) => {
              // console.log('User input:', terminalId, data);
              window.electronAPI.writeTerminal(terminalId, data);
            });

            // Trigger initial resize after creation
            handleResize();
          })
          .catch((error) => {
            console.error('Failed to create terminal:', terminalId, error);
            setSpawnError(error?.message || String(error) || 'Failed to create terminal');
          });
      };
      spawnAttemptRef.current = attemptSpawn;
      attemptSpawn();
    }

    // Set up resize observer
    const resizeObserver = new ResizeObserver(handleResize);
    if (terminalRef.current) {
      resizeObserver.observe(terminalRef.current);
    }

    // Scrollback persistence: flush on a multi-second timer — skipped while
    // the buffer hasn't changed since the last flush (onWriteParsed fires for
    // every parsed output batch, so idle terminals never write) — plus on
    // pagehide as the final flush, and whenever the page becomes hidden: the
    // quake window is hidden much of the time and WebView2 throttles timers
    // of hidden pages, so the hide event is the reliable capture point. Never
    // per keystroke: every flush is a backend IPC round-trip.
    let scrollbackDirty = true; // the restore above just wrote content
    const scrollbackParsedDisposable = terminal.onWriteParsed(() => {
      scrollbackDirty = true;
    });
    const flushScrollback = () => {
      if (!scrollbackDirty) return;
      scrollbackDirty = false;
      persistScrollback(terminalId, terminal);
    };
    const flushTimer = setInterval(flushScrollback, SCROLLBACK_FLUSH_INTERVAL_MS);
    const handleVisibilityChange = () => {
      if (document.hidden) flushScrollback();
    };
    window.addEventListener('pagehide', flushScrollback);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    // Cleanup function
    return () => {
      disposed = true;
      console.log('Cleaning up terminal:', terminalId);

      // Scrollback persistence teardown: stop flushing and drop the history
      // file after a grace period (see pendingScrollbackRemovals): a remount
      // within the window — HMR in dev — cancels the removal, a real tab
      // close lets it expire. FlexLayout keeps inactive tabs mounted, so
      // unmount means the tab closed, including the shell-exit path, where
      // App.jsx deletes the tab via handleTerminalProcessExit.
      clearInterval(flushTimer);
      window.removeEventListener('pagehide', flushScrollback);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      try {
        scrollbackParsedDisposable.dispose();
      } catch (error) {
        console.warn('Error disposing scrollback handler:', error);
      }
      try {
        clearTimeout(pendingScrollbackRemovals.get(terminalId));
        pendingScrollbackRemovals.set(
          terminalId,
          setTimeout(() => {
            pendingScrollbackRemovals.delete(terminalId);
            try {
              window.electronAPI.deleteTerminalHistory(terminalId).catch((error) => {
                console.warn('Error removing scrollback file:', error);
              });
            } catch (error) {
              console.warn('Error removing scrollback file:', error);
            }
          }, SCROLLBACK_REMOVE_GRACE_MS)
        );
      } catch (error) {
        console.warn('Error scheduling scrollback removal:', error);
      }

      // Clear any pending resize
      if (resizeTimeout) clearTimeout(resizeTimeout);

      // Cancel a pending settle-restore so an unmounted terminal never writes
      if (restoreSettleTimer !== null) {
        clearTimeout(restoreSettleTimer);
        restoreSettleTimer = null;
      }

      resizeObserver.disconnect();
      
      if (inputDisposable) {
        try {
          inputDisposable.dispose();
        } catch (error) {
          console.warn('Error disposing input handler:', error);
        }
      }
      
      if (window.electronAPI) {
        console.log('Closing terminal in main process:', terminalId);
        window.electronAPI.closeTerminal(terminalId);
        
        // Remove only the specific listeners for this terminal
        if (dataListener) {
          window.electronAPI.removeListener('terminal-data', dataListener);
        }
        if (exitListener) {
          window.electronAPI.removeListener('terminal-exit', exitListener);
        }
      }
      
      // Dispose WebGL addon explicitly if it exists
      if (webglAddon) {
        try {
          webglAddon.dispose();
        } catch (e) {
          console.warn('Error disposing WebGL addon:', e);
        }
      }

      // Tear down the search: drop the results subscription and any pending
      // debounced search, and remove the highlight decorations. The addon
      // itself is disposed with the terminal below.
      if (searchDebounceRef.current) {
        clearTimeout(searchDebounceRef.current);
        searchDebounceRef.current = null;
      }
      try {
        searchResultsDisposable.dispose();
      } catch (e) {
        console.warn('Error disposing search results handler:', e);
      }
      try {
        searchAddon.clearDecorations();
      } catch (e) {
        console.warn('Error clearing search decorations:', e);
      }
      searchAddonRef.current = null;

      if (terminal) {
        console.log('Disposing terminal instance:', terminalId);
        try {
          // Wait a bit before disposing to let any pending operations complete
          setTimeout(() => {
            if (terminal) {
              terminal.dispose();
            }
          }, 100);
        } catch (error) {
          console.warn('Error disposing terminal:', error);
        }
      }
    };  }, [terminalId, shellId, initialCwd]);

  // Register/unregister with focus manager
  useEffect(() => {
    if (registerFocusable && xtermRef.current) {
      const focusFunction = () => {
        if (xtermRef.current && terminalRef.current) {
          xtermRef.current.focus();
        }
      };
      
      registerFocusable(terminalId, focusFunction, 'terminal');
      
      return () => {
        if (unregisterFocusable) {
          unregisterFocusable(terminalId);
        }
      };
    }
  }, [terminalId, registerFocusable, unregisterFocusable, isReady]);

  return (
    <div className="terminal-container" ref={containerRef} onContextMenu={handleContextMenu}>
      <div
        ref={terminalRef}
        className="terminal-wrapper"
      />
      {spawnError && (
        <div className="terminal-spawn-error" role="alert">
          <div className="terminal-spawn-error-text">
            <div className="terminal-spawn-error-title">Terminal failed to start</div>
            <div className="terminal-spawn-error-detail">{spawnError}</div>
          </div>
          <button
            type="button"
            className="terminal-spawn-error-retry"
            onClick={handleRetrySpawn}
          >
            Retry
          </button>
        </div>
      )}
      {contextMenu && (
        <div
          ref={contextMenuRef}
          className="terminal-context-menu"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          role="menu"
        >
          <button type="button" role="menuitem" className="terminal-context-menu-item"
            onClick={() => { closeContextMenu(); onSplitTerminal?.(); }}>
            Split
          </button>
          <div className="terminal-context-menu-separator" />
          <button type="button" role="menuitem" className="terminal-context-menu-item"
            disabled={!contextMenu.hasSelection}
            onClick={() => { closeContextMenu(); copySelection(); }}>
            Copy
          </button>
          <div className="terminal-context-menu-separator" />
          <button type="button" role="menuitem" className="terminal-context-menu-item"
            onClick={() => { closeContextMenu(); openSearchRef.current?.(); }}>
            Search in terminal
          </button>
          <button type="button" role="menuitem" className="terminal-context-menu-item"
            onClick={() => { closeContextMenu(); xtermRef.current?.clear(); }}>
            Clear terminal
          </button>
          <div className="terminal-context-menu-separator" />
          <button type="button" role="menuitem" className="terminal-context-menu-item"
            onClick={() => { closeContextMenu(); onCloseTerminal?.(); }}>
            Close tab
          </button>
        </div>
      )}
      {searchOpen && (
        <TerminalSearch
          term={searchTerm}
          onTermChange={handleTermChange}
          caseSensitive={caseSensitive}
          wholeWord={wholeWord}
          regex={useRegex}
          onToggleOption={handleToggleOption}
          resultIndex={resultIndex}
          resultCount={resultCount}
          onNext={handleNext}
          onPrev={handlePrev}
          onClose={closeSearch}
          inputRef={searchInputRef}
        />
      )}
    </div>
  );
};

export default TerminalComponent;
