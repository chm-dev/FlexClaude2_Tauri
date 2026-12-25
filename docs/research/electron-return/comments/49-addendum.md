# Issue comment addendum — #49 (draft; append to the #49 comment; not posted)

<!-- Addendum to the #49 Electron-vs-Tauri DnD finding. Full scope:
     docs/research/electron-return/49-tauri-fix-scope.md -->

## Addendum (2026-12-25): the Tauri half of the DnD threshold is scoped

The #49 finding left one half open: is the known Tauri #42 race fix
≤2 dev-days (trigger does not fire) or >2 dev-days (trigger fires,
alongside Electron's 25/25)? Scoping `src/App.jsx` against
flexlayout-react 0.7.15 puts it at **≤2 dev-days** (1.5–2 typical).

The root cause is two stacked races, both in `App.jsx`, no Rust
change needed: `handleFileDragEnter` `await`s `readTextFile` before
activating the mirrored drag, so `drag-over`/`drag-drop` arriving
during the read are discarded; and `handleFileDragDrop` sends only
`mouseup`, so a drop with no prior synthesized `mousemove` hits
FlexLayout's `_dragging=false` cancel path. The fix is contained:
synchronous enter with optimistic editor state + initial `mousemove`,
parallel read with post-drop failure cleanup, move-then-up on drop,
and an `isActive()` guard on the private `_onDragCancel` call that
currently throws on double-cancel. Multi-file drops stay
`paths[0]`-only (unchanged on both stacks).

**So the #49 trigger does not fire**: Electron meets its half
(25/25), but the Tauri fix is not >2 dev-days. DnD is a cheap Tauri
fix to do regardless — and the Electron port still needs its own
small frontend change for hover preview. Judgment is conditional on
the fix staying in `App.jsx` on flexlayout-react 0.7.15; a required
library patch/vendor or content-sync rework would push it over 2
days. Full plan, risks and trial protocol:
`docs/research/electron-return/49-tauri-fix-scope.md`.
