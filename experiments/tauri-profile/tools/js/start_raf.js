(() => {
  const P = (window.__FLEXPROF = window.__FLEXPROF || {});
  if (P.raf && P.raf.running) P.raf.running = false;
  P.raf = { intervals: [], running: true, started: performance.now() };
  let last = performance.now();
  const tick = () => {
    if (!P.raf.running) return;
    const now = performance.now();
    P.raf.intervals.push(now - last);
    last = now;
    if (P.raf.intervals.length > 60000) P.raf.intervals.shift();
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  return { ok: true };
})()
