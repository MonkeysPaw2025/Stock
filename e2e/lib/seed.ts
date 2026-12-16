/**
 * Seeded app state: what is in the browser's storage before the app boots.
 *
 * A seed is built from the app's own pieces so it cannot drift from what the stores accept: the
 * sample wardrobe from `@/shared/demo`, the storage keys and blob version the stores persist
 * with, and the very functions the stores hydrate through (`salvageWardrobe`, `salvageProfile`,
 * `salvageChat`). `buildSeed` runs every seed through those functions and throws when they would
 * drop or change anything, so a bad seed fails here with a reason instead of quietly booting an
 * app with half its data.
 *
 * Pieces are referred to by name ("White crew tee") and get readable ids (`g-white-crew-tee`).
 * Days are relative to `today`, so a seed always has history behind it and plans ahead of it.
 */
import type { z } from 'zod';

import { DEMO_GARMENTS } from '@/shared/demo';
import {
  DEFAULT_SETTINGS,
  DEFAULT_STYLE_PROFILE,
  GarmentSchema,
  OutfitSchema,
  PlanEntrySchema,
  SCHEMA_VERSION,
  WearLogSchema,
} from '@/shared/domain';
import type {
  ColorProfile,
  DayKey,
  Garment,
  GarmentAttributes,
  GarmentSource,
  LocationSetting,
  Outfit,
  OutfitSource,
  PlanEntry,
  Settings,
  StyleProfile,
  WearLog,
} from '@/shared/domain';
import { NAMED_COLORS, PATTERNS, SUBCATEGORIES, SUBCATEGORY_INFO } from '@/shared/taxonomy';
import type { Category, Occasion } from '@/shared/taxonomy';
import { IMAGE_DATABASE, makeIdbImageRef } from '@/services/imageRefs';
import { STORAGE_KEYS } from '@/state/persistence';
import { salvageChat, salvageProfile, salvageWardrobe } from '@/state/salvage';
import { ChatMessageSchema } from '@/state/types';
import type { ChatData, ChatMessage, ProfileData, WardrobeData } from '@/state/types';

import { cutoutPhoto, type GarmentShape } from './photos';

// ---------------------------------------------------------------------------------------------
// Days
// ---------------------------------------------------------------------------------------------

const pad = (value: number): string => String(value).padStart(2, '0');

