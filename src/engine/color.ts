/**
 * Colour maths for garments: conversions, perceptual distance, naming, pairing harmony and text
 * contrast. Pure functions over `#RRGGBB` strings.
 *
 * Distances are CIEDE2000 over CIE Lab (D65 white point, 2 degree observer).
 */
import {
  formatHexColor,
  luminanceContrast,
  parseHexColor,
  rgbLuminance,
  srgbChannelToLinear as srgbToLinear,
} from '@/shared/color';
import type { Rgb } from '@/shared/color';
import { NAMED_COLORS } from '@/shared/taxonomy';

import { clamp, interpolate } from './math';

// Hex parsing, formatting and WCAG contrast come from `@/shared/color`, which the UI kit uses too,
// so the engine and the kit can never read the same colour differently.
export type { Rgb } from '@/shared/color';

/** Hue in degrees `[0, 360)`, saturation and lightness as fractions `0..1`. */
export interface Hsl {
  h: number;
  s: number;
  l: number;
}

/** CIE L*a*b* (D65). `l` is 0 (black) to 100 (white); `a` and `b` are roughly -128 to 127. */
export interface Lab {
  l: number;
  a: number;
  b: number;
}

/** Colour used when a string cannot be parsed as a hex colour. */
const FALLBACK_RGB: Rgb = { r: 128, g: 128, b: 128 };

const toRadians = (degrees: number): number => (degrees * Math.PI) / 180;
const toDegrees = (radians: number): number => (radians * 180) / Math.PI;

/** True for `#RGB` or `#RRGGBB` (the leading `#` is optional, any letter case). */
export function isHexColor(value: string): boolean {
  return parseHexColor(value) !== null;
}

/**
 * Canonical form of a hex colour: upper-case `#RRGGBB`. Three-digit shorthand is expanded.
 * Returns `null` when the input is not a hex colour.
 */
export function normalizeHex(value: string): string | null {
  const rgb = parseHexColor(value);
  return rgb === null ? null : formatHexColor(rgb);
}

/**
 * Parses `#RRGGBB` (or `#RGB`, with or without `#`) into channels.
 * Never throws: an unparseable string yields mid grey (`#808080`), so one bad value cannot break
 * scoring. Use {@link isHexColor} first when the input is untrusted and the difference matters.
 */
export function hexToRgb(hex: string): Rgb {
  return parseHexColor(hex) ?? { ...FALLBACK_RGB };
}

/** Formats channels as upper-case `#RRGGBB`. Channels are rounded and clamped to 0..255. */
export function rgbToHex(rgb: Rgb): string {
  return formatHexColor(rgb);
}

function rgbToHsl({ r, g, b }: Rgb): Hsl {
  const red = r / 255;
  const green = g / 255;
  const blue = b / 255;
  const max = Math.max(red, green, blue);
  const min = Math.min(red, green, blue);
  const delta = max - min;
  const l = (max + min) / 2;
  if (delta === 0) return { h: 0, s: 0, l };
  const s = delta / (1 - Math.abs(2 * l - 1));
  let h: number;
  if (max === red) h = ((green - blue) / delta) % 6;
  else if (max === green) h = (blue - red) / delta + 2;
  else h = (red - green) / delta + 4;
  h *= 60;
  if (h < 0) h += 360;
  return { h, s: clamp(s, 0, 1), l };
}

/** Hex to HSL. Greys have hue 0 and saturation 0. */
export function hexToHsl(hex: string): Hsl {
  return rgbToHsl(hexToRgb(hex));
}

const D65 = { x: 0.95047, y: 1, z: 1.08883 };
const LAB_EPSILON = 216 / 24389;
const LAB_KAPPA = 24389 / 27;

const labPivot = (t: number): number => (t > LAB_EPSILON ? Math.cbrt(t) : (LAB_KAPPA * t + 16) / 116);

