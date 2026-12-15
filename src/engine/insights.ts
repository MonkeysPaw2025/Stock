/**
 * Wardrobe insights: what is owned, what gets worn, what it costs per wear, and what is missing.
 */
import type { DayKey, Garment, WearLog } from '@/shared/domain';
import { CATEGORIES, NAMED_COLORS, type Category } from '@/shared/taxonomy';

import { isNeutral, nearestNamedColor } from './color';
import { daysBetween, isDayKey } from './dates';
import { lastWornOn, ownEntry, wearCounts } from './history';
import { roundTo } from './math';
import { groupBySlot } from './slots';

/** A piece is dormant once it has gone this many days without being worn. */
export const DORMANT_AFTER_DAYS = 60;

/** The kinds of gap the engine looks for in a wardrobe. */
export type WardrobeGapId =
  | 'no_tops'
  | 'no_bottoms'
  | 'no_shoes'
  | 'single_shoes'
  | 'no_outerwear'
  | 'no_waterproof'
  | 'no_warm_outer'
  | 'no_midlayer'
  | 'nothing_dressy'
  | 'nothing_casual'
  | 'tops_outnumber_bottoms'
  | 'bottoms_outnumber_tops'
  | 'all_neutral'
  | 'few_neutrals';

/** One gap in a wardrobe: a stable id for logic and a user-facing sentence. */
export interface WardrobeGap {
  id: WardrobeGapId;
  message: string;
}

/** Result of {@link wardrobeInsights}. */
export interface WardrobeInsights {
  /** Every garment, archived ones included. */
  totalItems: number;
  /** Garments that are not archived (in-laundry pieces count as active). All figures below cover active garments only. */
  activeItems: number;
  /** Count per category, in taxonomy order, including categories with none. */
  byCategory: { category: Category; count: number }[];
  /** Dominant colours grouped by nearest named colour, largest group first. `hex` is the named colour's reference value. */
  colors: { name: string; hex: string; count: number }[];
  /** Worn pieces, most worn first. */
  mostWorn: { itemId: string; count: number }[];
  /** Ids of pieces with no wear logged. */
  neverWorn: string[];
  /**
   * Pieces not worn for {@link DORMANT_AFTER_DAYS} days or more, longest first. A never-worn piece
   * counts from the day it was added, so it appears once it is that old.
   */
  dormant: { itemId: string; daysSince: number }[];
  /** Price divided by wears, for priced pieces worn at least once, best value first. Rounded to cents. */
  costPerWear: { itemId: string; value: number }[];
  /** Sum of the prices of priced pieces, or `null` when none has a price. */
  totalValue: number | null;
  /** Wear logs (outfits worn) dated within the 30 days up to and including today. */
  wearsLast30Days: number;
  /** Share of pieces whose dominant colour is a neutral, 0 to 1. */
  neutralShare: number;
  /** User-facing gaps, most important first. */
  gaps: string[];
}

/**
 * Finds gaps in a wardrobe: missing categories, nothing waterproof, a single pair of shoes,
 * nothing dressy, lopsided tops and bottoms, a palette with no accent or no neutrals. Archived
 * garments are ignored; in-laundry ones count, since they are still owned. Most important first.
 */
export function findWardrobeGaps(garments: readonly Garment[]): WardrobeGap[] {
  const active = garments.filter((garment) => !garment.archived);
  if (active.length === 0) return [];
  const slots = groupBySlot(active);
  const gaps: WardrobeGap[] = [];
  const add = (id: WardrobeGapId, message: string): void => {
    gaps.push({ id, message });
  };

  const tops = slots.top.length + slots.midlayer.length;
  const bottoms = slots.bottom.length;
  const onepieces = slots.onepiece.length;

  if (tops === 0 && onepieces === 0) add('no_tops', 'No tops yet, so no outfit can be built');
  if (bottoms === 0 && onepieces === 0) add('no_bottoms', 'No bottoms yet, so no outfit can be built');

  if (slots.shoes.length === 0) add('no_shoes', 'No shoes yet, so every outfit is unfinished');
  else if (slots.shoes.length === 1)
    add('single_shoes', 'Only one pair of shoes, so every outfit ends the same way');

  if (slots.outerwear.length === 0) {
    add('no_outerwear', 'No outerwear, so there is nothing for cool or wet days');
  } else {
    if (!slots.outerwear.some((garment) => garment.waterproof)) {
      add('no_waterproof', 'No waterproof outer layer for rainy days');
    }
    if (!slots.outerwear.some((garment) => garment.warmth >= 4)) {
      add('no_warm_outer', 'No warm coat for cold days');
    }
  }

  const wearable = [
    ...slots.top,
    ...slots.midlayer,
    ...slots.bottom,
    ...slots.onepiece,
    ...slots.shoes,
    ...slots.outerwear,
  ];
  if (wearable.length >= 4) {
    if (!wearable.some((garment) => garment.formality >= 4)) {
      add('nothing_dressy', 'Nothing at business formality or above for work or formal occasions');
    }
    if (!wearable.some((garment) => garment.formality <= 2)) {
      add('nothing_casual', 'Nothing casual for relaxed days');
    }
  }

  if (tops >= 3 && slots.midlayer.length === 0)
    add('no_midlayer', 'No sweater or other mid layer for cool days');

  if (tops >= 4 && bottoms >= 1 && tops >= bottoms * 3) {
    add(
      'tops_outnumber_bottoms',
      `Tops outnumber bottoms ${tops} to ${bottoms}. One more bottom would unlock many new outfits`,
    );
  } else if (bottoms >= 4 && tops >= 1 && bottoms >= tops * 2) {
    add(
      'bottoms_outnumber_tops',
      `Bottoms outnumber tops ${bottoms} to ${tops}. A few more tops would get more out of them`,
    );
  }

  if (wearable.length >= 8) {
    const neutral =
      wearable.filter((garment) => isNeutral(garment.colors[0]?.hex ?? '#808080')).length / wearable.length;
    if (neutral >= 0.95)
      add('all_neutral', 'Almost everything is a neutral. One accent colour would add range');
    else if (neutral < 0.25)
      add(
        'few_neutrals',
        'Few neutrals to anchor the stronger colours. Navy, grey, white or beige basics would help',
      );
  }

  return gaps;
}

