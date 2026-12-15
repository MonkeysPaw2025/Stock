/**
 * Wear history: counts and last-worn days derived from wear logs, and the summaries of the
 * wardrobe and profile that are sent to the AI server.
 */
import { MAX_GARMENTS_PER_REQUEST, type GarmentSummary, type ProfileSummary } from '@/shared/api';
import type { DayKey, Garment, StyleProfile, WearLog } from '@/shared/domain';

import { normalizeHex } from './color';
import { daysBetween, isDayKey } from './dates';
import { isAvailable } from './slots';

/**
 * Reads one entry of a record keyed by garment id, ignoring anything inherited: an id such as
 * `"constructor"` must not read as `Object.prototype.constructor`. Internal to the engine.
 */
export function ownEntry<T>(record: Readonly<Record<string, T>>, id: string): T | undefined {
  return Object.prototype.hasOwnProperty.call(record, id) ? record[id] : undefined;
}

/**
 * How many times each garment was worn. A garment listed twice in one log counts once. Ids with no
 * wears are absent, so read with `counts[id] ?? 0`.
 */
export function wearCounts(wearLogs: readonly WearLog[]): Record<string, number> {
  // Counted in a Map so that an id which happens to be the name of an Object.prototype member
  // ("constructor", "toString") starts from zero like any other.
  const counts = new Map<string, number>();
  for (const log of wearLogs) {
    for (const id of new Set(log.itemIds)) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return Object.fromEntries(counts);
}

/** The most recent day each garment was worn. Ids never worn are absent. */
export function lastWornOn(wearLogs: readonly WearLog[]): Record<string, DayKey> {
  const latest = new Map<string, DayKey>();
  for (const log of wearLogs) {
    for (const id of log.itemIds) {
      const current = latest.get(id);
      if (current === undefined || log.date > current) latest.set(id, log.date);
    }
  }
  return Object.fromEntries(latest);
}

/**
 * Whole days from a wear to `today`, never negative (a log dated after `today` counts as today).
 * `null` when the day is missing or malformed.
 */
export function daysSince(day: DayKey | undefined, today: DayKey): number | null {
  if (day === undefined || !isDayKey(day) || !isDayKey(today)) return null;
  return Math.max(0, daysBetween(day, today));
}

/**
 * The wardrobe as the server sees it: attributes plus usage signals, never photos, notes, prices or
 * brands. Only available garments (not archived, not in the laundry) are included, in input order.
 *
 * A request may carry at most `MAX_GARMENTS_PER_REQUEST` (400) garments. A larger wardrobe is
 * trimmed to that many, keeping favourites first, then the most worn, then the most recently
 * worn.
 */
export function toGarmentSummaries(
  garments: readonly Garment[],
  wearLogs: readonly WearLog[],
  today: DayKey,
): GarmentSummary[] {
  const counts = wearCounts(wearLogs);
  const latest = lastWornOn(wearLogs);
  const summaries = garments
    .filter(isAvailable)
    .map((garment, index): { summary: GarmentSummary; index: number } => ({
      index,
      summary: {
        name: garment.name,
        category: garment.category,
        subcategory: garment.subcategory,
        colors: garment.colors.map((entry) => ({ hex: entry.hex, name: entry.name })),
        pattern: garment.pattern,
        material: garment.material,
        formality: garment.formality,
        warmth: garment.warmth,
        seasons: [...garment.seasons],
        waterproof: garment.waterproof,
        fit: garment.fit,
        id: garment.id,
        favorite: garment.favorite,
        wearCount: ownEntry(counts, garment.id) ?? 0,
        lastWornDaysAgo: daysSince(ownEntry(latest, garment.id), today),
      },
    }));
  if (summaries.length <= MAX_GARMENTS_PER_REQUEST) return summaries.map((entry) => entry.summary);

  const recency = (summary: GarmentSummary): number => summary.lastWornDaysAgo ?? Number.POSITIVE_INFINITY;
  return [...summaries]
    .sort(
      (a, b) =>
        Number(b.summary.favorite) - Number(a.summary.favorite) ||
        b.summary.wearCount - a.summary.wearCount ||
        recency(a.summary) - recency(b.summary) ||
        a.index - b.index,
    )
    .slice(0, MAX_GARMENTS_PER_REQUEST)
    .sort((a, b) => a.index - b.index)
    .map((entry) => entry.summary);
}

const upperHexes = (values: readonly string[], limit: number): string[] => {
  const result: string[] = [];
  for (const value of values) {
    const hex = normalizeHex(value);
    if (hex !== null && !result.includes(hex)) result.push(hex);
  }
  return result.slice(0, limit);
};

/**
 * The slice of a style profile that is useful to the model: presentation, vibes, fit preference,
 * liked and avoided colours, and the palette hex values from the colour analysis (empty when none
 * was done). Names, goals and the weekly plan stay on the device.
 */
export function toProfileSummary(profile: StyleProfile): ProfileSummary {
  return {
    presentation: profile.presentation,
    vibes: profile.vibes.slice(0, 4),
    fitPreference: profile.fitPreference,
    likedColors: upperHexes(profile.likedColors, 8),
    avoidedColors: upperHexes(profile.avoidedColors, 8),
    paletteColors: upperHexes(profile.colorProfile?.palette.map((entry) => entry.hex) ?? [], 16),
  };
}
