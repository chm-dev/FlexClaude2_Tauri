import React, { useCallback, useEffect, useRef } from 'react';
import { Workbook } from '@fortune-sheet/react';
import '@fortune-sheet/react/dist/index.css';

const DEFAULT_SHEET_FONT_SIZE = 12;

// Convert fortune-sheet's internal 2D data array back to the flat celldata format
// that fortune-sheet uses for initialization ({r, c, v} entries).
const dataToCelldata = (data) => {
  if (!Array.isArray(data)) return [];
  const celldata = [];
  for (let r = 0; r < data.length; r++) {
    if (!data[r]) continue;
    for (let c = 0; c < data[r].length; c++) {
      if (data[r][c] != null) {
        celldata.push({ r, c, v: data[r][c] });
      }
    }
  }
  return celldata;
};

const SpreadsheetComponent = ({
  spreadsheetId,
  layoutRevision,
  initialData,
  onDataChange,
  registerFocusable,
  unregisterFocusable,
}) => {
  const containerRef = useRef(null);
  const workbookRef = useRef(null);
  const resizeRafRef = useRef(null);
  const persistRafRef = useRef(null);
  const lastSizeRef = useRef({ width: 0, height: 0 });
  const initialDataRef = useRef(
    initialData && initialData.length > 0 ? initialData : [{ name: 'Sheet1' }]
  );


  const persistWorkbookData = useCallback(() => {
    const workbookApi = workbookRef.current;
    if (!workbookApi || typeof workbookApi.getAllSheets !== 'function') {
      return;
    }

    const nextData = workbookApi.getAllSheets();
    if (!nextData) {
      return;
    }

    const persistedData = nextData.map((sheet, index) => {
      const sheetData = Array.isArray(sheet?.data) ? sheet.data : [];
      return {
        ...sheet,
        name: sheet?.name || `Sheet${index + 1}`,
        data: sheetData,
        // fortune-sheet initializes from celldata ({r,c,v} flat array), not data (2D array).
        // We must convert and persist celldata so the sheet restores correctly on reload.
        celldata: dataToCelldata(sheetData),
      };
    });

    if (onDataChange) {
      onDataChange(spreadsheetId, persistedData);
    }
  }, [spreadsheetId, onDataChange]);

  const scheduleWorkbookPersist = useCallback(() => {
    if (persistRafRef.current) {
      clearTimeout(persistRafRef.current);
    }

    // Use setTimeout instead of requestAnimationFrame: onOp fires inside React's
    // setState updater, so the new context hasn't been committed to ref.current yet.
    // setTimeout (macrotask) fires after React completes its render + useLayoutEffect.
    persistRafRef.current = setTimeout(() => {
      persistWorkbookData();
    }, 50);
  }, [persistWorkbookData]);

  const triggerSpreadsheetResize = useCallback(() => {
    if (resizeRafRef.current) {
      cancelAnimationFrame(resizeRafRef.current);
    }

    resizeRafRef.current = requestAnimationFrame(() => {
      // fortune-sheet listens for native window resize events internally.
      // Dispatching a synthetic resize notifies it when only the flex panel resizes.
      window.dispatchEvent(new Event('resize'));
    });
  }, []);

  useEffect(() => {
    if (registerFocusable && containerRef.current) {
      const focusFunction = () => {
        const container = containerRef.current;
        if (!container) return;
        // fortune-sheet captures keyboard input through a React `onKeyDown` on
        // its `.fortune-container`. For a keydown to reach that handler, focus
        // must sit on the container or one of its *descendants* — focusing the
        // outer `.spreadsheet-container` (an ancestor) leaves keystrokes outside
        // the fortune-sheet subtree entirely, so nothing is editable. The grid's
        // focusable surface is the `.fortune-sheet-overlay` (`<main tabIndex=-1>`);
        // focusing it lets arrows / Enter / typing bubble to fortune-sheet and
        // act on the selected cell. (The previous selector targeted luckysheet's
        // `.luckysheet-grid-window`, which does not exist in fortune-sheet, and
        // hidden `contenteditable` formula-bar / cell-editor fields, which would
        // swallow keystrokes into an invisible input.)
        const focusGrid = () => {
          const grid = container.querySelector('.fortune-sheet-overlay');
          if (grid) {
            grid.focus();
            return true;
          }
          return false;
        };
        if (focusGrid()) return;
        // The overlay may not be mounted yet — fortune-sheet initialises its
        // context/canvas asynchronously, so a freshly created spreadsheet can
        // register before the grid exists. Retry on the next frames, then fall
        // back to the screen-reader/keyboard section inside the fortune-sheet
        // container (also a descendant, so it still bubbles), then the outer
        // container as a last resort.
        let attempts = 0;
        const retry = () => {
          if (focusGrid()) return;
          if (++attempts < 10) {
            requestAnimationFrame(retry);
            return;
          }
          const sr = container.querySelector('.fortune-container .sr-only');
          if (sr) {
            sr.focus();
            return;
          }
          container.focus();
        };
        requestAnimationFrame(retry);
      };

      // 4th arg (tab-click focus fix): the container ref, so focusComponent can
      // detect "already focused" and no-op when this tab is clicked again.
      registerFocusable(spreadsheetId, focusFunction, 'spreadsheet', containerRef);

      return () => {
        if (unregisterFocusable) {
          unregisterFocusable(spreadsheetId);
        }
      };
    }

    return undefined;
  }, [spreadsheetId, registerFocusable, unregisterFocusable]);

  useEffect(() => {
    if (!containerRef.current) {
      return undefined;
    }

    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) {
        return;
      }

      const width = Math.round(entry.contentRect.width);
      const height = Math.round(entry.contentRect.height);
      const { width: prevWidth, height: prevHeight } = lastSizeRef.current;

      if (width === prevWidth && height === prevHeight) {
        return;
      }

      lastSizeRef.current = { width, height };
      triggerSpreadsheetResize();
    });

    resizeObserver.observe(containerRef.current);

    return () => {
      resizeObserver.disconnect();
      if (resizeRafRef.current) {
        cancelAnimationFrame(resizeRafRef.current);
      }
    };
  }, [triggerSpreadsheetResize]);

  useEffect(() => {
    triggerSpreadsheetResize();
  }, [layoutRevision, triggerSpreadsheetResize]);

  useEffect(() => {
    return () => {
      if (persistRafRef.current) {
        clearTimeout(persistRafRef.current);
      }
    };
  }, []);

  return (
    <div
      ref={containerRef}
      className="spreadsheet-container"
      tabIndex={0}
    >
      <Workbook
        ref={workbookRef}
        data={initialDataRef.current}
        defaultFontSize={DEFAULT_SHEET_FONT_SIZE}
        onOp={scheduleWorkbookPersist}
      />
    </div>
  );
};

export default SpreadsheetComponent;
