// Vite alias target for `@tauri-apps/api/core` in the Electron spike.
// Implements the tiny surface the current frontend uses: invoke() + Channel.
// Renders onto the Electron preload bridge (window.__flextermElectron); the
// current frontend and electronAPICompat.js are used unmodified.
const bridge = window.__flextermElectron;

const channels = new Map(); // id -> Channel
let seq = 0;

bridge.onChannel((id, payload) => {
  const ch = channels.get(id);
  if (ch && typeof ch.onmessage === 'function') ch.onmessage(payload);
});

export class Channel {
  constructor() {
    this.id = `fc-ch-${++seq}`;
    this.onmessage = null;
    channels.set(this.id, this);
  }
  close() {
    channels.delete(this.id);
  }
}

// Replace Channel instances in the argument tree with string ids the main
// process can address. Everything else is structured-cloneable as-is.
function encode(value, seen = new WeakSet()) {
  if (value instanceof Channel) return { __flextermChannel: value.id };
  if (value === null || typeof value !== 'object') return value;
  if (seen.has(value)) return undefined;
  seen.add(value);
  if (Array.isArray(value)) return value.map((v) => encode(v, seen));
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if (typeof v === 'function') continue;
    out[k] = encode(v, seen);
  }
  return out;
}

export async function invoke(cmd, args = {}) {
  return bridge.invoke(cmd, encode(args));
}

export function convertFileSrc(filePath) {
  return filePath;
}
