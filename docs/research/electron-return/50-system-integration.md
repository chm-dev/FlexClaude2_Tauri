# #50 — Quake, global hotkey and system integration on Electron vs Tauri

Research date: 2026-12-25. Research only. Electron tests use the unpackaged
spike (`experiments/electron-return/`, Electron **45.8.2**, Chromium
156.0.8078.159) with the current frontend unmodified, isolated config
`/tmp/flexterm-electron-spike/hotkey*`, kill-by-PID cleanup. Tauri references
are the current tree (`src-tauri/src/...`); Electron API references are the
official docs and the old `manyTerm2` source.

**Correction to the working assumption (source wins):** in the current Tauri
code the global-shortcut registration failure is **fatal only on Windows**. On
Linux it logs a WARN and force-shows the window so the app stays reachable
(`src-tauri/src/lib.rs` around the `register(...)` branch: `#[cfg(windows)]
... show_startup_error ... exit(1)` vs `#[cfg(not(windows))] ... force_visible
= true`). The pre-existing `docs/linux.md` sentence "the new one exits with
code 1" is stale for Linux. So on this machine, a second instance holding
Alt+` does **not** kill Tauri; it degrades to a forced-visible window.

## Live Electron test results (X11 :0, this machine)

Raw log: `experiments/electron-return/logs/hotkey-tests.log` (script:
`scripts/hotkey_tests.sh`; helper: `scripts/hotkey_lib.sh`). Result summary to
be filled from the run below.

**Live, X11 :0, Electron 45.8.2 spike, isolated config, `--no-quake` not
used for these runs (Alt+` was free).** Two runs:
`logs/hotkey-tests.log` (state/toggle/single-instance/hidden/conflict) and
`logs/hotkey-tests2.log` (rebind/height/restart; the host X11 pointer was in
a stuck grab by then, so `xwininfo` could not report map states — see
caveat).

| # | test | observed |
|---|---|---|
| 1 | startup | window `IsViewable`, focused, `tray: created`, `quake: register 'alt+`' -> true` |
| 2 | Alt+` while visible+focused | **hidden** (`IsUnMapped`) |
| 3 | Alt+` while hidden | **shown**, `IsViewable`, focused (active window = app) |
| 4 | two Alt+` presses 60 ms apart | first hides, second **ignored** (250 ms debounce) → hidden |
| 5 | Alt+` again | shown |
| 6 | another window focused, app visible | Alt+` **focuses the app**, does not hide (active window = app) |
| 7 | hidden, then second launch `--toggle` | **shown**; log `single-instance: second launch argv=[..., "--toggle", ...]` |
| 8 | second launch without `--toggle` | stays visible and focused (restore path) |
| 9 | `setQuakeShortcut('ctrl+alt+grave')` | **first run failed** in the spike's accelerator translator (`grave` → `Grave`; Electron wants `` ` ``), and the old Alt+` **stayed live** (register-new-before-unregister held); after fixing the translator the API returned `{success:true}` and rebinding back to `alt+`` also succeeded. Map-state confirmation of the new key was blocked by the X pointer grab (caveat) |
| 10 | `adjustQuakeHeight(+10)` | `{success:true, quakeHeightPercent:60}`; when **visible** the bounds were saved as **2560x864, scaleFactor 1** (60% of 1440); when hidden no resize, as specified |
| 11 | relaunch `--hidden` | starts `IsUnMapped`, then Alt+` shows it at the persisted 60% height (outer 2592x906 = content 2560x864) |
| 12 | clipboard | `writeClipboardText` + `readClipboardText` round-trip works **after** awaiting Electron 45's Promise-based clipboard API (`hello-clip` → `flexterm-clip-rt`); the first version returned the Promise and failed structured clone (`An object could not be cloned`) — a real 28→45 API change |
| 13 | file manager | `openPathInExplorer('/tmp/flexterm-electron-spike')` → `{success:true}`, a Nemo window opened; `revealFileInExplorer(alpha.txt)` → `{success:true}` |
| 14 | shortcut conflict | Electron A holds Alt+`; Electron B launched `--hidden` with its own config → B logs `WARN: could not register alt+`: registration failed (in use by another app?)` and its window is **forced visible** despite `--hidden` (Linux parity with Tauri) |
| 15 | tray click / menu | **not clicked** via automation (Cinnamon panel; the host pointer grab prevented pointer work). Creation is live-verified; menu items and the `open-settings` event path are source-verified only |
| 16 | Wayland | not tested live (this session is X11); Electron's `globalShortcut` portal/identity requirements are documented in the Electron docs, see the table |

Caveat on the second run: the host X11 pointer on :0 was left in a stuck
synchronous grab by earlier synthetic drag automation (button 1 down, pointer
frozen); `xwininfo` then failed with "Can't grab the mouse" even though CDP,
window management, keyboard shortcuts and the app worked. The map-state
evidence for toggle/hide/focus/debounce/single-instance/`--hidden`/conflict is
therefore all from the first run, which ran before that xwininfo failure.
The successful catalogue here is not a reliability percentage (small n); no
Alt+` failure was observed in these runs.



