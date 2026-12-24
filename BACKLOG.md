# Backlog

Bugs and feature requests captured from the user (2026-12-23). This is the raw
working backlog — distinct from the completed F1–F24 feature line recorded in
`PROGRESS.md`. Items are not yet prioritised or scheduled; `HANDOFF.md` carries
current state and next steps.

## Bugs

1. **Ctrl+Tab on initial launch switches the wrong tabset.** On app launch the
   leftmost terminal is focused, but Ctrl+Tab switches to the tabset that was
   focused at app *exit* instead of the one currently focused. Suspected focus
   issue: the focus / active-tabset state restored from the saved layout does
   not match what is actually focused on launch.
   - **Status (2026-12-23): FIXED, accepted, committed** (`f4b1bdb`;
     `useFocusManager.js` `focusFirstVisible` → `onFocusChange` syncs the
     active tabset).

2. **Terminal padding.** Add 4 px padding around terminal content. The padding
   area should use the current terminal theme's background colour, so it blends
   with the terminal rather than showing window chrome.
   - **Status (2026-12-23): FIXED, accepted, committed** (`f4b1bdb`). Added an
     unpadded `.terminal-xterm-host` inside the 4 px theme-coloured
     `.terminal-wrapper`, so FitAddon measures the host content box instead of
     the padded wrapper. Live geometry and overflow checks pass; 255 vitest
     tests and the full `npm run build` pass.

3. **Spreadsheet focus broken.** When a new spreadsheet instance is created,
   focus is not placed on it.
   - **Status (2026-12-23): FIXED, accepted, committed** (`f4b1bdb`;
     `SpreadsheetComponent.jsx` focuses `.fortune-sheet-overlay`).

4. **Focus lost after moving a component.** After a component is moved/dropped
   elsewhere on the layout it loses focus. The moved/dropped component should
   receive focus.
   - **Status (2026-12-23): FIXED, accepted, committed** (`f4b1bdb`;
     `moveFocus.js` + App.jsx `MOVE_NODE` hook).
5. **Editor dirty state not cleared when content returns to the original.** The
   unsaved-changes dot and status stay in the "unsaved" state even after the
   buffer is brought back to its original content (e.g. via Ctrl+Z undo, or
   manual edits). They should revert to clean/saved once the content matches
   the original again.
   - **Status (2026-12-23): FIXED** and committed (`dirtyBuffer.js` exact
     comparison); accepted in user re-test.
6. **Maximizing and restoring a component loses focus.** Maximizing the
   current component and restoring it leaves the component without focus.
   Focus should return to the affected component after maximize/restore.
   - **Status (2026-12-24): FIXED, user-accepted, committed**
     (`platform/maximizeFocus.js` + App.jsx `MAXIMIZE_TOGGLE` focus hook);
     live-verified that maximize and restore both return focus to the selected
     terminal.
7. **Disable SPLIT when a terminal is maximized.** Splitting a maximized
   terminal should be disabled — a split inside a maximized tabset does not
   make sense. Applies to the terminal Split affordance (context menu) and
   any other split control for a maximized terminal.
   - **Status (2026-12-24): FIXED, user-accepted, committed**
     (`platform/splitGuard.js` + App.jsx split guard/palette omission +
     TerminalComponent.jsx disabled context item); live-verified disabled/no-op
     while maximized and re-enabled after restore.
8. **All opened files in editors open as plaintext on launch.** When the app
   starts, every file that was previously opened in an editor is restored as
   plaintext — the language/syntax highlighting is lost.
    - **Status (2026-12-24): FIXED, user-accepted, committed**
      (`EXT_LANGUAGE_MAP` bat/cmd→bat, ps1→powershell, dropdown options from
      the map, mount-only extension derivation covering pre-read Opens);
      live-verified restored .bat/.cmd tabs show Bat syntax.
9. **Changing file type (language dropdown) on a disk file after app restart
   deletes its contents and breaks unsaved state.** After relaunching the app,
   changing the language dropdown on a file that was opened from disk causes
   the file's contents to be deleted and its unsaved state to become broken.
   This only happens after relaunch; files opened in the current session are
   unaffected.
    - **Status (2026-12-24): FIXED, user-accepted, committed**
      (`platform/initialContentSync.js`: file-backed tabs never sync parent
      `initialContent`; language merge never fabricates `content: ''`);
      live-verified content survives the dropdown change, dirty dot stays
      clear, and a later edit still marks dirty.
10. **Language (syntax colors) not saved for files opened from disk.** The
    language/syntax highlighting is not persisted for files opened from disk.
    It is saved for unsaved files that are carried through restarts.
    - **Status (2026-12-24): FIXED, user-accepted, committed**
      (`platform/editorLayoutState.js`: file-backed config persists
      `editorLanguage` without `editorContent`; restore seeds a language-only
      entry; open paths seed the effective language); live-verified config
      round-trip and that a chosen Python language survives a restart.

## Features

1. **Richer focused-terminal info in the status bar.** Research first what can
   be retrieved about the focused terminal — e.g. its PID, whether it is busy,
   the running child process name / filename, etc. — then surface the useful
   subset in the status bar.

2. **Dynamic terminal tab names (setting).** A setting that names terminal tabs
   dynamically from the shell's current folder, e.g. `pwsh: <current folder
   name>`. The Windows home folder should render as `~` (as on Linux). Apply a
   reasonable max-width with ellipsis.

3. _(left blank — add when known)_
