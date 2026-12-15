/**
 * Wardrobe taxonomy: the closed vocabularies every layer agrees on (app, engine, server, AI prompts).
 * Pure data. No React, no React Native, no Node APIs.
 */

export const CATEGORIES = ['top', 'bottom', 'onepiece', 'outerwear', 'shoes', 'accessory'] as const;
export type Category = (typeof CATEGORIES)[number];

export const CATEGORY_LABELS: Record<Category, { singular: string; plural: string }> = {
  top: { singular: 'Top', plural: 'Tops' },
  bottom: { singular: 'Bottom', plural: 'Bottoms' },
  onepiece: { singular: 'One-piece', plural: 'One-pieces' },
  outerwear: { singular: 'Outerwear', plural: 'Outerwear' },
  shoes: { singular: 'Shoes', plural: 'Shoes' },
  accessory: { singular: 'Accessory', plural: 'Accessories' },
};

/** How a garment sits in a layered outfit. `base` touches skin, `mid` goes over a base, `outer` goes over everything. */
export type Layer = 'base' | 'mid' | 'outer' | 'none';

export const SUBCATEGORIES = [
  // tops
  'tshirt',
  'longsleeve',
  'polo',
  'shirt',
  'blouse',
  'tank',
  'turtleneck',
  'sweater',
  'cardigan',
  'hoodie',
  'sweatshirt',
  // bottoms
  'jeans',
  'trousers',
  'chinos',
  'shorts',
  'skirt',
  'leggings',
  'joggers',
  // one-pieces
  'dress',
  'jumpsuit',
  // outerwear
  'blazer',
  'jacket',
  'overshirt',
  'vest',
  'coat',
  'parka',
  'raincoat',
  // shoes
  'sneakers',
  'boots',
  'loafers',
  'dress_shoes',
  'sandals',
  'heels',
  'flats',
  // accessories
  'bag',
  'belt',
  'hat',
  'beanie',
  'scarf',
  'gloves',
  'watch',
  'jewelry',
  'sunglasses',
  'tie',
] as const;
export type Subcategory = (typeof SUBCATEGORIES)[number];

export interface SubcategoryInfo {
  id: Subcategory;
  label: string;
  category: Category;
  layer: Layer;
  /** Typical warmth, 1 (very light) to 5 (deep winter). Used as the form default. */
  defaultWarmth: 1 | 2 | 3 | 4 | 5;
  /** Typical formality, 1 (loungewear) to 5 (formal). Used as the form default. */
  defaultFormality: 1 | 2 | 3 | 4 | 5;
}

const sub = (
  id: Subcategory,
  label: string,
  category: Category,
  layer: Layer,
  defaultWarmth: SubcategoryInfo['defaultWarmth'],
  defaultFormality: SubcategoryInfo['defaultFormality'],
): SubcategoryInfo => ({ id, label, category, layer, defaultWarmth, defaultFormality });

