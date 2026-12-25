(() => {
  // Tauri 2.13: window.__TAURI_INTERNALS__.invoke is a non-writable,
  // non-configurable property, so it cannot be monkey-patched. But the IPC
  // transport is a fetch() to `ipc://localhost/<cmd>` (convertFileSrc(cmd,
  // 'ipc')), which reads the global fetch at call time — wrap that instead.
  // Every invoke() command is one IPC fetch; large Channel payloads also use
  // a fetch with cmd `plugin:__TAURI_CHANNEL__|fetch` (counted separately in
  // channelFetch, not mixed into command counts).
  const P = (window.__FLEXPROF = window.__FLEXPROF || {});
  if (!P.ipc || !P.ipc.fetchWrapped) {
    const origFetch = window.fetch;
    P.ipc = {
      fetchWrapped: true,
      counts: {},
      timeMs: {},
      maxMs: {},
      total: 0,
      channelFetch: 0,
      channelFetchBytes: 0,
      otherIpc: 0,
      installedAt: Date.now(),
    };
    window.fetch = function (input, init) {
      let url = '';
      try {
        url = typeof input === 'string' ? input : (input && (input.url || String(input))) || '';
      } catch (e) {}
      const isIpc = url.startsWith('ipc://') || url.startsWith('http://ipc.localhost');
      if (!isIpc) return origFetch.apply(this, arguments);
      let cmd = '';
      try {
        const afterHost = url.replace(/^[a-z]+:\/\/[^/]+/, '');
        cmd = decodeURIComponent(afterHost.replace(/^\/+/, '').split('?')[0] || '(root)');
      } catch (e) {
        cmd = '(unparsed)';
      }
      const isChannel = cmd.startsWith('plugin:__TAURI_CHANNEL__');
      if (isChannel) {
        P.ipc.channelFetch++;
        try {
          const body = init && init.body;
          P.ipc.channelFetchBytes += typeof body === 'string' ? body.length : (body && body.byteLength) || 0;
        } catch (e) {}
      } else {
        P.ipc.counts[cmd] = (P.ipc.counts[cmd] || 0) + 1;
        P.ipc.total++;
      }
      const t0 = performance.now();
      let p;
      try {
        p = origFetch.apply(this, arguments);
      } catch (e) {
        if (!isChannel) P.ipc.timeMs[cmd] = (P.ipc.timeMs[cmd] || 0) + (performance.now() - t0);
        throw e;
      }
      return p.then(
        (response) => {
          if (!isChannel) {
            const dt = performance.now() - t0;
            P.ipc.timeMs[cmd] = (P.ipc.timeMs[cmd] || 0) + dt;
            if (!P.ipc.maxMs[cmd] || dt > P.ipc.maxMs[cmd]) P.ipc.maxMs[cmd] = dt;
          }
          return response;
        },
        (error) => {
          if (!isChannel) {
            const dt = performance.now() - t0;
            P.ipc.timeMs[cmd] = (P.ipc.timeMs[cmd] || 0) + dt;
            if (!P.ipc.maxMs[cmd] || dt > P.ipc.maxMs[cmd]) P.ipc.maxMs[cmd] = dt;
          }
          throw error;
        }
      );
    };
  }
  return {
    ok: true,
    fetchWrapped: P.ipc.fetchWrapped,
    invokeWritable: (() => {
      try {
        const d = Object.getOwnPropertyDescriptor(window.__TAURI_INTERNALS__, 'invoke');
        return !!(d && d.writable);
      } catch (e) {
        return 'unknown';
      }
    })(),
  };
})()
