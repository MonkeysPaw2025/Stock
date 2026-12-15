import { describe, expect, it } from 'vitest';

import { HexColorSchema } from '../../src/shared/domain';
import { PATTERNS, SUBCATEGORIES } from '../../src/shared/taxonomy';
import {
  asNumber,
  lineList,
  matchEnum,
  multiLine,
  nearestColorName,
  normalizeColor,
  normalizeColors,
  normalizeHex,
  singleLine,
  toLevel,
  toScore,
  toUnit,
  truncate,
} from './coerce';

describe('numbers', () => {
  it('accepts numbers and numeric strings, nothing else', () => {
    expect(asNumber(4)).toBe(4);
    expect(asNumber('4.5')).toBe(4.5);
    expect(asNumber('')).toBeNull();
    expect(asNumber('four')).toBeNull();
    expect(asNumber(Number.NaN)).toBeNull();
    expect(asNumber(Number.POSITIVE_INFINITY)).toBeNull();
    expect(asNumber(null)).toBeNull();
    expect(asNumber(true)).toBeNull();
  });

  it('clamps and rounds scores to whole numbers from 0 to 100', () => {
    expect(toScore(72.6)).toBe(73);
    expect(toScore(140)).toBe(100);
    expect(toScore(-3)).toBe(0);
    expect(toScore('88')).toBe(88);
    expect(toScore('high')).toBeNull();
  });

  it('clamps fractions to 0..1', () => {
    expect(toUnit(1.7)).toBe(1);
    expect(toUnit(-0.2)).toBe(0);
    expect(toUnit(0.456)).toBe(0.46);
    expect(toUnit(undefined)).toBeNull();
  });

  it('forces levels to integers 1 to 5', () => {
    expect(toLevel(3.4, 2)).toBe(3);
    expect(toLevel(3.5, 2)).toBe(4);
    expect(toLevel(0, 2)).toBe(1);
    expect(toLevel(9, 2)).toBe(5);
    expect(toLevel('4', 2)).toBe(4);
    expect(toLevel('warm', 2)).toBe(2);
    expect(toLevel(null, 5)).toBe(5);
  });
});

describe('text', () => {
  it('collapses whitespace and drops control characters in one-line fields', () => {
    expect(singleLine('  Navy\n\tstriped \u0000 tee\u0007 ', 80)).toBe('Navy striped tee');
    expect(singleLine(42, 80)).toBe('');
    expect(singleLine(null, 80)).toBe('');
  });

  it('keeps line breaks in multi-line fields', () => {
    expect(multiLine('  First line.\r\nSecond\u0000 line.\n ', 80)).toBe('First line.\nSecond line.');
  });

  it('truncates to the limit with an ellipsis, never past it', () => {
    const cut = truncate('abcdefghij', 6);
    expect(cut).toBe('abcde…');
    expect(cut.length).toBe(6);
    expect(truncate('abc', 3)).toBe('abc');
    expect(truncate('word then gap   and more', 16)).toBe('word then gap…');
  });

  it('does not split a surrogate pair when truncating', () => {
    const cut = truncate('ab👞cd', 4);
    expect(cut).toBe('ab…');
    expect(cut.isWellFormed()).toBe(true);
  });

  it('builds capped lists of non-empty lines', () => {
    expect(lineList(['  one ', '', 7, 'two', 'three'], 2, 10)).toEqual(['one', 'two']);
    expect(lineList('not a list', 3, 10)).toEqual([]);
    expect(lineList(['a very long line indeed'], 3, 8)).toEqual(['a very…']);
  });
});

describe('matchEnum', () => {
  it('ignores case, spaces, hyphens and underscores', () => {
    expect(matchEnum(SUBCATEGORIES, 'T-Shirt')).toBe('tshirt');
    expect(matchEnum(SUBCATEGORIES, 'Dress Shoes')).toBe('dress_shoes');
    expect(matchEnum(SUBCATEGORIES, ' DRESS_SHOES ')).toBe('dress_shoes');
  });

  it('falls back to aliases, then to null', () => {
    expect(matchEnum(PATTERNS, 'Plaid', { plaid: 'checked' })).toBe('checked');
    expect(matchEnum(PATTERNS, 'paisley', { plaid: 'checked' })).toBeNull();
    expect(matchEnum(PATTERNS, 7)).toBeNull();
    expect(matchEnum(PATTERNS, '')).toBeNull();
  });

  it('does not take a property of Object.prototype for an alias', () => {
    // Regression: "constructor" used to come back as the Object function.
    for (const word of ['constructor', 'Constructor', 'toString', 'valueOf', '__proto__', 'hasOwnProperty']) {
      expect(matchEnum(PATTERNS, word, { plaid: 'checked' }), word).toBeNull();
      expect(matchEnum(SUBCATEGORIES, word), word).toBeNull();
    }
  });
});

describe('colours', () => {
  it('normalises the hex forms models produce to upper-case #RRGGBB', () => {
    expect(normalizeHex('#1b2a49')).toBe('#1B2A49');
    expect(normalizeHex('1b2a49')).toBe('#1B2A49');
    expect(normalizeHex(' #FFF ')).toBe('#FFFFFF');
    expect(normalizeHex('#1b2a49ff')).toBe('#1B2A49');
  });

  it('rejects anything that is not a hex colour', () => {
    for (const bad of ['navy', 'bad', 'fff', '#12345', '#gggggg', '', 'rgb(1,2,3)', 0x1b2a49, null]) {
      expect(normalizeHex(bad)).toBeNull();
    }
  });

  it('always produces values the shared schema accepts unchanged', () => {
    for (const input of ['#abc', 'ABCDEF', '#a1b2c3d4']) {
      const hex = normalizeHex(input);
      expect(hex).not.toBeNull();
      expect(HexColorSchema.parse(hex)).toBe(hex);
    }
  });

  it('recovers a bad hex from a known colour name, and fills a missing name from the hex', () => {
    expect(normalizeColor({ hex: 'dark blue-ish', name: 'navy' })).toEqual({ hex: '#1B2A49', name: 'navy' });
    expect(normalizeColor({ hex: '#1B2A49', name: '' })).toEqual({ hex: '#1B2A49', name: 'Navy' });
    expect(normalizeColor({ hex: 'nope', name: 'mystery' })).toBeNull();
    expect(normalizeColor('navy')).toBeNull();
  });

  it('names arbitrary colours after the nearest reference colour', () => {
    expect(nearestColorName('#000000')).toBe('Black');
    expect(nearestColorName('#FFFFFF')).toBe('White');
    expect(nearestColorName('#C82A2A')).toBe('Red');
  });

  it('dedupes by hex and caps the list', () => {
    expect(
      normalizeColors(
        [
          { hex: '#111111', name: 'Black' },
          { hex: '#111111', name: 'Jet' },
          { hex: 'no idea', name: 'unknown' },
          { hex: '#fafafa', name: 'White' },
          { hex: '#C62828', name: 'Red' },
        ],
        2,
      ),
    ).toEqual([
      { hex: '#111111', name: 'Black' },
      { hex: '#FAFAFA', name: 'White' },
    ]);
    expect(normalizeColors(null, 3)).toEqual([]);
  });
});