export const SUBCATEGORY_INFO: Record<Subcategory, SubcategoryInfo> = {
  tshirt: sub('tshirt', 'T-shirt', 'top', 'base', 1, 2),
  longsleeve: sub('longsleeve', 'Long-sleeve tee', 'top', 'base', 2, 2),
  polo: sub('polo', 'Polo', 'top', 'base', 1, 3),
  shirt: sub('shirt', 'Shirt', 'top', 'base', 2, 4),
  blouse: sub('blouse', 'Blouse', 'top', 'base', 2, 3),
  tank: sub('tank', 'Tank top', 'top', 'base', 1, 1),
  turtleneck: sub('turtleneck', 'Turtleneck', 'top', 'base', 3, 3),
  sweater: sub('sweater', 'Sweater', 'top', 'mid', 4, 3),
  cardigan: sub('cardigan', 'Cardigan', 'top', 'mid', 3, 3),
  hoodie: sub('hoodie', 'Hoodie', 'top', 'mid', 4, 1),
  sweatshirt: sub('sweatshirt', 'Sweatshirt', 'top', 'mid', 3, 2),

  jeans: sub('jeans', 'Jeans', 'bottom', 'none', 3, 2),
  trousers: sub('trousers', 'Trousers', 'bottom', 'none', 3, 4),
  chinos: sub('chinos', 'Chinos', 'bottom', 'none', 2, 3),
  shorts: sub('shorts', 'Shorts', 'bottom', 'none', 1, 2),
  skirt: sub('skirt', 'Skirt', 'bottom', 'none', 2, 3),
  leggings: sub('leggings', 'Leggings', 'bottom', 'none', 2, 1),
  joggers: sub('joggers', 'Joggers', 'bottom', 'none', 3, 1),

  dress: sub('dress', 'Dress', 'onepiece', 'base', 2, 3),
  jumpsuit: sub('jumpsuit', 'Jumpsuit', 'onepiece', 'base', 2, 3),

  blazer: sub('blazer', 'Blazer', 'outerwear', 'outer', 3, 4),
  jacket: sub('jacket', 'Jacket', 'outerwear', 'outer', 3, 2),
  overshirt: sub('overshirt', 'Overshirt', 'outerwear', 'outer', 2, 2),
  vest: sub('vest', 'Vest', 'outerwear', 'outer', 3, 2),
  coat: sub('coat', 'Coat', 'outerwear', 'outer', 5, 4),
  parka: sub('parka', 'Parka / puffer', 'outerwear', 'outer', 5, 2),
  raincoat: sub('raincoat', 'Raincoat', 'outerwear', 'outer', 3, 2),

  sneakers: sub('sneakers', 'Sneakers', 'shoes', 'none', 2, 2),
  boots: sub('boots', 'Boots', 'shoes', 'none', 4, 3),
  loafers: sub('loafers', 'Loafers', 'shoes', 'none', 2, 4),
  dress_shoes: sub('dress_shoes', 'Dress shoes', 'shoes', 'none', 2, 5),
  sandals: sub('sandals', 'Sandals', 'shoes', 'none', 1, 1),
  heels: sub('heels', 'Heels', 'shoes', 'none', 2, 4),
  flats: sub('flats', 'Flats', 'shoes', 'none', 2, 3),

  bag: sub('bag', 'Bag', 'accessory', 'none', 2, 3),
  belt: sub('belt', 'Belt', 'accessory', 'none', 2, 3),
  hat: sub('hat', 'Hat / cap', 'accessory', 'none', 1, 2),
  beanie: sub('beanie', 'Beanie', 'accessory', 'none', 4, 2),
  scarf: sub('scarf', 'Scarf', 'accessory', 'none', 4, 3),
  gloves: sub('gloves', 'Gloves', 'accessory', 'none', 5, 3),
  watch: sub('watch', 'Watch', 'accessory', 'none', 2, 3),
  jewelry: sub('jewelry', 'Jewelry', 'accessory', 'none', 2, 3),
  sunglasses: sub('sunglasses', 'Sunglasses', 'accessory', 'none', 1, 2),
  tie: sub('tie', 'Tie', 'accessory', 'none', 2, 5),
};

export function subcategoriesFor(category: Category): SubcategoryInfo[] {
  return SUBCATEGORIES.map((id) => SUBCATEGORY_INFO[id]).filter((info) => info.category === category);
}

export const PATTERNS = ['solid', 'striped', 'checked', 'floral', 'dotted', 'graphic', 'textured', 'other'] as const;
export type Pattern = (typeof PATTERNS)[number];
export const PATTERN_LABELS: Record<Pattern, string> = {
  solid: 'Solid',
  striped: 'Striped',
  checked: 'Checked',
  floral: 'Floral',
  dotted: 'Dotted',
  graphic: 'Graphic',
  textured: 'Textured',
  other: 'Other',
};

