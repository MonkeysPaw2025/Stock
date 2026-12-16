/**
 * Colour families: the handful of buckets the wardrobe's colour filter offers. Pure.
 *
 * A garment colour is any hex value. It is bucketed through the name the rest of the app would
 * give it (`nearestNamedColor`), so the filter and the labels on a piece can never disagree:
 * something the app calls "Navy" is always found under blue.
 */
import { nearestNamedColor } from '@/engine';
import type { Garment } from '@/shared/domain';

/** Every family, in the order the filter shows them: neutrals first, then round the colour wheel. */
export const COLOR_FAMILIES = [
  'black',
  'grey',
  'white',
  'brown',
  'red',
  'orange',
  'green',
  'blue',
  'pink',
] as const;
export type ColorFamily = (typeof COLOR_FAMILIES)[number];

/** The label of each family and the colour of its dot. */
export const COLOR_FAMILY_INFO: Record<ColorFamily, { label: string; swatch: string }> = {
  black: { label: 'Black', swatch: '#111111' },
  grey: { label: 'Grey', swatch: '#8A8D91' },
  white: { label: 'White and cream', swatch: '#FAFAFA' },
  brown: { label: 'Brown and beige', swatch: '#B98E62' },
  red: { label: 'Red', swatch: '#C62828' },
  orange: { label: 'Orange and yellow', swatch: '#E8792B' },
  green: { label: 'Green', swatch: '#2E7D4F' },
  blue: { label: 'Blue', swatch: '#2F5DA8' },
  pink: { label: 'Pink and purple', swatch: '#E8A0B4' },
};

/** The family of each named reference colour. A name missing here falls back to grey. */
const FAMILY_BY_NAME: Readonly<Record<string, ColorFamily>> = {
  Black: 'black',
  Charcoal: 'black',
  Grey: 'grey',
  'Light grey': 'grey',
  White: 'white',
  Cream: 'white',
  Beige: 'brown',
  Tan: 'brown',
  Camel: 'brown',
  Brown: 'brown',
  Burgundy: 'red',
  Red: 'red',
  Rust: 'red',
  Orange: 'orange',
  Mustard: 'orange',
  Yellow: 'orange',
  Olive: 'green',
  Green: 'green',
  Forest: 'green',
  Sage: 'green',
  Teal: 'green',
  'Light blue': 'blue',
  Blue: 'blue',
  Denim: 'blue',
  Navy: 'blue',
  Purple: 'pink',
  Lavender: 'pink',
  Pink: 'pink',
  Blush: 'pink',
};

/** The family a hex colour belongs to. Anything unreadable counts as grey. */
export function colorFamilyOf(hex: string): ColorFamily {
  return FAMILY_BY_NAME[nearestNamedColor(hex).name] ?? 'grey';
}

/** The families of a garment's colours, dominant colour first, without repeats. */
export function garmentColorFamilies(garment: Pick<Garment, 'colors'>): ColorFamily[] {
  const families: ColorFamily[] = [];
  for (const color of garment.colors) {
    const family = colorFamilyOf(color.hex);
    if (!families.includes(family)) families.push(family);
  }
  return families;
}

/** The families that at least one of the garments has, in display order. */
export function colorFamiliesIn(garments: readonly Pick<Garment, 'colors'>[]): ColorFamily[] {
  const present = new Set<ColorFamily>();
  for (const garment of garments) for (const family of garmentColorFamilies(garment)) present.add(family);
  return COLOR_FAMILIES.filter((family) => present.has(family));
}
