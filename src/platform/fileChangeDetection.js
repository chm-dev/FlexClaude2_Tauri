// F14: external-change detection for file-backed editor tabs — pure logic,
// no DOM / no IPC, so it is unit-testable in the node vitest env.
//
// A file-backed editor tab records the file's mtime (ms since the Unix epoch)
// when its buffer is loaded from disk (F9 open, or the restore read) and
// re-records it after the app's own Save writes the file. A poll then compares
// the current mtime against that baseline: a difference means the file changed
// on disk after the buffer was loaded, so the tab is flagged (star on the tab
// title + a confirmation before closing).
//
// Lifecycle (documented decision): the flag is *reactive* — recomputed from
// `baseline vs current` on every poll. It is set when they differ and cleared
// when they match again. The app's own Save re-records the baseline (so its
// write never reads as an external change) and clears the flag, because after
// a save the buffer and the file are identical again. A stat failure (file
// deleted / unreadable) resolves to `{success:false}` and is treated as
// "unknown" — it never raises a flag, so a transient error cannot produce a
// false "changed on disk".

// True when the file's current mtime differs from the baseline recorded when
// the buffer was loaded (or last written by the app). Unknown / non-finite
// values on either side never flag — a missing stat must not raise a false
// "changed on disk".
export const isExternallyModified = (baselineMtimeMs, currentMtimeMs) => {
  if (typeof baselineMtimeMs !== 'number' || typeof currentMtimeMs !== 'number') {
    return false;
  }
  if (!Number.isFinite(baselineMtimeMs) || !Number.isFinite(currentMtimeMs)) {
    return false;
  }
  return baselineMtimeMs !== currentMtimeMs;
};

// Poll cadence for the mtime check (ms). Short enough that a stale buffer is
// flagged promptly, long enough that a handful of open file tabs stay cheap
// (one `get_file_mtime` IPC call per tab per tick).
export const MTIME_POLL_INTERVAL_MS = 3000;