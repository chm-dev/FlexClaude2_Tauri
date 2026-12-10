// Prevent files dropped from Explorer from navigating the webview away from the
// app (Chromium's default). FlexLayout's own HTML5 drag and drop must keep
// working, so only events whose payload is not one of the app's drag types are
// cancelled (porting plan §6.4).
const APP_DRAG_TYPES = ['text/plain', 'application/shellid'];

const isAppDrag = (e) => {
  const types = e.dataTransfer && e.dataTransfer.types;
  if (!types) return false;
  return APP_DRAG_TYPES.some((t) => types.includes(t));
};

const guard = (e) => {
  if (!isAppDrag(e)) e.preventDefault();
};

window.addEventListener('dragover', guard, { capture: true });
window.addEventListener('drop', guard, { capture: true });
