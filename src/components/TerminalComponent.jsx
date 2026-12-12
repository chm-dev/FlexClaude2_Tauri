import React, { useEffect, useRef, useState } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { WebglAddon } from '@xterm/addon-webgl';
import { SearchAddon } from '@xterm/addon-search';
import TerminalSearch from './TerminalSearch.jsx';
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

const TerminalComponent = ({ terminalId, shellId, onResize, onProcessExit, registerFocusable, unregisterFocusable }) => {
  const terminalRef = useRef(null);
  const xtermRef = useRef(null);
  const fitAddonRef = useRef(null);
  const containerRef = useRef(null);
  const [isReady, setIsReady] = useState(false);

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

  // Ctrl+F opens the find widget. The listener is document-level (so it works
  // regardless of how xterm routes keystrokes) but only acts when this terminal
  // or its own search box holds focus, so multiple terminals never fight.
  useEffect(() => {
    const handleKeyDown = (event) => {
      if (!containerRef.current || !containerRef.current.contains(document.activeElement)) {
        return;
      }
      if (
        event.ctrlKey &&
        !event.shiftKey &&
        !event.altKey &&
        !event.metaKey &&
        (event.key === 'f' || event.key === 'F')
      ) {
        event.preventDefault();
        event.stopPropagation();
        openSearchRef.current?.();
      }
    };

    // Capture phase, matching the app's other global shortcuts, so the event is
    // intercepted before xterm or the layout can act on it.
    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.removeEventListener('keydown', handleKeyDown, true);
    };
  }, []);

  useEffect(() => {
    if (!terminalRef.current) return;

    // Create terminal instance
    const terminal = new Terminal({
      theme: {
        background: '#1e1e1e',
        foreground: '#cccccc',
        cursor: '#ffffff',
        selection: '#ffffff20'
      },
      fontFamily: '"FiraCode Nerd Font",Consolas, "Courier New", monospace',
      fontSize: 14,
      cursorBlink: true,
      allowProposedApi: true
    });
    
    const fitAddon = new FitAddon();
    terminal.loadAddon(fitAddon);
    
    // Load WebGL addon for better performance (with fallback)
    let webglAddon = null;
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

    // Wait for the container to be properly sized before opening terminal
    const openTerminal = () => {
      if (terminalRef.current && terminalRef.current.offsetWidth > 0 && terminalRef.current.offsetHeight > 0) {
        try {
          terminal.open(terminalRef.current);
          handleResize(); // Initial fit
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

    // Set up event handlers
    let dataHandler = null;
    let exitHandler = null;
    let dataListener = null;
    let exitListener = null;
    let inputDisposable = null;

    if (window.electronAPI) {
      // Create handlers with proper closure
      dataHandler = (id, data) => {
        if (id === terminalId && terminal) {
          terminal.write(data);
        }
      };

      exitHandler = (id) => {
        if (id === terminalId && terminal) {
          if (onProcessExitRef.current) {
            onProcessExitRef.current(terminalId);
          }
        }
      };

      // Set up listeners and store the actual listener functions for proper cleanup
      dataListener = window.electronAPI.onTerminalData(dataHandler);
      exitListener = window.electronAPI.onTerminalExit(exitHandler);

      // Create terminal in main process first
      window.electronAPI.createTerminal(terminalId, shellId).then(() => {
        console.log('Terminal created successfully:', terminalId);
        setIsReady(true);
        isReadyRef.current = true; // Update ref immediately for any pending resize
        
        // Set up user input handler after terminal is created
        inputDisposable = terminal.onData((data) => {
          // console.log('User input:', terminalId, data);
          window.electronAPI.writeTerminal(terminalId, data);
        });
        
        // Trigger initial resize after creation
        handleResize();
        
      }).catch(error => {
        console.error('Failed to create terminal:', terminalId, error);
      });
    }

    // Set up resize observer
    const resizeObserver = new ResizeObserver(handleResize);
    if (terminalRef.current) {
      resizeObserver.observe(terminalRef.current);
    }    // Cleanup function
    return () => {
      console.log('Cleaning up terminal:', terminalId);
      
      // Clear any pending resize
      if (resizeTimeout) clearTimeout(resizeTimeout);
      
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
    };  }, [terminalId, shellId]);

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
    <div className="terminal-container" ref={containerRef}>
      <div 
        ref={terminalRef} 
        className="terminal-wrapper"
      />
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