function rgbToLab(rgb: Rgb): Lab {
  const r = srgbToLinear(rgb.r);
  const g = srgbToLinear(rgb.g);
  const b = srgbToLinear(rgb.b);
  const x = (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / D65.x;
  const y = (0.2126729 * r + 0.7151522 * g + 0.072175 * b) / D65.y;
  const z = (0.0193339 * r + 0.119192 * g + 0.9503041 * b) / D65.z;
  const fx = labPivot(x);
  const fy = labPivot(y);
  const fz = labPivot(z);
  return { l: 116 * fy - 16, a: 500 * (fx - fy), b: 200 * (fy - fz) };
}

/** Hex to CIE L*a*b* (D65). Returns a fresh object each time, so callers are free to change it. */
export function hexToLab(hex: string): Lab {
  const { l, a, b } = colorFacts(hex).lab;
  return { l, a, b };
}

/**
 * CIEDE2000 colour difference between two Lab colours. 0 is identical, about 2 is a just
 * noticeable difference, 100 is roughly black against white.
 */
export function deltaE2000(first: Lab, second: Lab): number {
  const c1 = Math.hypot(first.a, first.b);
  const c2 = Math.hypot(second.a, second.b);
  const cMean7 = ((c1 + c2) / 2) ** 7;
  const g = 0.5 * (1 - Math.sqrt(cMean7 / (cMean7 + 25 ** 7)));
  const a1 = (1 + g) * first.a;
  const a2 = (1 + g) * second.a;
  const c1p = Math.hypot(a1, first.b);
  const c2p = Math.hypot(a2, second.b);
  const hueOf = (b: number, a: number): number => {
    if (a === 0 && b === 0) return 0;
    const angle = toDegrees(Math.atan2(b, a));
    return angle >= 0 ? angle : angle + 360;
  };
  const h1p = hueOf(first.b, a1);
  const h2p = hueOf(second.b, a2);

  const deltaL = second.l - first.l;
  const deltaC = c2p - c1p;
  let deltaHue = 0;
  if (c1p * c2p !== 0) {
    const diff = h2p - h1p;
    if (Math.abs(diff) <= 180) deltaHue = diff;
    else deltaHue = diff > 180 ? diff - 360 : diff + 360;
  }
  const deltaH = 2 * Math.sqrt(c1p * c2p) * Math.sin(toRadians(deltaHue / 2));

  const lMean = (first.l + second.l) / 2;
  const cMean = (c1p + c2p) / 2;
  let hMean = h1p + h2p;
  if (c1p * c2p !== 0) {
    if (Math.abs(h1p - h2p) <= 180) hMean = (h1p + h2p) / 2;
    else hMean = h1p + h2p < 360 ? (h1p + h2p + 360) / 2 : (h1p + h2p - 360) / 2;
  }

  const t =
    1 -
    0.17 * Math.cos(toRadians(hMean - 30)) +
    0.24 * Math.cos(toRadians(2 * hMean)) +
    0.32 * Math.cos(toRadians(3 * hMean + 6)) -
    0.2 * Math.cos(toRadians(4 * hMean - 63));
  const deltaTheta = 30 * Math.exp(-(((hMean - 275) / 25) ** 2));
  const cMeanP7 = cMean ** 7;
  const rc = 2 * Math.sqrt(cMeanP7 / (cMeanP7 + 25 ** 7));
  const sl = 1 + (0.015 * (lMean - 50) ** 2) / Math.sqrt(20 + (lMean - 50) ** 2);
  const sc = 1 + 0.045 * cMean;
  const sh = 1 + 0.015 * cMean * t;
  const rt = -Math.sin(toRadians(2 * deltaTheta)) * rc;

  const lTerm = deltaL / sl;
  const cTerm = deltaC / sc;
  const hTerm = deltaH / sh;
  return Math.sqrt(Math.max(0, lTerm * lTerm + cTerm * cTerm + hTerm * hTerm + rt * cTerm * hTerm));
}

/**
 * Everything the engine needs to know about one colour, computed once per distinct hex.
 * `chroma` and `labHue` are the polar form of Lab's a/b plane.
 */
interface ColorFacts {
  hex: string;
  rgb: Rgb;
  hsl: Hsl;
  lab: Lab;
  chroma: number;
  labHue: number;
  neutral: boolean;
}

const FACTS_CACHE_LIMIT = 4096;
const factsCache = new Map<string, ColorFacts>();

/** Lab chroma at or below this is achromatic: black, white and the greys, whatever their tint. */
const ACHROMATIC_CHROMA = 10;
/** L* at or below this is near black whatever the hue. */
const NEAR_BLACK_LIGHTNESS = 12;
/** Earth tones: Lab hue between red-brown and yellow-beige. */
const EARTH_HUE_MIN = 40;
const EARTH_HUE_MAX = 100;
/** Earth tones stop being neutral once they are this saturated (mustard, orange, rust). */
const EARTH_CHROMA_MAX = 42;
/** Dark navy: blue Lab hues that are both dark and not vivid. */
const NAVY_HUE_MIN = 240;
const NAVY_HUE_MAX = 300;
const NAVY_LIGHTNESS_MAX = 24;
const NAVY_CHROMA_MAX = 34;

function computeNeutral(lab: Lab, chroma: number, labHue: number): boolean {
  if (chroma <= ACHROMATIC_CHROMA) return true;
  if (lab.l <= NEAR_BLACK_LIGHTNESS) return true;
  if (labHue >= EARTH_HUE_MIN && labHue <= EARTH_HUE_MAX) {
    // Pale earth tones (cream, beige) stay neutral at any chroma they can reach; mid and dark ones
    // (tan, camel, brown) only while they are muted. Olive sits past the hue range.
    const limit = lab.l >= 78 ? EARTH_CHROMA_MAX : EARTH_CHROMA_MAX - 2;
    if (chroma <= limit) return true;
  }
  return (
    labHue >= NAVY_HUE_MIN &&
    labHue <= NAVY_HUE_MAX &&
    lab.l <= NAVY_LIGHTNESS_MAX &&
    chroma <= NAVY_CHROMA_MAX
  );
}

function colorFacts(hex: string): ColorFacts {
  const cached = factsCache.get(hex);
  if (cached) return cached;
  const rgb = hexToRgb(hex);
  const lab = rgbToLab(rgb);
  const chroma = Math.hypot(lab.a, lab.b);
  const rawHue = toDegrees(Math.atan2(lab.b, lab.a));
  const labHue = rawHue >= 0 ? rawHue : rawHue + 360;
  const facts: ColorFacts = {
    hex: rgbToHex(rgb),
    rgb,
    hsl: rgbToHsl(rgb),
    lab,
    chroma,
    labHue,
    neutral: computeNeutral(lab, chroma, labHue),
  };
  if (factsCache.size >= FACTS_CACHE_LIMIT) factsCache.clear();
  factsCache.set(hex, facts);
  return facts;
}

/**
 * Perceptual difference between two hex colours (CIEDE2000 over Lab).
 * Rough guide: under 2 is indistinguishable, under 6 reads as the same colour, 12 is clearly a
 * different shade, 40 and up is a different colour altogether.
 */
export function colorDistance(a: string, b: string): number {
  return deltaE2000(colorFacts(a).lab, colorFacts(b).lab);
}

/** CIE L* lightness of a hex colour, 0 (black) to 100 (white). */
export function lightnessOf(hex: string): number {
  return colorFacts(hex).lab.l;
}

/** Lab chroma of a hex colour: 0 for greys, about 40 for a clearly coloured garment, 70+ for vivid. */
export function chromaOf(hex: string): number {
  return colorFacts(hex).chroma;
}

/**
 * Whether a colour works as a neutral when pairing garments. A colour is neutral when any of these
 * holds (Lab lightness L*, chroma C*, hue angle h):
 *
 * 1. Achromatic: C* <= 10. Black, white, charcoal and every grey.
 * 2. Near black: L* <= 12, whatever the hue.
 * 3. Earth tone: h between 40 and 100 degrees (the brown to beige arc) and muted, C* <= 42 for pale
 *    shades and C* <= 40 otherwise. Cream, beige, tan, camel and brown qualify; mustard, orange and
 *    rust are too saturated; olive is past the hue range.
 * 4. Very dark navy: h between 240 and 300 degrees, L* <= 24 and C* <= 34. Mid blues and denim
 *    blue are not neutral by colour (the scorer separately treats blue denim as easy to pair).
 */
export function isNeutral(hex: string): boolean {
  return colorFacts(hex).neutral;
}

/**
 * Name of the closest entry in `NAMED_COLORS` by CIEDE2000 distance, for example `"Navy"`.
 * Ties keep the earlier entry.
 */
export function colorName(hex: string): string {
  return nearestNamedColor(hex).name;
}

/** The closest `NAMED_COLORS` entry (name and reference hex) by CIEDE2000 distance. */
export function nearestNamedColor(hex: string): { name: string; hex: string } {
  const lab = colorFacts(hex).lab;
  let best = NAMED_COLORS[0] ?? { name: 'Grey', hex: '#8A8D91' };
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const candidate of NAMED_COLORS) {
    const distance = deltaE2000(lab, colorFacts(candidate.hex).lab);
    if (distance < bestDistance) {
      best = candidate;
      bestDistance = distance;
    }
  }
  return { name: best.name, hex: best.hex };
}

