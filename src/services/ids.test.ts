import { beforeEach, describe, expect, it, vi } from 'vitest';

import { IdSchema } from '@/shared/domain';

const randomUUID = vi.fn<() => string>();
vi.mock('expo-crypto', () => ({ randomUUID: () => randomUUID() }));

const { fallbackId, newId } = await import('./ids');

describe('newId', () => {
  beforeEach(() => {
    randomUUID.mockReset();
  });

  it('uses the platform UUID when it is available', () => {
    randomUUID.mockReturnValue('0b9f7c1e-4f0a-4b6e-9d57-0d3f1a2b3c4d');
    expect(newId()).toBe('0b9f7c1e-4f0a-4b6e-9d57-0d3f1a2b3c4d');
  });

  it('falls back when the native module throws', () => {
    randomUUID.mockImplementation(() => {
      throw new Error('native module missing');
    });
    const id = newId();
    expect(IdSchema.safeParse(id).success).toBe(true);
    expect(id).toMatch(/^[0-9a-z]+-[0-9a-z]{5}-[0-9a-z]{21}$/);
  });

  it('falls back when the native module returns something that is not an id', () => {
    randomUUID.mockReturnValue('');
    expect(IdSchema.safeParse(newId()).success).toBe(true);
  });
});

describe('fallbackId', () => {
  it('stays unique within one millisecond even with a stuck random source', () => {
    const ids = new Set<string>();
    for (let index = 0; index < 5000; index += 1) ids.add(fallbackId(1_700_000_000_000, () => 0.5));
    expect(ids.size).toBe(5000);
  });

  it('always satisfies the id schema, including at the edges of the random range', () => {
    for (const value of [0, 0.999999999999, 0.5]) {
      const id = fallbackId(Date.now(), () => value);
      expect(IdSchema.safeParse(id).success).toBe(true);
    }
    expect(IdSchema.safeParse(fallbackId(Number.MAX_SAFE_INTEGER)).success).toBe(true);
  });
});
