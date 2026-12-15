/**
 * Fixtures for the engine's unit tests: deterministic garments, weather, contexts and wear logs.
 * Imported by `*.test.ts` files only; not part of the public barrel and never bundled in the app.
 */
import { DEMO_GARMENTS } from '@/shared/demo';
import type {
  Garment,
  GarmentAttributes,
  OutfitContext,
  StyleProfile,
  Weather,
  WearLog,
} from '@/shared/domain';
import { DEFAULT_STYLE_PROFILE } from '@/shared/domain';
import { SUBCATEGORY_INFO, type Occasion, type Subcategory } from '@/shared/taxonomy';

/** Timestamp shared by every fixture garment. */
export const FIXTURE_CREATED_AT = '2026-01-05T09:00:00.000Z';
/** The day most tests treat as "today". A Tuesday. */
export const FIXTURE_TODAY = '2026-12-15';

/** Wraps attributes into a full garment. Fields can be overridden per test. */
export function makeGarment(
  id: string,
  attributes: GarmentAttributes,
  overrides: Partial<Garment> = {},
): Garment {
  return {
    ...attributes,
    id,
    imageRef: null,
    brand: null,
    price: null,
    purchasedOn: null,
    notes: null,
    favorite: false,
    inLaundry: false,
    archived: false,
    source: 'demo',
    createdAt: FIXTURE_CREATED_AT,
    updatedAt: FIXTURE_CREATED_AT,
    ...overrides,
  };
}

/** Builds attributes from a subcategory's defaults, for garments the demo capsule does not have. */
export function makeAttributes(
  name: string,
  subcategory: Subcategory,
  hex: string,
  colorName: string,
  overrides: Partial<GarmentAttributes> = {},
): GarmentAttributes {
  const info = SUBCATEGORY_INFO[subcategory];
  return {
    name,
    category: info.category,
    subcategory,
    colors: [{ hex, name: colorName }],
    pattern: 'solid',
    material: 'cotton',
    formality: info.defaultFormality,
    warmth: info.defaultWarmth,
    seasons: ['spring', 'summer', 'autumn', 'winter'],
    waterproof: false,
    fit: 'regular',
    ...overrides,
  };
}

/** The demo capsule as garments with ids `demo-01`, `demo-02`, ... in `DEMO_GARMENTS` order. */
export function demoWardrobe(): Garment[] {
  return DEMO_GARMENTS.map((attributes, index) =>
    makeGarment(`demo-${String(index + 1).padStart(2, '0')}`, attributes),
  );
}

/** Finds a garment by exact name. Throws when it is missing so a typo fails loudly. */
export function byName(garments: readonly Garment[], name: string): Garment {
  const found = garments.find((garment) => garment.name === name);
  if (!found) throw new Error(`No fixture garment named "${name}"`);
  return found;
}

/** Looks up several garments by name, in the order given. */
export function pick(garments: readonly Garment[], ...names: string[]): Garment[] {
  return names.map((name) => byName(garments, name));
}

/** A dry, clear day at the given feels-like temperature, with overrides. */
export function makeWeather(feelsLikeC: number, overrides: Partial<Weather> = {}): Weather {
  return {
    temperatureC: feelsLikeC,
    feelsLikeC,
    highC: feelsLikeC + 3,
    lowC: feelsLikeC - 4,
    precipitationProbability: 5,
    precipitationMm: 0,
    windKph: 8,
    condition: 'clear',
    isDay: true,
    locationName: 'Testville',
    fetchedAt: '2026-12-15T07:00:00.000Z',
    ...overrides,
  };
}

/** A rainy day at the given feels-like temperature. */
export function rainyWeather(feelsLikeC: number): Weather {
  return makeWeather(feelsLikeC, { condition: 'rain', precipitationProbability: 90, precipitationMm: 6 });
}

/** An outfit context for {@link FIXTURE_TODAY} unless a date is given. */
export function makeContext(
  occasion: Occasion,
  weather: Weather | null = null,
  date: string = FIXTURE_TODAY,
): OutfitContext {
  return { occasion, weather, date };
}

/** A wear log for a day. */
export function makeWearLog(
  id: string,
  date: string,
  itemIds: string[],
  overrides: Partial<WearLog> = {},
): WearLog {
  return {
    id,
    date,
    itemIds,
    outfitId: null,
    occasion: null,
    rating: null,
    note: null,
    createdAt: `${date}T08:00:00.000Z`,
    ...overrides,
  };
}

/** The default style profile with overrides. */
export function makeProfile(overrides: Partial<StyleProfile> = {}): StyleProfile {
  return { ...DEFAULT_STYLE_PROFILE, ...overrides };
}

/** Garment kinds used to build large synthetic wardrobes, with a realistic category mix. */
const SYNTHETIC_KINDS: readonly Subcategory[] = [
  'tshirt',
  'shirt',
  'longsleeve',
  'polo',
  'sweater',
  'hoodie',
  'cardigan',
  'jeans',
  'trousers',
  'chinos',
  'shorts',
  'skirt',
  'dress',
  'blazer',
  'jacket',
  'coat',
  'raincoat',
  'sneakers',
  'boots',
  'loafers',
  'sandals',
  'belt',
  'watch',
  'scarf',
  'hat',
  'sunglasses',
  'tie',
  'bag',
];

const SYNTHETIC_COLORS: readonly (readonly [string, string])[] = [
  ['#111111', 'Black'],
  ['#FAFAFA', 'White'],
  ['#1B2A49', 'Navy'],
  ['#8A8D91', 'Grey'],
  ['#D8C3A5', 'Beige'],
  ['#6B4226', 'Brown'],
  ['#6B6B2D', 'Olive'],
  ['#A9C8E8', 'Light blue'],
  ['#6D1A2D', 'Burgundy'],
  ['#C62828', 'Red'],
  ['#2E7D4F', 'Green'],
  ['#D4A017', 'Mustard'],
  ['#E8A0B4', 'Pink'],
  ['#6A3F8E', 'Purple'],
];

/**
 * A deterministic wardrobe of `count` garments cycling through kinds and colours, for performance
 * and scale tests. No randomness: garment `i` always has the same attributes.
 */
export function syntheticWardrobe(count: number): Garment[] {
  const garments: Garment[] = [];
  for (let index = 0; index < count; index += 1) {
    const subcategory = SYNTHETIC_KINDS[index % SYNTHETIC_KINDS.length] ?? 'tshirt';
    const [hex, colorName] = SYNTHETIC_COLORS[
      (index * 5 + Math.floor(index / SYNTHETIC_KINDS.length)) % SYNTHETIC_COLORS.length
    ] ?? ['#111111', 'Black'];
    const info = SUBCATEGORY_INFO[subcategory];
    const attributes = makeAttributes(
      `${colorName} ${info.label.toLowerCase()} ${index + 1}`,
      subcategory,
      hex,
      colorName,
      {
        pattern: index % 11 === 0 ? 'striped' : index % 17 === 0 ? 'checked' : 'solid',
        waterproof: subcategory === 'raincoat',
        formality: Math.min(5, Math.max(1, info.defaultFormality + ((index % 3) - 1))),
      },
    );
    garments.push(
      makeGarment(`syn-${String(index + 1).padStart(3, '0')}`, attributes, { favorite: index % 9 === 0 }),
    );
  }
  return garments;
}
