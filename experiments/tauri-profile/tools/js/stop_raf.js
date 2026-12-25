(() => {
  const P = (window.__FLEXPROF = window.__FLEXPROF || {});
  if (!P.raf) return { ok: false, error: 'no raf sampler' };
  P.raf.running = false;
  const iv = P.raf.intervals.slice();
  const sorted = iv.slice().sort((a, b) => a - b);
  const pct = (p) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] : null);
  const sum = iv.reduce((a, b) => a + b, 0);
  const span = P.raf.started ? performance.now() - P.raf.started : 0;
  const stats = {
    n: iv.length,
    spanMs: span,
    meanMs: iv.length ? sum / iv.length : null,
    p50: pct(50),
    p90: pct(90),
    p95: pct(95),
    p99: pct(99),
    max: sorted.length ? sorted[sorted.length - 1] : null,
    over33: iv.filter((x) => x > 33.34).length,
    over50: iv.filter((x) => x > 50).length,
    over100: iv.filter((x) => x > 100).length,
    effectiveFps: span ? (iv.length / span) * 1000 : null,
  };
  P.rafStats = stats;
  return { ok: true, stats };
})()
