/**
 * Packing lists for the offline stylist: a small set of pieces that combine into enough outfits
 * for a trip. Internal to the engine.
 */
import type { Garment, OutfitContext, StyleProfile, WearLog } from '@/shared/domain';

import { generateOutfits, type GeneratedOutfit } from './generate';
import { slotOf, sortBySlot, type Slot } from './slots';
import { conditionsFor } from './weather';

/** Longest trip a list is sized for; longer trips are packed as this many days with laundry. */
export const MAX_TRIP_DAYS = 21;

/** A packing list and the outfits that show it works. */
export interface PackingList {
  /** The pieces to pack, in display order. */
  garments: Garment[];
  /** Outfits made only from packed pieces, best first. */
  outfits: GeneratedOutfit[];
}

/** How many pieces of each slot a trip of `days` needs, given the weather. */
export function packingTargets(days: number, context: OutfitContext): Record<Slot, number> {
  const { band, wet, hasWeather } = conditionsFor(context.weather);
  const cool = band === 'freezing' || band === 'cold' || band === 'cool';
  const tops = Math.min(9, Math.min(days, 5) + Math.max(0, Math.ceil((days - 5) / 2)));
  const bottoms = days <= 1 ? 1 : days <= 3 ? 2 : days <= 6 ? 3 : 4;
  return {
    top: tops,
    onepiece: days >= 3 ? 1 : 0,
    bottom: bottoms,
    midlayer: cool ? (days >= 5 ? 2 : 1) : band === 'mild' || !hasWeather ? 1 : 0,
    outerwear: cool || wet || band === 'mild' || !hasWeather ? 1 : 0,
    shoes: days <= 2 ? 1 : 2,
    accessory: cool ? 3 : 2,
  };
}

/**
 * Builds a packing list by generating varied outfits for the trip and keeping the pieces they use,
 * up to the target for each slot. Because the list comes from whole outfits, everything on it is
 * known to combine with something else on it.
 */
export function buildPackingList(options: {
  days: number;
  garments: readonly Garment[];
  context: OutfitContext;
  profile: StyleProfile | null;
  wearLogs: readonly WearLog[];
  seed: string;
}): PackingList {
  const { garments, context, profile, wearLogs, seed } = options;
  const days = Math.min(MAX_TRIP_DAYS, Math.max(1, Math.trunc(options.days)));
  const targets = packingTargets(days, context);
  const byId = new Map(garments.map((garment) => [garment.id, garment]));

  const seedOutfits = generateOutfits({
    garments,
    context,
    profile,
    wearLogs,
    seed,
    count: Math.min(12, Math.max(3, days + 2)),
  });
  const packed: Garment[] = [];
  const packedIds = new Set<string>();
  const used: Record<Slot, number> = {
    top: 0,
    onepiece: 0,
    bottom: 0,
    midlayer: 0,
    outerwear: 0,
    shoes: 0,
    accessory: 0,
  };
  for (const outfit of seedOutfits) {
    for (const id of outfit.itemIds) {
      const garment = byId.get(id);
      if (!garment || packedIds.has(id)) continue;
      const slot = slotOf(garment);
      if (used[slot] >= targets[slot]) continue;
      used[slot] += 1;
      packedIds.add(id);
      packed.push(garment);
    }
  }

  const outfits =
    packed.length > 0
      ? generateOutfits({ garments: packed, context, profile, wearLogs, seed, count: 3 })
      : [];
  return { garments: sortBySlot(packed), outfits };
}
