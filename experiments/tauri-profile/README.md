# Tauri profiling experiments — #47 / #52 / #48 inputs

Everything here was produced with the **existing release binary**
`src-tauri/target/release/flexterm` (no rebuild) and isolated config dirs
(`/tmp/flexterm-prof-<run>/com.flexterm.app/config.json`). The user's live
config (`~/.config/com.flexterm.app`) was never written.

## How to re-run

```sh
cd experiments/tauri-profile
python3 tools/make_configs.py                 # own configs + sample editors (not needed for shared layouts)
# shared configs from electron-lab (already copied):
#   configs/shared-basic.config.json, configs/shared-stressed.config.json
WEBKIT_DISABLE_DMABUF_RENDERER=1 ./scripts/launch_app.sh my-run configs/shared-stressed.config.json 2999
# wait ~5 s; the PID is in logs/my-run/pid, the config dir in logs/my-run/configdir
WEBKIT_DISABLE_DMABUF_RENDERER=1 python3 tools/session_profile.py \
  --pid "$(cat logs/my-run/pid)" --outdir logs/my-run/run1 \
  --phases idle:20,active:15,settle:20 --terminals 8 --editors 3 --sheets 1
WEBKIT_DISABLE_DMABUF_RENDERER=1 python3 tools/burst_fine.py --pid "$(cat logs/my-run/pid)" \
  --terminals 8 --out logs/my-run/run1/burst-fine.json
./scripts/quit_app.sh my-run          # clean quit via window_control('close')
```

- Only one flexterm instance can run (single instance + global Alt+` is fatal on
  registration failure). `launch_app.sh` refuses if any is running.
- **No `WEBKIT_DISABLE_DMABUF_RENDERER=1`?** In this session the release window
  then delivers **zero rAF** and paints no terminal/Monaco content. See
  `logs/env-default/`. Always record the env used.
- `xdotool` typing needs X focus; keep other windows off the pointer while a
  typing phase runs.
- Screenshots: X11 `import` cannot capture the WebKitGTK GL surface (only the
  background; root capture is stale under Cinnamon). `session_profile.py` uses
  WebKit's `Page.snapshotRect` and saves `shot-<phase>.png`; `-x11.png`/`-root.png`
  are kept only as evidence of that limitation.

## Tools

| file | purpose |
|---|---|
| `tools/wk_inspector.py` | WebKitGTK remote-inspector client (GVariant SocketConnection handshake, `Target.sendMessageToTarget`, `Runtime.evaluate`, `Page.snapshotRect`). No CDP on WebKitGTK. |
| `tools/session_profile.py` | attach to a running app, wait for expected components, install the IPC probe, activate terminal-1, per-phase rAF + CPU + IPC + page snapshot. |
| `tools/burst_fine.py` | 0.25 s CPU sampling + raw rAF interval array for one shared output burst. |
| `tools/script_profile.py` | ScriptProfiler attempt (unreliable under live load; see 52-performance.md — not used for results). |
| `tools/sample_cpu.py` | `/proc` CPU/RSS sampler for the flexterm process tree. |
| `tools/js/*.js` | probes: app_state, install_ipc (wraps `fetch`, because `__TAURI_INTERNALS__.invoke` is read-only), ipc_snapshot, start/stop_raf. |
| `scripts/launch_app.sh`, `scripts/quit_app.sh` | isolated launch / clean quit by PID. |

## Logs map

| dir | what |
|---|---|
| `logs/shared-basic-f/run1/` | 4T+3E+1S session (idle/active/settle), DMABUF off — source of 47/52 numbers |
| `logs/shared-stressed-a/run1/` | 8T+3E+1S session + `burst-fine.*` (0.25 s CPU) |
| `logs/env-default/` | default env: rAF 0 over 3 s, blank page snapshot, PTY marker still persisted |
| `logs/shared-basic-a…d`, `logs/4t-3e-1s-a` | early/matrix runs (own layouts, env tests: default, AC off, DMABUF off) |
| `logs/INVALID-unbounded-flood-run/` | **not a comparison basis**: accidental unbounded printf flood (4 terminals, ~100× shared workload); kept only as the extreme-load data point cited in 52-performance.md |
| `screenshots/` | early env-matrix captures, blank default-mode page, AC-off terminal text |
