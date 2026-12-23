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
   - **Status (2026-12-23): FIXED** in working tree (`useFocusManager.js`
     `focusFirstVisible` → `onFocusChange` syncs the active tabset); accepted in
     user re-test. Uncommitted.

2. **Terminal padding.** Add 4 px padding around terminal content. The padding
   area should use the current terminal theme's background colour, so it blends
   with the terminal rather than showing window chrome.
   - **Status (2026-12-23): FIXED, accepted; committing.** Added an unpadded `.terminal-xterm-host` inside
     the 4 px theme-coloured `.terminal-wrapper`, so FitAddon measures the host
     content box instead of the padded wrapper. Live geometry and overflow checks
     pass; 255 vitest tests and the full `npm run build` pass.

3. **Spreadsheet focus broken.** When a new spreadsheet instance is created,
   focus is not placed on it.
   - **Status (2026-12-23): FIXED** in working tree (`SpreadsheetComponent.jsx`
     focuses `.fortune-sheet-overlay`); accepted in user re-test. Uncommitted.

4. **Focus lost after moving a component.** After a component is moved/dropped
   elsewhere on the layout it loses focus. The moved/dropped component should
   receive focus.
   - **Status (2026-12-23): FIXED** in working tree (`moveFocus.js` + App.jsx
     `MOVE_NODE` hook); accepted in user re-test. Uncommitted.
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
   - **Status (2026-12-23): NOT FIXED — captured for the next session.**
   Likely related to the focus-after-move / focus-manager work (bugs 1 and 4):
   the maximize/restore model change probably dispatches no focus funnel, so
   the affected component never receives focus again.
7. **Disable SPLIT when a terminal is maximized.** Splitting a maximized
   terminal should be disabled — a split inside a maximized tabset does not
   make sense. Applies to the terminal Split affordance (context menu) and
   any other split control for a maximized terminal.
   - **Status (2026-12-23): NOT FIXED — captured for the next session.**
   Disable the control while the terminal's tabset is maximized; re-enable on
   restore.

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
