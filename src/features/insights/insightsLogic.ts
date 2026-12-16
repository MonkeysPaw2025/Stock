/**
 * Turns the engine's wardrobe insights into findings a person can act on: a sentence that says
 * what was found, the pieces it is about, and the numbers needed to draw it. Pure.
 *
 * The engine counts; this file decides what is worth saying and when there is too little to
 * say anything. A section with nothing behind it gets a `needs` line instead of zeros.
 */
import { addDays, findWardrobeGaps, isDayKey, wardrobeInsights } from '@/engine';
import type { WardrobeGapId, WardrobeInsights } from '@/engine';
import { formatPercent, formatPrice } from '@/features/common/format';
import type { DayKey, Garment, WearLog } from '@/shared/domain';
import { CATEGORY_LABELS } from '@/shared/taxonomy';
import type { Category } from '@/shared/taxonomy';

/** Pieces needed before the splits by kind and colour say anything about a wardrobe. */
export const MIN_PIECES_FOR_SPLITS = 4;
/** Rows a list shows before "show all". */
export const PREVIEW_ROWS = 4;
/** Colours named under the colour band; the rest are counted together as "Other". */
export const MAX_COLOR_LEGEND = 8;

/** A piece that has been worn, with how often. */
export interface WornPiece<G> {
  garment: G;
  count: number;
  /** Its count against the most worn piece's, 0 to 1, for the bar. */
  fraction: number;
}

/** A piece that is not being worn. */
export interface IdlePiece<G> {
  garment: G;
  /**
   * Days since it was last worn, or since it was added when it never has been. `null` for a
   * never-worn piece that is still new (under the engine's dormant threshold).
   */
  idleDays: number | null;
  /** The day it was last worn, when it ever was. */
  lastWorn: DayKey | null;
}

/** A priced piece with what each wear has cost so far. */
export interface CostPiece<G> {
  garment: G;
  /** Price divided by wears. */
  perWear: number;
  price: number;
  wears: number;
}

/** One bar of the split by kind. */
export interface CategoryBar {
  category: Category;
  label: string;
  count: number;
  /** Share of the active wardrobe, 0 to 1. */
  share: number;
  /** Its count against the biggest group's, 0 to 1, for the bar. */
  fraction: number;
}

/** One colour of the wardrobe: a segment of the colour band, or an entry of its legend. */
export interface ColorSegment {
  name: string;
  /** `null` for the legend's "Other" entry, which has no colour of its own. */
  hex: string | null;
  count: number;
  share: number;
}

/** A gap the engine found, with something to draw beside it. */
export interface GapFinding {
  id: WardrobeGapId;
  message: string;
  /** What kind of gap it is, for the icon. */
  kind: 'missing' | 'weather' | 'range' | 'balance' | 'colour';
}

/** Everything the insights screen shows. */
export interface InsightsView<G> {
  insights: WardrobeInsights;
  /** No pieces at all (archived ones included). */
  isEmpty: boolean;
  /** Pieces that are not archived. */
  activeCount: number;
  archivedCount: number;
  /** Whether any active piece has a wear logged. Wear findings need this. */
  hasWearData: boolean;
  wornCount: number;
  /** The headline: how much of the wardrobe gets worn. */
  headline: string;
  /** Short facts under the headline. */
  facts: { id: 'wears' | 'value' | 'archived'; text: string }[];
  mostWorn: WornPiece<G>[];
  /** Never worn, the longest-sitting first. */
  neverWorn: IdlePiece<G>[];
  /** Worn before, but not for two months or more. Longest first. */
  resting: IdlePiece<G>[];
  cost: {
    /** Active pieces that have a price. */
    pricedCount: number;
    /** Best value first. Empty until a priced piece has been worn. */
    ranked: CostPiece<G>[];
    /** Priced pieces never worn: how many, and what they cost together. */
    unworn: { count: number; total: number } | null;
  };
  categories: CategoryBar[];
  /** The biggest group in a sentence, or `null` when there are too few pieces. */
  categorySentence: string | null;
  /** Every main colour the wardrobe has, largest first: the segments of the band. */
  colors: ColorSegment[];
  /** The leading colours by name, then the rest together as "Other": what is written under the band. */
  colorLegend: ColorSegment[];
  /** What the share of neutrals means, or `null` when there are too few pieces. */
  neutralSentence: string | null;
  gaps: GapFinding[];
}

const GAP_KINDS: Record<WardrobeGapId, GapFinding['kind']> = {
  no_tops: 'missing',
  no_bottoms: 'missing',
  no_shoes: 'missing',
  single_shoes: 'range',
  no_outerwear: 'weather',
  no_waterproof: 'weather',
  no_warm_outer: 'weather',
  no_midlayer: 'weather',
  nothing_dressy: 'range',
  nothing_casual: 'range',
  tops_outnumber_bottoms: 'balance',
  bottoms_outnumber_tops: 'balance',
  all_neutral: 'colour',
  few_neutrals: 'colour',
};

