/**
 * Score banding for the score displays. Pure.
 *
 * The thresholds are the shared contract's `VERDICT_THRESHOLDS`, the same numbers the outfit
 * engine turns a total into a verdict with, so banding a bare number here gives the verdict the
 * engine would. When the caller has an `OutfitScore`, pass its `verdict` and no banding happens.
 */
import { VERDICT_THRESHOLDS } from '@/shared/domain';
import type { OutfitVerdict } from '@/shared/domain';

/** Lowest score of each band. Anything under `fair` is `off`. The shared `VERDICT_THRESHOLDS`. */
export const SCORE_BAND_THRESHOLDS = VERDICT_THRESHOLDS;

/** Short user-facing name of each verdict. */
export const VERDICT_LABELS: Record<OutfitVerdict, string> = {
  great: 'Great',
  good: 'Good',
  fair: 'Fair',
  off: 'Needs work',
};

/** A score as a whole number from 0 to 100. Anything that is not a finite number counts as 0. */
export function clampScore(score: number): number {
  if (!Number.isFinite(score)) return 0;
  return Math.min(100, Math.max(0, Math.round(score)));
}

/** The band a 0 to 100 score falls in. */
export function scoreBand(score: number): OutfitVerdict {
  const value = clampScore(score);
  if (value >= SCORE_BAND_THRESHOLDS.great) return 'great';
  if (value >= SCORE_BAND_THRESHOLDS.good) return 'good';
  if (value >= SCORE_BAND_THRESHOLDS.fair) return 'fair';
  return 'off';
}

/** Geometry of a circular score ring, in the units of `size`. */
export interface RingGeometry {
  /** Centre of the ring on both axes. */
  centre: number;
  /** Radius of the stroke's centre line. */
  radius: number;
  circumference: number;
  /** Length of the filled arc. */
  filled: number;
}

/**
 * Works out the circle for a ring that is `size` across with a stroke of `strokeWidth`, filled
 * in proportion to `score`. The stroke is kept inside the box, and never wider than a third of it.
 */
export function ringGeometry(size: number, strokeWidth: number, score: number): RingGeometry {
  const box = Math.max(0, size);
  const stroke = Math.min(Math.max(0, strokeWidth), box / 3);
  const radius = Math.max(0, (box - stroke) / 2);
  const circumference = 2 * Math.PI * radius;
  return { centre: box / 2, radius, circumference, filled: (circumference * clampScore(score)) / 100 };
}

/** Largest and smallest type the verdict word inside a ring is set in. */
export const RING_LABEL_MAX_SIZE = 11;
export const RING_LABEL_MIN_SIZE = 8;
/** Width of one character of the upper-case, letter-spaced verdict word, in em. Generous. */
const RING_LABEL_ADVANCE = 0.8;
/** Clear space kept between the word and the inside of the ring, on each side. */
const RING_LABEL_MARGIN = 2;

/**
 * The font size at which a verdict word fits under the number inside a score ring, or `null`
 * when it cannot fit at a legible size and should be left out.
 *
 * The word sits below the centre of the ring, where the circle is narrower than its diameter,
 * so the width it gets is the chord at its baseline. With the ring's default stroke, "Great"
 * fits from about 72 pt up; the longest word, "Needs work", needs a ring of about 112 pt.
 *
 * @param label The word as displayed.
 * @param innerRadius Radius of the clear area inside the ring's stroke.
 * @param numberLineHeight Line height of the number the word sits under.
 */
export function ringLabelFontSize(label: string, innerRadius: number, numberLineHeight: number): number | null {
  const characters = label.trim().length;
  if (characters === 0 || !(innerRadius > 0)) return null;
  // Number and word are centred as a block: the word's baseline is about this far below centre.
  const labelLineHeight = (RING_LABEL_MAX_SIZE * 14) / 11;
  const baseline = numberLineHeight / 2 + labelLineHeight * 0.75;
  if (baseline >= innerRadius) return null;
  const chord = 2 * Math.sqrt(innerRadius ** 2 - baseline ** 2) - RING_LABEL_MARGIN * 2;
  const fitted = Math.floor((chord / (characters * RING_LABEL_ADVANCE)) * 10) / 10;
  if (fitted < RING_LABEL_MIN_SIZE) return null;
  return Math.min(RING_LABEL_MAX_SIZE, fitted);
}
