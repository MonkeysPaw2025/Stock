/**
 * Small colour helpers for the UI kit: parsing, mixing and WCAG contrast. Pure.
 *
 * Parsing, formatting and the contrast maths are the shared primitives in `@/shared/color`, the
 * same ones the outfit engine is built on (the kit may not import the engine itself). What is
 * added here is what only the kit needs to keep garment colours, which are data and not tokens,
 * legible on either theme: a grey fallback for unreadable values, mixing, and the two inks.
 */
import { formatHexColor, luminanceContrast, parseHexColor, rgbLuminance } from '@/shared/color';
import type { Rgb } from '@/shared/color';

export type { Rgb } from '@/shared/color';

const FALLBACK: Rgb = { r: 128, g: 128, b: 128 };

/** Parses `#RRGGBB` or `#RGB` (the leading `#` is optional). Returns `null` for anything else. */
export function parseHex(hex: string): Rgb | null {
  return parseHexColor(hex);
}

/** Formats a colour as upper-case `#RRGGBB`, rounding and clamping each channel. */
export function toHex(rgb: Rgb): string {
  return formatHexColor(rgb);
}

/** Upper-case `#RRGGBB` for any accepted hex spelling, or mid grey when the input is not a colour. */
export function normalizeHex(hex: string): string {
  return toHex(parseHex(hex) ?? FALLBACK);
}

/**
 * Linear blend in sRGB from `from` (amount 0) to `to` (amount 1). The amount is clamped.
 * Unparseable inputs are treated as mid grey rather than throwing: garment colours are user data.
 */
export function mixHex(from: string, to: string, amount: number): string {
  const a = parseHex(from) ?? FALLBACK;
  const b = parseHex(to) ?? FALLBACK;
  const t = Math.min(1, Math.max(0, amount));
  return toHex({
    r: a.r + (b.r - a.r) * t,
    g: a.g + (b.g - a.g) * t,
    b: a.b + (b.b - a.b) * t,
  });
}

/** WCAG 2 relative luminance, 0 (black) to 1 (white). Unparseable input reads as mid grey. */
export function relativeLuminance(hex: string): number {
  return rgbLuminance(parseHex(hex) ?? FALLBACK);
}

/** WCAG 2 contrast ratio between two colours, 1 (identical) to 21 (black on white). */
export function contrastRatio(a: string, b: string): number {
  return luminanceContrast(relativeLuminance(a), relativeLuminance(b));
}

/** Ink used for marks drawn on top of a light data colour (check marks on swatches, for example). */
export const INK_ON_LIGHT = '#16161A';
/** Ink used for marks drawn on top of a dark data colour. */
export const INK_ON_DARK = '#FFFFFF';

/** Whichever of the two inks reads better on `background`. */
export function readableInk(background: string): string {
  return contrastRatio(INK_ON_LIGHT, background) >= contrastRatio(INK_ON_DARK, background)
    ? INK_ON_LIGHT
    : INK_ON_DARK;
}
