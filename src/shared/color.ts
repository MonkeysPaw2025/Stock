/**
 * Colour primitives for the domain's hex colours: parsing, formatting and WCAG contrast.
 * Pure, with no dependencies.
 *
 * This is the one implementation of them. The outfit engine builds its colour maths on these and
 * re-exports the hex-string forms (`normalizeHex`, `contrastRatio`, ...) from `@/engine`; the UI
 * kit, which may not import the engine, uses them directly. Feature code should reach for the
 * engine's helpers rather than this file.
 */

/** Red, green and blue channels, each 0 to 255. */
export interface Rgb {
  r: number;
  g: number;
  b: number;
}

const HEX_PATTERN = /^#?(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

/**
 * Parses `#RRGGBB` or the `#RGB` shorthand into channels. The leading `#` is optional, letter case
 * does not matter and surrounding whitespace is ignored. Returns `null` for anything else.
 */
export function parseHexColor(value: string): Rgb | null {
  const trimmed = value.trim();
  if (!HEX_PATTERN.test(trimmed)) return null;
  const digits = trimmed.startsWith('#') ? trimmed.slice(1) : trimmed;
  const full =
    digits.length === 3
      ? digits
          .split('')
          .map((digit) => digit + digit)
          .join('')
      : digits;
  const number = Number.parseInt(full, 16);
  return { r: (number >> 16) & 0xff, g: (number >> 8) & 0xff, b: number & 0xff };
}

/**
 * Formats channels as upper-case `#RRGGBB`, the form `HexColorSchema` produces. Each channel is
 * rounded and clamped to 0..255; a channel that is not a finite number counts as 0.
 */
export function formatHexColor(rgb: Rgb): string {
  const channel = (value: number): string =>
    Math.min(255, Math.max(0, Math.round(Number.isFinite(value) ? value : 0)))
      .toString(16)
      .padStart(2, '0');
  return `#${channel(rgb.r)}${channel(rgb.g)}${channel(rgb.b)}`.toUpperCase();
}

/** One sRGB channel (0 to 255) as linear light (0 to 1). */
export function srgbChannelToLinear(channel: number): number {
  const value = channel / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

/** WCAG 2 relative luminance of a colour, 0 (black) to 1 (white). */
export function rgbLuminance(rgb: Rgb): number {
  return (
    0.2126 * srgbChannelToLinear(rgb.r) +
    0.7152 * srgbChannelToLinear(rgb.g) +
    0.0722 * srgbChannelToLinear(rgb.b)
  );
}

/** WCAG 2 contrast ratio between two relative luminances, 1 (identical) to 21 (black on white). */
export function luminanceContrast(first: number, second: number): number {
  const lighter = Math.max(first, second);
  const darker = Math.min(first, second);
  return (lighter + 0.05) / (darker + 0.05);
}
