import { describe, expect, it } from 'vitest';

import { NAMED_COLORS } from '@/shared/taxonomy';

import {
  colorDistance,
  colorName,
  contrastRatio,
  deltaE2000,
  hexToHsl,
  hexToLab,
  hexToRgb,
  isHexColor,
  isNeutral,
  normalizeHex,
  pairHarmony,
  readableTextOn,
  rgbToHex,
} from './color';

const named = (name: string): string => {
  const entry = NAMED_COLORS.find((candidate) => candidate.name === name);
  if (!entry) throw new Error(`No named colour "${name}"`);
  return entry.hex;
};

describe('hex and rgb', () => {
  it('parses six-digit, three-digit and hash-less hex in any case', () => {
    expect(hexToRgb('#1B2A49')).toEqual({ r: 27, g: 42, b: 73 });
    expect(hexToRgb('#1b2a49')).toEqual({ r: 27, g: 42, b: 73 });
    expect(hexToRgb('1B2A49')).toEqual({ r: 27, g: 42, b: 73 });
    expect(hexToRgb('#FA0')).toEqual({ r: 255, g: 170, b: 0 });
  });

  it('falls back to mid grey instead of throwing on bad input', () => {
    expect(hexToRgb('not a colour')).toEqual({ r: 128, g: 128, b: 128 });
    expect(hexToRgb('#12345')).toEqual({ r: 128, g: 128, b: 128 });
    expect(isHexColor('#12345')).toBe(false);
    expect(isHexColor('#abc')).toBe(true);
    expect(normalizeHex('abc')).toBe('#AABBCC');
    expect(normalizeHex('#zzzzzz')).toBeNull();
  });

  it('formats upper-case hex, rounding and clamping channels', () => {
    expect(rgbToHex({ r: 27, g: 42, b: 73 })).toBe('#1B2A49');
    expect(rgbToHex({ r: 300, g: -5, b: 127.6 })).toBe('#FF0080');
    expect(rgbToHex({ r: Number.NaN, g: 0, b: 0 })).toBe('#000000');
  });

  it('round-trips every named colour', () => {
    for (const { hex } of NAMED_COLORS) expect(rgbToHex(hexToRgb(hex))).toBe(hex);
  });
});

describe('hsl', () => {
  it('matches known values', () => {
    expect(hexToHsl('#FF0000')).toEqual({ h: 0, s: 1, l: 0.5 });
    expect(hexToHsl('#00FF00').h).toBeCloseTo(120, 6);
    expect(hexToHsl('#0000FF').h).toBeCloseTo(240, 6);
    const navy = hexToHsl('#1B2A49');
    expect(navy.h).toBeCloseTo(220.4, 1);
    expect(navy.s).toBeCloseTo(0.46, 2);
    expect(navy.l).toBeCloseTo(0.196, 3);
  });

  it('gives greys zero hue and saturation', () => {
    expect(hexToHsl('#808080')).toMatchObject({ h: 0, s: 0 });
    expect(hexToHsl('#FFFFFF')).toEqual({ h: 0, s: 0, l: 1 });
  });
});

describe('lab', () => {
  it('matches reference D65 values', () => {
    const cases: [string, number, number, number][] = [
      ['#FFFFFF', 100, 0, 0],
      ['#000000', 0, 0, 0],
      ['#FF0000', 53.24, 80.09, 67.2],
      ['#00FF00', 87.73, -86.18, 83.18],
      ['#0000FF', 32.3, 79.19, -107.86],
      ['#808080', 53.59, 0, 0],
    ];
    for (const [hex, l, a, b] of cases) {
      const lab = hexToLab(hex);
      expect(lab.l).toBeCloseTo(l, 1);
      expect(lab.a).toBeCloseTo(a, 1);
      expect(lab.b).toBeCloseTo(b, 1);
    }
  });
});

