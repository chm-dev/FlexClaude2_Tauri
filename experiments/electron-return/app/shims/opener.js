// Vite alias target for `@tauri-apps/plugin-opener` in the Electron spike.
const bridge = window.__flextermElectron;

export async function openUrl(url) {
  const res = await bridge.invoke('opener:openUrl', { url: String(url) });
  if (res && res.success === false) throw new Error(res.error || 'openUrl failed');
}
