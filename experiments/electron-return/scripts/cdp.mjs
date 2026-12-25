// Minimal CDP driver for the Electron spike (Node >= 22 global WebSocket).
// usage: node cdp.mjs <port> eval "<js expression>" | shot <file.png> | info
import fs from 'node:fs';
const [port, action, arg] = process.argv.slice(2);
const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
const page = targets.find((t) => t.type === 'page' && !t.url.startsWith('devtools://'));
if (!page) { console.error('no page target'); process.exit(1); }
const ws = new WebSocket(page.webSocketDebuggerUrl);
let seq = 0; const pending = new Map();
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++seq; pending.set(id, { resolve, reject });
  ws.send(JSON.stringify({ id, method, params }));
});
ws.onmessage = (m) => {
  const msg = JSON.parse(m.data);
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id); pending.delete(msg.id);
    msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
  } else if (msg.method === 'Runtime.consoleAPICalled') {
    // optionally forward
  }
};
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
try {
  if (action === 'eval') {
    const r = await send('Runtime.evaluate', { expression: arg, awaitPromise: true, returnByValue: true, userGesture: true });
    if (r.exceptionDetails) { console.error(JSON.stringify(r.exceptionDetails)); process.exitCode = 1; }
    else console.log(JSON.stringify(r.result.value, null, 2));
  } else if (action === 'shot') {
    const r = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(arg, Buffer.from(r.data, 'base64'));
    console.log('saved', arg);
  } else if (action === 'info') {
    console.log(JSON.stringify({ url: page.url, title: page.title }, null, 2));
  }
} finally { ws.close(); }
