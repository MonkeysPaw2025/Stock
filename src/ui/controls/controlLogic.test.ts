import { describe, expect, it } from 'vitest';

import { nextSingleSelection, toggleInSelection } from './selection';
import { canStep, clampToRange, stepValue } from './stepper';

describe('stepValue', () => {
  const levels = { min: 1, max: 5 };

  it('moves one step and stops at the ends', () => {
    expect(stepValue(3, 1, levels)).toBe(4);
    expect(stepValue(3, -1, levels)).toBe(2);
    expect(stepValue(5, 1, levels)).toBe(5);
    expect(stepValue(1, -1, levels)).toBe(1);
  });

  it('wraps like a clock when asked to', () => {
    const minutes = { min: 0, max: 59, wrap: true };
    expect(stepValue(59, 1, minutes)).toBe(0);
    expect(stepValue(0, -1, minutes)).toBe(59);
    expect(stepValue(55, 1, { ...minutes, step: 5 })).toBe(0);
    expect(stepValue(23, 1, { min: 0, max: 23, wrap: true })).toBe(0);
  });

  it('stays on the step grid when it wraps backwards', () => {
    // Regression: 00 minus a step of 5 used to land on 59 and then walk 54, 49, 44.
    const fives = { min: 0, max: 59, step: 5, wrap: true };
    const seen: number[] = [];
    let value = 0;
    for (let press = 0; press < 13; press += 1) {
      value = stepValue(value, -1, fives);
      seen.push(value);
    }
    expect(seen).toEqual([55, 50, 45, 40, 35, 30, 25, 20, 15, 10, 5, 0, 55]);
    expect(stepValue(0, -1, { min: 0, max: 45, step: 15, wrap: true })).toBe(45);
    expect(stepValue(1, -1, { min: 1, max: 12, step: 3, wrap: true })).toBe(10);
    expect(stepValue(10, 1, { min: 1, max: 12, step: 3, wrap: true })).toBe(1);
  });

  it('snaps a value between two grid points to the next one in the direction pressed', () => {
    const fives = { min: 0, max: 59, step: 5, wrap: true };
    expect(stepValue(7, 1, fives)).toBe(10);
    expect(stepValue(7, -1, fives)).toBe(5);
    expect(stepValue(59, -1, fives)).toBe(55);
    expect(stepValue(59, 1, fives)).toBe(0);
    expect(stepValue(3, -1, fives)).toBe(0);
    // Without wrapping the top of the range stays reachable even when it is off the grid.
    expect(stepValue(55, 1, { min: 0, max: 59, step: 5 })).toBe(59);
    expect(stepValue(59, -1, { min: 0, max: 59, step: 5 })).toBe(55);
    expect(canStep(59, 1, { min: 0, max: 59, step: 5 })).toBe(false);
  });

  it('keeps the grid anchored at a fractional minimum', () => {
    expect(stepValue(0.25, 1, { min: 0.25, max: 2, step: 0.5 })).toBe(0.75);
    expect(stepValue(0.75, -1, { min: 0.25, max: 2, step: 0.5 })).toBe(0.25);
  });

  it('brings an out-of-range value back before stepping', () => {
    expect(stepValue(40, 1, levels)).toBe(5);
    expect(stepValue(-3, 1, levels)).toBe(2);
    expect(stepValue(Number.NaN, 1, levels)).toBe(2);
  });

  it('does not accumulate floating-point dust', () => {
    expect(stepValue(0.1, 1, { min: 0, max: 1, step: 0.1 })).toBe(0.2);
    expect(stepValue(0.7, 1, { min: 0, max: 1, step: 0.1 })).toBe(0.8);
    expect(stepValue(0.3, -1, { min: 0, max: 1, step: 0.1 })).toBe(0.2);
  });

  it('treats a useless step as 1 and a backwards range as its mirror', () => {
    expect(stepValue(2, 1, { min: 1, max: 5, step: 0 })).toBe(3);
    expect(stepValue(2, 1, { min: 1, max: 5, step: -4 })).toBe(3);
    expect(stepValue(2, 1, { min: 1, max: 5, step: Number.NaN })).toBe(3);
    expect(stepValue(2, 1, { min: 5, max: 1 })).toBe(3);
    expect(clampToRange(9, { min: 5, max: 1 })).toBe(5);
  });
});

describe('canStep', () => {
  it('is false at an end of a fixed range and true elsewhere', () => {
    expect(canStep(5, 1, { min: 1, max: 5 })).toBe(false);
    expect(canStep(5, -1, { min: 1, max: 5 })).toBe(true);
    expect(canStep(1, -1, { min: 1, max: 5 })).toBe(false);
  });

  it('is true at the ends of a wrapping range, unless the range is a single value', () => {
    expect(canStep(59, 1, { min: 0, max: 59, wrap: true })).toBe(true);
    expect(canStep(4, 1, { min: 4, max: 4, wrap: true })).toBe(false);
  });
});

describe('toggleInSelection', () => {
  it('adds, removes and keeps order', () => {
    expect(toggleInSelection(['a', 'b'], 'c')).toEqual(['a', 'b', 'c']);
    expect(toggleInSelection(['a', 'b', 'c'], 'b')).toEqual(['a', 'c']);
    expect(toggleInSelection([], 'a')).toEqual(['a']);
  });

  it('returns the same array when the selection is full', () => {
    const full = ['a', 'b'] as const;
    expect(toggleInSelection(full, 'c', 2)).toBe(full);
    // Removing is always allowed, even when full.
    expect(toggleInSelection(full, 'a', 2)).toEqual(['b']);
  });

  it('never mutates its input', () => {
    const selected = Object.freeze(['a']);
    expect(() => toggleInSelection(selected, 'b')).not.toThrow();
    expect(selected).toEqual(['a']);
  });

  it('uses the comparison it is given', () => {
    const sameHex = (a: { hex: string }, b: { hex: string }): boolean => a.hex.toUpperCase() === b.hex.toUpperCase();
    const result = toggleInSelection([{ hex: '#1B2A49' }], { hex: '#1b2a49' }, 3, sameHex);
    expect(result).toEqual([]);
  });
});

describe('nextSingleSelection', () => {
  it('selects a new value', () => {
    expect(nextSingleSelection(null, 'a', false)).toBe('a');
    expect(nextSingleSelection('a', 'b', false)).toBe('b');
  });

  it('clears on a second press only when deselecting is allowed', () => {
    expect(nextSingleSelection('a', 'a', true)).toBeNull();
    expect(nextSingleSelection('a', 'a', false)).toBe('a');
  });
});
