// Resolve the Electron X11 window id for the main process via CDP + xdotool.
import { execSync } from 'node:child_process';
const port = process.argv[2];
const pid = process.argv[3];
const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
const page = targets.find((t) => t.type === 'page');
if (!page) process.exit(1);
// Chromium reports the X11 window handle on Linux via Browser.getWindowForTarget.
const ws = new WebSocket(page.webSocketDebuggerUrl);
let seq = 0; const pending = new Map();
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++seq; pending.set(id, { resolve, reject });
  ws.send(JSON.stringify({ id, method, params }));
});
ws.onmessage = (m) => { const msg = JSON.parse(m.data); if (msg.id && pending.has(msg.id)) { const p = pending.get(msg.id); pending.delete(msg.id); msg.error ? p.reject(new Error(JSON.stringify(msg.error))) : p.resolve(msg.result); } };
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
try {
  const r = await send('Browser.getWindowForTarget', { targetId: page.id });
  // windowId is Chromium's; on Linux it equals the X11 window id for the top-level.
  const wid = r.windowId;
  // Prefer the 2560x720 inner window found by title/PID through xdotool.
  const out = execSync(`best=""; fallback=""; for w in $(xdotool search --pid ${pid} 2>/dev/null); do g=$(xdotool getwindowgeometry --shell $w 2>/dev/null); ww=$(echo "$g" | grep WIDTH= | cut -d= -f2); hh=$(echo "$g" | grep HEIGHT= | cut -d= -f2); if [ "\${ww:-0}" = 2560 ] && [ "\${hh:-0}" = 720 ]; then best=$w; break; fi; if [ "\${ww:-0}" -ge 2000 ] && [ "\${hh:-0}" -ge 600 ]; then fallback=$w; fi; done; echo \${best:-$fallback}`, { shell: '/bin/bash' }).toString().trim();
  console.log(out || wid);
} catch (e) { process.exit(1); } finally { ws.close(); }