describe('CIEDE2000', () => {
  // Pairs from the Sharma, Wu and Dalal test data, which exercise each branch of the formula.
  const sharma: [[number, number, number], [number, number, number], number][] = [
    [[50, 2.6772, -79.7751], [50, 0, -82.7485], 2.0425],
    [[50, 3.1571, -77.2803], [50, 0, -82.7485], 2.8615],
    [[50, -1.3802, -84.2814], [50, 0, -82.7485], 1.0],
    [[50, 0, 0], [50, -1, 2], 2.3669],
    [[50, 2.49, -0.001], [50, -2.49, 0.0009], 7.1792],
    [[50, 2.49, -0.001], [50, -2.49, 0.0011], 7.2195],
    [[50, -0.001, 2.49], [50, 0.0009, -2.49], 4.8045],
    [[50, 2.5, 0], [50, 0, -2.5], 4.3065],
    [[50, 2.5, 0], [73, 25, -18], 27.1492],
    [[50, 2.5, 0], [56, -27, -3], 31.903],
    [[60.2574, -34.0099, 36.2677], [60.4626, -34.1751, 39.4387], 1.2644],
    [[22.7233, 20.0904, -46.694], [23.0331, 14.973, -42.5619], 2.0373],
    [[90.8027, -2.0831, 1.441], [91.1528, -1.6435, 0.0447], 1.4441],
    [[6.7747, -0.2908, -2.4247], [5.8714, -0.0985, -2.2286], 0.6377],
    [[2.0776, 0.0795, -1.135], [0.9033, -0.0636, -0.5514], 0.9082],
  ];

  it('reproduces the published reference differences', () => {
    for (const [first, second, expected] of sharma) {
      const a = { l: first[0], a: first[1], b: first[2] };
      const b = { l: second[0], a: second[1], b: second[2] };
      expect(deltaE2000(a, b)).toBeCloseTo(expected, 4);
      expect(deltaE2000(b, a)).toBeCloseTo(expected, 4);
    }
  });

  it('is zero for identical colours, symmetric, and large for black against white', () => {
    expect(colorDistance('#6B6B2D', '#6B6B2D')).toBe(0);
    expect(colorDistance('#1B2A49', '#C62828')).toBeCloseTo(colorDistance('#C62828', '#1B2A49'), 10);
    expect(colorDistance('#000000', '#FFFFFF')).toBeCloseTo(100, 0);
    expect(colorDistance('#FAFAFA', '#F7F7F7')).toBeLessThan(2);
  });
});

describe('isNeutral', () => {
  it('treats black, white, greys, earth tones and dark navy as neutrals', () => {
    for (const name of [
      'Black',
      'Charcoal',
      'Grey',
      'Light grey',
      'White',
      'Cream',
      'Beige',
      'Tan',
      'Camel',
      'Brown',
      'Navy',
    ]) {
      expect(isNeutral(named(name)), name).toBe(true);
    }
    expect(isNeutral('#000000')).toBe(true);
    expect(isNeutral('#FFFFFF')).toBe(true);
    expect(isNeutral('#0E1626')).toBe(true);
  });

  it('does not treat clear colours as neutrals', () => {
    for (const name of [
      'Burgundy',
      'Red',
      'Rust',
      'Orange',
      'Mustard',
      'Yellow',
      'Olive',
      'Green',
      'Forest',
      'Teal',
      'Light blue',
      'Blue',
      'Denim',
      'Purple',
      'Lavender',
      'Pink',
    ]) {
      expect(isNeutral(named(name)), name).toBe(false);
    }
  });

  it('draws the line at saturation for earth tones and at depth for navy', () => {
    // Same hue family as camel, but vivid.
    expect(isNeutral('#E8792B')).toBe(false);
    // A mid blue is a colour; only very dark navy passes.
    expect(isNeutral('#2F5DA8')).toBe(false);
    expect(isNeutral('#35508A')).toBe(false);
  });
});

