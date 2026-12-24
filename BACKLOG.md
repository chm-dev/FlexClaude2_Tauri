# Backlog

Open bugs and feature requests captured from the user (initial capture
2026-12-23; updated 2026-12-24). Raw working list — not prioritised or
scheduled. Current state and next steps are in `HANDOFF.md`; completed work
history is in `PROGRESS.md`.

## Bugs

Bugs 1–12 were fixed, user-accepted and committed (2026-12-23/24); details are
in `PROGRESS.md`.

13. **Resizing layout loses focus.** Resizing a layout split/tabset loses focus;
    the previously focused component should regain focus after the resize.

## Features

1. **Richer focused-terminal info in the status bar.** Research first what can
   be retrieved about the focused terminal — e.g. its PID, whether it is busy,
   the running child process name / filename, etc. — then surface the useful
   subset in the status bar.

2. **Dynamic terminal tab names (setting).** A setting that names terminal tabs
   dynamically from the shell's current folder, e.g. `pwsh: <current folder
   name>`. The Windows home folder should render as `~` (as on Linux). Apply a
   reasonable max-width with ellipsis.

3. **Hotkey lock state for the terminal component.** While a terminal is focused
   in the locked state, all other application hotkeys must be ignored. Toggle
   behaviour, indicator, and scope (focused terminal vs all terminals) still to
   be designed.

4. **Disable the general Print hotkey.** Ctrl+P currently triggers the system
   print dialog; it must be suppressed. Check the interaction with Monaco's
   Ctrl+P (Quick Open) in #5.

5. **Monaco hotkey review — user decision needed before implementation.**
   Produce a list of Monaco's default editor keybindings and have the user
   decide which to disable and which should become configurable app keyboard
   bindings. Do not implement the binding changes until the user has decided.
   Surface research (2026-12-24): installed `monaco-editor` is 0.58.0; default
   bindings are registered through `KeybindingsRegistry`
   (`monaco-editor/esm/vs/platform/keybinding/common/keybindingsRegistry.js`,
   `getDefaultKeybindings()`), largely by editor actions
   (`registerEditorAction` + `kbOpts`) and command registrations. A full list
   needs a browser/Vite harness (a plain Node import tripped on DOM access;
   headless Chrome could not start in the DSH sandbox).
   `editor.getSupportedActions()` supplies action ids/labels to pair with the
   registry entries. No list delivered yet.

6. **Hardware metrics in the status bar — research before implementation.**
   Add GPU usage, GPU RAM in use, CPU usage, RAM usage, current network in/out
   bandwidth, and storage read/write bandwidth to the status bar. Research the
   best implementation for this Tauri/Rust app first — PowerToys is only a
   starting point; evaluate Rust crates (e.g. `sysinfo`), direct Windows APIs,
   or any other more efficient approach. Surface research (2026-12-24): the
   relevant PowerToys feature
   is the Command Palette Performance Monitor (Dock/Deck bands) at
   `src/modules/cmdpal/ext/Microsoft.CmdPal.Ext.PerformanceMonitor` in
   github.com/microsoft/PowerToys — it covers CPU, memory, network, network
   speed, disk, GPU, battery and overview. Its metric helpers (CPUStats,
   GPUStats, MemoryStats, NetworkStats, DiskStats) were lifted from DevHome
   `extensions/CoreWidgetProvider` and use Win32/.NET APIs
   (`GlobalMemoryStatusEx`, `GetPerformanceInfo`, `NtQuerySystemInformation`,
   `GetIfTable2`, DXGI, `DeviceIoControl`,
   `System.Diagnostics.PerformanceCounter`). Open points: polling cost,
   per-adapter GPU/disk selection, units/formatting, unsupported-hardware
   fallbacks, and whether segments are configurable.

7. **Settings overhaul: categories as tabs; consider layout component.**
   Change settings categories into tabs. Consider replacing the floating modal
   settings box with an actual layout component. **User tests before final
   commit.**

8. **Move “Jump to” into its own command-palette-like picker.** The command
   palette currently lists per-tab `Jump to: <name>` entries. Move that out
   into a separate command-palette-style overlay/picker, with its own
   configurable shortcut (default **F2**); it should also be openable from the
   command palette.

9. **Terminal creation: per-shell palette actions + top-bar shell submenu.**
   Each available shell should have its own action in the command palette.
   Also, if more than one shell is available, pressing **T** after the top bar
   is opened should show a submenu: **T** creates the default terminal, and
   number keys **1–0** select the subsequent available shells in order. The
   submenu closes/hides when focus is lost or **Esc** is pressed. (Current
   top-bar chords live in `src/platform/shortcuts.js` `TOPBAR_CHORDS`; `T`
   currently maps directly to `newTerminal`.)

10. **Collapsible terminals (for running processes/servers).** Collapsing hides
    the terminal from the layout while keeping the process alive. When at least
    one terminal is collapsed, a status-bar item/button should appear. Clicking
    it shows a list of collapsed terminals. Each list element can be clicked
    for a preview (an overlay above the whole layout, to quickly see what is
    going on) or dragged back into the layout.

11. **Experimental: Browser component.** Add a browser component whose current
    main purpose is localhost web UIs — e.g. DSH Web — running inside the
    layout.

12. **Bookmarks/Favorites for terminal paths and editor files (+ recents).**
    - Add the current terminal path / the opened editor file as a bookmark from
      its context menu and via a star icon in the status bar to the left of the
      folder icon. The star must reflect whether the current path/file is
      bookmarked.
    - Bookmarks get their own Bookmarks/Favorites component. It can be added to
      the layout from the command palette or from the right-click context menu
      on the status-bar star. That menu offers two items — **Show favorites**
      and **Edit favorites** — opening the component in view or edit state
      respectively.
    - The component has two states (edit and view) and two rows or tabs of
      entries — the rows-vs-tabs approach is to be tested and confirmed.
    - The first 10 entries are clearly marked `1:`, `2:`, … `0:` in monospace
      before the path/file. These first 10 can also be created with a keyboard
      shortcut in a few other places.
    - Edit mode: create new entries, edit paths (in an input box and via a
      native browse action), reorder, and delete. Deletion needs an in-place
      confirmation — a red button requiring a second click, not a native confirm
      dialog.
    - When creating a terminal or editor with the final triggering keystroke
      held with Shift (e.g. Ctrl+T opens the top bar → Shift+T creates a
      terminal, Ctrl+T → Shift+E creates an editor), show another level with
      bookmarks: for terminals this replaces the terminal submenu from #9; for
      editors it creates a new submenu. The first 10 bookmark entries get
      `1`–`0` key shortcuts.
    - The editor context menu should also list recent paths/files (Recents).
    - Open points: two rows vs tabs, exact recents scope/ordering, and how the
      quick slots are created from other places.

13. **Top-bar auto-hide after inactivity.** Hide the top bar after it has lost
    focus and there has been no interaction (clicks/dragging) for a timeout.
    Default **4 seconds**; the timeout can be changed or disabled in settings.

14. **Top-bar keyboard navigation.** When the top bar is focused, **Tab** should
    move focus through all items starting from the leftmost; arrow keys should
    also move focus between items; **Enter** should activate the focused item.
    Currently Tab reaches only the shell items and Enter does nothing.
