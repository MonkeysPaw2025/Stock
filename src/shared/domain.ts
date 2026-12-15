/**
 * Domain model. Zod schemas are the source of truth; TypeScript types are inferred from them.
 * Shared by the app, the outfit engine and the server. Pure: depends on zod and ./taxonomy only.
 *
 * Conventions
 * - Timestamps are ISO 8601 strings (`new Date().toISOString()`).
 * - A `DayKey` is a local calendar day, `YYYY-MM-DD`.
 * - Absent values are `null`, never `undefined`, so persisted JSON round-trips exactly.
 * - Colours are upper-case `#RRGGBB`.
 */
import { z } from 'zod';

import {
  CATEGORIES,
  COLOR_SEASONS,
  FITS,
  GOALS,
  MATERIALS,
  OCCASIONS,
  PATTERNS,
  PRESENTATIONS,
  SEASONS,
  SUBCATEGORIES,
  VIBES,
} from './taxonomy';

// ---------------------------------------------------------------------------------------------
// Primitives
// ---------------------------------------------------------------------------------------------

export const IdSchema = z.string().min(1).max(64);
export const IsoDateTimeSchema = z.string().min(10).max(40);
export const DayKeySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD');
export type DayKey = z.infer<typeof DayKeySchema>;

export const HexColorSchema = z
  .string()
  .regex(/^#[0-9A-Fa-f]{6}$/, 'Expected #RRGGBB')
  .transform((value) => value.toUpperCase());

/** Integer 1 to 5. Used for formality and warmth. */
export const LevelSchema = z.number().int().min(1).max(5);
export type Level = 1 | 2 | 3 | 4 | 5;

export const CategorySchema = z.enum(CATEGORIES);
export const SubcategorySchema = z.enum(SUBCATEGORIES);
export const PatternSchema = z.enum(PATTERNS);
export const MaterialSchema = z.enum(MATERIALS);
export const FitSchema = z.enum(FITS);
export const SeasonSchema = z.enum(SEASONS);
export const OccasionSchema = z.enum(OCCASIONS);
export const VibeSchema = z.enum(VIBES);
export const GoalSchema = z.enum(GOALS);
export const PresentationSchema = z.enum(PRESENTATIONS);
export const ColorSeasonSchema = z.enum(COLOR_SEASONS);

export const GarmentColorSchema = z.object({
  hex: HexColorSchema,
  name: z.string().min(1).max(32),
});
export type GarmentColor = z.infer<typeof GarmentColorSchema>;

// ---------------------------------------------------------------------------------------------
// Garments
// ---------------------------------------------------------------------------------------------

/**
 * Everything that describes what a garment *is*. Produced by the AI tagger or the manual form,
 * and the only part of a garment that is ever sent to the server.
 */
export const GarmentAttributesSchema = z.object({
  name: z.string().min(1).max(80),
  category: CategorySchema,
  subcategory: SubcategorySchema,
  /** Dominant colour first. One to three entries. */
  colors: z.array(GarmentColorSchema).min(1).max(3),
  pattern: PatternSchema,
  material: MaterialSchema,
  formality: LevelSchema,
  warmth: LevelSchema,
  seasons: z.array(SeasonSchema).min(1).max(4),
  waterproof: z.boolean(),
  fit: FitSchema,
});
export type GarmentAttributes = z.infer<typeof GarmentAttributesSchema>;

export const GarmentSourceSchema = z.enum(['photo', 'manual', 'demo']);
export type GarmentSource = z.infer<typeof GarmentSourceSchema>;

export const GarmentSchema = GarmentAttributesSchema.extend({
  id: IdSchema,
  /**
   * Opaque reference understood by `services/images`. Never render it directly: resolve it with
   * the image service (native file URI, or an IndexedDB key on web). `null` means "no photo",
   * in which case the UI draws a tinted glyph for the subcategory.
   */
  imageRef: z.string().max(2048).nullable(),
  brand: z.string().max(60).nullable(),
  /** Purchase price in the user's own currency. No conversion is ever done. */
  price: z.number().min(0).max(1_000_000).nullable(),
  purchasedOn: DayKeySchema.nullable(),
  notes: z.string().max(500).nullable(),
  favorite: z.boolean(),
  /** Temporarily unavailable. Excluded from outfit generation, still visible in the wardrobe. */
  inLaundry: z.boolean(),
  /** Retired from rotation. Hidden by default, kept for history and stats. */
  archived: z.boolean(),
  source: GarmentSourceSchema,
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type Garment = z.infer<typeof GarmentSchema>;

// ---------------------------------------------------------------------------------------------
// Outfits, wear history, planning
// ---------------------------------------------------------------------------------------------

export const OutfitSourceSchema = z.enum(['engine', 'ai', 'manual']);
export type OutfitSource = z.infer<typeof OutfitSourceSchema>;

export const OutfitSchema = z.object({
  id: IdSchema,
  name: z.string().min(1).max(60),
  /** Garment ids. Order is display order (outer layers first is fine, the UI sorts by slot). */
  itemIds: z.array(IdSchema).min(1).max(10),
  occasion: OccasionSchema.nullable(),
  source: OutfitSourceSchema,
  /** One or two sentences on why the pieces work together. */
  rationale: z.string().max(400).nullable(),
  favorite: z.boolean(),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type Outfit = z.infer<typeof OutfitSchema>;

/** One record of something actually worn on a day. Wear counts are always derived from these. */
export const WearLogSchema = z.object({
  id: IdSchema,
  date: DayKeySchema,
  itemIds: z.array(IdSchema).min(1).max(10),
  outfitId: IdSchema.nullable(),
  occasion: OccasionSchema.nullable(),
  rating: LevelSchema.nullable(),
  note: z.string().max(300).nullable(),
  createdAt: IsoDateTimeSchema,
});
export type WearLog = z.infer<typeof WearLogSchema>;

/** An outfit scheduled for a future (or current) day in the planner. At most one per day. */
export const PlanEntrySchema = z.object({
  id: IdSchema,
  date: DayKeySchema,
  outfitId: IdSchema,
  occasion: OccasionSchema.nullable(),
  note: z.string().max(300).nullable(),
  createdAt: IsoDateTimeSchema,
});
export type PlanEntry = z.infer<typeof PlanEntrySchema>;

// ---------------------------------------------------------------------------------------------
// Weather and outfit context
// ---------------------------------------------------------------------------------------------

export const WeatherConditionSchema = z.enum([
  'clear',
  'partly_cloudy',
  'cloudy',
  'fog',
  'drizzle',
  'rain',
  'snow',
  'storm',
]);
export type WeatherCondition = z.infer<typeof WeatherConditionSchema>;

/** A single day's weather, always metric. Convert for display only. */
export const WeatherSchema = z.object({
  temperatureC: z.number(),
  feelsLikeC: z.number(),
  highC: z.number(),
  lowC: z.number(),
  /** 0 to 100. */
  precipitationProbability: z.number().min(0).max(100),
  precipitationMm: z.number().min(0),
  windKph: z.number().min(0),
  condition: WeatherConditionSchema,
  isDay: z.boolean(),
  locationName: z.string().max(80).nullable(),
  fetchedAt: IsoDateTimeSchema,
});
export type Weather = z.infer<typeof WeatherSchema>;

export const OutfitContextSchema = z.object({
  occasion: OccasionSchema,
  weather: WeatherSchema.nullable(),
  date: DayKeySchema,
});
export type OutfitContext = z.infer<typeof OutfitContextSchema>;

export const OutfitVerdictSchema = z.enum(['great', 'good', 'fair', 'off']);
export type OutfitVerdict = z.infer<typeof OutfitVerdictSchema>;

/**
 * Lowest total score of each verdict. Anything under `fair` is `off`. The one definition: the
 * engine derives `OutfitScore.verdict` from it and the UI kit bands bare scores with it, so a
 * score ring and the verdict next to it can never disagree.
 */
export const VERDICT_THRESHOLDS = { great: 85, good: 70, fair: 55 } as const;

/** Rule-based score from the local engine. All numbers are 0 to 100, higher is better. */
export const OutfitScoreSchema = z.object({
  total: z.number().min(0).max(100),
  color: z.number().min(0).max(100),
  formality: z.number().min(0).max(100),
  weather: z.number().min(0).max(100),
  cohesion: z.number().min(0).max(100),
  verdict: OutfitVerdictSchema,
  /** Short, user-facing observations. Positive and negative. */
  notes: z.array(z.string().max(160)).max(8),
});
export type OutfitScore = z.infer<typeof OutfitScoreSchema>;

// ---------------------------------------------------------------------------------------------
// Style profile and settings
// ---------------------------------------------------------------------------------------------

export const UndertoneSchema = z.enum(['cool', 'neutral', 'warm']);
export const DepthSchema = z.enum(['light', 'medium', 'deep']);
export const ChromaSchema = z.enum(['soft', 'clear']);

/** The palette part of a colour analysis. Produced by the quiz (local) or by the AI (photo). */
export const ColorAnalysisSchema = z.object({
  season: ColorSeasonSchema,
  undertone: UndertoneSchema,
  depth: DepthSchema,
  chroma: ChromaSchema,
  /** Colours that flatter. 8 to 12 entries. */
  palette: z.array(GarmentColorSchema).min(4).max(16),
  /** Colours to keep away from the face. */
  avoid: z.array(GarmentColorSchema).max(8),
  summary: z.string().max(500),
});
export type ColorAnalysis = z.infer<typeof ColorAnalysisSchema>;

export const ColorProfileSchema = ColorAnalysisSchema.extend({
  source: z.enum(['quiz', 'ai']),
  analyzedAt: IsoDateTimeSchema,
});
export type ColorProfile = z.infer<typeof ColorProfileSchema>;

export const StyleProfileSchema = z.object({
  displayName: z.string().max(40).nullable(),
  presentation: PresentationSchema,
  vibes: z.array(VibeSchema).max(4),
  goals: z.array(GoalSchema).max(5),
  fitPreference: FitSchema,
  likedColors: z.array(HexColorSchema).max(8),
  avoidedColors: z.array(HexColorSchema).max(8),
  colorProfile: ColorProfileSchema.nullable(),
  /** The default plan for each weekday. Index 0 is Sunday, 6 is Saturday. */
  weekdayOccasions: z.array(OccasionSchema).length(7),
});
export type StyleProfile = z.infer<typeof StyleProfileSchema>;

export const DEFAULT_STYLE_PROFILE: StyleProfile = {
  displayName: null,
  presentation: 'both',
  vibes: [],
  goals: [],
  fitPreference: 'regular',
  likedColors: [],
  avoidedColors: [],
  colorProfile: null,
  weekdayOccasions: ['everyday', 'work', 'work', 'work', 'work', 'work', 'everyday'],
};

export const LocationSettingSchema = z.object({
  /** `device` uses GPS, `manual` uses the saved coordinates, `off` disables weather. */
  mode: z.enum(['device', 'manual', 'off']),
  name: z.string().max(80).nullable(),
  latitude: z.number().min(-90).max(90).nullable(),
  longitude: z.number().min(-180).max(180).nullable(),
});
export type LocationSetting = z.infer<typeof LocationSettingSchema>;

export const SettingsSchema = z.object({
  units: z.enum(['metric', 'imperial']),
  themeMode: z.enum(['system', 'light', 'dark']),
  location: LocationSettingSchema,
  dailyReminder: z.object({
    enabled: z.boolean(),
    hour: z.number().int().min(0).max(23),
    minute: z.number().int().min(0).max(59),
  }),
  haptics: z.boolean(),
  /** The user has agreed that photos and wardrobe details may be sent to the AI server. */
  aiConsent: z.boolean(),
});
export type Settings = z.infer<typeof SettingsSchema>;

export const DEFAULT_SETTINGS: Settings = {
  units: 'metric',
  themeMode: 'system',
  location: { mode: 'off', name: null, latitude: null, longitude: null },
  dailyReminder: { enabled: false, hour: 7, minute: 30 },
  haptics: true,
  aiConsent: false,
};

// ---------------------------------------------------------------------------------------------
// Backup
// ---------------------------------------------------------------------------------------------

/** Shape of an exported backup file. Images are not included, only their references. */
export const BackupSchema = z.object({
  app: z.literal('stock'),
  schemaVersion: z.number().int().min(1),
  exportedAt: IsoDateTimeSchema,
  garments: z.array(GarmentSchema),
  outfits: z.array(OutfitSchema),
  wearLogs: z.array(WearLogSchema),
  plans: z.array(PlanEntrySchema),
  profile: StyleProfileSchema,
  settings: SettingsSchema,
});
export type Backup = z.infer<typeof BackupSchema>;

/** Bump when a persisted shape changes, and add a migration in `src/state`. */
export const SCHEMA_VERSION = 1;