/** The local calendar day of a date, as the app writes it. */
export function localDayKey(date: Date = new Date()): DayKey {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** The day `days` after (or, when negative, before) `day`. */
export function shiftDay(day: DayKey, days: number): DayKey {
  const [year = 1970, month = 1, date = 1] = day.split('-').map(Number);
  return localDayKey(new Date(year, month - 1, date + days));
}

/** ISO timestamp for a local time on a day. */
function isoAt(day: DayKey, hour: number, minute = 0): string {
  const [year = 1970, month = 1, date = 1] = day.split('-').map(Number);
  return new Date(year, month - 1, date, hour, minute).toISOString();
}

// ---------------------------------------------------------------------------------------------
// Options
// ---------------------------------------------------------------------------------------------

/** One piece of a custom wardrobe: a sample piece by name, optionally changed. */
export interface GarmentSeed {
  /** Name of the sample piece to copy the attributes from, for example `"Navy blazer"`. */
  like: string;
  /** Attributes to change, including `name` (names must stay unique within a seed). */
  attributes?: Partial<GarmentAttributes>;
  /** Defaults to `manual`: a piece the user added, which counts towards the free limit. */
  source?: GarmentSource;
  favorite?: boolean;
  inLaundry?: boolean;
  archived?: boolean;
  /** Give the piece a generated photo: a cutout on a transparent background, stored as the web app stores photos. */
  photo?: boolean;
  brand?: string | null;
  price?: number | null;
  purchasedOn?: DayKey | null;
  notes?: string | null;
}

/**
 * Ready-made wardrobes.
 * - `empty`: nothing.
 * - `single`: one user-added piece. An outfit cannot be built.
 * - `small`: three user-added pieces (a tee, jeans, a blazer): under the four pieces the app wants
 *   before it offers outfits, and without shoes.
 * - `sample`: the 32-piece sample wardrobe, as "Try with sample pieces" loads it (source `demo`,
 *   never counted towards the free limit), lived in a little: a few favourites, one in the laundry,
 *   some prices.
 * - `owned`: user-added pieces only, `ownedCount` of them (default 10, the free limit). A balanced
 *   set from which outfits can be built from six pieces up.
 * - `large`: the sample wardrobe plus 120 user-added pieces across every subcategory.
 */
export type WardrobePreset = 'empty' | 'single' | 'small' | 'sample' | 'owned' | 'large';

/** A saved outfit, by piece names. */
export interface OutfitSeed {
  name: string;
  pieces: readonly string[];
  occasion?: Occasion | null;
  source?: OutfitSource;
  rationale?: string | null;
  favorite?: boolean;
}

/** Something worn on a past day (or today). Give a saved outfit by name, or pieces by name. */
export interface WearSeed {
  /** 0 is today, 1 is yesterday. */
  daysAgo: number;
  outfit?: string;
  pieces?: readonly string[];
  occasion?: Occasion | null;
  rating?: number | null;
  note?: string | null;
}

/** A planned outfit. */
export interface PlanSeed {
  /** 0 is today, 1 is tomorrow. */
  inDays: number;
  outfit: string;
  occasion?: Occasion | null;
  note?: string | null;
}

/** One stored chat message. Outfit cards are given by piece names. */
export interface ChatSeed {
  role: 'user' | 'assistant';
  text: string;
  outfits?: readonly { name: string; pieces: readonly string[]; rationale: string }[];
  source?: 'ai' | 'local';
  status?: 'done' | 'streaming' | 'error';
}

/**
 * Ready-made conversations.
 * - `none`: no messages.
 * - `short`: two exchanges, one answered on the device with an outfit card, one by the AI.
 * - `failed`: `short` plus a question whose answer failed (status `error`), for the retry state.
 * - `long`: sixty messages, for scrolling.
 */
export type ChatPreset = 'none' | 'short' | 'failed' | 'long';

export interface SeedOptions {
  /** Store nothing at all: a first launch. Every other option is then ignored. */
  blank?: boolean;
  /** The day the seed is built around. Defaults to the local day of this machine. */
  today?: DayKey;
  /** Onboarding finished. Default true. */
  onboarded?: boolean;
  /** Pro entitlement. Default false. */
  pro?: boolean;
  /** The user has agreed to send photos and wardrobe details to the AI server. Default false. */
  aiConsent?: boolean;
  units?: Settings['units'];
  /** The app's own theme setting. Default `system`, which follows the browser's colour scheme. */
  theme?: Settings['themeMode'];
  /**
   * Weather location. `manual` is a saved place (Lisbon), `device` asks the browser for its
   * position, `off` turns weather off. Default `off`, as on a fresh install.
   */
  location?: LocationSetting['mode'] | LocationSetting;
  haptics?: boolean;
  dailyReminder?: Partial<Settings['dailyReminder']>;
  /** Style profile fields to change. */
  profile?: Partial<Omit<StyleProfile, 'colorProfile'>>;
  /** A finished colour analysis: from the quiz, from the AI, or none (the default). */
  colorProfile?: 'quiz' | 'ai' | null;
  wardrobe?: WardrobePreset | readonly (string | GarmentSeed)[];
  /** Size of the `owned` wardrobe. Default 10. At most 32. */
  ownedCount?: number;
  /** Changes to pieces of the chosen wardrobe, by piece name. */
  patch?: Readonly<Record<string, Partial<Omit<Garment, 'id'>>>>;
  /** Give the first N pieces of the wardrobe a generated photo (a cutout on a transparent background). Default 0. */
  photos?: number;
  /** Saved outfits: the first N ready-made ones the wardrobe can dress, or your own. Default none. */
  outfits?: number | readonly OutfitSeed[];
  /** Wear history: one entry on most of the past N days, or your own entries. Default none. */
  wear?: number | readonly WearSeed[];
  /** Plans: one for each of the next N days starting tomorrow, or your own. Needs saved outfits. */
  plans?: number | readonly PlanSeed[];
  chat?: ChatPreset | readonly ChatSeed[];
}

/** A photo to put into the browser's image store before the app boots. */
export interface SeedImage {
  /** Key in the image store. The garment's `imageRef` is `stock-idb:<key>`. */
  key: string;
  mediaType: string;
  base64: string;
}

/** Everything `openApp` needs to put the browser into a known state, plus the data for assertions. */
export interface Seed {
  readonly today: DayKey;
  /** `localStorage` entries, exactly as the stores persist them. Empty for a blank seed. */
  readonly storage: Readonly<Record<string, string>>;
  readonly images: readonly SeedImage[];
  readonly profile: ProfileData;
  readonly wardrobe: WardrobeData;
  readonly chat: ChatData;
  /** The seeded piece with this name. Throws when there is none. */
  garment(name: string): Garment;
  /** The seeded outfit with this name. Throws when there is none. */
  outfit(name: string): Outfit;
}

/** Thrown when a seed is not something the stores would load unchanged. */
export class SeedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SeedError';
  }
}

/** Where the web image store keeps photos: the app's own constant, so a seeded photo lands where the app looks. */
export { IMAGE_DATABASE };

// ---------------------------------------------------------------------------------------------
// Ready-made content
// ---------------------------------------------------------------------------------------------

/** The saved place used by `location: 'manual'`. */
export const MANUAL_LOCATION: LocationSetting = {
  mode: 'manual',
  name: 'Lisbon, Portugal',
  latitude: 38.72,
  longitude: -9.14,
};