/** Calendar day (UTC) of an ISO timestamp, or `null` when it does not start with a valid date. */
function dayOfTimestamp(timestamp: string): DayKey | null {
  const day = timestamp.slice(0, 10);
  return isDayKey(day) ? day : null;
}

/**
 * Summarises a wardrobe and its wear history as of `today`.
 *
 * `totalItems` counts everything; every other figure covers active (non-archived) garments. Wear
 * logs dated after `today`, or with malformed dates, are ignored. Never-worn pieces age from the
 * UTC date of `createdAt`.
 */
export function wardrobeInsights(
  garments: readonly Garment[],
  wearLogs: readonly WearLog[],
  today: DayKey,
): WardrobeInsights {
  const active = garments.filter((garment) => !garment.archived);
  const todayValid = isDayKey(today);
  const pastLogs = wearLogs.filter(
    (log) => isDayKey(log.date) && (!todayValid || daysBetween(log.date, today) >= 0),
  );
  const counts = wearCounts(pastLogs);
  const latest = lastWornOn(pastLogs);

  const categoryCounts = new Map<Category, number>();
  for (const garment of active)
    categoryCounts.set(garment.category, (categoryCounts.get(garment.category) ?? 0) + 1);
  const byCategory = CATEGORIES.map((category) => ({ category, count: categoryCounts.get(category) ?? 0 }));

  const colorCounts = new Map<string, { name: string; hex: string; count: number }>();
  let neutrals = 0;
  for (const garment of active) {
    const hex = garment.colors[0]?.hex;
    if (hex === undefined) continue;
    if (isNeutral(hex)) neutrals += 1;
    const named = nearestNamedColor(hex);
    const entry = colorCounts.get(named.name);
    if (entry) entry.count += 1;
    else colorCounts.set(named.name, { name: named.name, hex: named.hex, count: 1 });
  }
  const colorOrder = new Map(NAMED_COLORS.map((entry, index) => [entry.name, index]));
  const colors = [...colorCounts.values()].sort(
    (a, b) => b.count - a.count || (colorOrder.get(a.name) ?? 0) - (colorOrder.get(b.name) ?? 0),
  );

  const mostWorn: { itemId: string; count: number }[] = [];
  const neverWorn: string[] = [];
  const dormant: { itemId: string; daysSince: number }[] = [];
  const costPerWear: { itemId: string; value: number }[] = [];
  let totalValue: number | null = null;

  for (const garment of active) {
    const count = ownEntry(counts, garment.id) ?? 0;
    if (count > 0) mostWorn.push({ itemId: garment.id, count });
    else neverWorn.push(garment.id);

    if (garment.price !== null) {
      totalValue = (totalValue ?? 0) + garment.price;
      if (count > 0) costPerWear.push({ itemId: garment.id, value: roundTo(garment.price / count, 2) });
    }

    if (todayValid) {
      const since =
        count > 0 ? ownEntry(latest, garment.id) : (dayOfTimestamp(garment.createdAt) ?? undefined);
      if (since !== undefined) {
        const daysSince = daysBetween(since, today);
        if (daysSince >= DORMANT_AFTER_DAYS) dormant.push({ itemId: garment.id, daysSince });
      }
    }
  }

  const order = new Map(active.map((garment, index) => [garment.id, index]));
  const byInput = (a: { itemId: string }, b: { itemId: string }): number =>
    (order.get(a.itemId) ?? 0) - (order.get(b.itemId) ?? 0);
  mostWorn.sort((a, b) => b.count - a.count || byInput(a, b));
  dormant.sort((a, b) => b.daysSince - a.daysSince || byInput(a, b));
  costPerWear.sort((a, b) => a.value - b.value || byInput(a, b));

  let wearsLast30Days = 0;
  if (todayValid) {
    for (const log of pastLogs) if (daysBetween(log.date, today) < 30) wearsLast30Days += 1;
  }

  return {
    totalItems: garments.length,
    activeItems: active.length,
    byCategory,
    colors,
    mostWorn,
    neverWorn,
    dormant,
    costPerWear,
    totalValue: totalValue === null ? null : roundTo(totalValue, 2),
    wearsLast30Days,
    neutralShare: active.length > 0 ? neutrals / active.length : 0,
    gaps: findWardrobeGaps(garments).map((gap) => gap.message),
  };
}