## Source-based comparison

| Capability | Tauri (current code) | Electron 45.8.2 (spike / API) | Verdict |
|---|---|---|---|
| Alt+` registration | `tauri-plugin-global-shortcut` `on_shortcut` (`window/quake.rs:121`). Startup: register **before** the window is built (`lib.rs` setup). Windows: failure is fatal (MessageBox + exit 1). Linux: failure logs WARN + forces the window visible, overriding `--hidden` (lib.rs). Rebind (`set_quake_shortcut`): validate, register the new shortcut **before** unregistering the old, persist only on success (commands/settings.rs). | `globalShortcut.register(accel, cb)` returns boolean; cannot run before `ready`; X11 grabs from the X server; Wayland uses the GlobalShortcuts portal (see Wayland). Spike mirrors the Tauri failure policy: fatal (error box + exit 1) on win32, WARN + force visible on Linux; rebinding registers new before unregistering old. The old manyTerm2 only logged failures (`globalShortcuts.js`). | Parity achievable; same fatal-Windows / degrade-Linux policy can be ported. Live: see above. |
| Toggle semantics | `toggle()`: visible+focused → hide; visible+unfocused → focus; hidden → show. 250 ms debounce (`TOGGLE_DEBOUNCE_MS`, pure `toggle_due`). Linux: focus decision from `_NET_ACTIVE_WINDOW` (`window/activate.rs:is_active`) because the GTK focus event lags; show applies target geometry instantly, defers EWMH activation to a short worker; hide is immediate + config flush.  | Spike: isVisible/isFocused → hide/focus/show, 250 ms debounce, quake geometry applied on show, focus()/show(). Live results tell whether Electron's isFocused/focus() has the same X11 lag Tauri had to work around. | Live. |
| Window | frameless, `skip_taskbar`, non-resizable, no maximize; 2560x720 default = primary full width × half height, top edge; `--hidden`; background `#1a181a`; no `data-tauri-drag-region` in the current renderer. | Spike: `frame:false`, `skipTaskbar:true`, `resizable:false`, `maximizable:false`, default bounds primary width × half height, `--hidden`, `#1a181a`. Electron's window has a 16/10 px ARGB shadow margin (outer 2592x762 for 2560x720 content on this WM) — cosmetic; Tauri's window is exactly 2560x720. | Parity; the Electron shadow margin is a window-manager/Chromium artifact to keep in mind for bounds math. |
| Quake geometry / height | `quake_geometry` from current monitor, `quakeEdge` + `quakeHeightPercent` (10–100); applied on show; `adjust_quake_height` clamps, persists, live-resizes if visible+unmaximized. Bounds saved in physical px + scaleFactor with centre-on-screen validation and scale-change rescaling (`window/bounds.rs`). | Spike: same edge/height math, `adjustQuakeHeight`, bounds saved in physical px + scaleFactor, centre-on-screen check, rescale on DPI change. | Live for toggle/height/bounds. |
| `--toggle` | Second launch arg `--toggle` handled by the single-instance plugin callback → `toggle_main_window`; otherwise unminimize + show + focus + EWMH activate (`lib.rs`). With no instance running, `--toggle` just starts visible. | `app.requestSingleInstanceLock()` + `second-instance` event: argv containing `--toggle` → show/hide/focus; otherwise restore + show + focus. With no instance running, starts visible. | Live. |
| Single instance | `tauri-plugin-single-instance` 2.5.5 (D-Bus), registered first so a second launch exits before the shortcut registration/window build. | Chromium process singleton keyed on `userData` (per config dir in the spike). Shape differs (no D-Bus name to listen to), behaviour is the same for the user. | Live. |
| Tray | `TrayIconBuilder` (linux-ksni), tooltip FlexTerm, menu Show/Hide Window, Settings, Quit; left click toggles (where the desktop routes Activate to click), menu item is the guaranteed path; GNOME requires an AppIndicator/KStatusNotifier extension; creation failure is non-fatal (`lib.rs:122-170, 482`). | `Tray` + `Menu.buildFromTemplate`; Linux uses StatusNotifierItem, falls back to GtkStatusIcon; click event means "activation" whose gesture the desktop decides (not guaranteed left click); menu: Show/Hide Window, Settings (`open-settings` event), Quit. Spike logs `tray: created`. | Creation live; menu/click on this Cinnamon session not clicked via automation (see live notes). |
| Wayland | **Refuses**: `refuse_wayland_session()` before the builder, exit 1 + app.log + stderr notice (`lib.rs`; #28). | Does **not** refuse. X11: X grabs. On native Wayland, `globalShortcut` goes through the `org.freedesktop.portal.GlobalShortcuts` portal — needs a valid `desktopName` matching an installed `.desktop` file (invalid → GNOME 50.0/50.1 silently denies binds), GNOME shows a consent dialog on first bind, KDE binds silently; portal features are on by default in current Electron ([globalShortcut docs, fetched 2026-12-25](https://www.electronjs.org/docs/latest/api/global-shortcut)). Tray is still StatusNotifierItem/GtkStatusIcon ([tray docs](https://www.electronjs.org/docs/latest/api/tray)). | Electron does not give a free Wayland win: global shortcuts become a portal + identity + user-consent problem, compositor-dependent, and the tray still depends on the desktop's StatusNotifier host. Supporting Wayland would be new product scope on either engine; Tauri's X11-only stance is explicit, Electron's would need a portal path and testing. Not a cheap Electron advantage. |
| File-manager / clipboard | `plugin-opener` for URLs; `reveal_file_in_explorer` / `open_path_in_explorer` via D-Bus `org.freedesktop.FileManager1` (bounded worker) with `xdg-open` fallback; clipboard through Rust commands (`read_clipboard_text` / `write_clipboard_text`) because `navigator.clipboard.readText()` hangs in WebView2 and writeText grants aren't assumed on WebKitGTK. | `shell.openPath` / `shell.showItemInFolder`; `clipboard.readText/writeText` main-process API; URL open with scheme allowlist in the spike. | Live: clipboard round-trip, openPathInExplorer, revealFileInExplorer. |
| URL open | `plugin-opener` `openUrl` (platform shell) | `shell.openExternal` with http/https/mailto allowlist | Source only (not opened in tests — it would launch the browser). |

## Notes / discrepancies found while testing

- The old Electron reference (`manyTerm2/src/globalShortcuts.js`) did **not**
  have the fatal-Windows / degrade-Linux policy; it only logged a failure and
  left the window as built. The current Tauri policy is stricter on Windows
  (fatal) and explicitly safe on Linux; an Electron port would need to carry
  that policy itself.
- The current Tauri quake code works around X11 focus-reporting lag
  (`is_active` from `_NET_ACTIVE_WINDOW`); Electron's `isFocused()` may or may
  not need an equivalent (live result above). This is the kind of platform
  detail that must be re-validated in an Electron port, not assumed.
- `--toggle` with no running instance starts the app visible in both.
- Tray: Cinnamon shows StatusNotifier icons natively (Tauri docs); the
  Electron tray creation succeeded in the spike (`tray: created`). Clicking
  the panel icon/menu through xdotool was not done here (see live notes);
  Tauri's tray click had known desktop-route caveats (#36), so a tray click
  is not a reliability differentiator.

## Verdict for the README trigger

The #50 trigger requires a concrete current Tauri defect with no cheap
workaround; solved #36 quake and the GNOME tray-extension caveat do not
count. Live Electron results above are the evidence; source references show
that Tauri already covers Alt+` hide/show/focus, tray, `--toggle`,
single-instance and bounds persistence, with documented X11 workarounds
(EWMH activation, focus from `_NET_ACTIVE_WINDOW`, `--hidden` + failed
shortcut → force-visible). **The port is parity work, not a capability win.**
Electron's only theoretical extra is not refusing Wayland, which is
compat/portal scope rather than a solved advantage. No new trigger is
established here.
