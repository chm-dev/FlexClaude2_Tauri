# Optimization proposal

**Status: proposed, not implemented.** Audited 2026-12-19 (static analysis
only — no builds, no live tests). The codebase is mostly sound: the hot
paths already carry deliberate, documented optimizations (see
[Already sound](#already-sound-do-not-re-optimize)). The items below are
ranked by expected value; #1, #3, #4, #5 are headless-testable, #2 needs a
live pilot check, #6 is speculative cold-path work.

Nothing here may contradict the invariants in `AGENTS.md` (PTY teardown
sequence, IPC `{success, …}` contract, base64 `Channel<String>` streaming,
no idle-gated flush, fatal quake-shortcut registration, debounced saves).

## Ranked candidates

### 1. Per-chunk dispatch is O(N terminals)

`src/platform/electronAPICompat.js:32-35, 104-105` — every `onData`
message iterates **all** `terminal-data` listeners; each
`TerminalComponent` handler early-returns on `id !== terminalId`
(`src/components/TerminalComponent.jsx:769`). With N tabs, N−1 wasted
callbacks per 64 KiB batch.

**Fix:** key listeners by terminal id — `Map<terminalId, Set<cb>>` —
and notify only the owner. Cleanup already exists
(`TerminalComponent.jsx:934-939` via `removeListener`); the exit path is
already correctly keyed by closure (`electronAPICompat.js:41-44`).

**Risk:** low. **Verify:** `npm run test` (220 pass baseline) + open two
terminals and confirm output goes to the right one.

### 2. Every in-memory-editor keystroke re-renders the whole App

`src/App.jsx:1693-1710` — `handleEditorContentChange` calls
`setEditorStates` per keystroke, re-running `factory` for every node,
solely so `buildLayoutJson` can read the content — but it already
mirrors into `editorStatesRef` (`:1706`). The state is read only for
`initialContent` / `initialLanguage` at mount (`:1018-1019`), and
`EditorComponent`'s sync effect (`EditorComponent.jsx:145-163`) only
fires when `initialContent` *changes*, with a `!== code` guard.

**Fix:** in the keystroke path, update `editorStatesRef` only and skip
`setEditorStates`. The open-file seeds (`App.jsx:363, 643, 913`) must
keep `setEditorStates`.

**Risk:** medium — needs a live check that a re-render triggered by
another state change does not re-feed stale `initialContent`. The guard
at `EditorComponent.jsx:147` should prevent clobbering either way.
**Verify:** live pilot: type in an in-memory editor, trigger an
unrelated re-render (e.g. toggle top bar), confirm text is intact and
the layout save still captures the latest content.

### 3. OSC 7 scanner byte-loops every chunk

`src-tauri/src/pty/session.rs:122-176` — `Osc7Scanner::scan()` walks
every byte of every 8 KiB read, allocating a `Vec` per chunk, even
though ~99% of output contains no `ESC` (0x1b).

**Fix:** fast path `if !chunk.contains(&0x1b) { return vec![] }` (std
`contains` uses memchr), and allocate `found` lazily only on a hit.

**Risk:** low — existing scanner tests cover split sequences, remote
hosts, and stray escapes. **Verify:** `cargo test` (78 tests baseline).

### 4. Spreadsheet dedupe serializes the whole workbook twice

`src/App.jsx:1734-1738` — `handleSpreadsheetDataChange` does
`JSON.stringify(previousData)` **and** `JSON.stringify(normalizedData)`
on every debounced (50 ms) `onOp`.

**Fix:** cache the last-persisted JSON string per spreadsheet in a
ref and compare only the new one — halves the cost, same semantics.

**Risk:** low. **Verify:** `npm run test` + edit a spreadsheet cell,
confirm the layout save still fires once per burst.

### 5. Coalescer copies the first chunk instead of taking it

`src-tauri/src/pty/session.rs:558-559` — `batch.extend_from_slice(&chunk)`
copies even when `batch` is empty.

**Fix:** take ownership (`batch = chunk` when empty, then `try_recv`
appends). Saves one memcpy per batch. Micro-optimization; only worth
bundling with #3.

**Risk:** low. **Verify:** `cargo test`.

### 6. `where` subprocess per custom shell, per call (speculative)

`src-tauri/src/shells.rs:101-113, 319-360` — `available_with_custom`
and `get` spawn `where <exe>` for each custom profile on every
`get_available_shells` / `create_terminal`. With 0–2 custom profiles
this is ~5–20 ms cold-path latency, not hot. Caching existence
(invalidated on `saveShells`) mirrors the built-in `OnceLock` tradeoff
(`shells.rs:218-226`).

**Risk:** low, but staleness semantics (executable installed/removed
mid-session) must match the built-in cache's accepted tradeoff.
**Verify:** `cargo test` + `tauri-pilot ipc get_available_shells`.

## Already sound — do not re-optimize

- **PTY data path** (`session.rs:546-644`): 4-thread model,
  `sync_channel(64)`, coalescer drains with `try_recv()` and flushes
  immediately (no idle gate), `MAX_BATCH` 64 KiB, `batch.clear()`
  reuses capacity, base64 `Channel<String>` (raw-bytes path was
  measured slow and replaced). `flush` holding the sinks lock across
  `send` is the ordering guarantee vs. `reattach`, not a
  lock-across-IO bug.
- **Replay buffer copy** (`session.rs:65-73, 633`): copying every batch
  is unavoidable — `reattach` replays chunks after the renderer's last
  *persisted* capture, which lags live rendering; skipping the copy
  when sinks are live would break R12.
- **Config persistence** (`config.rs:297-343`): single writer thread,
  260 ms rate limit, atomic temp+rename, `dirty` flag.
  `get_settings` / `get_custom_shells` clone one `Value` per call —
  cold path, fine.
- **Shell discovery** (`shells.rs:218-226`): built-ins cached in
  `OnceLock`; the Electron `where`-per-spawn waste was already removed.
- **Frontend polling**: scrollback flush 5 s, dirty-gated
  (`TerminalComponent.jsx:856-865`); mtime poll 3 s
  (`platform/fileChangeDetection.js:37`); resize debounced 100 ms
  with dimension-equality guard (`TerminalComponent.jsx:623-676`);
  file-backed editor content bypasses layout saves entirely
  (`App.jsx:1697`).

## Explicitly not recommended

- **Input batching** (`TerminalComponent.jsx:826-829`): `onData →
  invoke` per keystroke looks wasteful, but xterm delivers paste as one
  event and keystrokes are human-rate; a microtask coalescer would add
  latency for no measured gain. Measure first.
- **`[profile.release]` LTO/strip**: `Cargo.toml` has none (defaults:
  no LTO, no strip). Could shave binary size / ~1–3% runtime, but at
  significant build-time cost — and M5 packaging is parked by user
  decision. Revisit then.
- **`devtools` feature in release**: left alone — gating behavior in
  tauri 2.13 is not worth claiming without verification.

## Suggested order

1. Implement #1, #3, #4, #5 together (headless-testable, no live
   behaviour change).
2. #2 separately, with a live pilot check.
3. #6 only if custom shells become a real annoyance.
