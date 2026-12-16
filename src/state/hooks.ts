/**
 * React hooks over the stores. Each returns a stable reference: the same object or array on
 * every render until the data it describes actually changes, so they are safe as effect
 * dependencies and do not defeat memoised children.
 */
import { useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useStore } from 'zustand';

import type { DayKey, Garment, Outfit, PlanEntry, WearLog } from '@/shared/domain';

import { hydrationStore, selectHydrated, selectHydrationReport } from './persistence';
import type { HydrationReport } from './persistence';
import { useProfileStore } from './profileStore';
import {
  computeItemLimit,
  EMPTY_LIST,
  pickGarments,
  selectActiveGarments,
  selectGarmentIndex,
  selectLimitedGarmentCount,
  selectOutfitIndex,
  selectWearCounts,
  selectWearLogsByDay,
} from './selectors';
import type { ItemLimit } from './selectors';
import { useWardrobeStore } from './wardrobeStore';

/**
 * True once every persisted store has loaded from storage. Until then the stores hold defaults,
 * so nothing that reads or writes them should render.
 */
export function useHydrated(): boolean {
  return useStore(hydrationStore, selectHydrated);
}

/**
 * What loading from storage cost: dropped records, unreadable stores. `hasProblems` is false in
 * the normal case; when it is true the UI should say so once.
 */
export function useHydrationReport(): HydrationReport {
  return useStore(hydrationStore, selectHydrationReport);
}

/** The garment with this id, or `null`. */
export function useGarment(id: string | null | undefined): Garment | null {
  return useWardrobeStore((state) => (id ? (selectGarmentIndex(state.garments).get(id) ?? null) : null));
}

/** The outfit with this id, or `null`. */
export function useOutfit(id: string | null | undefined): Outfit | null {
  return useWardrobeStore((state) => (id ? (selectOutfitIndex(state.outfits).get(id) ?? null) : null));
}

/** Garments that are not archived, in wardrobe order. */
export function useActiveGarments(): readonly Garment[] {
  return useWardrobeStore((state) => selectActiveGarments(state.garments));
}

/**
 * The garments of an outfit (anything with `itemIds`), in its order. Pieces that are no longer in
 * the wardrobe are skipped. Returns an empty list for `null`.
 */
export function useOutfitGarments(
  outfit: { readonly itemIds: readonly string[] } | null | undefined,
): readonly Garment[] {
  const itemIds: readonly string[] = outfit?.itemIds ?? EMPTY_LIST;
  return useWardrobeStore(useShallow((state) => pickGarments(selectGarmentIndex(state.garments), itemIds)));
}

/** The plan for a day, or `null`. */
export function usePlanFor(date: DayKey): PlanEntry | null {
  return useWardrobeStore((state) => state.plans.find((plan) => plan.date === date) ?? null);
}

/** Everything logged as worn on a day, in logging order. */
export function useWearLogsFor(date: DayKey): readonly WearLog[] {
  return useWardrobeStore(
    useShallow((state): readonly WearLog[] => selectWearLogsByDay(state.wearLogs).get(date) ?? EMPTY_LIST),
  );
}

/** How many times a garment has been logged as worn. */
export function useWearCount(id: string): number {
  return useWardrobeStore((state) => selectWearCounts(state.wearLogs).get(id) ?? 0);
}

/**
 * Where the wardrobe stands against the free-tier limit. `limit` is `null` for Pro users.
 *
 * Sample pieces (`source: 'demo'`) do not count: `used` is the number of garments the user added
 * themselves, archived ones included, so loading the sample wardrobe never uses up the allowance.
 */
export function useItemLimit(): ItemLimit {
  const used = useWardrobeStore((state) => selectLimitedGarmentCount(state.garments));
  const isPro = useProfileStore((state) => state.isPro);
  return useMemo(() => computeItemLimit(used, isPro), [used, isPro]);
}
