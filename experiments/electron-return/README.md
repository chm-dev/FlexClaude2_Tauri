# Electron-return lab — unpackaged Electron spike (research only, #44)

Timeboxed research harness for #45 (RAM/bundle), #49 (native DnD), #50 (system
integration) and Electron inputs for #48. **Not production code.** Nothing
here is packaged or committed outside the research branch workflow.

## What it is

- `app/` — Electron **45.8.2** (Chromium 156.0.8078.159, Node 24.24.0)
  main process (`main.js`), sandboxed preload (`preload.js`) and Vite alias
  shims (`shims/`) that implement the small Tauri API surface the CURRENT
  frontend uses.
- The CURRENT frontend (`src/` at the repo root) is built **unmodified**: Vite
  aliases `@tauri-apps/api/core|event`, `@tauri-apps/plugin-dialog|opener` to
  `app/shims/*`; `src/platform/electronAPICompat.js` runs as-is and calls the
  spike's IPC. See `app/vite.config.mjs` (no repo file is changed).
- `build/` — production Vite build of the current frontend (the output the
  Electron main process loads). Recreate with
  `node_modules/.bin/vite build --config experiments/electron-return/app/vite.config.mjs`.
- `layouts/` — shared layout documents used for **both** engines:
  - `basic`.json = 4 terminals + 3 file-backed Monaco editors + 1 spreadsheet
    (+ status bar), all panes mounted;
  - `stressed`.json = 8 terminals + 3 editors + 1 spreadsheet.
  `*.config.json` are ready-to-use isolated `config.json` files for the Tauri
  app (`{"layout": ...}`); Electron uses the same files.
- `layout-fixtures/editor-{1,2,3}.js` — the files the 3 editors open.
- `scripts/` — CDP driver, memory sampler, workload, frame sampler, DnD
  trial scripts.
- `logs/`, `shots/` — raw evidence (JSONL, screenshots).

## Run

Isolated config always (`/tmp/flexterm-electron-spike/*`); **never**
`~/.config/com.flexterm.app`.

```bash
# interactive launch (registers Alt+` — only when no other instance holds it)
cd experiments/electron-return/app
./node_modules/.bin/electron . --config-dir=/tmp/flexterm-electron-spike/run1 \
  --remote-debugging-port=9333 --remote-allow-origins='*'

# measurement run (no global shortcut)
./node_modules/.bin/electron . --config-dir=/tmp/flexterm-electron-spike/run1 \
  --remote-debugging-port=9333 --remote-allow-origins='*' --no-quake
```

`scripts/cdp.mjs <port> eval "<js>" | shot file.png`; `scripts/run_cell.sh
<basic|stressed> <rep> [port]` runs one memory cell (30 s settle, idle
sample, active burst + typing, clean quit).

## Active workload

The #45 active cells send `yes flexterm-study-line | head -n 2000000` to
terminals 2..N (≈40–42 MB per terminal, spanning the 10 s window) and real
keystrokes into terminal 1; the #48/Tauri-profiler frame workload used
`head -n 200000` (~4.6 MB). Idle cells are identical. Recorded 2026-12-25:
typing landed on Electron; on Tauri it did not (`echo-file: MISSING`), so the
Tauri active cells are output-only.

## Deliberate spike simplifications (migration cost, not Electron limits)

- No config migration, no `.bak`, no debounced writer (immediate writes).
- No Unix SessionReaper / Job Object: `term.kill()` only; detached
  grandchildren can outlive the app on Unix.
- cwd from `/proc/<pid>/cwd` (no OSC 7 parsing); custom shells get simple
  normalisation; no shell history/cwds capture beyond a best-effort snapshot.
- Native DnD: Tauri's `tauri://drag-*` events are bridged from DOM HTML5 drag
  events (`getPathForFile`), because Chromium does not expose `File.path` and
  hides `dataTransfer.files` during dragover (protected mode). The bridge
  replays enter→over→drop at drop time when paths are only available then.
- No installer/packaging.

## Environment (2026-12-25)

Mint 27 / Cinnamon, X11 (`XDG_SESSION_TYPE=x11`), 2560x1440, NVIDIA, 12 cores,
31 GiB RAM. Config: `/tmp/flexterm-electron-spike/*`.

## #45/#50/#48 evidence (2026-12-25)

- Memory cells: `logs/mem-{basic,stressed}-{1,2,3}.jsonl` (Electron 3 reps
  each), `logs/tauri-mem-{basic,stressed}-{1,2,3}.jsonl` (Tauri release, 3
  reps each, `WEBKIT_DISABLE_DMABUF_RENDERER=1`; Tauri active is output-only
  because typing went missing in 5/6 runs). `scripts/run_cell.sh`,
  `run_tauri_cell.sh`, `summarize_mem.py`. Active burst = 2,000,000-line
  `yes` per terminal (~40–42 MB, not 200,000/4.6 MB).
- DnD: `logs/dnd-xephyr-trials.jsonl` (25/25 valid real Nemo drops on nested
  Xephyr :9), `logs/dnd-multifile-*`, `logs/layout-dnd-after.json`; one
  additional verified drop on :0 before the host pointer got stuck in a grab.
- #50: `scripts/hotkey_tests.sh` (logs/hotkey-tests.log) and
  `scripts/hotkey_tests2.sh` (logs/hotkey-tests2.log); tray menu click not
  automated.
- rAF: `scripts/frame_stats.mjs`; shared layouts 1 Hz in all six Electron
  cell samples, default 1T+1E 60 fps; minimal-window controls in
  `scripts/raf-minimal/` (8 WebGL canvases still 60 fps). See
  `docs/research/electron-return/48-electron-inputs.md`.
- Host pointer on :0 was left stuck in an X11 synchronous grab (button 1
  down) by earlier synthetic DnD automation; it survived killing all my
  processes. DnD trials were therefore run on Xephyr :9. A physical click or
  closing the grabbing client should clear it.