export const MATERIALS = [
  'cotton',
  'denim',
  'wool',
  'knit',
  'linen',
  'silk',
  'leather',
  'suede',
  'synthetic',
  'canvas',
  'other',
] as const;
export type Material = (typeof MATERIALS)[number];
export const MATERIAL_LABELS: Record<Material, string> = {
  cotton: 'Cotton',
  denim: 'Denim',
  wool: 'Wool',
  knit: 'Knit',
  linen: 'Linen',
  silk: 'Silk',
  leather: 'Leather',
  suede: 'Suede',
  synthetic: 'Synthetic',
  canvas: 'Canvas',
  other: 'Other',
};

export const FITS = ['slim', 'regular', 'relaxed', 'oversized'] as const;
export type Fit = (typeof FITS)[number];
export const FIT_LABELS: Record<Fit, string> = {
  slim: 'Slim',
  regular: 'Regular',
  relaxed: 'Relaxed',
  oversized: 'Oversized',
};

export const SEASONS = ['spring', 'summer', 'autumn', 'winter'] as const;
export type Season = (typeof SEASONS)[number];
export const SEASON_LABELS: Record<Season, string> = {
  spring: 'Spring',
  summer: 'Summer',
  autumn: 'Autumn',
  winter: 'Winter',
};

export const FORMALITY_LABELS: Record<1 | 2 | 3 | 4 | 5, string> = {
  1: 'Lounge',
  2: 'Casual',
  3: 'Smart casual',
  4: 'Business',
  5: 'Formal',
};

export const WARMTH_LABELS: Record<1 | 2 | 3 | 4 | 5, string> = {
  1: 'Very light',
  2: 'Light',
  3: 'Medium',
  4: 'Warm',
  5: 'Very warm',
};

export const OCCASIONS = [
  'everyday',
  'work',
  'smart_casual',
  'date',
  'formal',
  'party',
  'active',
  'lounge',
  'travel',
] as const;
export type Occasion = (typeof OCCASIONS)[number];

export interface OccasionInfo {
  id: Occasion;
  label: string;
  /** Short prompt shown in pickers. */
  hint: string;
  /** Inclusive formality window the engine aims for (1 to 5). */
  formality: { min: number; ideal: number; max: number };
}

export const OCCASION_INFO: Record<Occasion, OccasionInfo> = {
  everyday: { id: 'everyday', label: 'Everyday', hint: 'Errands, coffee, a normal day', formality: { min: 1, ideal: 2, max: 3 } },
  work: { id: 'work', label: 'Work', hint: 'Office or client-facing', formality: { min: 3, ideal: 4, max: 5 } },
  smart_casual: { id: 'smart_casual', label: 'Smart casual', hint: 'Dinner, drinks, a nice lunch', formality: { min: 2, ideal: 3, max: 4 } },
  date: { id: 'date', label: 'Date', hint: 'Look like you tried, a little', formality: { min: 2, ideal: 3, max: 4 } },
  formal: { id: 'formal', label: 'Formal', hint: 'Weddings, ceremonies, black tie adjacent', formality: { min: 4, ideal: 5, max: 5 } },
  party: { id: 'party', label: 'Party', hint: 'A night out', formality: { min: 2, ideal: 3, max: 4 } },
  active: { id: 'active', label: 'Active', hint: 'Gym, a run, a hike', formality: { min: 1, ideal: 1, max: 2 } },
  lounge: { id: 'lounge', label: 'Lounge', hint: 'Home, comfort first', formality: { min: 1, ideal: 1, max: 2 } },
  travel: { id: 'travel', label: 'Travel', hint: 'Comfortable and presentable', formality: { min: 1, ideal: 2, max: 3 } },
};

