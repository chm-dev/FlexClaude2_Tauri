// Launch-focus fix (post-M6, 2026-12-17): on app launch, focus the first
// visible component. The pure decision half (`shouldTakeInitialFocus` — the
// "has the user already moved focus?" guard) is tested here against mock
// stand-ins, the same pattern as tabFocus.test.js / closeFocus.test.js. The
// DOM-timing half (the rAF retry loop in useFocusManager.focusFirstVisible) is
// not unit-testable without a DOM — the vitest suite is node-only.

import { describe, it, expect } from 'vitest';
import { shouldTakeInitialFocus } from './initialFocus';

describe('shouldTakeInitialFocus', () => {
  // Stand-in for document.body.
  const body = { tagName: 'BODY' };

  it('is true when activeElement is null (nothing focused)', () => {
    expect(shouldTakeInitialFocus(null, body)).toBe(true);
  });

  it('is true when activeElement is undefined', () => {
    expect(shouldTakeInitialFocus(undefined, body)).toBe(true);
  });

  it('is true when activeElement is the body (browser default on launch)', () => {
    expect(shouldTakeInitialFocus(body, body)).toBe(true);
  });

  it('is false when activeElement is a real element (user moved focus)', () => {
    // e.g. an xterm textarea or a Monaco editor — the user already clicked in.
    const xterm = { tagName: 'TEXTAREA' };
    expect(shouldTakeInitialFocus(xterm, body)).toBe(false);
  });

  it('is false when activeElement is any element other than the body', () => {
    const other = { tagName: 'DIV' };
    expect(shouldTakeInitialFocus(other, body)).toBe(false);
  });

  it('compares by reference, not by tagName (no false positive)', () => {
    // A custom element that merely looks like the body must NOT be treated as
    // "focus untouched" — only the actual document.body counts.
    const fakeBody = { tagName: 'BODY' };
    expect(shouldTakeInitialFocus(fakeBody, body)).toBe(false);
  });

  it('is true only for null/undefined when bodyEl is unavailable (defensive)', () => {
    // If bodyEl is null/undefined we cannot compare — only the "nothing
    // focused" case may proceed.
    expect(shouldTakeInitialFocus(null, null)).toBe(true);
    expect(shouldTakeInitialFocus(undefined, undefined)).toBe(true);
    expect(shouldTakeInitialFocus({ tagName: 'BODY' }, null)).toBe(false);
    expect(shouldTakeInitialFocus({ tagName: 'BODY' }, undefined)).toBe(false);
  });
});