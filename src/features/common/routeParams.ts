/**
 * Typed readers for the params of every route in `@/routes`. Pure.
 *
 * `routes.x(...)` writes a param; the parser of the same name here reads it back. The value
 * lists below are checked by the compiler against the parameter types of `routes`, and the
 * parser table must have exactly one entry per route, so the two sides cannot drift apart
 * silently. `./routeParams.test.ts` round-trips every route as well.
 *
 * Reading is forgiving: a param that is missing, empty, repeated or not a valid value (an
 * unknown occasion, a date that is not a real day) reads as `null`. A deep link someone typed by
 * hand must never crash a screen.
 */
import type { Href } from 'expo-router';

import { isDayKey } from '@/engine';
import { routes } from '@/routes';
import type { DayKey } from '@/shared/domain';
import { OCCASIONS } from '@/shared/taxonomy';
import type { Occasion } from '@/shared/taxonomy';

/** The name of a route: a key of `routes`. */
export type RouteName = keyof typeof routes;

/** Params as expo-router hands them over: strings, or arrays for a repeated key. */
export type RawRouteParams = Readonly<Record<string, string | readonly string[] | undefined>>;

// --- The values each writer accepts, derived from `routes` itself ---------------------------------

type WardrobeTab = NonNullable<Parameters<typeof routes.wardrobe>[0]>;
type GarmentNewSource = NonNullable<Parameters<typeof routes.garmentNew>[0]>;
type ColorAnalysisMode = NonNullable<Parameters<typeof routes.colorAnalysis>[0]>;
type SettingsSection = NonNullable<Parameters<typeof routes.settings>[0]>;
type PaywallReason = NonNullable<Parameters<typeof routes.paywall>[0]>;

export type { ColorAnalysisMode, GarmentNewSource, PaywallReason, SettingsSection, WardrobeTab };

/**
 * A list that must name every member of the union `U`. Adding a value to a route's parameter
 * type without adding it here is a compile error.
 */
const everyValueOf =
  <U extends string>() =>
  <const L extends readonly U[]>(list: [U] extends [L[number]] ? L : never): L =>
    list;

export const WARDROBE_TABS = everyValueOf<WardrobeTab>()(['pieces', 'outfits']);
export const GARMENT_NEW_SOURCES = everyValueOf<GarmentNewSource>()(['camera', 'library', 'manual']);
export const COLOR_ANALYSIS_MODES = everyValueOf<ColorAnalysisMode>()(['quiz', 'photo']);
export const SETTINGS_SECTIONS = everyValueOf<SettingsSection>()(['weather', 'ai', 'reminder', 'data']);
export const PAYWALL_REASONS = everyValueOf<PaywallReason>()(['item_limit', 'ai', 'general']);

// --- What each screen reads ----------------------------------------------------------------------

/** The params of every route, as the screen reads them. Absent or invalid values are `null`. */
export interface RouteParamsMap {
  today: Record<never, never>;
  wardrobe: { tab: WardrobeTab | null };
  stylist: { prompt: string | null };
  planner: { date: DayKey | null };
  profile: Record<never, never>;
  onboarding: Record<never, never>;
  garmentNew: { source: GarmentNewSource | null };
  garment: { id: string | null };
  outfitGenerate: { occasion: Occasion | null; mustInclude: string | null; date: DayKey | null };
  /** `items` are the garment ids to start a new outfit from: empty when the link names none. */
  outfitBuilder: { id: string | null; date: DayKey | null; items: readonly string[] };
  outfit: { id: string | null };
  outfitCheck: { outfitId: string | null };
  battle: { a: string | null; b: string | null };
  colorAnalysis: { mode: ColorAnalysisMode | null };
  shop: Record<never, never>;
  insights: Record<never, never>;
  settings: { section: SettingsSection | null };
  paywall: { reason: PaywallReason | null };
}

/** The params of one route. */
export type RouteParams<K extends RouteName> = RouteParamsMap[K];

// --- Readers of single values --------------------------------------------------------------------

/** Longest id accepted (`IdSchema`). */
const MAX_ID_LENGTH = 64;
/** Longest stylist prompt accepted from a link. Longer text is cut, not dropped. */
export const MAX_PROMPT_PARAM_LENGTH = 500;

/** The first value of a param as trimmed text, or `null` when it is missing or blank. */
export function readText(value: string | readonly string[] | undefined): string | null {
  const first = typeof value === 'string' ? value : Array.isArray(value) ? value[0] : undefined;
  if (typeof first !== 'string') return null;
  const text = first.trim();
  return text.length > 0 ? text : null;
}

/** A garment or outfit id, or `null` when it could not be one. */
export function readId(value: string | readonly string[] | undefined): string | null {
  const text = readText(value);
  return text !== null && text.length <= MAX_ID_LENGTH ? text : null;
}

/** Most ids read from one list param: more than an outfit can hold is not a real link. */
export const MAX_ID_LIST_LENGTH = 12;

const NO_IDS: readonly string[] = Object.freeze([]);