describe('colorName', () => {
  it('names every reference colour as itself', () => {
    for (const { name, hex } of NAMED_COLORS) expect(colorName(hex)).toBe(name);
  });

  it('names arbitrary colours by their nearest reference', () => {
    expect(colorName('#102040')).toBe('Navy');
    expect(colorName('#FFFFFF')).toBe('White');
    expect(colorName('#000000')).toBe('Black');
    expect(colorName('#808080')).toBe('Grey');
    expect(colorName('#FFC0CB')).toBe('Pink');
    expect(colorName('#8B4513')).toBe('Brown');
    expect(colorName('#F5F5DC')).toBe('Cream');
    expect(colorName('#1F4FBF')).toBe('Blue');
  });
});

describe('pairHarmony', () => {
  const clashes: [string, string][] = [
    [named('Orange'), named('Purple')],
    [named('Red'), named('Purple')],
    [named('Green'), named('Orange')],
  ];

  it('ranks navy with white above red with pink above unrelated saturated pairs', () => {
    const navyWhite = pairHarmony(named('Navy'), named('White'));
    const redPink = pairHarmony(named('Red'), named('Pink'));
    expect(navyWhite).toBeGreaterThan(redPink);
    for (const [a, b] of clashes) {
      const clash = pairHarmony(a, b);
      expect(redPink).toBeGreaterThan(clash);
      expect(clash).toBeLessThan(0.5);
    }
  });

  it('is symmetric and stays within 0..1 for every pair of reference colours', () => {
    for (const a of NAMED_COLORS) {
      for (const b of NAMED_COLORS) {
        const harmony = pairHarmony(a.hex, b.hex);
        expect(harmony).toBeGreaterThanOrEqual(0);
        expect(harmony).toBeLessThanOrEqual(1);
        expect(harmony).toBe(pairHarmony(b.hex, a.hex));
      }
    }
  });

  it('scores a neutral with anything high', () => {
    for (const neutral of ['Black', 'White', 'Grey', 'Beige', 'Navy']) {
      for (const { hex } of NAMED_COLORS)
        expect(pairHarmony(named(neutral), hex)).toBeGreaterThanOrEqual(0.8);
    }
  });

  it('rewards a tonal pair with a clear lightness step over a near-miss in the same hue', () => {
    const tonal = pairHarmony(named('Light blue'), named('Blue'));
    const nearMiss = pairHarmony('#2F5DA8', '#2B6FB8');
    expect(tonal).toBeGreaterThan(0.8);
    expect(nearMiss).toBeLessThan(tonal - 0.2);
  });

  it('eases pairs where one colour is muted', () => {
    // Burgundy with forest (both deep) is easier than red with green at full strength.
    expect(pairHarmony(named('Burgundy'), named('Forest'))).toBeGreaterThan(
      pairHarmony('#E0162B', '#00A86B'),
    );
  });
});

describe('readableTextOn', () => {
  it('picks dark ink on light swatches and light ink on dark ones', () => {
    expect(readableTextOn('#FFFFFF')).toBe('#111111');
    expect(readableTextOn('#F2D13D')).toBe('#111111');
    expect(readableTextOn('#000000')).toBe('#FFFFFF');
    expect(readableTextOn('#1B2A49')).toBe('#FFFFFF');
    expect(readableTextOn('#777777')).toBe('#FFFFFF');
  });

  it('always returns the option with the higher WCAG contrast', () => {
    for (const { hex } of NAMED_COLORS) {
      const chosen = readableTextOn(hex);
      const other = chosen === '#111111' ? '#FFFFFF' : '#111111';
      expect(contrastRatio(hex, chosen)).toBeGreaterThanOrEqual(contrastRatio(hex, other));
    }
  });

  it('computes the WCAG ratio of black on white as 21', () => {
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(contrastRatio('#FFFFFF', '#FFFFFF')).toBe(1);
  });
});
