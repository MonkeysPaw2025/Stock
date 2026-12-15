import { describe, expect, it } from 'vitest';

import { TokenBucketLimiter } from './rateLimit';

function clock(start = 1_000_000): { now: () => number; advance: (ms: number) => void } {
  let time = start;
  return {
    now: () => time,
    advance: (ms) => {
      time += ms;
    },
  };
}

describe('TokenBucketLimiter', () => {
  it('allows a burst up to the capacity, then refuses with the time until the next token', () => {
    const time = clock();
    const limiter = new TokenBucketLimiter({ capacity: 3, now: time.now });
    expect([1, 2, 3].map(() => limiter.take('a').allowed)).toEqual([true, true, true]);
    // 3 per minute is one token every 20 seconds.
    expect(limiter.take('a')).toEqual({ allowed: false, retryAfterMs: 20_000 });
  });

  it('refills continuously, not in per-minute steps', () => {
    const time = clock();
    const limiter = new TokenBucketLimiter({ capacity: 3, now: time.now });
    for (let i = 0; i < 3; i += 1) limiter.take('a');

    time.advance(19_999);
    expect(limiter.take('a')).toEqual({ allowed: false, retryAfterMs: 1 });
    time.advance(1);
    expect(limiter.take('a').allowed).toBe(true);
    expect(limiter.take('a').allowed).toBe(false);
  });

  it('never holds more than the capacity, however long a client stays away', () => {
    const time = clock();
    const limiter = new TokenBucketLimiter({ capacity: 2, now: time.now });
    limiter.take('a');
    time.advance(24 * 60 * 60 * 1000);
    expect([1, 2, 3].map(() => limiter.take('a').allowed)).toEqual([true, true, false]);
  });

  it('keeps clients apart', () => {
    const time = clock();
    const limiter = new TokenBucketLimiter({ capacity: 1, now: time.now });
    expect(limiter.take('a').allowed).toBe(true);
    expect(limiter.take('a').allowed).toBe(false);
    expect(limiter.take('b').allowed).toBe(true);
  });

  it('is not fooled by a clock that steps backwards', () => {
    const time = clock();
    const limiter = new TokenBucketLimiter({ capacity: 1, now: time.now });
    limiter.take('a');
    time.advance(-60_000);
    expect(limiter.take('a').allowed).toBe(false);
    time.advance(60_000);
    expect(limiter.take('a').allowed).toBe(true);
  });

  it('bounds memory: refilled buckets go first, then the least recently used', () => {
    const time = clock();
    const limiter = new TokenBucketLimiter({ capacity: 2, now: time.now, maxKeys: 3 });
    limiter.take('old');
    time.advance(120_000); // "old" has fully refilled: forgetting it loses nothing.
    limiter.take('b');
    limiter.take('c');
    limiter.take('d');
    expect(limiter.size).toBe(3);

    // Nothing has refilled now, so the least recently used key ("b") makes room.
    limiter.take('c');
    limiter.take('d');
    limiter.take('e');
    expect(limiter.size).toBe(3);
    // "c" kept its drained bucket; "b" was forgotten and starts fresh.
    expect(limiter.take('c').allowed).toBe(false);
    expect(limiter.take('b').allowed).toBe(true);
  });

  it('never evicts the key it is serving', () => {
    const time = clock();
    const limiter = new TokenBucketLimiter({ capacity: 1, now: time.now, maxKeys: 1 });
    expect(limiter.take('a').allowed).toBe(true);
    expect(limiter.take('b').allowed).toBe(true);
    expect(limiter.take('b').allowed).toBe(false);
    expect(limiter.size).toBe(1);
  });

  it('rejects a capacity below one', () => {
    expect(() => new TokenBucketLimiter({ capacity: 0, now: () => 0 })).toThrow(RangeError);
  });
});
