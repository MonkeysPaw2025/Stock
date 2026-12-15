import { describe, expect, it } from 'vitest';

import { estimateTextWidth, fitFontSize } from './fitText';

describe('estimateTextWidth', () => {
  it('grows with the text and with the font size', () => {
    expect(estimateTextWidth('1284', 26)).toBeLessThan(estimateTextWidth('128,400', 26));
    expect(estimateTextWidth('128,400', 13) * 2).toBeCloseTo(estimateTextWidth('128,400', 26), 6);
    expect(estimateTextWidth('', 26)).toBe(0);
  });

  it('counts punctuation as narrower than digits and percent signs as wider', () => {
    expect(estimateTextWidth(',', 20)).toBeLessThan(estimateTextWidth('1', 20));
    expect(estimateTextWidth('%', 20)).toBeGreaterThan(estimateTextWidth('1', 20));
  });
});

describe('fitFontSize', () => {
  // A stat tile that shares a 390 pt phone with two others has about 80 pt for its figure.
  const TILE = 80;

  it('leaves a figure that fits at its full size', () => {
    expect(fitFontSize('32', TILE, 26, 14)).toBe(26);
    expect(fitFontSize('68%', TILE, 26, 14)).toBe(26);
    expect(fitFontSize('1284', TILE, 26, 14)).toBe(26);
  });

  it('shrinks a figure that is too wide until it is estimated to fit', () => {
    // Regression: on the web these were cut to "128…" and "€12…".
    for (const figure of ['128,400', '€12,480', '1,240,000', '99.5%']) {
      const size = fitFontSize(figure, TILE, 26, 14);
      expect(size, figure).toBeLessThan(26);
      expect(size, figure).toBeGreaterThanOrEqual(14);
      expect(estimateTextWidth(figure, size), figure).toBeLessThanOrEqual(TILE);
    }
  });

  it('never goes below the minimum, even when that still does not fit', () => {
    expect(fitFontSize('1,234,567,890,123', TILE, 26, 14)).toBe(14);
  });

  it('returns the full size while the width is unknown', () => {
    expect(fitFontSize('128,400', 0, 26, 14)).toBe(26);
    expect(fitFontSize('128,400', Number.NaN, 26, 14)).toBe(26);
  });

  it('never returns more than the size it was given', () => {
    expect(fitFontSize('7', 500, 26, 14)).toBe(26);
    expect(fitFontSize('128,400', 40, 12, 14)).toBeLessThanOrEqual(12);
  });
});
