/**
 * What the outfits view of the wardrobe shows: saved outfits narrowed by occasion and
 * favourites. Pure.
 */
import type { Outfit } from '@/shared/domain';
import { OCCASIONS } from '@/shared/taxonomy';
import type { Occasion } from '@/shared/taxonomy';

/** What the saved outfits are narrowed by. */
export interface OutfitFilters {
  /** One occasion, or `null` for all. */
  occasion: Occasion | null;
  favoritesOnly: boolean;
}

export const DEFAULT_OUTFIT_FILTERS: OutfitFilters = { occasion: null, favoritesOnly: false };

/** Whether anything narrows the list. */
export function isFilteringOutfits(filters: OutfitFilters): boolean {
  return filters.occasion !== null || filters.favoritesOnly;
}

/** The occasions at least one saved outfit is for, in the taxonomy's order. */
export function occasionsIn(outfits: readonly Pick<Outfit, 'occasion'>[]): Occasion[] {
  const present = new Set<Occasion>();
  for (const outfit of outfits) if (outfit.occasion !== null) present.add(outfit.occasion);
  return OCCASIONS.filter((occasion) => present.has(occasion));
}

/**
 * The outfits that pass the filters, newest first. Outfits saved in the same instant keep the
 * later one first, which is the order they were saved in reversed.
 */
export function filterOutfits(outfits: readonly Outfit[], filters: OutfitFilters): Outfit[] {
  return outfits
    .map((outfit, index) => ({ outfit, index }))
    .filter(({ outfit }) => {
      if (filters.favoritesOnly && !outfit.favorite) return false;
      if (filters.occasion !== null && outfit.occasion !== filters.occasion) return false;
      return true;
    })
    .sort((a, b) =>
      a.outfit.createdAt < b.outfit.createdAt
        ? 1
        : a.outfit.createdAt > b.outfit.createdAt
          ? -1
          : b.index - a.index,
    )
    .map((entry) => entry.outfit);
}

/**
 * A filter that still makes sense for the outfits there are: an occasion no outfit has any more
 * (the last one was deleted) is dropped, so the view cannot be stuck on an empty filter whose
 * chip is no longer shown.
 */
export function reconcileOutfitFilters(
  filters: OutfitFilters,
  outfits: readonly Pick<Outfit, 'occasion'>[],
): OutfitFilters {
  if (filters.occasion === null || occasionsIn(outfits).includes(filters.occasion)) return filters;
  return { ...filters, occasion: null };
}

/** The count line: `"4 outfits"`, or `"2 of 4 outfits"` when something narrows it. */
export function outfitCountLabel(shown: number, total: number): string {
  const noun = total === 1 ? 'outfit' : 'outfits';
  return shown === total ? `${total} ${noun}` : `${shown} of ${total} ${noun}`;
}
