/**
 * Derived data. Every selector here is pure and memoised on the identity of its input array:
 * calling it again with the same array returns the same object, which is what lets components
 * subscribe to derived values without re-rendering on unrelated store changes.
 */
import { lastWornOn, wearCounts } from '@/engine';
import type { DayKey, Garment, Outfit, WearLog } from '@/shared/domain';

import { FREE_ITEM_LIMIT } from '@/services/purchases';

/** Wraps a one-argument function so each distinct input object is computed once. */
function memoizeByIdentity<Input extends object, Output>(
  compute: (input: Input) => Output,
): (input: Input) => Output {
  const cache = new WeakMap<Input, { value: Output }>();
  return (input) => {
    const cached = cache.get(input);
    if (cached) return cached.value;
    const value = compute(input);
    cache.set(input, { value });
    return value;
  };
}

/** A shared empty list, so "nothing" is always the same reference. */
export const EMPTY_LIST: readonly never[] = Object.freeze([]);

/** Garments by id. */
export const selectGarmentIndex: (garments: readonly Garment[]) => ReadonlyMap<string, Garment> =
  memoizeByIdentity((garments) => new Map(garments.map((garment) => [garment.id, garment])));

/** Outfits by id. */
export const selectOutfitIndex: (outfits: readonly Outfit[]) => ReadonlyMap<string, Outfit> =
  memoizeByIdentity((outfits) => new Map(outfits.map((outfit) => [outfit.id, outfit])));

/** Garments that are not archived, in wardrobe order. */
export const selectActiveGarments: (garments: readonly Garment[]) => readonly Garment[] = memoizeByIdentity(
  (garments) => garments.filter((garment) => !garment.archived),
);

// The two wear summaries below are the engine's (`wearCounts`, `lastWornOn`), memoised and handed
// out as maps: the numbers on a garment tile are the numbers the generator and insights use.

/**
 * How many wear logs include each garment. A garment listed twice in one log counts once.
 * Garments never worn are absent.
 */
export const selectWearCounts: (wearLogs: readonly WearLog[]) => ReadonlyMap<string, number> =
  memoizeByIdentity((wearLogs) => new Map(Object.entries(wearCounts(wearLogs))));

/** The most recent day each garment was worn. Garments never worn are absent. */
export const selectLastWornDays: (wearLogs: readonly WearLog[]) => ReadonlyMap<string, DayKey> =
  memoizeByIdentity((wearLogs) => new Map(Object.entries(lastWornOn(wearLogs))));

/** Wear logs grouped by day, each group in logging order. */
export const selectWearLogsByDay: (wearLogs: readonly WearLog[]) => ReadonlyMap<DayKey, readonly WearLog[]> =
  memoizeByIdentity((wearLogs) => {
    const groups = new Map<DayKey, WearLog[]>();
    for (const log of wearLogs) {
      const group = groups.get(log.date);
      if (group) group.push(log);
      else groups.set(log.date, [log]);
    }
    return groups;
  });

/** The garments of an outfit, in the outfit's order. Ids that are no longer in the wardrobe are skipped. */
export function pickGarments(index: ReadonlyMap<string, Garment>, itemIds: readonly string[]): Garment[] {
  const garments: Garment[] = [];
  for (const itemId of itemIds) {
    const garment = index.get(itemId);
    if (garment) garments.push(garment);
  }
  return garments;
}

/** Where the wardrobe stands against the free-tier size limit. */
export interface ItemLimit {
  /** Most garments allowed, or `null` when there is no limit (Pro, or the limit is disabled). */
  limit: number | null;
  /** Garments in the wardrobe. Archived and demo pieces count like any other. */
  used: number;
  /** Garments that can still be added, or `null` when there is no limit. Never negative. */
  remaining: number | null;
  /** Whether one more garment can be added. */
  canAdd: boolean;
}

/**
 * Computes the item limit.
 *
 * @param freeLimit The free-tier limit; `0` (or anything that is not a positive number) disables it.
 */
export function computeItemLimit(
  used: number,
  isPro: boolean,
  freeLimit: number = FREE_ITEM_LIMIT,
): ItemLimit {
  const count = Math.max(0, Math.floor(used));
  const limited = !isPro && Number.isFinite(freeLimit) && freeLimit > 0;
  if (!limited) return { limit: null, used: count, remaining: null, canAdd: true };
  const limit = Math.floor(freeLimit);
  const remaining = Math.max(0, limit - count);
  return { limit, used: count, remaining, canAdd: remaining > 0 };
}
