// Active workload for the #45 memory / #48 frame runs.
// Driven over CDP (no pointer needed): every terminal gets a bounded PTY
// output burst (`yes ... | head -n 2000000`, ~40-42 MB per terminal: 2,000,000
// lines x 20 B, 21 B with PTY CRLF; the earlier 200,000-line / ~4.6 MB form
// is the shorter #48 frame workload). #45's 10 s window uses the long burst, then the focused
// terminal gets real keyboard echo via xdotool if --type is passed.
// usage: node active_workload.mjs <port> [terminals...]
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
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id); pending.delete(msg.id);
    msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
  }
};
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
const expr = `(async()=>{
  const ids = ${JSON.stringify(ids)};
  const results = [];
  for (const id of ids) {
    const r = await window.electronAPI.writeTerminal(id, "yes flexterm-study-line | head -n 2000000\\r");
    results.push([id, r?.success]);
  }
  return JSON.stringify(results);
})()`;
const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
console.log(JSON.stringify({ sent: JSON.parse(r.result.value) }));
ws.close();