/** Order in which the `owned` wardrobe grows: every prefix from six pieces up can dress an outfit. */
const OWNED_ORDER = [
  'White crew tee',
  'Dark indigo jeans',
  'White leather sneakers',
  'Light blue Oxford shirt',
  'Beige chinos',
  'Navy blazer',
  'Grey merino sweater',
  'Brown suede chelsea boots',
  'Camel wool coat',
  'Brown leather belt',
] as const;

const SMALL_WARDROBE = ['White crew tee', 'Dark indigo jeans', 'Navy blazer'] as const;

/** Ready-made saved outfits, in the order `outfits: N` takes them. All are dressed from the sample wardrobe. */
export const SAMPLE_OUTFITS: readonly OutfitSeed[] = [
  {
    name: 'Weekend denim',
    pieces: ['White crew tee', 'Dark indigo jeans', 'White leather sneakers'],
    occasion: 'everyday',
    source: 'engine',
    rationale: 'A white tee and dark denim, with clean sneakers to keep it light.',
    favorite: true,
  },
  {
    name: 'Office blue',
    pieces: ['Light blue Oxford shirt', 'Beige chinos', 'Navy blazer', 'Brown suede chelsea boots'],
    occasion: 'work',
    source: 'manual',
    rationale: null,
  },
  {
    name: 'Cold morning',
    pieces: ['Grey merino sweater', 'Dark indigo jeans', 'Camel wool coat', 'Brown suede chelsea boots'],
    occasion: 'everyday',
    source: 'engine',
    rationale: 'Grey and camel over indigo: warm layers in one quiet palette.',
  },
  {
    name: 'Dinner out',
    pieces: ['Black turtleneck', 'Charcoal wool trousers', 'Black leather jacket', 'Brown penny loafers'],
    occasion: 'date',
    source: 'ai',
    rationale: 'Dark and close-fitting, with the loafers to warm it up.',
    favorite: true,
  },
  {
    name: 'Gym run',
    pieces: ['Black crew tee', 'Black joggers', 'Black running shoes'],
    occasion: 'active',
    source: 'manual',
    rationale: null,
  },
  {
    name: 'Summer errands',
    pieces: ['Olive polo', 'Khaki shorts', 'White leather sneakers', 'Navy cap'],
    occasion: 'everyday',
    source: 'engine',
    rationale: 'Olive and khaki stay cool, and the cap picks up nothing but shade.',
  },
];

const SAMPLE_DETAILS: Readonly<Record<string, Partial<Garment>>> = {
  'White leather sneakers': { favorite: true, brand: 'Common Thread', price: 95, purchasedOn: '2025-03-14' },
  'Navy blazer': { favorite: true, brand: 'Harlan & Co', price: 240 },
  'Dark indigo jeans': { favorite: true, price: 110 },
  'Camel wool coat': { price: 320, notes: 'Dry clean only.' },
  'Black crew tee': { inLaundry: true },
};

const QUIZ_PALETTE = [
  'Navy',
  'White',
  'Burgundy',
  'Forest',
  'Charcoal',
  'Teal',
  'Purple',
  'Light grey',
] as const;
const AI_PALETTE = ['Cream', 'Camel', 'Rust', 'Olive', 'Forest', 'Mustard', 'Brown', 'Teal'] as const;

const named = (name: string): { hex: string; name: string } => {
  const color = NAMED_COLORS.find((candidate) => candidate.name === name);
  if (!color) throw new SeedError(`"${name}" is not a named colour.`);
  return { hex: color.hex, name: color.name };
};

function colorProfileFor(kind: 'quiz' | 'ai', today: DayKey): ColorProfile {
  return kind === 'quiz'
    ? {
        season: 'true_winter',
        undertone: 'cool',
        depth: 'deep',
        chroma: 'clear',
        palette: QUIZ_PALETTE.map(named),
        avoid: [named('Mustard'), named('Orange')],
        summary: 'Cool, clear colours with strong contrast suit you best.',
        source: 'quiz',
        analyzedAt: isoAt(shiftDay(today, -12), 19),
      }
    : {
        season: 'true_autumn',
        undertone: 'warm',
        depth: 'medium',
        chroma: 'soft',
        palette: AI_PALETTE.map(named),
        avoid: [named('Pink'), named('Lavender')],
        summary: 'Warm, earthy colours with a soft edge suit you best.',
        source: 'ai',
        analyzedAt: isoAt(shiftDay(today, -5), 20),
      };
}

const CHAT_SHORT: readonly ChatSeed[] = [
  { role: 'user', text: 'What should I wear tomorrow?' },
  {
    role: 'assistant',
    text: 'Tomorrow looks like a normal day, so keep it easy. This one is hard to get wrong.',
    outfits: [
      {
        name: 'Weekend denim',
        pieces: ['White crew tee', 'Dark indigo jeans', 'White leather sneakers'],
        rationale: 'A white tee and dark denim, with clean sneakers to keep it light.',
      },
    ],
    source: 'local',
  },
  { role: 'user', text: 'And if it gets cold in the evening?' },
  {
    role: 'assistant',
    text: 'Take the camel coat. It sits well over the tee and the denim, and it is the warmest thing you own.',
    source: 'ai',
  },
];

