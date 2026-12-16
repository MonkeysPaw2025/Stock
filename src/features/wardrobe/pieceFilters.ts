/**
 * What the pieces view of the wardrobe shows: search, category, the further filters, sorting,
 * and the words for the result. Pure.
 */
import type { Garment } from '@/shared/domain';
import { CATEGORIES, SEASONS } from '@/shared/taxonomy';
import type { Category, Season } from '@/shared/taxonomy';

// The file, not the barrel: the barrel also exports components, and this module stays free of React Native.
import { filterGarments } from '@/features/common/garmentFilter';

import { COLOR_FAMILIES, garmentColorFamilies } from './colorFamily';
import type { ColorFamily } from './colorFamily';

/** The orders the grid can be in. */
export const PIECE_SORTS = ['newest', 'most_worn', 'least_worn', 'name'] as const;
export type PieceSort = (typeof PIECE_SORTS)[number];

export const PIECE_SORT_LABELS: Record<PieceSort, string> = {
  newest: 'Newest',
  most_worn: 'Most worn',
  least_worn: 'Least worn',
  name: 'Name',
};

/**
 * Which pieces are in view:
 * - `wardrobe`: everything that is not archived (the default);
 * - `favorites`: favourites that are not archived;
 * - `laundry`: pieces in the laundry that are not archived;
 * - `archived`: only archived pieces.
 */
export const PIECE_SCOPES = ['wardrobe', 'favorites', 'laundry', 'archived'] as const;
export type PieceScope = (typeof PIECE_SCOPES)[number];

export const PIECE_SCOPE_LABELS: Record<PieceScope, string> = {
  wardrobe: 'All pieces',
  favorites: 'Favourites',
  laundry: 'In the laundry',
  archived: 'Archived',
};

/** Everything the pieces view is narrowed and ordered by. */
export interface PieceFilters {
  query: string;
  /** One category, or `null` for all. */
  category: Category | null;
  scope: PieceScope;
  /** Colour families. A piece matches when any of its colours is in one of them. Empty for any colour. */
  colors: readonly ColorFamily[];
  /** A piece matches when it is for any of these seasons. Empty for any season. */
  seasons: readonly Season[];
  sort: PieceSort;
}

export const DEFAULT_PIECE_FILTERS: PieceFilters = {
  query: '',
  category: null,
  scope: 'wardrobe',
  colors: [],
  seasons: [],
  sort: 'newest',
};

/** How many of the further filters (scope, colour, season) are set. Shown on the filter button. */
export function furtherFilterCount(filters: PieceFilters): number {
  return (
    (filters.scope === 'wardrobe' ? 0 : 1) +
    (filters.colors.length > 0 ? 1 : 0) +
    (filters.seasons.length > 0 ? 1 : 0)
  );
}

/** Whether anything narrows the list at all: search, category or a further filter. Sorting does not. */
export function isFiltering(filters: PieceFilters): boolean {
  return filters.query.trim().length > 0 || filters.category !== null || furtherFilterCount(filters) > 0;
}

/** The same filters with nothing narrowing the list. The order is kept. */
export function clearPieceFilters(filters: PieceFilters): PieceFilters {
  return { ...DEFAULT_PIECE_FILTERS, sort: filters.sort };
}

function inScope(garment: Garment, scope: PieceScope): boolean {
  switch (scope) {
    case 'wardrobe':
      return !garment.archived;
    case 'favorites':
      return !garment.archived && garment.favorite;
    case 'laundry':
      return !garment.archived && garment.inLaundry;
    case 'archived':
      return garment.archived;
  }
}

/** Applies everything except the category, which the category chips need left open to count. */
function narrowWithoutCategory(garments: readonly Garment[], filters: PieceFilters): Garment[] {
  const colors = new Set<ColorFamily>(filters.colors);
  const seasons = new Set<Season>(filters.seasons);
  const scoped = garments.filter((garment) => {
    if (!inScope(garment, filters.scope)) return false;
    if (colors.size > 0 && !garmentColorFamilies(garment).some((family) => colors.has(family))) return false;
    if (seasons.size > 0 && !garment.seasons.some((season) => seasons.has(season))) return false;
    return true;
  });
  return filterGarments(scoped, { query: filters.query });
}

/** The pieces that pass the filters, in wardrobe order. */
export function filterPieces(garments: readonly Garment[], filters: PieceFilters): Garment[] {
  const narrowed = narrowWithoutCategory(garments, filters);
  return filters.category === null
    ? narrowed
    : narrowed.filter((garment) => garment.category === filters.category);
}

