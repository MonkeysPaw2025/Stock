/**
 * Small formatters shared by the screens: counts, prices, lists and the labels of domain values.
 * Pure. Dates and temperatures are formatted by `@/engine` (`formatDayRelative`,
 * `formatTemperature`); this file covers what the engine does not.
 */
import { formatDayRelative, formatDaysAgo } from '@/engine';
import type { DayKey, Garment, GarmentColor, OutfitSource } from '@/shared/domain';
import {
  CATEGORY_LABELS,
  FORMALITY_LABELS,
  MATERIAL_LABELS,
  OCCASION_INFO,
  OCCASIONS,
  SEASON_LABELS,
  SEASONS,
  SUBCATEGORY_INFO,
  WARMTH_LABELS,
} from '@/shared/taxonomy';
import type { Category, Occasion, Season, Subcategory } from '@/shared/taxonomy';

/** A whole, non-negative count from anything a caller might hold. */
const toCount = (value: number): number => (Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0);

/** Groups the digits of a non-negative whole number in threes: `12480` is `"12,480"`. */
function groupDigits(whole: number): string {
  return String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** A count with thousands separators: `formatCount(128400)` is `"128,400"`. */
export function formatCount(value: number): string {
  return groupDigits(toCount(value));
}

/**
 * A count with its noun: `pluralize(1, 'piece')` is `"1 piece"`, `pluralize(3, 'piece')` is
 * `"3 pieces"`. Pass `plural` for nouns that do not just take an "s".
 */
export function pluralize(count: number, singular: string, plural: string = `${singular}s`): string {
  const whole = toCount(count);
  return `${groupDigits(whole)} ${whole === 1 ? singular : plural}`;
}

/** `"1 piece"`, `"12 pieces"`. */
export function formatPieceCount(count: number): string {
  return pluralize(count, 'piece');
}

/** `"1 outfit"`, `"4 outfits"`. */
export function formatOutfitCount(count: number): string {
  return pluralize(count, 'outfit');
}

/**
 * A price for display. Prices are plain numbers in the user's own currency, so there is no
 * symbol: `formatPrice(120)` is `"120"`, `formatPrice(1240.5)` is `"1,240.50"`. Whole amounts
 * drop the decimals. Returns `null` for `null` or a number that is not a usable price, so the
 * caller can decide what an absent price looks like.
 */
export function formatPrice(value: number | null | undefined): string | null {
  if (value === null || value === undefined || !Number.isFinite(value) || value < 0) return null;
  const cents = Math.round(value * 100);
  const whole = Math.floor(cents / 100);
  const fraction = cents % 100;
  return fraction === 0 ? groupDigits(whole) : `${groupDigits(whole)}.${String(fraction).padStart(2, '0')}`;
}

/**
 * Price divided by wears, formatted like {@link formatPrice}. `null` when there is no price or
 * the piece has not been worn yet.
 */
export function formatCostPerWear(price: number | null | undefined, wearCount: number): string | null {
  const wears = toCount(wearCount);
  if (price === null || price === undefined || wears === 0) return null;
  return formatPrice(price / wears);
}

/** A share as a whole percentage: `formatPercent(0.684)` is `"68%"`. Clamped to 0..100. */
export function formatPercent(fraction: number): string {
  const value = Number.isFinite(fraction) ? Math.min(1, Math.max(0, fraction)) : 0;
  return `${Math.round(value * 100)}%`;
}

/** Joins words the way a sentence does: `"a"`, `"a and b"`, `"a, b and c"`. */
export function formatList(items: readonly string[]): string {
  const words = items.filter((item) => item.length > 0);
  if (words.length <= 1) return words[0] ?? '';
  return `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}

/**
 * What to say about the pieces of an outfit that cannot be worn right now: "In the laundry: Navy
 * blazer.", "In the laundry: Navy blazer and Dark indigo jeans. Archived: Old coat." Names are
 * listed rather than put in a sentence, because a piece's name may be singular or plural
 * ("blazer", "jeans") and a verb would get half of them wrong. More than three are counted. An
 * archived piece in the laundry counts as archived. `null` when every piece is available.
 */
export function availabilityNote(
  garments: readonly { name: string; archived: boolean; inLaundry: boolean }[],
): string | null {
  const archived = garments.filter((garment) => garment.archived).map((garment) => garment.name);
  const laundry = garments
    .filter((garment) => !garment.archived && garment.inLaundry)
    .map((garment) => garment.name);
  const listed = (names: readonly string[]): string =>
    names.length > 3 ? `${names.length} pieces` : formatList(names);
  const parts: string[] = [];
  if (laundry.length > 0) parts.push(`In the laundry: ${listed(laundry)}.`);
  if (archived.length > 0) parts.push(`Archived: ${listed(archived)}.`);
  return parts.length > 0 ? parts.join(' ') : null;
}

/** Text as a full sentence: trimmed, ending with a full stop exactly once. Empty stays empty. */
export function asSentence(text: string): string {
  const trimmed = text.trim();
  if (trimmed.length === 0) return '';
  return /[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

/**
 * Every occasion with `occasion` first, for a row of chips that should open with the one that
 * is current in view.
 */
export function occasionsLedBy(occasion: Occasion): readonly Occasion[] {
  return [occasion, ...OCCASIONS.filter((entry) => entry !== occasion)];
}

/** Lower-cases the first letter, for a label used mid-sentence. Leaves acronyms like "T-shirt" alone. */
export function lowerFirst(text: string): string {
  if (text.length < 2) return text.toLowerCase();
  // "T-shirt" and "AI" keep their capital: the second character tells them apart from "Blazer".
  const second = text.charAt(1);
  if (second === '-' || second === second.toUpperCase()) return text;
  return text.charAt(0).toLowerCase() + text.slice(1);
}

/** The label of an occasion, or `fallback` for `null`: `occasionLabel('smart_casual')` is `"Smart casual"`. */
export function occasionLabel(occasion: Occasion | null | undefined, fallback = 'Any occasion'): string {
  return occasion ? OCCASION_INFO[occasion].label : fallback;
}

/** The label of a subcategory: `"Blazer"`, `"T-shirt"`. */
export function subcategoryLabel(subcategory: Subcategory): string {
  return SUBCATEGORY_INFO[subcategory].label;
}

/** The label of a category: `"Top"`, or `"Tops"` with `plural`. */
export function categoryLabel(category: Category, plural = false): string {
  return plural ? CATEGORY_LABELS[category].plural : CATEGORY_LABELS[category].singular;
}

/** The names of a garment's colours as a phrase: `"Navy"`, `"Navy and white"`. */
export function colorListLabel(colors: readonly Pick<GarmentColor, 'name'>[]): string {
  return formatList(colors.map((color, index) => (index === 0 ? color.name : color.name.toLowerCase())));
}

/**
 * The seasons a piece is for, in calendar order: `"Spring and summer"`, or `"All year"` when
 * all four are set.
 */
export function seasonsLabel(seasons: readonly Season[]): string {
  const ordered = SEASONS.filter((season) => seasons.includes(season));
  if (ordered.length === 0) return 'No season';
  if (ordered.length === SEASONS.length) return 'All year';
  return formatList(
    ordered.map((season, index) =>
      index === 0 ? SEASON_LABELS[season] : SEASON_LABELS[season].toLowerCase(),
    ),
  );
}

/**
 * One quiet line under a garment's name: its type and main colour, `"Blazer · Navy"`.
 */
export function garmentSubtitle(garment: Pick<Garment, 'subcategory' | 'colors'>): string {
  const color = garment.colors[0]?.name;
  return color
    ? `${subcategoryLabel(garment.subcategory)} · ${color}`
    : subcategoryLabel(garment.subcategory);
}

/**
 * A warmth level as it reads on its own: `"Very light warmth"`, `"Medium warmth"`, `"Warm"`,
 * `"Very warm"`. The bare labels ("Light", "Medium") only make sense under a "Warmth" heading.
 */
export function warmthLabel(warmth: number): string {
  const label = WARMTH_LABELS[warmth as 1 | 2 | 3 | 4 | 5] ?? '';
  if (label.length === 0) return '';
  return /warm/i.test(label) ? label : `${label} warmth`;
}

/** A formality level's label: `"Smart casual"`. Empty for a value that is not a level. */
export function formalityLabel(formality: number): string {
  return FORMALITY_LABELS[formality as 1 | 2 | 3 | 4 | 5] ?? '';
}

/**
 * The facts of a garment in one line, for a details row or a collapsed form section:
 * `"Wool · Smart casual · Medium warmth"`.
 */
export function garmentFactsLabel(garment: Pick<Garment, 'material' | 'formality' | 'warmth'>): string {
  return [MATERIAL_LABELS[garment.material], formalityLabel(garment.formality), warmthLabel(garment.warmth)]
    .filter((part) => part.length > 0)
    .join(' · ');
}

/** Why a garment cannot be picked for an outfit right now, or `null` when it can. */
export function garmentStateLabel(garment: Pick<Garment, 'archived' | 'inLaundry'>): string | null {
  if (garment.archived) return 'Archived';
  if (garment.inLaundry) return 'In the laundry';
  return null;
}

/** Where an outfit came from, as shown on its card. */
export const OUTFIT_SOURCE_LABELS: Record<OutfitSource, string> = {
  engine: 'Picked on this device',
  ai: 'From the AI stylist',
  manual: 'Built by you',
};

/** The visible source of an outfit: see {@link OUTFIT_SOURCE_LABELS}. */
export function outfitSourceLabel(source: OutfitSource): string {
  return OUTFIT_SOURCE_LABELS[source];
}

/**
 * How much a piece has been worn: `"Never worn"`, `"Worn once, today"`, `"Worn 4 times, last
 * 2 weeks ago"`.
 *
 * @param lastWorn The most recent day it was worn, when known.
 * @param today The reference day. Always passed in.
 */
export function wearSummary(wearCount: number, lastWorn: DayKey | null | undefined, today: DayKey): string {
  const wears = toCount(wearCount);
  if (wears === 0) return 'Never worn';
  const times = wears === 1 ? 'Worn once' : `Worn ${groupDigits(wears)} times`;
  if (!lastWorn) return times;
  const when = formatDaysAgo(lastWorn, today);
  return wears === 1 ? `${times}, ${when}` : `${times}, last ${when}`;
}

/**
 * Where the wardrobe stands against the free limit, as one line: `"7 of 10 free pieces used"`.
 * `null` when there is no limit (Pro, or the limit is off).
 */
export function itemLimitLabel(limit: { limit: number | null; used: number }): string | null {
  if (limit.limit === null) return null;
  return `${Math.min(toCount(limit.used), limit.limit)} of ${limit.limit} free pieces used`;
}

/**
 * A day as it reads in the middle of a sentence: `"today"`, `"tomorrow"`, `"yesterday"`, or the
 * short date (`"Fri 18 Dec"`). For "Planned for tomorrow", "Logged as worn yesterday".
 */
export function dayInSentence(date: DayKey, today: DayKey): string {
  const relative = formatDayRelative(date, today);
  return relative === 'Today' || relative === 'Tomorrow' || relative === 'Yesterday'
    ? relative.toLowerCase()
    : relative;
}

/** Cuts text to `max` characters on a word boundary, ending in an ellipsis when it was cut. */
export function truncateText(text: string, max: number): string {
  const clean = text.trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, Math.max(1, max - 1));
  const space = cut.lastIndexOf(' ');
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
}
