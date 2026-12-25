// requestAnimationFrame interval sampler over CDP (same metric both engines:
// "Frame interval = CDP requestAnimationFrame interval during a scripted
// layout" per README). usage: node frame_stats.mjs <port> <seconds> [label]
const [port, secsArg, label] = process.argv.slice(2);
const seconds = Number(secsArg || 10);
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
  const out = [];
  let last = performance.now();
  const start = last;
  await new Promise((resolve) => {
    function tick(now) {
      out.push(now - last); last = now;
      if (now - start < ${seconds * 1000}) requestAnimationFrame(tick);
      else resolve();
    }
    requestAnimationFrame(tick);
  });
  out.shift();
  return JSON.stringify(out);
})()`;
const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
const arr = JSON.parse(r.result.value).sort((a, b) => a - b);
const pct = (p) => arr[Math.min(arr.length - 1, Math.floor(arr.length * p))];
const mean = arr.reduce((a, b) => a + b, 0) / arr.length;
console.log(JSON.stringify({
  label: label || 'frame', frames: arr.length, seconds,
  p50_ms: +pct(0.5).toFixed(2), p95_ms: +pct(0.95).toFixed(2), p99_ms: +pct(0.99).toFixed(2),
  max_ms: +arr[arr.length - 1].toFixed(2), mean_ms: +mean.toFixed(2),
  approx_fps: +(1000 / mean).toFixed(1),
}));
ws.close();