const byName = (a: Garment, b: Garment): number =>
  a.name.localeCompare(b.name, 'en', { sensitivity: 'base', numeric: true });

/**
 * Orders pieces. Every order is total and stable: ties fall back to the name, then to the
 * wardrobe's own order, so the grid never reshuffles between renders. Pieces saved together (one
 * photo with several pieces, the sample wardrobe) share a timestamp and keep the order they were
 * saved in, also when the newest come first.
 *
 * @param wearCounts Times worn by garment id (`selectWearCounts`). A missing id is zero.
 */
export function sortPieces(
  garments: readonly Garment[],
  sort: PieceSort,
  wearCounts: ReadonlyMap<string, number>,
): Garment[] {
  const worn = (garment: Garment): number => wearCounts.get(garment.id) ?? 0;
  const indexed = garments.map((garment, index) => ({ garment, index }));
  const compare = (a: Garment, b: Garment): number => {
    switch (sort) {
      case 'newest':
        // ISO timestamps order as text. The later one first.
        return a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0;
      case 'most_worn':
        return worn(b) - worn(a) || byName(a, b);
      case 'least_worn':
        return worn(a) - worn(b) || byName(a, b);
      case 'name':
        return byName(a, b);
    }
  };
  return indexed
    .sort((a, b) => compare(a.garment, b.garment) || a.index - b.index)
    .map((entry) => entry.garment);
}

/** A category with the number of pieces the other filters leave in it. */
export interface CategoryCount {
  category: Category;
  count: number;
}

/** What the pieces view renders. */
export interface PieceSelection {
  /** The pieces to show, filtered and sorted. */
  shown: Garment[];
  /** Pieces in the current scope before search, category, colour and season: the "of N". */
  scopeTotal: number;
  /** Categories that still have pieces under the other filters, in taxonomy order. */
  categories: CategoryCount[];
  /** Pieces under the other filters whatever their category: the count of the "All" chip. */
  allCategoriesCount: number;
  /**
   * Archived pieces that would match if the scope were `archived`. Only counted when the scope
   * is not `archived` and nothing is shown, so an empty result can point to them.
   */
  archivedMatches: number;
}

/** Runs the filters and the sort, and counts what the chips and the empty state need. */
export function selectPieces(
  garments: readonly Garment[],
  filters: PieceFilters,
  wearCounts: ReadonlyMap<string, number>,
): PieceSelection {
  const withoutCategory = narrowWithoutCategory(garments, filters);
  const counts = new Map<Category, number>();
  for (const garment of withoutCategory)
    counts.set(garment.category, (counts.get(garment.category) ?? 0) + 1);

  const filtered =
    filters.category === null
      ? withoutCategory
      : withoutCategory.filter((garment) => garment.category === filters.category);
  const shown = sortPieces(filtered, filters.sort, wearCounts);

  return {
    shown,
    scopeTotal: garments.filter((garment) => inScope(garment, filters.scope)).length,
    categories: CATEGORIES.filter((category) => counts.has(category)).map((category) => ({
      category,
      count: counts.get(category) ?? 0,
    })),
    allCategoriesCount: withoutCategory.length,
    archivedMatches:
      shown.length === 0 && filters.scope !== 'archived'
        ? filterPieces(garments, { ...filters, scope: 'archived' }).length
        : 0,
  };
}

const plural = (count: number, noun: string): string => `${count} ${count === 1 ? noun : `${noun}s`}`;

/** The count line above the grid: `"32 pieces"`, or `"5 of 32 pieces"` when something narrows it. */
export function pieceCountLabel(shown: number, total: number): string {
  return shown === total ? plural(total, 'piece') : `${shown} of ${plural(total, 'piece')}`;
}

/** The season filter's options in calendar order. */
export const SEASON_FILTER_ORDER: readonly Season[] = SEASONS;

/** Toggles a value in a list, keeping the list in the order of `order`. */
export function toggleInOrder<T>(selected: readonly T[], value: T, order: readonly T[]): T[] {
  const next = selected.includes(value) ? selected.filter((entry) => entry !== value) : [...selected, value];
  return order.filter((entry) => next.includes(entry));
}

/** Colour families in display order. Re-exported for {@link toggleInOrder}. */
export const COLOR_FILTER_ORDER: readonly ColorFamily[] = COLOR_FAMILIES;

/**
 * What a tile says under the name. When the grid is ordered by wear the count is what the user
 * is looking for; otherwise the state (archived, laundry) or the type is.
 */
export function pieceCaptionKind(sort: PieceSort): 'wear' | 'type' {
  return sort === 'most_worn' || sort === 'least_worn' ? 'wear' : 'type';
}