const CHAT_FAILED: readonly ChatSeed[] = [
  ...CHAT_SHORT,
  { role: 'user', text: 'What goes with the olive field jacket?' },
  { role: 'assistant', text: '', source: 'ai', status: 'error' },
];

const CHAT_LONG: readonly ChatSeed[] = Array.from({ length: 30 }, (_unused, index): ChatSeed[] => [
  { role: 'user', text: `Question ${index + 1}: what would you pair with piece number ${index + 1}?` },
  {
    role: 'assistant',
    text: `Answer ${index + 1}: start from the trousers and keep the top plain. Dark shoes finish it.`,
    source: index % 3 === 0 ? 'ai' : 'local',
  },
]).flat();

// ---------------------------------------------------------------------------------------------
// Building blocks
// ---------------------------------------------------------------------------------------------

const slug = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);

function demoAttributes(name: string): GarmentAttributes {
  const found = DEMO_GARMENTS.find((garment) => garment.name === name);
  if (!found) {
    throw new SeedError(
      `"${name}" is not a piece of the sample wardrobe. Names are those in src/shared/demo.ts, for example "${DEMO_GARMENTS[0]?.name}".`,
    );
  }
  return found;
}

function makeGarment(seed: GarmentSeed, createdAt: string): Garment {
  const attributes = { ...demoAttributes(seed.like), ...seed.attributes };
  return {
    ...attributes,
    id: `g-${slug(attributes.name)}`,
    imageRef: null,
    brand: seed.brand ?? null,
    price: seed.price ?? null,
    purchasedOn: seed.purchasedOn ?? null,
    notes: seed.notes ?? null,
    favorite: seed.favorite ?? false,
    inLaundry: seed.inLaundry ?? false,
    archived: seed.archived ?? false,
    source: seed.source ?? 'manual',
    createdAt,
    updatedAt: createdAt,
  };
}

/** 120 extra pieces for the `large` wardrobe: every subcategory, cycling through the named colours. */
function generatedPieces(createdAt: string): Garment[] {
  const pieces: Garment[] = [];
  const taken = new Set<string>(DEMO_GARMENTS.map((garment) => garment.name));
  for (let index = 0; index < 120; index += 1) {
    const subcategory = SUBCATEGORIES[index % SUBCATEGORIES.length] ?? 'tshirt';
    const info = SUBCATEGORY_INFO[subcategory];
    const color = NAMED_COLORS[(index * 7 + 3) % NAMED_COLORS.length] ?? { name: 'Navy', hex: '#1B2A49' };
    const label = info.label.split(' / ')[0]?.toLowerCase() ?? subcategory;
    let name = `${color.name} ${label}`;
    for (let copy = 2; taken.has(name); copy += 1) name = `${color.name} ${label} ${copy}`;
    taken.add(name);
    pieces.push({
      name,
      category: info.category,
      subcategory,
      colors: [{ hex: color.hex, name: color.name }],
      pattern: PATTERNS[index % 5 === 0 ? (index / 5) % PATTERNS.length : 0] ?? 'solid',
      material: 'cotton',
      formality: info.defaultFormality,
      warmth: info.defaultWarmth,
      seasons: ['spring', 'summer', 'autumn', 'winter'],
      waterproof: false,
      fit: 'regular',
      id: `g-${slug(name)}`,
      imageRef: null,
      brand: null,
      price: index % 4 === 0 ? 20 + ((index * 13) % 180) : null,
      purchasedOn: null,
      notes: null,
      favorite: index % 11 === 0,
      inLaundry: index % 17 === 5,
      archived: index % 23 === 7,
      source: 'manual',
      createdAt,
      updatedAt: createdAt,
    });
  }
  return pieces;
}

function buildGarments(options: SeedOptions, today: DayKey): Garment[] {
  const createdAt = isoAt(shiftDay(today, -45), 10);
  const choice = options.wardrobe ?? 'empty';
  const user = (names: readonly string[]): Garment[] =>
    names.map((name) => makeGarment({ like: name }, createdAt));

  if (typeof choice !== 'string') {
    return choice.map((entry) => makeGarment(typeof entry === 'string' ? { like: entry } : entry, createdAt));
  }
  switch (choice) {
    case 'empty':
      return [];
    case 'single':
      return user(SMALL_WARDROBE.slice(0, 1));
    case 'small':
      return user(SMALL_WARDROBE);
    case 'owned': {
      const count = options.ownedCount ?? 10;
      const order = [
        ...OWNED_ORDER,
        ...DEMO_GARMENTS.map((garment) => garment.name).filter(
          (name) => !(OWNED_ORDER as readonly string[]).includes(name),
        ),
      ];
      if (!Number.isInteger(count) || count < 0 || count > order.length) {
        throw new SeedError(`ownedCount must be a whole number from 0 to ${order.length}.`);
      }
      return user(order.slice(0, count));
    }
    case 'sample':
    case 'large': {
      const sample = DEMO_GARMENTS.map((garment) =>
        makeGarment({ like: garment.name, source: 'demo', ...SAMPLE_DETAILS[garment.name] }, createdAt),
      );
      return choice === 'sample' ? sample : [...sample, ...generatedPieces(isoAt(shiftDay(today, -30), 11))];
    }
  }
}

