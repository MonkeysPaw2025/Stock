import { describe, expect, it } from 'vitest';

import { NAMED_COLORS } from '@/shared/taxonomy';

import {
  contrastRatio,
  INK_ON_DARK,
  INK_ON_LIGHT,
  mixHex,
  normalizeHex,
  parseHex,
  readableInk,
  relativeLuminance,
  toHex,
} from './color';

describe('parseHex', () => {
  it('reads six and three digit hex, with or without the hash', () => {
    expect(parseHex('#1B2A49')).toEqual({ r: 27, g: 42, b: 73 });
    expect(parseHex('1b2a49')).toEqual({ r: 27, g: 42, b: 73 });
    expect(parseHex('#fa0')).toEqual({ r: 255, g: 170, b: 0 });
  });

  it('rejects anything that is not a hex colour', () => {
    for (const bad of ['', '#12', '#12345', '#GGGGGG', 'rgb(0,0,0)', '#1234567']) {
      expect(parseHex(bad)).toBeNull();
    }
  });
});

describe('toHex and normalizeHex', () => {
  it('clamps and rounds channels and upper-cases the result', () => {
    expect(toHex({ r: -4, g: 127.6, b: 999 })).toBe('#0080FF');
  });

  it('round-trips every named colour', () => {
    for (const { hex } of NAMED_COLORS) expect(normalizeHex(hex.toLowerCase())).toBe(hex);
  });

  it('falls back to mid grey for junk', () => {
    expect(normalizeHex('not a colour')).toBe('#808080');
  });
});

describe('mixHex', () => {
  it('returns the endpoints at 0 and 1 and clamps outside that range', () => {
    expect(mixHex('#000000', '#FFFFFF', 0)).toBe('#000000');
    expect(mixHex('#000000', '#FFFFFF', 1)).toBe('#FFFFFF');
    expect(mixHex('#000000', '#FFFFFF', -3)).toBe('#000000');
    expect(mixHex('#000000', '#FFFFFF', 7)).toBe('#FFFFFF');
  });

  it('blends linearly per channel', () => {
    expect(mixHex('#000000', '#FFFFFF', 0.5)).toBe('#808080');
    expect(mixHex('#102030', '#304050', 0.5)).toBe('#203040');
  });
});

describe('contrast', () => {
  it('matches the WCAG reference values', () => {
    expect(relativeLuminance('#000000')).toBe(0);
    expect(relativeLuminance('#FFFFFF')).toBeCloseTo(1, 10);
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(contrastRatio('#777777', '#FFFFFF')).toBeCloseTo(4.48, 2);
  });

  it('is symmetric and never below 1', () => {
    for (const { hex } of NAMED_COLORS) {
      expect(contrastRatio(hex, '#C2502F')).toBeCloseTo(contrastRatio('#C2502F', hex), 10);
      expect(contrastRatio(hex, hex)).toBeCloseTo(1, 10);
    }
  });
});

describe('readableInk', () => {
  it('picks an ink with at least 4.5:1 on every named colour', () => {
    for (const { hex, name } of NAMED_COLORS) {
      const ink = readableInk(hex);
      expect([INK_ON_LIGHT, INK_ON_DARK]).toContain(ink);
      expect(contrastRatio(ink, hex), name).toBeGreaterThanOrEqual(4.5);
    }
  });
});
