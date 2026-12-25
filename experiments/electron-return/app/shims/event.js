// Vite alias target for `@tauri-apps/api/event` in the Electron spike.
//
// Two event sources:
//  1. main-process events (`open-settings` from the tray) -> bridge.onEvent.
//  2. `tauri://drag-*` events, which the Tauri build gets from the native
//     drag-drop handler. Under Electron we bridge the DOM HTML5 drag events
//     (Chromium/Electron provides File objects with webUtils.getPathForFile)
//     into the same payload shape the current App.jsx handlers expect:
//     { paths: string[], position: { x, y } } with physical pixels.
const bridge = window.__flextermElectron;
const handlers = new Map(); // event -> Set<fn>

function dispatch(event, payload, id = 0) {
  const set = handlers.get(event);
  if (!set) return [];
  const results = [];
  for (const fn of [...set]) {
    try { results.push(fn({ event, id, payload })); } catch (e) { console.error('listen handler failed', e); }
  }
  return results;
}

bridge.onEvent((evt) => {
  if (evt && evt.event) dispatch(evt.event, evt.payload);
});

export async function listen(event, handler) {
  let set = handlers.get(event);
  if (!set) handlers.set(event, (set = new Set()));
  set.add(handler);
  return () => set.delete(handler);
}

export async function emit(event, payload) {
  dispatch(event, payload);
}

export async function once(event, handler) {
  const unlisten = await listen(event, (e) => { unlisten(); handler(e); });
  return unlisten;
}

// --- HTML5 drag -> tauri://drag-* bridge -------------------------------------
function hasFiles(dt) {
  if (!dt) return false;
  try { return Array.from(dt.types || []).includes('Files'); } catch { return false; }
}
function pathList(files) {
  const out = [];
  for (const f of Array.from(files || [])) {
    const p = bridge.getPathForFile(f);
    if (p) out.push(p);
  }
  return out;
}
function physicalPosition(e) {
  const dpr = window.devicePixelRatio || 1;
  return { x: Math.round(e.clientX * dpr), y: Math.round(e.clientY * dpr) };
}

let dragSession = false;
let enterPaths = [];

function installDragBridge() {
  window.addEventListener('dragenter', (e) => {
    if (!hasFiles(e.dataTransfer)) return;
    e.preventDefault();
    if (dragSession) return; // dragenter re-fires for every child element
    dragSession = true;
    enterPaths = pathList(e.dataTransfer.files);
    if (enterPaths.length > 0) {
      dispatch('tauri://drag-enter', { paths: enterPaths, position: physicalPosition(e) });
    }
  }, true);

  window.addEventListener('dragover', (e) => {
    if (!hasFiles(e.dataTransfer)) return;
    e.preventDefault();
    try { e.dataTransfer.dropEffect = 'copy'; } catch {}
    dispatch('tauri://drag-over', { position: physicalPosition(e) });
  }, true);

  window.addEventListener('drop', (e) => {
    if (!hasFiles(e.dataTransfer)) return;
    e.preventDefault();
    e.stopPropagation();
    const files = Array.from(e.dataTransfer.files || []);
    const paths = pathList(files);
    const position = physicalPosition(e);
    const hadPaths = enterPaths.length > 0;
    dragSession = false;
    enterPaths = [];
    if (!hadPaths && paths.length > 0) {
      // Protected-mode fallback: Chromium did not expose files during
      // dragenter. Replay enter -> (await renderer read + flexlayout drag
      // start) -> over -> drop so the existing App.jsx flow still runs.
      const results = dispatch('tauri://drag-enter', { paths, position });
      Promise.allSettled(results.map((r) => Promise.resolve(r))).then(() => {
        setTimeout(() => {
          dispatch('tauri://drag-over', { position });
          dispatch('tauri://drag-drop', { position });
        }, 80);
      });
    } else {
      dispatch('tauri://drag-drop', { position, paths });
    }
  }, true);

  window.addEventListener('dragleave', (e) => {
    if (!dragSession) return;
    // dragleave also fires when crossing child elements; only a leave that
    // truly exits the window (relatedTarget null / no coordinates) ends it.
    const outside = e.relatedTarget === null ||
      e.clientX <= 0 || e.clientY <= 0 ||
      e.clientX >= window.innerWidth || e.clientY >= window.innerHeight;
    if (!outside) return;
    dragSession = false;
    enterPaths = [];
    dispatch('tauri://drag-leave', {});
  }, true);
}

installDragBridge();
