/**
 * Recent-wear signals for outfit generation, relative to the day being planned. Internal to the
 * engine.
 */
import type { DayKey, Garment, WearLog } from '@/shared/domain';

import { daysBetween, isDayKey } from './dates';
import type { Piece } from './pieces';
import { outfitKey, slotOf, type Slot } from './slots';

/** Pieces worn this many days ago or less are "just worn". */
export const RECENT_ITEM_DAYS = 2;
/** An identical outfit worn within this many days is a repeat. */
export const RECENT_OUTFIT_DAYS = 14;
/** A piece not worn for this many days (or never) gets a small nudge back into rotation. */
export const LONG_UNWORN_DAYS = 30;

/** Rank points lost for re-wearing a piece worn yesterday or today, by slot. Two days ago costs half. */
const RECENCY_PENALTY: Record<Slot, number> = {
  top: 7,
  midlayer: 7,
  onepiece: 7,
  bottom: 4,
  shoes: 1.5,
  outerwear: 1.5,
  accessory: 0.5,
};

/** Rank points lost for proposing the exact outfit (ignoring accessories) worn in the last fortnight. */
export const REPEAT_OUTFIT_PENALTY = 12;
const FAVORITE_BONUS = 1.5;
const FAVORITE_BONUS_MAX = 3;
const UNWORN_BONUS = 1;
const UNWORN_BONUS_MAX = 2.5;

/** What the wear logs say about the days leading up to the planned day. */
export interface WearUsage {
  /** Days since each garment was last worn on or before the planned day. Absent: never worn. */
  daysSinceWorn: Map<string, number>;
  /** Keys (accessories removed) of outfits worn in the last {@link RECENT_OUTFIT_DAYS} days. */
  recentOutfitKeys: Set<string>;
  /** False when there are no logs at all, in which case "never worn" carries no information. */
  hasHistory: boolean;
}

/**
 * Reads wear logs relative to `date`. Logs after `date` and logs with malformed dates are ignored.
 */
export function buildWearUsage(
  wearLogs: readonly WearLog[],
  garments: readonly Garment[],
  date: DayKey,
): WearUsage {
  const usage: WearUsage = {
    daysSinceWorn: new Map(),
    recentOutfitKeys: new Set(),
    hasHistory: wearLogs.length > 0,
  };
  if (!isDayKey(date) || wearLogs.length === 0) return usage;

  const accessoryIds = new Set<string>();
  for (const garment of garments) {
    if (slotOf(garment) === 'accessory') accessoryIds.add(garment.id);
  }

  for (const log of wearLogs) {
    if (!isDayKey(log.date)) continue;
    const ago = daysBetween(log.date, date);
    if (ago < 0) continue;
    for (const id of log.itemIds) {
      const known = usage.daysSinceWorn.get(id);
      if (known === undefined || ago < known) usage.daysSinceWorn.set(id, ago);
    }
    if (ago <= RECENT_OUTFIT_DAYS) {
      usage.recentOutfitKeys.add(outfitKey(log.itemIds.filter((id) => !accessoryIds.has(id))));
    }
  }
  return usage;
}

/** Rank points one piece loses for having just been worn (0 when it was not). */
export function recencyPenalty(piece: Piece, usage: WearUsage): number {
  const ago = usage.daysSinceWorn.get(piece.garment.id);
  if (ago === undefined || ago > RECENT_ITEM_DAYS) return 0;
  const full = RECENCY_PENALTY[piece.slot];
  return ago <= 1 ? full : full / 2;
}

/** Whether a piece has sat unworn long enough to deserve a nudge. */
export function isLongUnworn(piece: Piece, usage: WearUsage): boolean {
  if (!usage.hasHistory) return false;
  const ago = usage.daysSinceWorn.get(piece.garment.id);
  return ago === undefined || ago >= LONG_UNWORN_DAYS;
}

/** The outfit identity used for repeat detection: non-accessory ids only. */
export function coreKeyOf(pieces: readonly Piece[]): string {
  return outfitKey(pieces.filter((piece) => piece.slot !== 'accessory').map((piece) => piece.garment.id));
}

/**
 * Rank adjustment for a whole outfit from wear history: minus recency for each just-worn piece,
 * minus {@link REPEAT_OUTFIT_PENALTY} for an exact recent repeat, plus small bonuses for favourites
 * and for pieces that have not been worn in a long time.
 */
export function freshnessAdjustment(pieces: readonly Piece[], usage: WearUsage): number {
  let adjustment = 0;
  let favorites = 0;
  let unworn = 0;
  for (const piece of pieces) {
    adjustment -= recencyPenalty(piece, usage);
    if (piece.slot === 'accessory') continue;
    if (piece.garment.favorite) favorites += FAVORITE_BONUS;
    if (isLongUnworn(piece, usage)) unworn += UNWORN_BONUS;
  }
  adjustment += Math.min(FAVORITE_BONUS_MAX, favorites) + Math.min(UNWORN_BONUS_MAX, unworn);
  if (usage.recentOutfitKeys.has(coreKeyOf(pieces))) adjustment -= REPEAT_OUTFIT_PENALTY;
  return adjustment;
}
