# #51 — Electron upgrade path and toolchain risk: 28.3.3 → current stable

Research date: **2026-12-25** (Europe/Warsaw). Research only; no code in
`manyTerm2` or FlexTerm was changed and no app was launched.
Pre-registered thresholds / write scopes: `docs/research/electron-return/README.md`
(#44). Baseline source: `/home/chm/Dev/manyTerm2` (read-only), installed
`electron@28.3.3`, `electron-store@10.0.1`, `@lydell/node-pty@1.1.0`.

> **Addendum — live spike, 2026-12-25:** the Electron lab launched the
> unpackaged spike under `experiments/electron-return/` with the current
> frontend. §3.1 records the result: the `node-pty` gate **passed on Linux
> x64** under Electron 45.8.2; **Windows x64/ConPTY and packaged
> (`asarUnpack`) use remain unverified**. The "no app was launched" note
> above describes only the original static research.

> **Clarification received 2026-12-25 (via lead):** the user meant upgrading
> Electron from the *working* old 28.3.3 to the latest stable for a fair
> new-Tauri vs new-Electron comparison. The Electron lab uses the target
> stable below if the upgrade is reasonable and falls back to working
> 28.3.3 if it is non-trivial, recording the breakage cost. This document
> prices that upgrade; the fallback decision itself is the lab's, not this
> document's.

## Verdict (short)

| Question | Answer |
|---|---|
| **Target** | **`electron@45.8.2` exactly (pin, not `^45`)** — `latest` stable on 2026-12-25, Chromium 156.0.8078.159, Node 24.24.0, EOL tentative 2027-04-27. |
| **Is 28 → 45 a drop-in?** | **No, but the breakage in *this* app's code is small.** The feared `File.path` / `remote` / `ipcRenderer`-over-bridge breaks do not hit `manyTerm2` (verified by grep). The real cost is toolchain: Electron 45 + electron-builder 26 + Vite 8 + `@lydell/node-pty` prebuild verification + explicit AppImage toolset, plus the *new* main-process work the current frontend needs (clipboard, file read/mtime, settings, cwd, …) — which is migration scope, not upgrade breakage. |
| **node-pty** | **PASSED on Linux x64; Windows/packaged still unverified.** `@lydell/node-pty@1.1.0` (stable) Linux x64 prebuild loaded under Electron 45.8.2 / Node 24.24.0 with **no source rebuild** and spawned real bash terminals (§3.1, live spike 2026-12-25). Windows x64/ConPTY and packaged/`asarUnpack` use were **not** tested. Do **not** use the beta line for a release. |
| **Packaging** | Same target set is achievable (deb + AppImage + NSIS), but sizes will be materially larger than Tauri (Chromium is bundled, not system WebKitGTK) and the deb/AppImage need explicit `toolsets.appimage: "1.0.3"` to escape FUSE2. Electron 45 AppImage size is **unmeasured** — do not quote one. |
| **Auto-update** | `electron-updater` + electron-builder `latest.yml` covers AppImage/deb/NSIS — this *does* change the parked-Tauri-updater calculus, but only after signing/publish infra exists. It is not free. |
| **Effort implication for #44** | Upgrade itself: **small-to-medium** (see §4). It does not, by itself, blow the ≤6 dev-week / ≤1.5× budget in README.md — but it is *additive* to the fresh-shell backend work, and the remaining Windows/packaged `node-pty` half of the gate can still sink a 45-based run (hence the 44.13.3 → 28.3.3 fallback, now only if Windows/packaged fails). |

## 1. Target version — evidence

All version numbers below were read from the npm registry
(`npm view electron version|dist-tags|time`, queried 2026-12-25) and
cross-checked against Electron's own release pages. No date or version
in this section comes from a search snippet alone.

### 1.1 What "current supported stable" is on 2026-12-25

- `npm view electron version` → **`45.8.2`**; `dist-tags.latest` → `45.8.2`;
  `dist-tags.beta` → `46.0.0-beta.7`; `dist-tags.45-x-y` → `45.8.2`.
  (`npm view electron dist-tags --json`, 2026-12-25.)
- [Electron v45.8.2 release page](https://releases.electronjs.org/release/v45.8.2)
  (fetched 2026-12-25) marks it **"Latest Stable"**, released **18 Dec 2026**,
  Chromium **156.0.8078.159**, Node.js **24.24.0**, V8 15.6.75.113.
  Registry `time` agrees: `45.8.2` → `2026-12-18T04:13:53Z`.
- The next major, 46, is in beta only; its stable date is tentative
  (5 Jan 2027) — [release schedule](https://releases.electronjs.org/schedule)
  (fetched 2026-12-25). Do not target a beta.

### 1.2 Support policy and horizon

- [Electron Releases / timelines](https://www.electronjs.org/docs/latest/tutorial/electron-timelines)
  (fetched 2026-12-25): *"Electron's official support policy is the latest
  3 stable releases"*; major cadence is **8 weeks** (4 alpha + 4 beta).
- Schedule (same fetch): 45.0.0 stable 20 Oct 2026, **EOL 27 Apr 2027†**;
  44.0.0 stable 24 Aug 2026, EOL 2 Mar 2027†; 43.0.0 stable 29 Jun 2026,
  EOL 5 Jan 2027† († tentative). So on 2026-12-25 the supported set is
  **43, 44, 45**; 45 gives the longest runway (~4 months to EOL, then a
  routine minor-major bump to 46). Pinning `45.8.2` exactly (lockfile) is
  recommended over `^45.0.0`, which would silently drift to 45.9/45.10
  security patch releases during a long migration — acceptable for
  patch releases in general, but the lab should record the exact version
  it measured.
- **Security cadence cost:** Chromium-driven patch releases arrive
  roughly every 1–3 weeks within a major (e.g. 45.0.0 2026-10-21 → 45.8.2
  2026-12-18, eight patch/minor releases in ~8 weeks; registry `time`).
  An Electron build therefore needs a recurring "bump + rebuild + smoke
  test" habit that the Tauri/WebKitGTK path gets from the distro instead.
  This is a maintenance cost, not a blocker — but it is real and should be
  priced into any go decision. Conversely, Electron 28 is **end of
  support** ([v28.3.3 release page](https://releases.electronjs.org/release/v28.3.3),
  fetched 2026-12-25: Chromium 120.0.6099.291, Node 18.18.2, "has reached
  end-of-support"), so staying on 28.3.3 for a *measurement* fallback is
  legitimate, shipping on it is not.

### 1.3 Why not 44?

44.13.3 is also supported and is the "safer" pick (one major behind).
It is not recommended as the *target*: it saves nothing material (the
app-relevant breaking changes in 45 are few, §3), it burns ~2 months of
support runway (EOL 2027-03-02 vs 2027-04-27), and it would make the
fair-comparison measurement stale on arrival. The Linux half of the
`node-pty` gate passed on 45 (§3.1), so 44 is now a fallback only if the
Windows or packaged half fails — and then it is a legitimate *second*
fallback before returning to 28.3.3. That ordering is a lab decision,
not a recommendation here.

## 2. Baseline inventory (what is actually being upgraded)

Verified locally 2026-12-25, not assumed from the issue text:

- `manyTerm2/package.json`: `electron ^28.2.0` (installed 28.3.3),
  `electron-builder ^24.9.1`, `@lydell/node-pty ^1.1.0`,
  `electron-store ^10.0.1`, `vite ^5.1.0`, `@vitejs/plugin-react ^4.2.1`,
  `concurrently ^8.2.2`, `wait-on ^7.2.0`. Build `files` lists
  `build/**`, the six `src/*.js` main-process files, `node_modules/**`.
  **No `linux`/`win`/`target` config at all** — defaults apply (see §5).
- Main-process surface: `src/main.js` 358 LOC + `preload.js` 45 +
  `globalShortcuts.js` 59 + `windowUtils.js` 43 + `toggleAnimation.js` 59 +
  `shellConfig.js` 343 = **~929 LOC** (issue #44's figure confirmed).
  CommonJS throughout. `webPreferences`: `nodeIntegration: false`,
  `contextIsolation: true`, `enableRemoteModule: false`, preload only.
  `ipcMain.handle` × 8; `webContents.send` for `terminal-data` /
  `terminal-exit`. `electron-store` used only for `bounds`, `shells`,
  `layout` (`new Store()` with no options; dynamic `import()` in
  `app.whenReady`).
- **Grep-verified absences** (whole `src/`): no `File.path`, no
  `remote`, no `BrowserView`, no `webview`, no renderer `clipboard`,
  no `ELECTRON_OZONE_PLATFORM_HINT`, no `session`/`protocol` use.
  Preload exposes only wrapped `ipcRenderer.invoke/on` calls — it does
  **not** pass `ipcRenderer` itself over `contextBridge`.
- Existing artifacts (local, 2026-12-25): Electron 28 AppImage
  **123.07 MiB**, snap 105.16 MiB, `linux-unpacked` 370 MiB.
  Current Tauri: deb **9.42 MiB**, AppImage **91.65 MiB** (same machine,
  Dec 2026 builds; see `docs/linux.md`).
- Current FlexTerm frontend (the one a fresh shell must serve) is
  already decoupled via `src/platform/electronAPICompat.js` (31 Tauri
  invoke sites) and `src/platform/fileDrop.js` — the upgrade question is
  what the new Electron main/preload must implement, not whether the
  frontend can move.

## 3. Breakage inventory: 28.3.3 → 45.8.2

Source for every entry: [Breaking Changes (v45.8.2)](https://github.com/electron/electron/blob/v45.8.2/docs/breaking-changes.md)
fetched 2026-12-25 (raw `docs/breaking-changes.md` at tag `v45.8.2`),
plus per-release pages cited inline. "Relevant?" is judged against the
§2 inventory — not against Electron in general.

| # | Change (first in) | What it does | Relevant to this app? | Action |
|---|---|---|---|---|
| 1 | `File.path` removed — **32** | Non-standard `File.path` gone; use `webUtils.getPathForFile(file)` in preload. ([v32.0.0](https://releases.electronjs.org/release/v32.0.0), 2024-08-20) | **No, in `manyTerm2`** (no use, grep-verified). **Yes, for the new shell:** current `fileDrop.js` deliberately avoids `File.path` (it reads bytes / `text/uri-list` because WebView2 gives no path). | Add a preload bridge `getPathForFile` via `webUtils` (docs: [webUtils](https://www.electronjs.org/docs/latest/api/web-utils), fetched 2026-12-25) and keep the byte-fallback. Do **not** expose full paths to page code unnecessarily (Electron's own guidance). This is new-feature work, not a regression. |
| 2 | `remote` module removed — **14** | Core `remote` gone; `enableRemoteModule` is a no-op. | **No.** Already absent; `enableRemoteModule: false` in `main.js:122` is dead config. | Delete the line. |
| 3 | `ipcRenderer` over `contextBridge` — **29** | Passing `ipcRenderer` itself across the bridge yields `{}`. | **No.** Preload already wraps every call. | None. Keep the wrapper pattern; forbid raw exposure in new code. |
| 4 | Native modules require **C++20** — **33** | Native addons must build with `--std=c++20`, gcc ≥ 10. | **Conditional.** Only if `node-pty` is built from source. Prebuilds avoid it. | Prefer prebuilds (see §3.1 gate); if source-building, toolchain is gcc 10+. |
| 5 | GTK 4 default on GNOME — **36** | GTK 4 preferred when running GNOME; mixing GTK 2/3 + 4 errors. | **Unverified.** App scope is Linux X11 (Mint/Ubuntu, GNOME); `manyTerm2` ran under 28 with GTK 3. | Test quake/tray/window under GNOME+X11 on 45; `--gtk-version=3` is the documented escape hatch. Record as lab check, not assumed breakage. |
| 6 | `ELECTRON_OZONE_PLATFORM_HINT` removed — **38** | Env var no longer read. | **No.** Not used. | None. |
| 7 | `electron` postinstall download — **42** | Binary no longer fetched in `postinstall`; downloaded on first `npx electron` / `install-electron`; `--ignore-scripts` now usable. | **Low, CI only.** | Verify `npm ci` + first `npx electron` in CI; do not assume the old `node_modules/electron/dist` layout appears after `npm ci`. |
| 8 | 32-bit builds removed — **44** | No `win32-ia32` / `linux-armv7l`; 64-bit only. ([v44.0.0](https://releases.electronjs.org/release/v44.0.0), 2026-08-25) | **No.** Scope is Windows x64 + Linux X11. | None. (Drop any 32-bit builder config.) |
| 9 | `clipboard` removed from renderer — **44** | Renderer `clipboard` module gone; rearchitected to W3C Clipboard API. | **Yes, for the new shell.** Current frontend calls `electronAPI.readClipboardText/writeClipboardText` (implemented via Rust in Tauri). | Implement clipboard in **main** via the Electron `clipboard` module; never use renderer `clipboard`. `manyTerm2` had no clipboard code. |
| 10 | Unity removed; macOS 12 dropped — **44** | — | **No.** X11/Linux + Windows scope. | None. |
| 11 | Sandboxed preload shims removed — **45** | `Buffer`, `setImmediate`, `clearImmediate`, `events`, `timers`, `url` shims removed from sandboxed preloads. ([v45.0.0](https://releases.electronjs.org/release/v45.0.0), 2026-10-21) | **No, for current preload** (only `contextBridge` + `ipcRenderer`). | Keep preload dependency-free of those shims; if a future preload needs `Buffer`, polyfill or move the work to main. |
| 12 | `window.open()` children sandboxed — **45**; ASAR fd restriction — **45** | Popup children get their own sandboxed process; ASAR-internal fds only usable via `fs`. | **Unverified / likely no.** No popup/remote-content or fd-passing code known. | Lab check: no `window.open` / external links opening Electron windows; if added, re-test. |

**Also checked and not relevant:** `BrowserView` deprecation (30),
`WebSQL` removal (31), `session.clearStorageData` quota changes (36/42),
`dialog` defaults (43), `contentTracing` (45), `safeStorage` deprecations
(45) — no use in §2 inventory. `sandbox`/`contextIsolation`/`nodeIntegration`
**defaults are unchanged** (`nodeIntegration: false`, `contextIsolation: true`,
`sandbox: true` since 20 — [WebPreferences](https://www.electronjs.org/docs/latest/api/structures/web-preferences),
fetched 2026-12-25), and `manyTerm2` already sets the first two explicitly.
**So: no security-posture regression is forced by the upgrade; the posture
in §6 is a requirement to *keep*, not a fix to *apply*.**

### 3.1 `@lydell/node-pty` — the hard gate (Linux passed; Windows/packaged open)

- Registry (2026-12-25): `@lydell/node-pty` `latest` = **`1.2.0-beta.19`**
  (2026-12-14); the last **stable** is **`1.1.0`** (2025-01-20). Between
  them only betas (1.2.0-beta.2 … beta.19, Jan–Dec 2026). Pinning
  `^1.1.0` therefore stays on stable 1.1.0; `^1.2.0` would require an
  explicit beta range. **Do not ship a beta PTY.**
- Tarball inspection (original research, 2026-12-25, `npm pack`): 1.1.0
  and 1.2.0-beta.19 both ship **one** prebuilt binary per platform package
  (`@lydell/node-pty-linux-x64` → single `pty.node`; win32 → `conpty.node`
  etc.) — no per-Electron-ABI directory tree. That layout was *consistent
  with* a stable-ABI (Node-API) build, but the ABI was not verified by
  inspection. The Linux question is now settled the stronger way — by
  loading the binary (below); the Windows question is not.
- `electron-builder` must also unpack `*.node` / `conpty*` from ASAR.
  `manyTerm2`'s `files` list has no `asarUnpack` entry. Whether the
  current builder unpacks the `@lydell/node-pty-*` packages by default
  was **not tested** — add `asarUnpack: ["**/@lydell/node-pty-*/**"]`
  (or equivalent) explicitly and verify at runtime; do not rely on
  memory of defaults.
- **Linux x64 — PASSED (live spike, 2026-12-25).** The spike app
  (`experiments/electron-return/app/package.json`) pins
  `"electron": "45.8.2"` and `"@lydell/node-pty": "1.1.0"` exactly;
  `npm install` added the prebuilt
  `@lydell/node-pty-linux-x64@1.1.0` (`pty.node`) with **no source
  rebuild**. Runtime matches the §1 target: Electron 45.8.2 /
  Chromium 156.0.8078.159 / Node 24.24.0 / V8 15.6.75.113. Evidence:
  `experiments/electron-return/logs/basic1-stdout.log` spawned
  `terminal-1`–`terminal-4` (`/usr/bin/bash`) at 20:32:52Z and all four
  exited `code=0` at 20:37:15Z; `dnd2-stdout.log` likewise spawned
  `terminal-1`–`terminal-4` at 20:46:19Z, all exiting `code=0` at
  20:48:11Z. The 8-terminal stressed layout passed in **3 of 3
  reps**: `logs/mem-stressed-{1,2,3}-stdout.log` each spawned
  `terminal-1`–`terminal-8` (`/usr/bin/bash`) — rep 1 at
  21:09:53Z, rep 2 at 21:11:08Z, rep 3 at 21:12:23Z — and each
  recorded all 8 exits with `code=0` (21:11:06Z, 21:12:21Z,
  21:13:35Z respectively). Typing echo passed in all 3 reps too:
  `logs/mem-stressed-{1,2,3}-typed-echo.txt` each contain
  `echo-file: TYPED_ECHO_OK_stressed_{1,2,3}` (real `xdotool`
  typing, as wired in `scripts/run_cell.sh`), and
  `logs/mem-stressed-1-mounted.txt` records the mounted layout as
  `{x:8,m:3,s:1}` (8 terminals, 3 Monaco editors, 1 spreadsheet —
  see `shots/electron-stressed-1-mounted.png`). This retires the
  Linux-x64 prebuild risk only — it is one unpackaged spike, not
  a packaged build and not Windows.
- **Still open — Windows x64/ConPTY and packaged use.** The spike was
  unpackaged (`electron .` from `app/`, no electron-builder, no ASAR
  packaging), so `asarUnpack` behaviour for `pty.node`/`conpty.node`
  is still **unverified**, and no Windows run has been made.
- **Gate (remaining):** launch unpackaged app on **Windows** →
  spawn/kill/resize a terminal via ConPTY, then build a packaged
  artefact and repeat with `asarUnpack` set explicitly. Failure →
  fall back to 44.13.3, then to working 28.3.3, recording the cost
  (Linux passing does not trigger either fallback). A source build
  of node-pty is a last resort for a failing platform (C++20,
  §3 #4) and changes the effort calculus.

### 3.2 `electron-store` — maintained, upgradeable

- Registry (2026-12-25): `latest` = **`12.0.0`** (2026-10-12);
  10.1.0 (2025-06-14), 11.0.0 (2025-09-27). It is **not unmaintained**
  — the issue's "replacement if unmaintained" branch is not triggered.
- [v12.0.0 release notes](https://github.com/sindresorhus/electron-store/releases/tag/v12.0.0)
  (fetched 2026-12-25): breaking = **require Electron 35** (satisfied
  by 45), `conf` 16, migration-semantics changes (no migrations on a
  brand-new store, version-ordered migrations, `.get()` throws on
  non-string keys, …). `manyTerm2` uses no migrations, no schema, no
  `encryptionKey`, and only string keys (`bounds`/`shells`/`layout`) —
  so the conf-16 breaking list does not bite. Engines: `node >=22`.
- Keep `electron-store@12.0.0`; the dynamic `import()` in `main.js` is
  still needed (ESM-only package). One caution: `new Store()` with no
  `name` writes under `userData` — the current Tauri app deliberately
  uses `com.flexterm.app` / migration sources; if the Electron shell
  reuses `electron-store`, its config directory must be decided
  explicitly, not inherited by accident.

### 3.3 Vite / plugin-react

- Registry (2026-12-25): `vite` latest **`8.4.6`** (2026-12-24),
  engines `^20.19.0 || >=22.12.0`; `@vitejs/plugin-react` latest
  **`6.4.0`** (2026-12-22), peer **`vite ^8.0.0` only**.
  Last Vite 5: 5.4.21 (2025-10-20); Vite 6.4.6 engines
  `^18 || ^20 || >=22`; plugin-react 5.2.0 supports Vite ^4–^8.
  CI Node 24 satisfies all of these.
- [Vite 8 announcement](https://vite.dev/blog/announcing-vite8)
  (2026-03-12, fetched 2026-12-25): single Rolldown bundler replacing
  Rollup (prod) + esbuild (dev); plugin-react v6 uses Oxc, **Babel is
  no longer a dependency**. [Migration guide](https://vite.dev/guide/migration)
  (fetched 2026-12-25) is written as v7→v8; v5→v6→v7 guides chain
  through it.
- **App-specific risk:** current `vite.config.js` sets
  `esbuild.pure: ['console.log', …]` for production. Vite 8 replaces
  esbuild minification with Oxc — the `esbuild` config key's fate must
  be verified in the spike (convert to the Rolldown/Oxc equivalent or
  drop it); do not assume `esbuild.pure` survives. SCSS `api: 'modern'`
  is already set, which is the forward-compatible form. `sass` itself:
  keep the existing `^1.93.0` pin until tested — npm latest is 2.3.0
  (queried 2026-12-25) and its compatibility with this project's
  `@use`/`@import` mix was **not verified**.
- Recommendation: bump in steps **5.4.21 → 6.4.6 (plugin-react 5) →
  7 → 8.4.6 (plugin-react 6)**, running `npm test` + `vite build` at
  each step, or do a direct-to-8 spike and keep the stepped path as
  fallback. This is a half-day-to-one-day job, not a research risk —
  but it is *separate* from the Electron bump and should not be
  conflated with it.

### 3.4 electron-builder

- Registry (2026-12-25): `latest` = **`26.18.0`** (2026-10-20);
  24.9.1 was 2023-11-19; 25.0.0 2024-07-15; 26.0.0 2025-01-26.
  Engines `node >=14` (do not read this as "works on old Node" —
  use CI Node 24).
- v26.0.0 release notes (GitHub, fetched 2026-12-25) show config
  churn mainly in Windows signing (`signtoolOptions`) and macOS —
  `manyTerm2` has no signing config, so migration surface is small.
- The substantive changes are **omissions in `manyTerm2`'s config**,
  not v24→v26 breaks: no explicit `linux.target` / `win.target`,
  no `appId` hygiene (`com.example.flexclaude-terminal`), no
  `asarUnpack`, no `toolsets.appimage` (see §5). Pin `electron-builder@26.18.0`
  (not `next` / 27 alpha: `dist-tags.next` is 27.0.0-alpha.18).

## 4. Effort read for the upgrade alone

Excludes fresh-shell backend features (file read/mtime, settings,
history, hardware metrics, cwd tracking) — those are #46/#47 scope
and would be needed in *either* fresh-shell or revive approach.

| Work item | Estimate | Basis |
|---|---|---|
| Electron 45.8.2 bump + `npm ci` + unpackaged smoke test | ½–1 day | §3 table: few code changes |
| `node-pty` gate (§3.1) | Linux x64: **passed in the live spike — no further cost**. Windows + packaged/`asarUnpack` still open: ½ day if prebuilds load; 1–2 days if a source build is needed | Linux verified; Windows/packaged unverified |
| electron-builder 26 + explicit deb/AppImage/NSIS config + `toolsets.appimage 1.0.3` + `asarUnpack` | ½–1 day | §5 |
| Vite 5 → 8 (stepped) + `esbuild.pure` conversion | ½–1 day | §3.3 |
| `electron-store` 12 bump + config-dir decision | hours | §3.2 |
| **Total, upgrade only** | **~2–4 dev-days** | Linux `node-pty` already passed; assumes the Windows prebuild + `asarUnpack` pass |

This is well inside the README effort budget on its own. It is
**additive** to the fresh-shell backend work, and the remaining
Windows/packaged `node-pty` gate is binary: a failed gate does not
mean "spend more days", it means "fall back to 44.13.3, then 28.3.3,
and record the cost" (per the 2026-12-25 clarification). The Linux
x64 risk is retired (§3.1); the Windows/ConPTY and `asarUnpack`
risks are not.

## 5. Packaging comparison vs current Tauri

| Aspect | Current Tauri (measured, local Dec 2026) | Electron 45 + electron-builder 26 (verified facts vs estimates) |
|---|---|---|
| Targets | deb + AppImage (Linux), NSIS (Windows) | Same set supported: [Linux targets](https://www.electron.build/v26/docs/linux) (fetched 2026-12-25) include AppImage/deb; [Windows](https://www.electron.build/v26/docs/win) includes NSIS. **But `manyTerm2` config sets none** — defaults are AppImage+Snap. Must add explicit `linux: target: [AppImage, deb]`, `win: target: nsis`, drop Snap unless wanted. |
| Size | deb **9.42 MiB**, AppImage **91.65 MiB** | **Verified (old generation only):** Electron 28 AppImage 123.07 MiB (+34% vs Tauri AppImage — above README's +25% "neutral" band, below its 2× material-downside line of ~183 MiB). **Electron 45 size: UNMEASURED.** Chromium 156 vs 120 and Node 24 vs 18 suggest ≥ the 28 figure; do not quote a number until built. Electron **deb** will bundle the Chromium runtime (Tauri's deb only links system WebKitGTK/GTK, `docs/linux.md`) — expect it to be **much larger** than 9.42 MiB; exact figure unknown until built. NSIS: no local Tauri NSIS exists to compare (Windows-only); Electron NSIS will bundle Chromium — also unmeasured here. |
| Host libs | deb declares `libwebkit2gtk-4.1-0` etc.; AppImage bundles WebKitGTK/GTK, host still supplies glibc/X11/GL base libs + FUSE 2 to *run* it (`docs/linux.md`) | Electron bundles Chromium/Node; Linux deb needs GTK/NSS/XSS-style deps ([deb docs](https://www.electron.build/v26/docs/linux), fetched 2026-12-25). AppImage still needs host base libs; FUSE handling differs — see next row. |
| FUSE / AppImage | Tauri AppImage needs `libfuse2` to run directly; `--appimage-extract-and-run` fallback. | **Trap:** electron-builder **v26 defaults to the legacy FUSE2 toolset** ([AppImage docs](https://www.electron.build/v26/docs/appimage), fetched 2026-12-25). Set `toolsets: { appimage: "1.0.3" }` (static runtime, no host FUSE, smart `--no-sandbox` detection) — recommended for new projects; becomes default in v27. |
| glibc baseline | CI pinned `ubuntu-24.04`, highest referenced glibc **2.39** verified (`docs/ci.md`). | **UNVERIFIED floor.** Electron prebuilts are "built on Ubuntu" ([Electron README platform support](https://github.com/electron/electron/blob/v45.8.2/README.md), fetched 2026-12-25) but no minimum-glibc statement was found in the fetched docs. Known related trap: `install-electron`'s `extract-zip` raised the *install-tool* floor to glibc 2.33 ([electron#52099](https://github.com/electron/electron/issues/52099), filed 2026-06-23, closed 2026-06-24) — that is tooling, not the runtime binary. **Rule: build Electron on the same pinned `ubuntu-24.04` runner and run `objdump -T` / `ldd` on the 45.8.2 binary in the spike; do not switch to `ubuntu-latest`.** |
| Signing | None today (parked). | electron-builder supports Windows signing (OV/EV/Azure Trusted Signing) and macOS signing/notarization ([code signing](https://www.electron.build/v26/docs/features/code-signing/), fetched 2026-12-25); Linux signing is not a thing (deb/AppImage integrity via updater hashes). Windows signing is **recommended** for SmartScreen — same gap as Tauri, no advantage either way. No cert exists today; acquiring one is a user decision, not a toolchain difference. |
| Auto-update | Parked (Tauri updater not implemented). | `electron-updater@6.8.11` (registry `latest`, 2026-12-25) + builder-generated `latest.yml`: auto-updatable targets are AppImage, DEB, Pacman, RPM, NSIS ([auto-update](https://www.electron.build/v26/docs/features/auto-update), fetched 2026-12-25). This *is* a real advantage over today's parked state — **but** it needs a publish host (GitHub Releases / generic server), release signing config, and main-process updater wiring + tests. It changes the calculus only if the project commits to publishing via that channel. |

## 6. CI delta

Current: `.github/workflows/ci.yml` — `windows-latest` + `ubuntu-24.04`
pinned, Node 24, `npm ci`, `npm test`, `cargo test`/`check`, `npm run build`
(Vite + Tauri), upload-artifact per OS. (`docs/ci.md`, green 2026-12-25.)

Electron variant (proposed shape, not implemented):

```yaml
matrix: os: [windows-latest, ubuntu-24.04]   # keep the 24.04 pin (§5 glibc)
steps: checkout@v7 → setup-node@v7 (node 24, cache: npm)
     → npm ci → npm test (Vitest, unchanged)
     → npm run build:react (vite build) → electron-builder --publish never
     → upload dist/*.deb, *.AppImage, *.exe (if-no-files-found: error)
```

- **Removed:** Rust toolchain + rust-cache + `cargo test/check` + Linux
  WebKitGTK apt deps (replaced by `libopenjp2-tools` for distributable
  Linux targets, per [multi-platform build](https://www.electron.build/v26/docs/features/multi-platform-build)
  fetched 2026-12-25; snap needs snapcraft/multipass — another reason
  to drop Snap).
- **Added/changed:** Electron binary download on first run (§3 #7 —
  verify in CI); `electron-builder` cache (`ELECTRON_BUILDER_CACHE`);
  `asarUnpack`/toolset config; a Linux smoke test (`--appimage-extract-and-run`
  or `dist/linux-unpacked` under Xvfb) since there is no Rust test
  safety net for the shell. Native-module builds, if ever needed, must
  run on the target OS (electron-builder docs: native deps only compile
  on the target platform without prebuilds).
- **glibc trap is symmetric:** same `ubuntu-24.04` pin, same
  `objdump -T` verification, now applied to `electron` + `pty.node`
  instead of the Tauri binary. `ubuntu-latest` must not be used.

## 7. Security posture (what the new shell must enforce)

[Electron security guide](https://www.electronjs.org/docs/latest/tutorial/security)
(fetched 2026-12-25) is the authority; the checklist below is what a
fresh/revived shell must satisfy — `manyTerm2` already satisfies most
of it, and the upgrade does not remove these defaults (§3):

1. `nodeIntegration: false`, `contextIsolation: true`, `sandbox: true`
   (explicit, not just defaults), preload-only bridge — **keep**.
2. Preload exposes **wrapped functions only**; never expose
   `ipcRenderer`, `require`, or raw `webUtils` (§3 #3, #11). `webUtils`
   calls stay inside the preload.
3. No remote content with Node integration; load only local packaged
   files (`loadFile`), as `manyTerm2` does. The dev-server URL is a
   dev-only path.
4. `ipcMain.handle` handlers validate inputs (terminal ids, shell ids,
   cols/rows) and return `{success:false, error}` rather than throwing
   across the bridge — current `manyTerm2` already does this; new
   handlers (file read, clipboard, settings) must match, including the
   AGENTS.md "never reject" contract.
5. File-drop paths: resolve via `webUtils.getPathForFile` in preload,
   cap size (10 MiB, as `fileDrop.js` does), decode with
   `TextDecoder fatal:true`. Do not trust renderer-supplied paths for
   privileged operations beyond the documented read flow.
6. No `--no-sandbox` by default; rely on the 1.0.3 AppImage toolset's
   user-namespace detection (§5). Keep `webSecurity` default-on.
7. Keep Electron on the latest 3 majors (§1.2) and `npm audit` in CI;
   the 8-week major cadence means a pinned-and-forgotten Electron 45
   becomes unsupported in ~4 months.

## 8. Uncertainties (explicit — do not smooth over)

1. **`@lydell/node-pty@1.1.0` under Electron 45.8.2 / Node 24.24.0:**
   **Linux x64 retired** — the prebuilt `pty.node` loaded and spawned
   4- and 8-terminal bash layouts in the live spike (2026-12-25,
   §3.1), no source rebuild — 8-terminal spawn + typing echo
   verified in 3 of 3 stressed reps.
   **Windows x64/ConPTY still
   unverified**, and packaged/`asarUnpack` behaviour is still
   unverified (§8 #6) — the spike was unpackaged. Gate in §3.1.
2. **Electron 45 package sizes** (deb, AppImage, NSIS): **unmeasured**.
   Only the Electron 28 AppImage (123.07 MiB) is known. Any size claim
   for 45 in a go/no-go decision must come from a real build.
3. **Electron 45.8.2 runtime glibc floor:** not published in fetched
   docs. Verify with `objdump -T`/`ldd` in the spike (§5).
4. **GTK 4 default (36) on GNOME+X11 quake/tray:** untested here.
5. **Vite 8 `esbuild.pure` fate** and **sass 2.x compatibility**:
   unverified; stepped bump (§3.3) is the mitigation.
6. **electron-builder 26 default `asarUnpack` behaviour** for
   `@lydell/node-pty-*`: unverified; set explicitly (§3.1).
7. **Whether 1.2.0-beta.19 fixes anything 1.1.0 lacks for Electron 45:**
   unknown. Its existence does not justify a beta PTY in a release.
8. **Windows NSIS size / SmartScreen behaviour** for an unsigned
   Electron build: unmeasured (no Windows build was run for this
   research, per the no-launch rule).

## Sources

Primary sources fetched 2026-12-25 (search snippets were used only as
leads; every claim above cites a fetched page or a registry query):

- npm registry: `npm view electron|electron-builder|electron-store|electron-updater|@lydell/node-pty|vite|@vitejs/plugin-react version|dist-tags|time|engines` (2026-12-25).
- [Electron v45.8.2](https://releases.electronjs.org/release/v45.8.2) ·
  [v45.0.0](https://releases.electronjs.org/release/v45.0.0) ·
  [v44.0.0](https://releases.electronjs.org/release/v44.0.0) ·
  [v28.3.3](https://releases.electronjs.org/release/v28.3.3) ·
  [release schedule](https://releases.electronjs.org/schedule)
- [Electron 45 blog](https://www.electronjs.org/blog/electron-45-0) ·
  [Electron 32 blog](https://www.electronjs.org/blog/electron-32-0) ·
  [Electron releases / timelines](https://www.electronjs.org/docs/latest/tutorial/electron-timelines) ·
  [Security](https://www.electronjs.org/docs/latest/tutorial/security) ·
  [webUtils](https://www.electronjs.org/docs/latest/api/web-utils) ·
  [WebPreferences](https://www.electronjs.org/docs/latest/api/structures/web-preferences)
- [Breaking Changes @ v45.8.2](https://github.com/electron/electron/blob/v45.8.2/docs/breaking-changes.md)
- [electron-store v12.0.0](https://github.com/sindresorhus/electron-store/releases/tag/v12.0.0) ·
  [lydell/node-pty](https://github.com/lydell/node-pty) (tarball inspection via `npm pack`, 2026-12-25)
- [electron-builder v26: Linux](https://www.electron.build/v26/docs/linux) ·
  [AppImage](https://www.electron.build/v26/docs/appimage) ·
  [Windows](https://www.electron.build/v26/docs/win) ·
  [multi-platform build](https://www.electron.build/v26/docs/features/multi-platform-build) ·
  [auto-update](https://www.electron.build/v26/docs/features/auto-update) ·
  [code signing](https://www.electron.build/v26/docs/features/code-signing/)
- [Vite 8 announcement](https://vite.dev/blog/announcing-vite8) ·
  [Vite migration guide](https://vite.dev/guide/migration)
- Local: `manyTerm2/package.json`, `src/*.js`, `vite.config.js`;
  FlexTerm `docs/ci.md`, `docs/linux.md`, `.github/workflows/ci.yml`,
  `vite.config.js`, `src/platform/{electronAPICompat,fileDrop}.js`;
  local artifact sizes (2026-12-25).
