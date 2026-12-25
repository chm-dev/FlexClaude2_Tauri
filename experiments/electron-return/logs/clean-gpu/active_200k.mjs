// #48 shared frame workload: 200,000-line burst (~4.6 MB) per terminal via IPC.
// usage: node active_200k.mjs <port> <terminalId>...
const port = process.argv[2];
const ids = process.argv.slice(3);
const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
const page = targets.find((t) => t.type === 'page' && !t.url.startsWith('devtools://'));
const ws = new WebSocket(page.webSocketDebuggerUrl);
let seq = 0; const pending = new Map();
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++seq; pending.set(id, { resolve, reject });
  ws.send(JSON.stringify({ id, method, params }));
});
ws.onmessage = (m) => {
  const msg = JSON.parse(m.data);
  if (msg.id && pending.has(msg.id)) { const p = pending.get(msg.id); pending.delete(msg.id); msg.error ? p.reject(new Error(JSON.stringify(msg.error))) : p.resolve(msg.result); }
};
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
const expr = `(async()=>{const out=[];for(const id of ${JSON.stringify(ids)}){const r=await window.electronAPI.writeTerminal(id,"yes flexterm-study-line | head -n 200000\\r");out.push([id,r?.success]);}return JSON.stringify(out);})()`;
const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
console.log(r.result.value);
ws.close();
