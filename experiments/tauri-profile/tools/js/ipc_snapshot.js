(() => {
  const P = (window.__FLEXPROF = window.__FLEXPROF || {});
  if (!P.ipc || !P.ipc.fetchWrapped) return { ok: false, error: 'ipc probe not installed' };
  return {
    ok: true,
    at: Date.now(),
    total: P.ipc.total,
    counts: { ...P.ipc.counts },
    timeMs: { ...P.ipc.timeMs },
    maxMs: { ...P.ipc.maxMs },
    channelFetch: P.ipc.channelFetch,
    channelFetchBytes: P.ipc.channelFetchBytes,
  };
})()
