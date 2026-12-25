// Vite alias target for `@tauri-apps/plugin-dialog` in the Electron spike.
const bridge = window.__flextermElectron;

export function open(options = {}) {
  return bridge.invoke('dialog:open', {
    title: options.title ?? 'Open file',
    multiple: !!options.multiple,
    defaultPath: options.defaultPath ?? null,
    filters: options.filters ?? null,
  });
}

export function save(options = {}) {
  return bridge.invoke('dialog:save', {
    title: options.title ?? 'Save file',
    defaultPath: options.defaultPath ?? null,
    filters: options.filters ?? null,
  });
}

export function confirm(message, options = {}) {
  return bridge.invoke('dialog:confirm', {
    message: String(message ?? ''),
    title: options.title ?? 'Confirm',
    kind: options.kind ?? 'info',
    okLabel: options.okLabel ?? 'OK',
    cancelLabel: options.cancelLabel ?? 'Cancel',
  });
}

export function ask(message, options = {}) {
  return confirm(message, options);
}

export function message(message, options = {}) {
  return bridge.invoke('dialog:confirm', {
    message: String(message ?? ''),
    title: options.title ?? 'Message',
    kind: options.kind ?? 'info',
    okLabel: options.okLabel ?? 'OK',
    cancelLabel: options.cancelLabel ?? 'Cancel',
  }).then(() => undefined);
}