const SHAPE_FOR_CATEGORY: Readonly<Record<Category, GarmentShape>> = {
  top: 'tee',
  outerwear: 'tee',
  bottom: 'trousers',
  onepiece: 'dress',
  shoes: 'shoes',
  accessory: 'shoes',
};

async function attachPhoto(garment: Garment): Promise<{ garment: Garment; image: SeedImage | null }> {
  const key = `seed-${garment.id}`.slice(0, 64);
  const photo = await cutoutPhoto({
    shape: SHAPE_FOR_CATEGORY[garment.category],
    color: garment.colors[0]?.hex ?? '#1B2A49',
  });
  return {
    garment: { ...garment, imageRef: makeIdbImageRef(key) },
    image: { key, mediaType: photo.mimeType, base64: photo.buffer.toString('base64') },
  };
}

interface Lookup {
  garmentId(name: string): string;
  outfit(name: string): Outfit;
}

function buildOutfits(
  seeds: readonly OutfitSeed[],
  garmentId: (name: string) => string,
  today: DayKey,
): Outfit[] {
  return seeds.map((seed, index) => {
    const createdAt = isoAt(shiftDay(today, -21 + index), 8, 30);
    return {
      id: `o-${slug(seed.name)}`,
      name: seed.name,
      itemIds: seed.pieces.map(garmentId),
      occasion: seed.occasion ?? null,
      source: seed.source ?? 'manual',
      rationale: seed.rationale ?? null,
      favorite: seed.favorite ?? false,
      createdAt,
      updatedAt: createdAt,
    };
  });
}

function readyMadeOutfits(count: number, garments: readonly Garment[]): OutfitSeed[] {
  const names = new Set(garments.map((garment) => garment.name));
  const possible = SAMPLE_OUTFITS.filter((outfit) => outfit.pieces.every((piece) => names.has(piece)));
  if (!Number.isInteger(count) || count < 0 || count > possible.length) {
    throw new SeedError(
      `outfits: ${count} was asked for, but this wardrobe can dress ${possible.length} of the ready-made outfits` +
        ` (${possible.map((outfit) => outfit.name).join(', ') || 'none'}). Ask for fewer, or pass your own outfits.`,
    );
  }
  return possible.slice(0, count);
}

const RATINGS = [4, 5, null, 3, 5, 4, null] as const;

/** One entry on most of the past `days` days: every fifth day is skipped, as real history has gaps. */
function readyMadeWear(days: number, outfits: readonly Outfit[], garments: readonly Garment[]): WearSeed[] {
  if (!Number.isInteger(days) || days < 0 || days > 400) throw new SeedError('wear must be 0 to 400 days.');
  if (days > 0 && garments.length === 0) throw new SeedError('wear history needs a wardrobe.');
  const byCategory = (category: Category): Garment[] =>
    garments.filter((garment) => garment.category === category && !garment.archived);
  const tops = byCategory('top');
  const bottoms = byCategory('bottom');
  const shoes = byCategory('shoes');
  const entries: WearSeed[] = [];
  for (let daysAgo = 1; daysAgo <= days; daysAgo += 1) {
    if (daysAgo % 5 === 0) continue;
    const rating = RATINGS[daysAgo % RATINGS.length] ?? null;
    const outfit = outfits.length > 0 ? outfits[daysAgo % outfits.length] : undefined;
    if (outfit) {
      entries.push({ daysAgo, outfit: outfit.name, occasion: outfit.occasion, rating });
      continue;
    }
    const pieces = [
      tops[daysAgo % (tops.length || 1)],
      bottoms[daysAgo % (bottoms.length || 1)],
      shoes[daysAgo % (shoes.length || 1)],
    ]
      .filter((garment): garment is Garment => garment !== undefined)
      .map((garment) => garment.name);
    entries.push({ daysAgo, pieces: pieces.length > 0 ? pieces : [garments[0]?.name ?? ''], rating });
  }
  return entries;
}

