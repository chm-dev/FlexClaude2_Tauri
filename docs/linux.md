# FlexTerm on Linux — packaging, install and launch

Linux builds are produced by Tauri 2 from the platform-specific config
`src-tauri/tauri.linux.conf.json`, which is merged over
`src-tauri/tauri.conf.json` **only on Linux**. The main config's Windows
target (`nsis`) is untouched by this file; a Linux build never produces
an NSIS installer, and a Windows build never reads the Linux file.

## What is produced

`npm run build` (see [Build prerequisites](#build-prerequisites) and
[Rebuilding](#rebuilding)) writes, for version 1.0.0 on x86_64:

| Artifact | Path | Notes |
|---|---|---|
| `.deb` (primary) | `src-tauri/target/release/bundle/deb/FlexTerm_1.0.0_amd64.deb` | Debian/Ubuntu/Mint package. Package name `flex-term`; installs `/usr/bin/flexterm`, the desktop entry, and hicolor icons. |
| AppImage (secondary) | `src-tauri/target/release/bundle/appimage/FlexTerm_1.0.0_amd64.AppImage` | Single-file bundle carrying its own WebKitGTK/GTK runtime; not fully self-contained — see [Host dependencies](#host-dependencies). |

The plain release binary is also written to
`src-tauri/target/release/flexterm`.

## Host dependencies

### `.deb` — automatic

The `.deb` declares its dependencies in its control file, e.g.:

```
Package: flex-term
Depends: libayatana-appindicator3-1, libwebkit2gtk-4.1-0, libgtk-3-0
```

Installing with `apt` / `dpkg` pulls these in automatically; no manual
dependency installation is needed.

### AppImage — mostly bundled, base system still from the host

Unlike the `.deb`, the AppImage bundles its own WebKitGTK/GTK runtime
(verified by extracting the built AppImage: `ldd` on
`squashfs-root/usr/bin/flexterm` resolves these inside the AppDir):

- `usr/lib/libwebkit2gtk-4.1.so.0`,
  `usr/lib/libjavascriptcoregtk-4.1.so.0`
- `usr/lib/libgtk-3.so.0`, `usr/lib/libsoup-3.0.so.0`
- `usr/lib/libayatana-appindicator3.so.1` (and the other
  `libayatana-*` / `libdbusmenu-*` libraries)
- `usr/lib/x86_64-linux-gnu/webkit2gtk-4.1/WebKitWebProcess` and
  `WebKitNetworkProcess`

So no `libwebkit2gtk-4.1-0`, `libgtk-3-0`, or
`libayatana-appindicator3-1` package is needed for the AppImage.
It is **not fully self-contained**, though: base system libraries
still come from the host (verified: `ldd` resolves these to
`/usr/lib/x86_64-linux-gnu/`, and none of them is in the AppDir) —
glibc (`libc.so.6`, `libm.so.6`, `libgcc_s.so.1`), X11/XCB
(`libX11.so.6`, `libxcb.so.1`), GL/EGL/GBM/DRM (`libGL.so.1`,
`libEGL.so.1`, `libgbm.so.1`, `libdrm.so.2`), fontconfig, freetype,
harfbuzz, fribidi, and wayland-client, among others. Any current
Debian/Ubuntu/Mint desktop already provides these.

Running the AppImage directly (FUSE mount) additionally needs FUSE 2
on the host: `libfuse2` (packaged as `libfuse2t64` on Ubuntu 26.04 /
Mint 27). The AppImage bundles no FUSE library itself.

Without FUSE, run it extracted instead:

```sh
./FlexTerm_1.0.0_amd64.AppImage --appimage-extract-and-run
```

The AppImage build itself needs no FUSE (the bundler runs
`linuxdeploy` with `APPIMAGE_EXTRACT_AND_RUN=1`), but the first
AppImage build downloads `linuxdeploy` / `AppRun` from GitHub, so
network access is needed once.

## Install / uninstall

### `.deb` (recommended)

```sh
sudo apt install ./FlexTerm_1.0.0_amd64.deb
sudo apt remove flex-term        # uninstall
```

`apt` resolves the dependencies listed above. The package installs:

- `/usr/bin/flexterm`
- `/usr/share/applications/FlexTerm.desktop` (menu entry; see below)
- `/usr/share/icons/hicolor/{32x32,128x128,256x256@2,512x512}/apps/flexterm.png`

### AppImage

Make it executable and run it in place — no installation step:

```sh
chmod +x FlexTerm_1.0.0_amd64.AppImage
./FlexTerm_1.0.0_amd64.AppImage
```

To remove it, delete the file. (No system files are installed.)

## Desktop entry and the Toggle action

`src-tauri/linux/flexterm.desktop` is a Handlebars template wired via
`bundle.linux.deb.desktopTemplate` in `src-tauri/tauri.linux.conf.json`.
The AppImage bundler reuses the same `.desktop` generation, so both
artifacts carry the same entry, installed as `FlexTerm.desktop`
(`Name=FlexTerm`, `Exec=flexterm`, `Icon=flexterm`,
`StartupWMClass=flexterm` — matching the window's measured
`WM_CLASS` of `flexterm`). It sets:

- `Categories=System;TerminalEmulator;` and
  `Keywords=terminal;shell;quake;drop-down;console;` so the app is
  found in the menu / application search.
- `Terminal=false` — FlexTerm is its own terminal; it must not be
  launched inside another terminal.
- `Actions=Toggle;` with a `[Desktop Action Toggle]` group whose
  `Exec=flexterm --toggle` toggles the running instance (see below).

Where the desktop environment exposes secondary actions (e.g. a
right-click on the menu entry in Cinnamon/GNOME), "Toggle" hides or
shows the window. This is a convenience, not the primary mechanism.

### Fallback keybinding

Bind a compositor shortcut directly to the toggle command, e.g. in
Cinnamon: *Settings → Keyboard → Custom Shortcuts* → command
`flexterm --toggle`. This works regardless of desktop-action support.
The built-in global quake hotkey, **Alt+`**, does the same thing
while an instance is running; it is held by whichever instance is
running, so quit any running instance before launching another. (If
registration fails, Windows treats it as fatal — alert and exit 1
before the window is built; Linux logs a warning and force-shows the
window so it stays reachable.)

### `--toggle` with no instance running

`--toggle` is handled by the single-instance callback: when an
instance is already running, a second `flexterm --toggle` hides or
shows it. If **no** instance is running, `flexterm --toggle` simply
starts the app visible — only `--hidden` is special-cased at startup
(start hidden). So the Toggle action and the keybinding above are
safe to use before the first launch.

### Tray note

FlexTerm shows a system-tray icon (left-click toggles/focuses,
menu: Show/Hide, Settings, Quit). On GNOME this requires an
AppIndicator / KStatusNotifier extension; without one the tray icon
is not shown, but the app itself runs normally. Cinnamon shows it
natively.

## Updater

The updater is **parked** (M5): there is no updater config, plugin,
artifact, or signing in either Linux bundle. Updates are manual —
rebuild, or install the newer `.deb` over the previous one.

## Build prerequisites

On a Debian/Ubuntu/Mint system, the build toolchain needs (from
`HANDOFF.md`; reinstall if a distribution upgrade removes any):

```sh
sudo apt install build-essential pkg-config libwebkit2gtk-4.1-dev \
  libxkbcommon-dev libsoup-3.0-dev libayatana-appindicator3-dev \
  libxdo-dev libssl-dev librsvg2-dev patchelf
```

plus Node.js/npm and the Rust toolchain. A missing
`ayatana-appindicator3-0.1` aborts `npm run build` with
"Can't detect any appindicator library".

## Rebuilding

From the repository root:

```sh
npm run build
```

This runs the Vite frontend build and the full Tauri release build
(`tauri build`), producing both the `.deb` and the AppImage listed
above. Do not use a bare `cargo build` for a shippable binary: the
frontend must be embedded via the Tauri build (see `AGENTS.md`).

## Known Linux edges

- X11 only: starting with `XDG_SESSION_TYPE=wayland` exits with code 1
  (Wayland session refusal) — use an X11 session.
- Quake heights below ~42% floor at 600 px (pre-existing).
- Powerline prompt glyphs may render as missing-font boxes depending on
  the user's terminal font — a font issue, not a FlexTerm defect.
