import { describe, expect, it } from 'vitest';

import {
  battleHeadline,
  initialBattleMode,
  marginLine,
  photoWinner,
  resolveSlots,
  runnerUpLine,
  withSlot,
} from './battleLogic';

const outfits = [{ id: 'o-1' }, { id: 'o-2' }, { id: 'o-3' }];

describe('initialBattleMode', () => {
  it('opens the saved battle for a link or when there are two outfits to compare', () => {
    expect(initialBattleMode({ hasParams: true, savedCount: 0, aiReady: true })).toBe('saved');
    expect(initialBattleMode({ hasParams: false, savedCount: 2, aiReady: true })).toBe('saved');
  });

  it('leads with photos only when nothing can be compared on the device and the AI server can be used', () => {
    expect(initialBattleMode({ hasParams: false, savedCount: 1, aiReady: true })).toBe('photos');
    expect(initialBattleMode({ hasParams: false, savedCount: 1, aiReady: false })).toBe('saved');
  });
});

describe('resolveSlots', () => {
  it('fills the corners a link names', () => {
    expect(resolveSlots('o-1', 'o-2', outfits)).toEqual({ slots: { a: 'o-1', b: 'o-2' }, missing: false });
    expect(resolveSlots(null, 'o-3', outfits)).toEqual({ slots: { a: null, b: 'o-3' }, missing: false });
    expect(resolveSlots(null, null, outfits)).toEqual({ slots: { a: null, b: null }, missing: false });
  });

  it('leaves a corner empty for an outfit that is not saved, and says so', () => {
    expect(resolveSlots('gone', 'o-2', outfits)).toEqual({ slots: { a: null, b: 'o-2' }, missing: true });
    expect(resolveSlots('o-1', 'gone', outfits)).toEqual({ slots: { a: 'o-1', b: null }, missing: true });
  });

  it('does not put one outfit in both corners', () => {
    expect(resolveSlots('o-1', 'o-1', outfits)).toEqual({ slots: { a: 'o-1', b: null }, missing: false });
  });
});

describe('withSlot', () => {
  it('sets one corner and keeps the other', () => {
    expect(withSlot({ a: null, b: 'o-2' }, 'a', 'o-1')).toEqual({ a: 'o-1', b: 'o-2' });
    expect(withSlot({ a: 'o-1', b: 'o-2' }, 'b', 'o-3')).toEqual({ a: 'o-1', b: 'o-3' });
  });

  it('moves an outfit rather than letting it face itself', () => {
    expect(withSlot({ a: 'o-1', b: 'o-2' }, 'b', 'o-1')).toEqual({ a: null, b: 'o-1' });
  });
});

describe('words', () => {
  it('names the winner, or calls a tie', () => {
    expect(battleHeadline('a', 'Office blue', 'Dinner out')).toBe('Office blue takes it');
    expect(battleHeadline('b', 'Office blue', 'Dinner out')).toBe('Dinner out takes it');
    expect(battleHeadline('tie', 'Office blue', 'Dinner out')).toBe('Too close to call');
  });

  it('puts the higher score first and sizes up the margin', () => {
    expect(marginLine('b', 70, 88)).toBe('88 to 70, and not a close one.');
    expect(marginLine('a', 84, 78)).toBe('84 to 78, a clear win.');
    expect(marginLine('a', 84, 81)).toBe('84 to 81, by a nose.');
    expect(marginLine('tie', 80, 80)).toBe('80 each.');
    expect(marginLine('tie', 80, 82)).toBe('82 to 80, which is nothing.');
  });

  it('is kind to the outfit that did not win', () => {
    for (const verdict of ['great', 'good', 'fair', 'off'] as const) {
      const line = runnerUpLine('Dinner out', verdict);
      expect(line).toContain('Dinner out');
      expect(line).not.toMatch(/bad|worst|ugly|terrible|!/i);
    }
  });

  it('reads the winner of a photo battle', () => {
    expect(photoWinner({ winner: 'a' })).toBe('a');
    expect(photoWinner({ winner: 'b' })).toBe('b');
    expect(photoWinner({ winner: 'tie' })).toBeNull();
  });
});
