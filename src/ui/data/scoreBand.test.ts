import { describe, expect, it } from 'vitest';

import { OutfitVerdictSchema } from '@/shared/domain';

import {
  clampScore,
  RING_LABEL_MAX_SIZE,
  RING_LABEL_MIN_SIZE,
  ringGeometry,
  ringLabelFontSize,
  SCORE_BAND_THRESHOLDS,
  scoreBand,
  VERDICT_LABELS,
} from './scoreBand';

describe('clampScore', () => {
  it('rounds and clamps to 0..100', () => {
    expect(clampScore(-12)).toBe(0);
    expect(clampScore(0)).toBe(0);
    expect(clampScore(69.5)).toBe(70);
    expect(clampScore(100.4)).toBe(100);
    expect(clampScore(431)).toBe(100);
  });

  it('treats anything that is not a finite number as 0', () => {
    expect(clampScore(Number.NaN)).toBe(0);
    expect(clampScore(Number.POSITIVE_INFINITY)).toBe(0);
  });
});

describe('scoreBand', () => {
  it('changes band exactly at each threshold', () => {
    expect(scoreBand(100)).toBe('great');
    expect(scoreBand(SCORE_BAND_THRESHOLDS.great)).toBe('great');
    expect(scoreBand(SCORE_BAND_THRESHOLDS.great - 1)).toBe('good');
    expect(scoreBand(SCORE_BAND_THRESHOLDS.good)).toBe('good');
    expect(scoreBand(SCORE_BAND_THRESHOLDS.good - 1)).toBe('fair');
    expect(scoreBand(SCORE_BAND_THRESHOLDS.fair)).toBe('fair');
    expect(scoreBand(SCORE_BAND_THRESHOLDS.fair - 1)).toBe('off');
    expect(scoreBand(0)).toBe('off');
  });

  it('bands the number that is displayed, not the raw one', () => {
    // 84.6 is shown as 85, so it must not be coloured as the band below.
    expect(scoreBand(84.6)).toBe('great');
    expect(scoreBand(84.4)).toBe('good');
  });

  it('survives junk', () => {
    expect(scoreBand(Number.NaN)).toBe('off');
    expect(scoreBand(-50)).toBe('off');
    expect(scoreBand(1e9)).toBe('great');
  });

  it('has a label for every verdict in the domain', () => {
    for (const verdict of OutfitVerdictSchema.options) expect(VERDICT_LABELS[verdict].length).toBeGreaterThan(0);
  });
});

describe('ringGeometry', () => {
  it('keeps the stroke inside the box', () => {
    const ring = ringGeometry(64, 6, 50);
    expect(ring.centre).toBe(32);
    expect(ring.radius + 3).toBe(32);
  });

  it('fills in proportion to the score', () => {
    const ring = ringGeometry(100, 10, 25);
    expect(ring.filled).toBeCloseTo(ring.circumference / 4, 6);
    expect(ringGeometry(100, 10, 0).filled).toBe(0);
    expect(ringGeometry(100, 10, 100).filled).toBeCloseTo(ringGeometry(100, 10, 100).circumference, 6);
    expect(ringGeometry(100, 10, 250).filled).toBeCloseTo(ringGeometry(100, 10, 100).filled, 6);
  });

  it('never produces negative or oversized geometry', () => {
    for (const [size, stroke] of [
      [0, 6],
      [-10, 6],
      [10, 60],
      [24, -3],
    ] as const) {
      const ring = ringGeometry(size, stroke, 80);
      expect(ring.radius).toBeGreaterThanOrEqual(0);
      expect(ring.filled).toBeGreaterThanOrEqual(0);
      expect(ring.radius).toBeLessThanOrEqual(Math.max(0, size) / 2);
    }
  });
});

describe('ringLabelFontSize', () => {
  /** The font size `ScoreRing` would use for a ring `size` across, with its default stroke. */
  const forRing = (label: string, size: number): number | null => {
    const stroke = Math.max(3, Math.round(size / 10));
    const ring = ringGeometry(size, stroke, 50);
    return ringLabelFontSize(label, ring.radius - stroke / 2, Math.round(Math.round(size * 0.3) * 1.1));
  };

  it('sets short verdicts at full size in a hero ring', () => {
    expect(forRing('Great', 112)).toBe(RING_LABEL_MAX_SIZE);
    expect(forRing('Good', 96)).toBe(RING_LABEL_MAX_SIZE);
    expect(forRing('Fair', 140)).toBe(RING_LABEL_MAX_SIZE);
  });

  it('sets the longest verdict smaller, and leaves it out when the ring is too small', () => {
    // Regression: "NEEDS WORK" was drawn at full size across the stroke of a 96 pt ring.
    expect(forRing(VERDICT_LABELS.off, 96)).toBeNull();
    const medium = forRing(VERDICT_LABELS.off, 120);
    expect(medium).not.toBeNull();
    expect(medium ?? 0).toBeGreaterThanOrEqual(RING_LABEL_MIN_SIZE);
    expect(medium ?? 0).toBeLessThan(RING_LABEL_MAX_SIZE);
    expect(forRing(VERDICT_LABELS.off, 160)).toBe(RING_LABEL_MAX_SIZE);
  });

  it('never returns a size outside the legible range, for any verdict and ring', () => {
    for (const verdict of OutfitVerdictSchema.options) {
      let previous = 0;
      for (let size = 24; size <= 200; size += 4) {
        const fitted = forRing(VERDICT_LABELS[verdict], size);
        if (fitted === null) {
          // Once a word fits it keeps fitting as the ring grows.
          expect(previous, `${verdict} at ${size}`).toBe(0);
          continue;
        }
        expect(fitted).toBeGreaterThanOrEqual(RING_LABEL_MIN_SIZE);
        expect(fitted).toBeLessThanOrEqual(RING_LABEL_MAX_SIZE);
        expect(fitted, `${verdict} at ${size}`).toBeGreaterThanOrEqual(previous);
        previous = fitted;
      }
      expect(previous, verdict).toBe(RING_LABEL_MAX_SIZE);
    }
  });

  it('has no room in a ring with no clear area, and nothing to fit for an empty word', () => {
    expect(ringLabelFontSize('Great', 0, 20)).toBeNull();
    expect(ringLabelFontSize('Great', 10, 40)).toBeNull();
    expect(ringLabelFontSize('  ', 60, 30)).toBeNull();
  });
});