function buildWearLogs(seeds: readonly WearSeed[], lookup: Lookup, today: DayKey): WearLog[] {
  return seeds.map((seed, index) => {
    const date = shiftDay(today, -seed.daysAgo);
    const outfit = seed.outfit === undefined ? null : lookup.outfit(seed.outfit);
    const itemIds = seed.pieces ? seed.pieces.map(lookup.garmentId) : (outfit?.itemIds ?? []);
    if (itemIds.length === 0)
      throw new SeedError(`The wear entry ${seed.daysAgo} days ago names no outfit and no pieces.`);
    return {
      id: `w-${date}-${index + 1}`,
      date,
      itemIds,
      outfitId: outfit?.id ?? null,
      occasion: seed.occasion ?? outfit?.occasion ?? null,
      rating: seed.rating ?? null,
      note: seed.note ?? null,
      createdAt: isoAt(date, 21),
    };
  });
}

function readyMadePlans(days: number, outfits: readonly Outfit[]): PlanSeed[] {
  if (!Number.isInteger(days) || days < 0 || days > 60) throw new SeedError('plans must be 0 to 60 days.');
  if (days > 0 && outfits.length === 0) throw new SeedError('plans need saved outfits: set `outfits` too.');
  return Array.from({ length: days }, (_unused, index) => {
    const outfit = outfits[index % outfits.length];
    return { inDays: index + 1, outfit: outfit?.name ?? '', occasion: outfit?.occasion ?? null };
  });
}

