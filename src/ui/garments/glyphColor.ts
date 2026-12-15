/**
 * Colours for a garment glyph, derived from the garment's own colour and whatever it sits on.
 * Pure. Garment colours are data, so they cannot come from theme tokens; what this module
 * guarantees instead is that the drawing stays visible on any background.
 */
import { contrastRatio, mixHex, normalizeHex, relativeLuminance } from '../internal/color';

/** The colours one glyph is drawn with. All upper-case `#RRGGBB`. */
export interface GlyphPalette {
  /** The garment's dominant colour, normalised. */
  fill: string;
  /** Silhouette stroke. Always at least {@link MIN_OUTLINE_CONTRAST} against the background. */
  outline: string;
  /** Inner lines (collars, seams, buttons). A visible shade of the fill. */
  detail: string;
  /** Secondary fill for soles, buckles and similar trims. */
  trim: string;
}

/** Lowest contrast the silhouette stroke may have against the background (WCAG non-text minimum). */
export const MIN_OUTLINE_CONTRAST = 3;

const BLACK = '#000000';
const WHITE = '#FFFFFF';
/** Fills lighter than this get darker inner lines; darker fills get lighter ones. */
const LIGHT_FILL_LUMINANCE = 0.3;
const DETAIL_SHIFT = 0.32;
const OUTLINE_STEP = 0.05;

/**
 * Works out the palette for a glyph filled with `fill` and drawn on `background`.
 *
 * - Inner lines are the fill shifted toward black (light fills) or white (dark fills).
 * - The outline starts as that same shade, so a navy blazer gets a quiet navy edge. When the
 *   shade would not stand out from the background (a white tee on a light tile, a black one on
 *   a dark tile) it is pushed toward the far end of the scale, in small steps, until it reaches
 *   {@link MIN_OUTLINE_CONTRAST}.
 */
export function glyphPalette(fill: string, background: string): GlyphPalette {
  const base = normalizeHex(fill);
  const surface = normalizeHex(background);
  const fillIsLight = relativeLuminance(base) > LIGHT_FILL_LUMINANCE;
  const detail = mixHex(base, fillIsLight ? BLACK : WHITE, DETAIL_SHIFT);

  let outline = detail;
  if (contrastRatio(outline, surface) < MIN_OUTLINE_CONTRAST) {
    // Away from the background: toward black on a light surface, toward white on a dark one.
    const target = relativeLuminance(surface) > 0.18 ? BLACK : WHITE;
    outline = target;
    for (let amount = DETAIL_SHIFT; amount < 1; amount += OUTLINE_STEP) {
      const candidate = mixHex(base, target, amount);
      if (contrastRatio(candidate, surface) >= MIN_OUTLINE_CONTRAST) {
        outline = candidate;
        break;
      }
    }
  }

  const trim = fillIsLight ? mixHex(base, BLACK, 0.16) : mixHex(base, WHITE, 0.72);
  return { fill: base, outline, detail, trim };
}
