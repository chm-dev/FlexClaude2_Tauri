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

2. **Terminal padding.** Add 4 px padding around terminal content. The padding
   area should use the current terminal theme's background colour, so it blends
   with the terminal rather than showing window chrome.

3. **Spreadsheet focus broken.** When a new spreadsheet instance is created,
   focus is not placed on it.

4. **Focus lost after moving a component.** After a component is moved/dropped
   elsewhere on the layout it loses focus. The moved/dropped component should
   receive focus.
5. **Editor dirty state not cleared when content returns to the original.** The
   unsaved-changes dot and status stay in the "unsaved" state even after the
   buffer is brought back to its original content (e.g. via Ctrl+Z undo, or
   manual edits). They should revert to clean/saved once the content matches
   the original again.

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