/** Smallest angle between two hues, 0 to 180 degrees. */
export function hueDifference(a: number, b: number): number {
  const diff = Math.abs(a - b) % 360;
  return diff > 180 ? 360 - diff : diff;
}

/**
 * How demanding a colour is to wear next to another colour, 0 (behaves like a neutral) to 1
 * (vivid). Chroma is discounted for very dark and very pale shades: deep tones such as burgundy or
 * forest, and pastels such as blush or sage, pair far more easily than a mid-lightness colour of
 * the same chroma.
 */
function vividness(facts: ColorFacts): number {
  const base = clamp((facts.chroma - ACHROMATIC_CHROMA) / 40, 0, 1);
  const { l } = facts.lab;
  let window = 1;
  if (l < 40) window = 0.5 + 0.5 * clamp((l - 15) / 25, 0, 1);
  else if (l > 80) window = 0.55 + 0.45 * clamp((97 - l) / 17, 0, 1);
  return base * window;
}

/**
 * Harmony of two fully vivid colours by hue angle apart (HSL wheel). Analogous neighbours and
 * near-complements are wearable; the stretch in between, where hues neither relate nor oppose, is
 * where saturated colours compete.
 */
const VIVID_HUE_CURVE: readonly (readonly [number, number])[] = [
  [0, 0.78],
  [14, 0.72],
  [40, 0.64],
  [65, 0.36],
  [90, 0.22],
  [120, 0.26],
  [150, 0.48],
  [180, 0.62],
];

