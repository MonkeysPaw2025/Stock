import { describe, expect, it } from 'vitest';

import { BILLING_NOTE, hasRoomFor, roomFor } from './entitlements';

describe('hasRoomFor', () => {
  it('always has room without a limit', () => {
    expect(hasRoomFor({ remaining: null })).toBe(true);
    expect(hasRoomFor({ remaining: null }, 500)).toBe(true);
  });

  it('compares the request with what is left', () => {
    expect(hasRoomFor({ remaining: 3 })).toBe(true);
    expect(hasRoomFor({ remaining: 3 }, 3)).toBe(true);
    expect(hasRoomFor({ remaining: 3 }, 4)).toBe(false);
    expect(hasRoomFor({ remaining: 0 })).toBe(false);
  });

  it('treats a nonsense count as one piece', () => {
    expect(hasRoomFor({ remaining: 1 }, 0)).toBe(true);
    expect(hasRoomFor({ remaining: 1 }, -4)).toBe(true);
    expect(hasRoomFor({ remaining: 1 }, Number.NaN)).toBe(true);
    expect(hasRoomFor({ remaining: 0 }, Number.NaN)).toBe(false);
  });
});

describe('roomFor', () => {
  it('fits as many as are left', () => {
    expect(roomFor({ remaining: null }, 5)).toBe(5);
    expect(roomFor({ remaining: 3 }, 5)).toBe(3);
    expect(roomFor({ remaining: 3 }, 2)).toBe(2);
    expect(roomFor({ remaining: 0 }, 2)).toBe(0);
    expect(roomFor({ remaining: 3 }, Number.NaN)).toBe(0);
  });
});

describe('BILLING_NOTE', () => {
  it('says plainly that nothing is charged', () => {
    expect(BILLING_NOTE.mock).toContain('does not charge');
    expect(BILLING_NOTE.none).toContain('not available');
    expect(`${BILLING_NOTE.mock}${BILLING_NOTE.none}`).not.toContain('!');
  });
});