function buildPlans(seeds: readonly PlanSeed[], lookup: Lookup, today: DayKey): PlanEntry[] {
  const plans = seeds.map((seed): PlanEntry => {
    const date = shiftDay(today, seed.inDays);
    return {
      id: `p-${date}`,
      date,
      outfitId: lookup.outfit(seed.outfit).id,
      occasion: seed.occasion ?? null,
      note: seed.note ?? null,
      createdAt: isoAt(shiftDay(today, -1), 18),
    };
  });
  // The store keeps plans sorted by day.
  return plans.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

function buildChat(seeds: readonly ChatSeed[], lookup: Lookup): ChatMessage[] {
  const start = Date.now() - seeds.length * 60_000;
  return seeds.map((seed, index) => ({
    id: `m-${String(index + 1).padStart(3, '0')}`,
    role: seed.role,
    text: seed.text,
    outfits: (seed.outfits ?? []).map((outfit) => ({
      name: outfit.name,
      itemIds: outfit.pieces.map(lookup.garmentId),
      rationale: outfit.rationale,
    })),
    source: seed.source ?? 'local',
    createdAt: new Date(start + index * 60_000).toISOString(),
    status: seed.status ?? 'done',
  }));
}

// ---------------------------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------------------------

function firstProblem(schema: z.ZodType, records: readonly unknown[], label: string): string | null {
  for (const [index, record] of records.entries()) {
    const parsed = schema.safeParse(record);
    if (parsed.success) continue;
    const issue = parsed.error.issues[0];
    return `${label}[${index}]${issue ? `.${issue.path.join('.')}: ${issue.message}` : ' is invalid'}`;
  }
  return null;
}

/**
 * Runs seeded data through the functions the stores hydrate with and insists that it comes back
 * whole and unchanged.
 */
function assertStoresAccept(profile: ProfileData, wardrobe: WardrobeData, chat: ChatData): void {
  const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

  const loadedWardrobe = salvageWardrobe(JSON.parse(JSON.stringify(wardrobe)));
  if (loadedWardrobe.dropped > 0 || !same(loadedWardrobe.data, wardrobe)) {
    const problem =
      firstProblem(GarmentSchema, wardrobe.garments, 'garments') ??
      firstProblem(OutfitSchema, wardrobe.outfits, 'outfits') ??
      firstProblem(WearLogSchema, wardrobe.wearLogs, 'wearLogs') ??
      firstProblem(PlanEntrySchema, wardrobe.plans, 'plans') ??
      'a record is duplicated, or points at a piece or an outfit that is not in the seed (an outfit needs two pieces, a day has one plan)';
    throw new SeedError(
      `The wardrobe store would not load this seed as it is (${loadedWardrobe.dropped} record(s) dropped): ${problem}.`,
    );
  }

  const loadedProfile = salvageProfile(JSON.parse(JSON.stringify(profile)));
  if (loadedProfile.dropped > 0 || !same(loadedProfile.data, profile)) {
    throw new SeedError(
      `The profile store would not load this seed as it is (${loadedProfile.dropped} field(s) dropped). Check profile and settings values against src/shared/domain.ts.`,
    );
  }

  const loadedChat = salvageChat(JSON.parse(JSON.stringify(chat)));
  // A message that was still streaming comes back as failed: that is the store's rule, not a rejection.
  const expectedChat = {
    messages: chat.messages.map((message) =>
      message.status === 'streaming' ? { ...message, status: 'error' as const } : message,
    ),
  };
  if (loadedChat.dropped > 0 || !same(loadedChat.data, expectedChat)) {
    const problem =
      firstProblem(ChatMessageSchema, chat.messages, 'messages') ?? 'too many messages, or a repeated id';
    throw new SeedError(
      `The chat store would not load this seed as it is (${loadedChat.dropped} message(s) dropped): ${problem}.`,
    );
  }
}

// ---------------------------------------------------------------------------------------------
// buildSeed
// ---------------------------------------------------------------------------------------------

const persisted = (state: unknown): string => JSON.stringify({ state, version: SCHEMA_VERSION });

function finish(
  today: DayKey,
  storage: Record<string, string>,
  images: SeedImage[],
  profile: ProfileData,
  wardrobe: WardrobeData,
  chat: ChatData,
): Seed {
  return {
    today,
    storage,
    images,
    profile,
    wardrobe,
    chat,
    garment(name) {
      const found = wardrobe.garments.find((garment) => garment.name === name);
      if (!found) throw new SeedError(`This seed has no piece called "${name}".`);
      return found;
    },
    outfit(name) {
      const found = wardrobe.outfits.find((outfit) => outfit.name === name);
      if (!found) throw new SeedError(`This seed has no outfit called "${name}".`);
      return found;
    },
  };
}

/**
 * Builds a seed from options. Everything not given takes the value of a fresh install that has
 * finished onboarding: free, no consent, weather off, empty wardrobe, no chat.
 *
 * @throws SeedError when the options name something that does not exist, or the result is not
 * something the app's stores would load unchanged.
 */
export async function buildSeed(options: SeedOptions = {}): Promise<Seed> {
  const today = options.today ?? localDayKey();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(today)) throw new SeedError(`today must be YYYY-MM-DD, got "${today}".`);

  const defaults: ProfileData = {
    profile: DEFAULT_STYLE_PROFILE,
    settings: DEFAULT_SETTINGS,
    onboardingCompleted: false,
    isPro: false,
  };
  const empty: WardrobeData = { garments: [], outfits: [], wearLogs: [], plans: [] };
  if (options.blank) return finish(today, {}, [], defaults, empty, { messages: [] });

  // Wardrobe
  let garments = buildGarments(options, today);
  for (const [name, patch] of Object.entries(options.patch ?? {})) {
    const index = garments.findIndex((garment) => garment.name === name);
    if (index < 0) throw new SeedError(`patch names "${name}", which is not in this wardrobe.`);
    const current = garments[index];
    if (current) garments[index] = { ...current, ...patch };
  }
  const names = garments.map((garment) => garment.name);
  const repeated = names.find((name, index) => names.indexOf(name) !== index);
  if (repeated !== undefined)
    throw new SeedError(`Two pieces are called "${repeated}". Give one another name.`);

  const photoCount = options.photos ?? 0;
  if (!Number.isInteger(photoCount) || photoCount < 0 || photoCount > garments.length) {
    throw new SeedError(
      `photos must be a whole number from 0 to the size of the wardrobe (${garments.length}).`,
    );
  }
  // Pieces of a custom wardrobe can also ask for a photo one by one.
  const askedByName = new Set(
    typeof options.wardrobe === 'object'
      ? options.wardrobe.flatMap((entry) =>
          typeof entry !== 'string' && entry.photo === true ? [entry.attributes?.name ?? entry.like] : [],
        )
      : [],
  );
  const photographed = await Promise.all(
    garments.map((garment, index) =>
      index < photoCount || askedByName.has(garment.name) ? attachPhoto(garment) : { garment, image: null },
    ),
  );
  garments = photographed.map((entry) => entry.garment);
  const images = photographed.flatMap((entry) => entry.image ?? []);

  const garmentId = (name: string): string => {
    const found = garments.find((garment) => garment.name === name);
    if (!found) throw new SeedError(`"${name}" is not a piece of this seed's wardrobe.`);
    return found.id;
  };

  const outfitSeeds =
    typeof options.outfits === 'number'
      ? readyMadeOutfits(options.outfits, garments)
      : (options.outfits ?? []);
  const outfits = buildOutfits(outfitSeeds, garmentId, today);
  const lookup: Lookup = {
    garmentId,
    outfit(name) {
      const found = outfits.find((outfit) => outfit.name === name);
      if (!found) throw new SeedError(`"${name}" is not a saved outfit of this seed.`);
      return found;
    },
  };

  const wearSeeds =
    typeof options.wear === 'number' ? readyMadeWear(options.wear, outfits, garments) : (options.wear ?? []);
  const planSeeds =
    typeof options.plans === 'number' ? readyMadePlans(options.plans, outfits) : (options.plans ?? []);
  const wardrobe: WardrobeData = {
    garments,
    outfits,
    wearLogs: buildWearLogs(wearSeeds, lookup, today),
    plans: buildPlans(planSeeds, lookup, today),
  };

  // Profile and settings
  const location: LocationSetting =
    typeof options.location === 'object'
      ? options.location
      : options.location === 'manual'
        ? MANUAL_LOCATION
        : { ...DEFAULT_SETTINGS.location, mode: options.location ?? 'off' };
  const profile: ProfileData = {
    profile: {
      ...DEFAULT_STYLE_PROFILE,
      ...options.profile,
      colorProfile: options.colorProfile ? colorProfileFor(options.colorProfile, today) : null,
    },
    settings: {
      ...DEFAULT_SETTINGS,
      units: options.units ?? DEFAULT_SETTINGS.units,
      themeMode: options.theme ?? DEFAULT_SETTINGS.themeMode,
      location,
      dailyReminder: { ...DEFAULT_SETTINGS.dailyReminder, ...options.dailyReminder },
      haptics: options.haptics ?? DEFAULT_SETTINGS.haptics,
      aiConsent: options.aiConsent ?? false,
    },
    onboardingCompleted: options.onboarded ?? true,
    isPro: options.pro ?? false,
  };

  // Chat
  const chatChoice = options.chat ?? 'none';
  const chatSeeds =
    typeof chatChoice !== 'string'
      ? chatChoice
      : chatChoice === 'short'
        ? CHAT_SHORT
        : chatChoice === 'failed'
          ? CHAT_FAILED
          : chatChoice === 'long'
            ? CHAT_LONG
            : [];
  const chat: ChatData = { messages: buildChat(chatSeeds, lookup) };

  assertStoresAccept(profile, wardrobe, chat);

  const storage: Record<string, string> = {
    [STORAGE_KEYS.profile]: persisted(profile),
    [STORAGE_KEYS.wardrobe]: persisted(wardrobe),
    [STORAGE_KEYS.chat]: persisted(chat),
  };
  return finish(today, storage, images, profile, wardrobe, chat);
}