/** Neutrals darker than this L* (black, charcoal, navy, dark brown) count as dark neutrals. */
const DARK_NEUTRAL_LIGHTNESS = 36;

/** Harmony a pair tends towards as its less vivid colour approaches a neutral. */
const MUTED_PAIR_HARMONY = 0.84;

function neutralPairHarmony(a: ColorFacts, b: ColorFacts): number {
  const distance = deltaE2000(a.lab, b.lab);
  // The same neutral twice (white tee, white sneakers) reads as deliberate.
  if (distance < 5) return 0.9;
  const lightnessGap = Math.abs(a.lab.l - b.lab.l);
  // Two different dark neutrals with little contrast (black with navy, black with dark brown) are
  // wearable but blur into each other.
  if (a.lab.l < DARK_NEUTRAL_LIGHTNESS && b.lab.l < DARK_NEUTRAL_LIGHTNESS) {
    return 0.82 + 0.04 * clamp(lightnessGap / 15, 0, 1);
  }
  return 0.86 + 0.09 * clamp(lightnessGap / 45, 0, 1);
}

function chromaticPairHarmony(a: ColorFacts, b: ColorFacts): number {
  const distance = deltaE2000(a.lab, b.lab);
  const hueGap = hueDifference(a.hsl.h, b.hsl.h);
  const lightnessGap = Math.abs(a.lab.l - b.lab.l);
  const intensity = Math.min(vividness(a), vividness(b));

  let vividScore: number;
  if (distance < 5) {
    // Effectively the same colour: a matched set.
    vividScore = 0.82;
  } else if (hueGap <= 14) {
    // Same hue family. A clear step in lightness is a tonal look; a small one is a near miss.
    vividScore = 0.46 + 0.4 * clamp((lightnessGap - 6) / 14, 0, 1);
  } else {
    vividScore = interpolate(VIVID_HUE_CURVE, hueGap);
    // Neighbouring hues at the same depth look like a failed match; contrast rescues them.
    if (hueGap <= 40 && lightnessGap < 12) vividScore -= 0.2 * (1 - lightnessGap / 12);
    else if (hueGap <= 40 && lightnessGap >= 20) vividScore += 0.06;
  }
  return MUTED_PAIR_HARMONY + (vividScore - MUTED_PAIR_HARMONY) * intensity;
}

