(() => {
  const q = (sel) => document.querySelectorAll(sel).length;
  const canvases = Array.from(document.querySelectorAll('.xterm-screen canvas'));
  let gl = null;
  try {
    const c = document.createElement('canvas');
    const g = c.getContext('webgl2') || c.getContext('webgl');
    if (g) {
      const dbg = g.getExtension('WEBGL_debug_renderer_info');
      gl = {
        webgl2: !!c.getContext('webgl2'),
        vendor: dbg ? g.getParameter(dbg.UNMASKED_VENDOR_WEBGL) : g.getParameter(g.VENDOR),
        renderer: dbg ? g.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : g.getParameter(g.RENDERER),
        version: g.getParameter(g.VERSION),
      };
      const lose = g.getExtension('WEBGL_lose_context');
      if (lose) lose.loseContext();
    }
  } catch (e) { gl = { error: String(e) }; }
  let perfTypes = null;
  try { perfTypes = PerformanceObserver.supportedEntryTypes || null; } catch (e) {}
  return {
    ok: true,
    at: Date.now(),
    url: location.href,
    title: document.title,
    ua: navigator.userAgent,
    dpr: window.devicePixelRatio,
    viewport: { w: innerWidth, h: innerHeight },
    dom: {
      xterm: q('.xterm'),
      xtermCanvas: canvases.length,
      xtermRows: q('.xterm-rows'),
      monaco: q('.monaco-editor'),
      fortune: q('.fortune-container'),
      spreadsheet: q('.spreadsheet-container'),
      statusBar: q('.status-bar'),
      tabs: q('.flexlayout__tab'),
      tabsets: q('.flexlayout__tabset'),
      tabButtons: q('.flexlayout__tab_button'),
      totalElements: document.querySelectorAll('*').length,
    },
    statusBarText: (document.querySelector('.status-bar__pwd') || {}).textContent || '',
    webgl: gl,
    perfSupportedEntryTypes: perfTypes,
    hasElectronAPI: typeof window.electronAPI === 'object',
    hasTauriInternals: typeof window.__TAURI_INTERNALS__ === 'object',
    hasTauriGlobal: typeof window.__TAURI__,
    visibility: document.visibilityState,
    hasFocus: document.hasFocus(),
  };
})()