// ---------------------------------------------------------------------------------------------
// Presets
// ---------------------------------------------------------------------------------------------

/** A style profile for someone who has been through onboarding. */
const ONBOARDED_PROFILE: SeedOptions['profile'] = {
  displayName: 'Sam',
  vibes: ['minimal', 'classic'],
  goals: ['save_time', 'wear_more'],
  likedColors: ['#1B2A49', '#FAFAFA'],
};

/**
 * Named starting points. Each is a plain `SeedOptions`; `seed(name, overrides)` merges overrides
 * on top.
 * - `fresh`: nothing stored. First launch, lands on onboarding. With overrides it becomes a stored
 *   profile that has not finished onboarding.
 * - `empty`: onboarded, nothing in the wardrobe.
 * - `single`, `small`: onboarded with one or three user-added pieces (see `WardrobePreset`).
 * - `sample`: onboarded with the sample wardrobe, four saved outfits, two weeks of wear history,
 *   plans for the next three days and a saved weather location. Free, no AI consent.
 * - `atLimit`: onboarded and free with exactly ten user-added pieces (the free limit), two saved
 *   outfits, a week of history.
 * - `pro`: `sample`, with Pro and AI consent: every AI feature is ready.
 * - `large`: Pro with 152 pieces, six saved outfits, sixty days of history, a week of plans and a
 *   long conversation.
 */
export const SEED_PRESETS = {
  fresh: { blank: true, onboarded: false },
  empty: { profile: ONBOARDED_PROFILE, location: 'manual' },
  single: { profile: ONBOARDED_PROFILE, location: 'manual', wardrobe: 'single' },
  small: { profile: ONBOARDED_PROFILE, location: 'manual', wardrobe: 'small' },
  sample: {
    profile: ONBOARDED_PROFILE,
    location: 'manual',
    wardrobe: 'sample',
    outfits: 4,
    wear: 14,
    plans: 3,
  },
  atLimit: {
    profile: ONBOARDED_PROFILE,
    location: 'manual',
    wardrobe: 'owned',
    ownedCount: 10,
    outfits: 2,
    wear: 7,
  },
  pro: {
    profile: ONBOARDED_PROFILE,
    location: 'manual',
    wardrobe: 'sample',
    outfits: 4,
    wear: 14,
    plans: 3,
    pro: true,
    aiConsent: true,
  },
  large: {
    profile: ONBOARDED_PROFILE,
    location: 'manual',
    wardrobe: 'large',
    outfits: 6,
    wear: 60,
    plans: 7,
    chat: 'long',
    pro: true,
    aiConsent: true,
    colorProfile: 'quiz',
  },
} as const satisfies Record<string, SeedOptions>;

export type SeedPresetName = keyof typeof SEED_PRESETS;

/** Builds a preset, with any option overridden: `seed('sample', { theme: 'dark', pro: true })`. */
export function seed(preset: SeedPresetName, overrides: SeedOptions = {}): Promise<Seed> {
  const base: SeedOptions = SEED_PRESETS[preset];
  return buildSeed({
    ...base,
    ...overrides,
    // Overriding anything of a blank preset means the caller wants state after all.
    blank: overrides.blank ?? (Object.keys(overrides).length > 0 ? false : base.blank),
    profile: { ...base.profile, ...overrides.profile },
  });
}
