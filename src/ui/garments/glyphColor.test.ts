import { describe, expect, it } from 'vitest';

import { NAMED_COLORS } from '@/shared/taxonomy';
import { darkColors, lightColors } from '@/theme/tokens';

import { contrastRatio } from '../internal/color';
import { glyphPalette, MIN_OUTLINE_CONTRAST } from './glyphColor';

const BACKGROUNDS = [
  lightColors.bg,
  lightColors.surface,
  lightColors.surfaceAlt,
  lightColors.accentSoft,
  darkColors.bg,
  darkColors.surface,
  darkColors.surfaceAlt,
  darkColors.accentSoft,
];

describe('glyphPalette', () => {
  it('keeps the outline visible for every named colour on every theme surface', () => {
    for (const background of BACKGROUNDS) {
      for (const { hex, name } of NAMED_COLORS) {
        const { outline } = glyphPalette(hex, background);
        expect(contrastRatio(outline, background), `${name} on ${background}`).toBeGreaterThanOrEqual(
          MIN_OUTLINE_CONTRAST,
        );
      }
    }
  });

  it('keeps white and black pieces visible on both themes', () => {
    for (const fill of ['#FFFFFF', '#FAFAFA', '#000000', '#111111']) {
      for (const background of BACKGROUNDS) {
        const { outline } = glyphPalette(fill, background);
        expect(contrastRatio(outline, background)).toBeGreaterThanOrEqual(MIN_OUTLINE_CONTRAST);
      }
    }
  });

  it('draws inner lines that can be told apart from the fill', () => {
    for (const { hex, name } of NAMED_COLORS) {
      const { fill, detail, trim } = glyphPalette(hex, lightColors.surfaceAlt);
      expect(contrastRatio(detail, fill), name).toBeGreaterThanOrEqual(1.4);
      expect(trim, name).not.toBe(fill);
    }
  });

  it('leaves a colour that already stands out with a quiet shade of itself', () => {
    const navy = glyphPalette('#1B2A49', lightColors.surfaceAlt);
    expect(navy.outline).toBe(navy.detail);
  });

  it('normalises the fill and survives junk input', () => {
    expect(glyphPalette('#fafafa', '#ECECE7').fill).toBe('#FAFAFA');
    const junk = glyphPalette('nope', 'also nope');
    expect(junk.fill).toBe('#808080');
    expect(junk.outline).toMatch(/^#[0-9A-F]{6}$/);
  });
});