/** A comma-separated list of ids, without blanks or repeats. Empty when missing. Cut at {@link MAX_ID_LIST_LENGTH}. */
export function readIdList(value: string | readonly string[] | undefined): readonly string[] {
  const text = readText(value);
  if (text === null) return NO_IDS;
  const ids: string[] = [];
  for (const part of text.split(',')) {
    const id = readId(part);
    if (id !== null && !ids.includes(id)) ids.push(id);
    if (ids.length === MAX_ID_LIST_LENGTH) break;
  }
  return ids.length > 0 ? ids : NO_IDS;
}

/** A real calendar day (`YYYY-MM-DD`), or `null`. `2026-02-30` is not a day. */
export function readDay(value: string | readonly string[] | undefined): DayKey | null {
  const text = readText(value);
  return text !== null && isDayKey(text) ? text : null;
}

/** One of `allowed`, or `null`. */
export function readOneOf<T extends string>(
  value: string | readonly string[] | undefined,
  allowed: readonly T[],
): T | null {
  const text = readText(value);
  return text !== null && (allowed as readonly string[]).includes(text) ? (text as T) : null;
}

/** A known occasion, or `null`. */
export function readOccasion(value: string | readonly string[] | undefined): Occasion | null {
  return readOneOf(value, OCCASIONS);
}

const NONE: Record<never, never> = Object.freeze({});
const none = (): Record<never, never> => NONE;

// --- One parser per route ------------------------------------------------------------------------

/**
 * `ROUTE_PARAM_PARSERS.outfitGenerate(rawParams)` returns that route's typed params. The table
 * has exactly one parser per key of `routes`: a new route does not compile until it has one.
 */
export const ROUTE_PARAM_PARSERS: { readonly [K in RouteName]: (raw: RawRouteParams) => RouteParamsMap[K] } =
  {
    today: none,
    wardrobe: (raw) => ({ tab: readOneOf(raw.tab, WARDROBE_TABS) }),
    stylist: (raw) => {
      const prompt = readText(raw.prompt);
      return { prompt: prompt === null ? null : prompt.slice(0, MAX_PROMPT_PARAM_LENGTH) };
    },
    planner: (raw) => ({ date: readDay(raw.date) }),
    profile: none,
    onboarding: none,
    garmentNew: (raw) => ({ source: readOneOf(raw.source, GARMENT_NEW_SOURCES) }),
    garment: (raw) => ({ id: readId(raw.id) }),
    outfitGenerate: (raw) => ({
      occasion: readOccasion(raw.occasion),
      mustInclude: readId(raw.mustInclude),
      date: readDay(raw.date),
    }),
    outfitBuilder: (raw) => ({ id: readId(raw.id), date: readDay(raw.date), items: readIdList(raw.items) }),
    outfit: (raw) => ({ id: readId(raw.id) }),
    outfitCheck: (raw) => ({ outfitId: readId(raw.outfitId) }),
    battle: (raw) => ({ a: readId(raw.a), b: readId(raw.b) }),
    colorAnalysis: (raw) => ({ mode: readOneOf(raw.mode, COLOR_ANALYSIS_MODES) }),
    shop: none,
    insights: none,
    settings: (raw) => ({ section: readOneOf(raw.section, SETTINGS_SECTIONS) }),
    paywall: (raw) => ({ reason: readOneOf(raw.reason, PAYWALL_REASONS) }),
  };

/** Parses the raw params of a route. `parseRouteParams('planner', { date: '2026-12-18' })`. */
export function parseRouteParams<K extends RouteName>(route: K, raw: RawRouteParams): RouteParamsMap[K] {
  return ROUTE_PARAM_PARSERS[route](raw);
}

// --- Where "back" goes when there is nothing to go back to -----------------------------------------

/**
 * The tab a screen belongs under. When a screen is opened directly (a deep link, a reloaded
 * browser tab) there is no history, and its back button leads here instead.
 */
export const BACK_FALLBACKS: { readonly [K in RouteName]: () => Href } = {
  today: routes.today,
  wardrobe: () => routes.wardrobe(),
  stylist: () => routes.stylist(),
  planner: () => routes.planner(),
  profile: routes.profile,
  onboarding: routes.today,
  garmentNew: () => routes.wardrobe('pieces'),
  garment: () => routes.wardrobe('pieces'),
  outfitGenerate: routes.today,
  outfitBuilder: () => routes.wardrobe('outfits'),
  outfit: () => routes.wardrobe('outfits'),
  outfitCheck: routes.today,
  battle: routes.today,
  colorAnalysis: routes.profile,
  shop: routes.today,
  insights: routes.profile,
  settings: routes.profile,
  paywall: routes.profile,
};

/** True when the value is the name of a route rather than a path. */
export function isRouteName(value: unknown): value is RouteName {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(BACK_FALLBACKS, value);
}

/** Where back leads from a route that has no history. */
export function backFallbackFor(route: RouteName): Href {
  return BACK_FALLBACKS[route]();
}
