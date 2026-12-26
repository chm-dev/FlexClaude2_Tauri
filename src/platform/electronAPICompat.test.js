// #1 (OPTIMIZATIONS.md): `terminal-data` dispatch is keyed by terminal id.
// Pure wiring test — mock the Tauri `Channel`/`invoke` boundary, capture the
// per-terminal Channel instances `createTerminal` installs, and drive their
// `onmessage` directly (node env, no WebView). `createTerminal`'s returned
// invoke promise is irrelevant to dispatch, so it resolves immediately.

import { describe, it, expect, vi, beforeEach } from 'vitest';

const channels = [];
const invoke = vi.fn(() => Promise.resolve({ success: true }));

vi.mock('@tauri-apps/api/core', () => {
  class FakeChannel {
    constructor() {
      this.onmessage = null;
      channels.push(this);
    }
  }
  return { Channel: FakeChannel, invoke };
});

async function loadApi() {
  vi.resetModules();
  channels.length = 0;
  invoke.mockClear();
  global.window = {};
  await import('./electronAPICompat.js');
  return global.window.electronAPI;
}

// createTerminal installs data first, then exit. Return the data Channel
// for the n-th createTerminal call (0-based).
const dataChannel = (n) => channels[n * 2];

beforeEach(() => {
  vi.clearAllMocks();
});

describe('clipboard commands (#29)', () => {
  it('writeClipboardText invokes write_clipboard_text with the text', async () => {
    const api = await loadApi();
    await api.writeClipboardText('hello\r\nworld');
    expect(invoke).toHaveBeenCalledWith('write_clipboard_text', { text: 'hello\r\nworld' });
  });

  it('readClipboardText invokes read_clipboard_text with no args', async () => {
    const api = await loadApi();
    await api.readClipboardText();
    expect(invoke).toHaveBeenCalledWith('read_clipboard_text');
  });
});

describe('terminal-data dispatch is keyed by terminal id (#1)', () => {
  it('delivers a chunk only to the owning terminal\'s listeners', async () => {
    const api = await loadApi();
    const seenA = [];
    const seenB = [];
    api.onTerminalData('terminal-1', (id, data) => seenA.push([id, data]));
    api.onTerminalData('terminal-2', (id, data) => seenB.push([id, data]));

    await api.createTerminal('terminal-1', 'cmd');
    await api.createTerminal('terminal-2', 'cmd');

    dataChannel(0).onmessage('aGk=');
    expect(seenA).toEqual([['terminal-1', new Uint8Array([104, 105])]]);
    expect(seenB).toEqual([]);

    dataChannel(1).onmessage('aGk=');
    expect(seenA).toHaveLength(1);
    expect(seenB).toEqual([['terminal-2', new Uint8Array([104, 105])]]);
  });

  it('returns the callback from onTerminalData for removal', async () => {
    const api = await loadApi();
    const cb = vi.fn();
    expect(api.onTerminalData('terminal-1', cb)).toBe(cb);
  });

  it('removeListener drops only that terminal\'s listener, keyed by id', async () => {
    const api = await loadApi();
    const cbA = vi.fn();
    const cbB = vi.fn();
    api.onTerminalData('terminal-1', cbA);
    api.onTerminalData('terminal-2', cbB);

    api.removeListener('terminal-data', cbA, 'terminal-1');

    await api.createTerminal('terminal-1', 'cmd');
    await api.createTerminal('terminal-2', 'cmd');
    dataChannel(0).onmessage('aGk=');
    dataChannel(1).onmessage('aGk=');
    expect(cbA).not.toHaveBeenCalled();
    expect(cbB).toHaveBeenCalledTimes(1);
  });

  it('removeListener without an id scans every bucket', async () => {
    const api = await loadApi();
    const cb = vi.fn();
    api.onTerminalData('terminal-1', cb);
    api.onTerminalData('terminal-2', cb);
    api.removeListener('terminal-data', cb);

    await api.createTerminal('terminal-1', 'cmd');
    dataChannel(0).onmessage('aGk=');
    expect(cb).not.toHaveBeenCalled();
  });

  it('removeAllListeners clears every terminal-data bucket', async () => {
    const api = await loadApi();
    const cb = vi.fn();
    api.onTerminalData('terminal-1', cb);
    api.removeAllListeners('terminal-data');

    await api.createTerminal('terminal-1', 'cmd');
    dataChannel(0).onmessage('aGk=');
    expect(cb).not.toHaveBeenCalled();
  });

  it('dispatch to an unregistered terminal id is a no-op', async () => {
    const api = await loadApi();
    await api.createTerminal('terminal-1', 'cmd');
    expect(() => dataChannel(0).onmessage('aGk=')).not.toThrow();
  });

  it('terminal-exit still broadcasts to all exit listeners', async () => {
    const api = await loadApi();
    const cb1 = vi.fn();
    const cb2 = vi.fn();
    api.onTerminalExit(cb1);
    api.onTerminalExit(cb2);

    await api.createTerminal('terminal-1', 'cmd');
    channels[1].onmessage({ exitCode: 3 });

    expect(cb1).toHaveBeenCalledWith('terminal-1', 3);
    expect(cb2).toHaveBeenCalledWith('terminal-1', 3);
  });
});
