# Backlog

Open bugs and feature requests captured from the user (initial capture
2026-12-23; updated 2026-12-24). Raw working list — not prioritised or
scheduled. Current state and next steps are in `HANDOFF.md`; completed work
history is in `PROGRESS.md`.

## Bugs

Bugs 1–10 were fixed, user-accepted and committed (2026-12-23/24); details are
in `PROGRESS.md`. Only the waiting-on-re-test bug batch remains here.

11. **Undo (Ctrl+Z) after launch clears opened disk-file editors.** After app
    launch, pressing Ctrl+Z in an editor with a disk file opened clears the
    whole content and additionally breaks the unsaved-changes logic.
    - **Status (2026-12-24): FIXED** in working tree
      (`platform/editorLoading.js` + EditorComponent defers the Monaco mount
      until a restored file-backed tab's read settles, so the file load is the
      model's initial value, not an undoable value-prop edit; normal edit/undo
      and dirty semantics still work). Live-verified on the dev app (Ctrl+Z
      after launch keeps content; edit then Ctrl+Z restores content and clears
      dirty). Awaiting user re-test. Uncommitted.
12. **Status-bar unsaved-changes dot persists after leaving the editor.** Once
    an editor is dirty, the dot appears on the tab and in the status bar, but
    the status-bar dot remains even when focus moves to another component
    (e.g. a terminal). It should show only while the dirty editor is the
    focused/active component.
    - **Status (2026-12-24): FIXED** in working tree (`platform/statusBar.js`
      + StatusBar computes dirty for every focused component; terminal/other
      always hide it; `layoutRevision` refreshes immediately on selection/tab
      changes). Live-verified: dirty editor shows the dot; focusing a terminal
      hides it and shows the terminal cwd; returning to the dirty editor shows
      it again. Awaiting user re-test. Uncommitted.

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