const HARMONY_CACHE_LIMIT = 20000;
const harmonyCache = new Map<string, number>();

/**
 * How well two garment colours sit together, 0 (clash) to 1 (effortless).
 *
 * - Two neutrals: 0.82 to 0.95. Contrast helps (navy with white is 0.95), the same neutral twice
 *   is 0.9, two different dark neutrals (black with navy) are the low end.
 * - A neutral with any colour: 0.9 to 0.96, again higher with more contrast.
 * - Two colours: scored by hue relationship on the HSL wheel, then eased towards 0.84 as the less
 *   vivid of the two approaches a neutral (pastels and deep tones are forgiving). At full
 *   vividness a tonal pair with a clear lightness step scores about 0.86, analogous hues about
 *   0.65, near-complements about 0.6, same-family shades that almost match about 0.46, and
 *   unrelated hues 60 to 130 degrees apart 0.22 to 0.36.
 *
 * Symmetric: `pairHarmony(a, b) === pairHarmony(b, a)`.
 */
export function pairHarmony(a: string, b: string): number {
  const key = a <= b ? `${a}|${b}` : `${b}|${a}`;
  const cached = harmonyCache.get(key);
  if (cached !== undefined) return cached;

  const first = colorFacts(a <= b ? a : b);
  const second = colorFacts(a <= b ? b : a);
  let harmony: number;
  if (first.neutral && second.neutral) {
    harmony = neutralPairHarmony(first, second);
  } else if (first.neutral || second.neutral) {
    const lightnessGap = Math.abs(first.lab.l - second.lab.l);
    harmony = 0.9 + 0.06 * clamp(lightnessGap / 40, 0, 1);
  } else {
    harmony = chromaticPairHarmony(first, second);
  }
  harmony = clamp(harmony, 0, 1);

  if (harmonyCache.size >= HARMONY_CACHE_LIMIT) harmonyCache.clear();
  harmonyCache.set(key, harmony);
  return harmony;
}

/** WCAG 2.x relative luminance of a colour, 0 (black) to 1 (white). */
export function relativeLuminance(hex: string): number {
  return rgbLuminance(colorFacts(hex).rgb);
}

/** WCAG contrast ratio between two colours, 1 (none) to 21 (black on white). */
export function contrastRatio(a: string, b: string): number {
  return luminanceContrast(relativeLuminance(a), relativeLuminance(b));
}

/** Dark ink used on light swatches. */
export const SWATCH_TEXT_DARK = '#111111' as const;
/** Light ink used on dark swatches. */
export const SWATCH_TEXT_LIGHT = '#FFFFFF' as const;

/**
 * Text colour to draw on top of a colour swatch: `'#111111'` or `'#FFFFFF'`, whichever has the
 * higher WCAG contrast ratio against the swatch. Ties go to the dark ink.
 */
export function readableTextOn(hex: string): '#111111' | '#FFFFFF' {
  return contrastRatio(hex, SWATCH_TEXT_DARK) >= contrastRatio(hex, SWATCH_TEXT_LIGHT)
    ? SWATCH_TEXT_DARK
    : SWATCH_TEXT_LIGHT;
}