const piecesWord = (count: number): string => (count === 1 ? 'piece' : 'pieces');

/** How much of the wardrobe gets worn, as the sentence the screen leads with. */
export function usageHeadline(wornCount: number, activeCount: number): string {
  if (activeCount === 0) return 'Nothing in rotation.';
  if (wornCount === 0) {
    return activeCount === 1
      ? 'One piece, not logged as worn yet.'
      : `${activeCount} pieces, none logged as worn yet.`;
  }
  if (wornCount >= activeCount) {
    return activeCount === 1
      ? 'Your one piece has been worn.'
      : `You have worn all ${activeCount} of your pieces.`;
  }
  return `You have worn ${wornCount} of your ${activeCount} pieces.`;
}

/** What the share of neutral pieces means for getting dressed. */
export function neutralSentence(share: number, activeCount: number): string | null {
  if (activeCount < MIN_PIECES_FOR_SPLITS) return null;
  const percent = formatPercent(share);
  if (share >= 0.9)
    return `${percent} neutrals. Everything goes together, and one accent colour would add range.`;
  if (share >= 0.5) return `${percent} neutrals. A calm base, with room for colour on top.`;
  if (share >= 0.25) return `${percent} neutrals. Plenty of colour, and enough quiet pieces to anchor it.`;
  return `Only ${percent} neutrals. Strong colours are easier to wear with calm ones beside them.`;
}

/** The two colours that lead, as the colour finding's title: `"Navy leads, then black"`. */
export function colorTitle(colors: readonly Pick<ColorSegment, 'name' | 'hex'>[]): string {
  const named = colors.filter((color) => color.hex !== null).map((color) => color.name);
  const [first, second] = named;
  if (first === undefined) return 'The colours you own';
  if (second === undefined) return `${first} is the one colour you own`;
  return `${first} leads, then ${second.toLowerCase()}`;
}

/** How long a piece has sat, in the words of a row: `"Last worn 3 months ago"`. */
export function idleLabel(
  piece: Pick<IdlePiece<unknown>, 'idleDays' | 'lastWorn'>,
  ago: (day: DayKey) => string,
): string {
  if (piece.lastWorn !== null) return `Last worn ${ago(piece.lastWorn)}`;
  if (piece.idleDays === null) return 'Never worn';
  return `Never worn, added ${daysInWords(piece.idleDays)} ago`;
}

/** A span of days as a rough length of time: `"9 weeks"`, `"4 months"`, `"over a year"`. */
export function daysInWords(days: number): string {
  const whole = Math.max(0, Math.floor(days));
  if (whole < 14) return whole === 1 ? '1 day' : `${whole} days`;
  if (whole < 60) return `${Math.floor(whole / 7)} weeks`;
  if (whole < 365) return `${Math.floor(whole / 30)} months`;
  return 'over a year';
}

/** `"12.50 a wear"`. Prices carry no currency: they are in the user's own. */
export function perWearLabel(perWear: number): string {
  return `${formatPrice(perWear) ?? '0'} a wear`;
}

/** `"120 over 8 wears"`. */
export function costDetail(piece: Pick<CostPiece<unknown>, 'price' | 'wears'>): string {
  return `${formatPrice(piece.price) ?? '0'} over ${piece.wears === 1 ? '1 wear' : `${piece.wears} wears`}`;
}

/**
 * Builds the insights view for a wardrobe as of `today`.
 *
 * Wear figures cover pieces that are not archived, as the engine's do. A piece counts as
 * "resting" once it has been worn and then left for the engine's dormant threshold; pieces that
 * were never worn are listed separately, the oldest additions first, so no piece shows up twice.
 */
