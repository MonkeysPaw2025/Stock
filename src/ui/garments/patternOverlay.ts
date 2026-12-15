/**
 * Simple overlays that hint at a garment's pattern on its glyph. Pure geometry in glyph units
 * (see `GLYPH_BOX`); `GarmentGlyph` clips the result to the garment's silhouette.
 */
import type { Pattern } from '@/shared/taxonomy';

import { GLYPH_BOX } from './glyphs';
import type { GlyphDot } from './glyphs';

/** What to draw over a glyph's fill for one pattern. */
export interface PatternOverlay {
  /** Stroked lines as SVG path data, or `null` when the pattern has none. */
  lines: string | null;
  /** Stroke width for `lines`, in glyph units. */
  lineWidth: number;
  /** Filled dots. Empty when the pattern has none. */
  dots: readonly GlyphDot[];
}

const NONE: PatternOverlay = { lines: null, lineWidth: 0, dots: [] };

const STRIPE_GAP = 9;
const STRIPE_WIDTH = 3.2;
const CHECK_GAP = 12;
const CHECK_WIDTH = 1.6;
const DOT_GAP = 11;
const DOT_RADIUS = 1.7;

/** Offsets that centre a run of evenly spaced marks in the box. */
function positions(gap: number): number[] {
  const count = Math.floor(GLYPH_BOX / gap);
  const start = (GLYPH_BOX - (count - 1) * gap) / 2;
  return Array.from({ length: count }, (_, index) => Number((start + index * gap).toFixed(2)));
}

const horizontal = (gap: number): string =>
  positions(gap)
    .map((y) => `M0 ${y} L${GLYPH_BOX} ${y}`)
    .join(' ');

const vertical = (gap: number): string =>
  positions(gap)
    .map((x) => `M${x} 0 L${x} ${GLYPH_BOX}`)
    .join(' ');

const STRIPED: PatternOverlay = { lines: horizontal(STRIPE_GAP), lineWidth: STRIPE_WIDTH, dots: [] };

const CHECKED: PatternOverlay = {
  lines: `${horizontal(CHECK_GAP)} ${vertical(CHECK_GAP)}`,
  lineWidth: CHECK_WIDTH,
  dots: [],
};

const DOTTED: PatternOverlay = {
  lines: null,
  lineWidth: 0,
  // Every other row is shifted by half a step, like polka dots.
  dots: positions(DOT_GAP).flatMap((y, row) =>
    positions(DOT_GAP).map((x): GlyphDot => [row % 2 === 0 ? x : x - DOT_GAP / 2, y, DOT_RADIUS]),
  ),
};

/**
 * The overlay for a pattern. Stripes, checks and dots get one; every other pattern (solid,
 * floral, graphic, textured, other) is drawn plain, because a generic mark would mislead more
 * than it helps.
 */
export function patternOverlay(pattern: Pattern): PatternOverlay {
  switch (pattern) {
    case 'striped':
      return STRIPED;
    case 'checked':
      return CHECKED;
    case 'dotted':
      return DOTTED;
    case 'solid':
    case 'floral':
    case 'graphic':
    case 'textured':
    case 'other':
      return NONE;
  }
}
