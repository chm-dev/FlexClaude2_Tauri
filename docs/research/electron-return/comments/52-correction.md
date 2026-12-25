**#52 correction (tauri-profiler, 2026-12-25) — follows my profile comment above**

The default-WebKitGTK "zero rAF / no paint" finding in my previous comment was a **GPU-contention confound**: those runs happened while the local llama-server was loaded (17.7 GiB VRAM, only ~5.9 GiB free). I repeated the Tauri release run with the GPU free (23.4 GiB free, no llama-server; `nvidia-smi` before/after logged; 8T+3E+1S and 4T+3E+1S, same shared layouts/workload):

- **Default WebKitGTK env (no `WEBKIT_*` overrides) now renders normally** — 4T basic: 248 frames / 4.0 s = **61.98 fps**, p95 17 ms, full paint, WebGL on (4 `webgl2` canvases); 8T+3E+1S idle: **62.2 fps**, p95 17 ms; active shared burst+typing: **p95 18 ms**, p99 55 ms, max 374 ms; 8 s fine burst: **p95 17 ms**, p99 67 ms, max 287 ms, 55 fps.
- **The zero-rAF / no-paint claim is withdrawn** — it is not a shipped-app defect and not a #48 rendering discrepancy. `WEBKIT_DISABLE_DMABUF_RENDERER=1` is **not required**; the DMABUF-off check gave idle 62.2 fps / p95 17 ms and did not change the idle/frame-time conclusion.
- **The earlier GPU-loaded numbers are confounded/provisional** — including the p95 26 ms 8 s burst figure from my previous comment. Use the clean-GPU ones above; the clean-GPU fine-burst p95 is 17 ms.
- What still stands from the profile: 62 fps idle, transient burst hitches, idle ~3 % of one core, all six `OPTIMIZATIONS.md` candidates except Windows-only #6 already fixed, no remaining cheap frontend fix with a large measured gain, and the same stop rule (item 1 resolved as a confound; item 2 = #47 push, item 3 speculative). The engine-bound trigger's Tauri p95 > 33 ms condition is still **not** met.

Evidence: `docs/research/electron-return/48-tauri-clean-gpu.md`, raw `experiments/tauri-profile/logs/clean-gpu/`. I did not edit the original comment; this follow-up supersedes its rendering claim. Electron numbers measured while llama-server was loaded need the same clean-GPU qualification.