export function buildInsightsView<G extends Garment>(
  garments: readonly G[],
  wearLogs: readonly WearLog[],
  today: DayKey,
): InsightsView<G> {
  const insights = wardrobeInsights(garments, wearLogs, today);
  const byId = new Map(garments.map((garment) => [garment.id, garment]));
  const activeCount = insights.activeItems;
  const archivedCount = insights.totalItems - insights.activeItems;
  const wornCount = insights.mostWorn.length;
  const hasWearData = wornCount > 0;

  // --- Worn ------------------------------------------------------------------------------------
  const top = insights.mostWorn[0]?.count ?? 0;
  const mostWorn: WornPiece<G>[] = [];
  for (const entry of insights.mostWorn) {
    const garment = byId.get(entry.itemId);
    if (garment) mostWorn.push({ garment, count: entry.count, fraction: top > 0 ? entry.count / top : 0 });
  }

  // --- Not worn --------------------------------------------------------------------------------
  const dormantDays = new Map(insights.dormant.map((entry) => [entry.itemId, entry.daysSince]));
  const neverWornIds = new Set(insights.neverWorn);
  const neverWorn: IdlePiece<G>[] = [];
  for (const id of insights.neverWorn) {
    const garment = byId.get(id);
    if (garment) neverWorn.push({ garment, idleDays: dormantDays.get(id) ?? null, lastWorn: null });
  }
  // Longest-sitting first; new pieces (no idle time yet) keep the wardrobe's order at the end.
  neverWorn.sort((a, b) => (b.idleDays ?? -1) - (a.idleDays ?? -1));

  const resting: IdlePiece<G>[] = [];
  for (const entry of insights.dormant) {
    if (neverWornIds.has(entry.itemId)) continue;
    const garment = byId.get(entry.itemId);
    if (!garment) continue;
    resting.push({
      garment,
      idleDays: entry.daysSince,
      lastWorn: isDayKey(today) ? addDays(today, -entry.daysSince) : null,
    });
  }

  // --- Cost ------------------------------------------------------------------------------------
  const wearCount = new Map(insights.mostWorn.map((entry) => [entry.itemId, entry.count]));
  const ranked: CostPiece<G>[] = [];
  for (const entry of insights.costPerWear) {
    const garment = byId.get(entry.itemId);
    if (!garment || garment.price === null) continue;
    ranked.push({
      garment,
      perWear: entry.value,
      price: garment.price,
      wears: wearCount.get(entry.itemId) ?? 0,
    });
  }
  let pricedCount = 0;
  let unwornCount = 0;
  let unwornTotal = 0;
  for (const garment of garments) {
    if (garment.archived || garment.price === null) continue;
    pricedCount += 1;
    if (neverWornIds.has(garment.id)) {
      unwornCount += 1;
      unwornTotal += garment.price;
    }
  }

  // --- Splits ----------------------------------------------------------------------------------
  const biggest = Math.max(0, ...insights.byCategory.map((entry) => entry.count));
  const categories: CategoryBar[] = insights.byCategory.map((entry) => ({
    category: entry.category,
    label: CATEGORY_LABELS[entry.category].plural,
    count: entry.count,
    share: activeCount > 0 ? entry.count / activeCount : 0,
    fraction: biggest > 0 ? entry.count / biggest : 0,
  }));
  const lead = categories.reduce<CategoryBar | null>(
    (best, bar) => (bar.count > (best?.count ?? 0) ? bar : best),
    null,
  );
  const categorySentence =
    activeCount >= MIN_PIECES_FOR_SPLITS && lead !== null
      ? `${lead.label} are the biggest group: ${lead.count} of ${activeCount} ${piecesWord(activeCount)}`
      : null;

  const colors: ColorSegment[] = insights.colors.map((entry) => ({
    name: entry.name,
    hex: entry.hex,
    count: entry.count,
    share: activeCount > 0 ? entry.count / activeCount : 0,
  }));
  const colorLegend = colors.slice(0, MAX_COLOR_LEGEND);
  const otherCount = colors.slice(MAX_COLOR_LEGEND).reduce((sum, entry) => sum + entry.count, 0);
  if (otherCount > 0) {
    colorLegend.push({
      name: 'Other',
      hex: null,
      count: otherCount,
      share: activeCount > 0 ? otherCount / activeCount : 0,
    });
  }

  // --- Headline facts --------------------------------------------------------------------------
  const facts: InsightsView<G>['facts'] = [];
  if (hasWearData) {
    facts.push({
      id: 'wears',
      text:
        insights.wearsLast30Days === 0
          ? 'Nothing logged as worn in the last 30 days.'
          : `${insights.wearsLast30Days === 1 ? '1 outfit' : `${insights.wearsLast30Days} outfits`} worn in the last 30 days.`,
    });
  }
  if (insights.totalValue !== null) {
    facts.push({
      id: 'value',
      text: `${formatPrice(insights.totalValue) ?? '0'} spent on the ${pricedCount === 1 ? 'one piece' : `${pricedCount} pieces`} with a price.`,
    });
  }
  if (archivedCount > 0) {
    facts.push({
      id: 'archived',
      text: `${archivedCount} archived ${piecesWord(archivedCount)} ${archivedCount === 1 ? 'is' : 'are'} left out of everything here.`,
    });
  }

  return {
    insights,
    isEmpty: insights.totalItems === 0,
    activeCount,
    archivedCount,
    hasWearData,
    wornCount,
    headline: usageHeadline(wornCount, activeCount),
    facts,
    mostWorn,
    neverWorn,
    resting,
    cost: {
      pricedCount,
      ranked,
      unworn: unwornCount > 0 ? { count: unwornCount, total: Math.round(unwornTotal * 100) / 100 } : null,
    },
    categories,
    categorySentence,
    colors,
    colorLegend,
    neutralSentence: neutralSentence(insights.neutralShare, activeCount),
    gaps: findWardrobeGaps(garments).map((gap) => ({
      id: gap.id,
      message: gap.message,
      kind: GAP_KINDS[gap.id],
    })),
  };
}
