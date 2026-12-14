// Pure scrollback capture/parse helpers (plan §7 P9: extracted from
// TerminalComponent.jsx so they can be unit-tested headlessly). The
// IPC-coupled parts — persist/load/restore and the removal-grace bookkeeping
// — stay in the component; this module only touches plain data and a
// terminal-shaped object (`buffer.normal.length`, `getLine`,
// `translateToString`, `isWrapped`).
//
// See TerminalComponent.jsx for the full persistence design notes (P7 backend
// file store, plain-text v3 envelope, retired v1/v2 shapes).

export const SCROLLBACK_MAX_TEXT = 128 * 1024; // cap per terminal (~100–150 KB per design)
// Historical: older builds wrote a '--- previous session ---' marker line at
// the top of restored history. It is no longer written; it is stripped from
// old saved entries on read so it doesn't linger after the upgrade.
export const LEGACY_SESSION_MARKER = '--- previous session ---';

// Drop trailing blank lines from the captured array. The rows below the cursor
// in the viewport are empty, and persisting them restores dead space beneath
// the prompt — the live session's output then lands above that gap instead of
// at the bottom. Applied at capture (so the garbage never enters storage) and
// at restore (so entries polluted by an earlier build are cleaned on read).
export const trimTrailingBlankLines = (lines) => {
  let end = lines.length;
  while (end > 0 && !(lines[end - 1] && lines[end - 1].trim())) end--;
  return end === lines.length ? lines : lines.slice(0, end);
};

// Walk the buffer newest→oldest, keeping the most recent lines up to the cap.
// `normal` rather than `active`: full-screen apps (vim/less) switch `active`
// to the alternate screen, which is scratch space with nothing worth keeping.
// Each physical line is captured with `BufferLine.translateToString(true)` —
// trailing no-content cells trimmed — as a plain string.
export const captureScrollbackLines = (terminal) => {
  const buffer = terminal.buffer.normal;
  // Collect physical lines newest→oldest so the byte cap can stop us while
  // still keeping the most recent content. Remember which are wrap
  // continuations; we stitch them back together below.
  const physical = [];
  let bytes = 0;
  let hasContent = false;
  for (let y = buffer.length - 1; y >= 0; y--) {
    const line = buffer.getLine(y);
    if (!line) continue;
    const text = line.translateToString(true);
    if (text) hasContent = true;
    const lineBytes = text.length + 1; // text + '\n' separator
    if (physical.length > 0 && bytes + lineBytes > SCROLLBACK_MAX_TEXT) {
      break; // cap reached: keep the most recent lines only
    }
    physical.push({ text, wrapped: line.isWrapped === true });
    bytes += lineBytes;
  }
  if (!hasContent) return null;
  // Reverse to oldest→newest, then re-join wrap continuations into their
  // logical lines. Without this, a line wider than the terminal is stored as
  // separate fragments; the restore writes them as independent short lines and
  // xterm's reflow can never merge them again (reflow only joins lines flagged
  // isWrapped, and text written fresh is not flagged). The result is restored
  // history stuck at fragment width no matter how wide the terminal gets.
  physical.reverse();
  const lines = [];
  for (const { text, wrapped } of physical) {
    if (wrapped && lines.length > 0) {
      lines[lines.length - 1] += text;
    } else {
      lines.push(text);
    }
  }
  const trimmed = trimTrailingBlankLines(lines);
  if (trimmed.length === 0) return null; // nothing but viewport garbage
  return trimmed;
};

// Parse a stored history envelope — the backend file's payload or a pre-P7
// localStorage entry — into `{savedAt, lines}`: plain text, oldest→newest,
// ready to write. Returns null when there is nothing to restore. Handles the
// current v3 shape plus the retired v1/v2 designs and the historical session
// marker (see TerminalComponent.jsx section comment).
export const parseHistoryEntry = (parsed) => {
  const savedAt = parsed && typeof parsed.t === 'number' ? parsed.t : 0;
  // Version 3 (current): plain-text lines, restored verbatim.
  if (parsed && Array.isArray(parsed.lines) && typeof parsed.lines[0] === 'string') {
    // Strip the historical marker line from entries saved by older builds.
    const sourceLines =
      parsed.lines[0] === LEGACY_SESSION_MARKER ? parsed.lines.slice(1) : parsed.lines;
    // Defensive trim: entries polluted by an earlier build carry the empty
    // viewport rows below the cursor; drop them so the restore ends at real
    // content and the next capture persists a clean entry. An all-blank entry
    // (nothing but viewport garbage) restores nothing at all.
    const trimmed = trimTrailingBlankLines(sourceLines);
    return trimmed.length > 0 ? { savedAt, lines: trimmed } : null;
  }
  // Version 2 (retired): per-line {t, r} colored runs. Colors are gone, so
  // downgrade to the plain text of each line; the next flush persists v3.
  if (parsed && Array.isArray(parsed.lines)) {
    const texts = parsed.lines
      .map((l) => (l && typeof l.t === 'string' ? l.t : ''))
      .filter((t) => t.trim() !== '');
    if (texts.length > 0) {
      const trimmed = trimTrailingBlankLines(texts);
      return trimmed.length > 0 ? { savedAt, lines: trimmed } : null;
    }
    return null;
  }
  // Legacy version 1: plain text only (raw string or {text}).
  let text = '';
  if (typeof parsed === 'string') text = parsed;
  else if (parsed && typeof parsed.text === 'string') text = parsed.text;
  if (!text) return null;
  // Strip the historical marker line from entries saved by older builds.
  if (text.startsWith(`${LEGACY_SESSION_MARKER}\n`)) {
    text = text.slice(LEGACY_SESSION_MARKER.length + 1);
  }
  const trimmed = trimTrailingBlankLines(text.split('\n'));
  return trimmed.length > 0 ? { savedAt, lines: trimmed } : null;
};