export const VIBES = [
  'minimal',
  'classic',
  'streetwear',
  'sporty',
  'preppy',
  'workwear',
  'edgy',
  'bohemian',
  'romantic',
] as const;
export type Vibe = (typeof VIBES)[number];
export const VIBE_LABELS: Record<Vibe, string> = {
  minimal: 'Minimal',
  classic: 'Classic',
  streetwear: 'Streetwear',
  sporty: 'Sporty',
  preppy: 'Preppy',
  workwear: 'Workwear',
  edgy: 'Edgy',
  bohemian: 'Bohemian',
  romantic: 'Romantic',
};

export const GOALS = ['save_time', 'look_sharper', 'wear_more', 'shop_smarter', 'find_style'] as const;
export type Goal = (typeof GOALS)[number];
export const GOAL_LABELS: Record<Goal, string> = {
  save_time: 'Get dressed faster',
  look_sharper: 'Look more put together',
  wear_more: 'Wear more of what I own',
  shop_smarter: 'Stop buying the wrong things',
  find_style: 'Figure out my style',
};

export const PRESENTATIONS = ['menswear', 'womenswear', 'both'] as const;
export type Presentation = (typeof PRESENTATIONS)[number];
export const PRESENTATION_LABELS: Record<Presentation, string> = {
  menswear: 'Menswear',
  womenswear: 'Womenswear',
  both: 'Both',
};

export const COLOR_SEASONS = [
  'light_spring',
  'true_spring',
  'bright_spring',
  'light_summer',
  'true_summer',
  'soft_summer',
  'soft_autumn',
  'true_autumn',
  'deep_autumn',
  'deep_winter',
  'true_winter',
  'bright_winter',
] as const;
export type ColorSeason = (typeof COLOR_SEASONS)[number];
export const COLOR_SEASON_LABELS: Record<ColorSeason, string> = {
  light_spring: 'Light Spring',
  true_spring: 'True Spring',
  bright_spring: 'Bright Spring',
  light_summer: 'Light Summer',
  true_summer: 'True Summer',
  soft_summer: 'Soft Summer',
  soft_autumn: 'Soft Autumn',
  true_autumn: 'True Autumn',
  deep_autumn: 'Deep Autumn',
  deep_winter: 'Deep Winter',
  true_winter: 'True Winter',
  bright_winter: 'Bright Winter',
};

/** Named reference colours used for manual colour picking and for naming arbitrary hex values. */
export const NAMED_COLORS: readonly { name: string; hex: string }[] = [
  { name: 'Black', hex: '#111111' },
  { name: 'Charcoal', hex: '#36383D' },
  { name: 'Grey', hex: '#8A8D91' },
  { name: 'Light grey', hex: '#C9CBCE' },
  { name: 'White', hex: '#FAFAFA' },
  { name: 'Cream', hex: '#F1E9D8' },
  { name: 'Beige', hex: '#D8C3A5' },
  { name: 'Tan', hex: '#B98E62' },
  { name: 'Camel', hex: '#C19A6B' },
  { name: 'Brown', hex: '#6B4226' },
  { name: 'Burgundy', hex: '#6D1A2D' },
  { name: 'Red', hex: '#C62828' },
  { name: 'Rust', hex: '#B4532A' },
  { name: 'Orange', hex: '#E8792B' },
  { name: 'Mustard', hex: '#D4A017' },
  { name: 'Yellow', hex: '#F2D13D' },
  { name: 'Olive', hex: '#6B6B2D' },
  { name: 'Green', hex: '#2E7D4F' },
  { name: 'Forest', hex: '#1F4D3A' },
  { name: 'Sage', hex: '#9CAF94' },
  { name: 'Teal', hex: '#1F7A7A' },
  { name: 'Light blue', hex: '#A9C8E8' },
  { name: 'Blue', hex: '#2F5DA8' },
  { name: 'Denim', hex: '#4A6A8F' },
  { name: 'Navy', hex: '#1B2A49' },
  { name: 'Purple', hex: '#6A3F8E' },
  { name: 'Lavender', hex: '#B9A6D9' },
  { name: 'Pink', hex: '#E8A0B4' },
  { name: 'Blush', hex: '#EBCFC6' },
];
