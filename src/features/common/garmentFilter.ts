/**
 * Finding garments in a list: text search, category and slot filters, and the order a picker
 * shows them in. Pure.
 */
import { slotOf } from '@/engine';
import type { Slot } from '@/engine';
import type { Garment } from '@/shared/domain';
import { CATEGORIES, CATEGORY_LABELS, MATERIAL_LABELS, SUBCATEGORY_INFO } from '@/shared/taxonomy';
import type { Category } from '@/shared/taxonomy';

/** What a list of garments is narrowed by. Every part is optional. */
export interface GarmentFilter {
  /** Free text. Every word must match the name, brand, type, category, material or a colour. */
  query?: string;
  /** Keep one category, or all with `null`. */
  category?: Category | null;
  /** Keep only garments worn in these outfit slots (the engine's `slotOf`). */
  slots?: readonly Slot[] | null;
  /** Keep archived garments. Defaults to `true`: a picker shows them, marked. */
  includeArchived?: boolean;
  /** Garments to leave out, by id. */
  excludeIds?: readonly string[];
}

/** Lower-cases and strips accents, so "Écru" matches "ecru". */
function fold(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/** The words a garment can be found by, folded. */
function haystack(garment: Garment): string {
  const info = SUBCATEGORY_INFO[garment.subcategory];
  return fold(
    [
      garment.name,
      garment.brand ?? '',
      info.label,
      CATEGORY_LABELS[garment.category].singular,
      CATEGORY_LABELS[garment.category].plural,
      MATERIAL_LABELS[garment.material],
      ...garment.colors.map((color) => color.name),
    ].join(' '),
  );
}

/** The words of a query, folded. An empty list matches everything. */
export function queryWords(query: string): string[] {
  return fold(query)
    .split(/\s+/)
    .filter((word) => word.length > 0);
}

/**
 * Whether a garment matches a search. Every word of the query must appear somewhere in the
 * garment's name, brand, type ("blazer"), category ("shoes"), material or colour names, so
 * "navy wool" finds a navy wool coat. Case and accents are ignored. A blank query matches.
 */
export function garmentMatchesQuery(garment: Garment, query: string): boolean {
  const words = queryWords(query);
  if (words.length === 0) return true;
  const text = haystack(garment);
  return words.every((word) => text.includes(word));
}

/** Narrows a list of garments. Order is kept. */
export function filterGarments(garments: readonly Garment[], filter: GarmentFilter): Garment[] {
  const words = queryWords(filter.query ?? '');
  const excluded = new Set(filter.excludeIds ?? []);
  const slots = filter.slots && filter.slots.length > 0 ? new Set<Slot>(filter.slots) : null;
  const includeArchived = filter.includeArchived ?? true;
  return garments.filter((garment) => {
    if (excluded.has(garment.id)) return false;
    if (!includeArchived && garment.archived) return false;
    if (filter.category && garment.category !== filter.category) return false;
    if (slots && !slots.has(slotOf(garment))) return false;
    if (words.length === 0) return true;
    const text = haystack(garment);
    return words.every((word) => text.includes(word));
  });
}

/** 0 for a piece that can be worn now, 1 for one in the laundry, 2 for an archived one. */
const availabilityRank = (garment: Pick<Garment, 'archived' | 'inLaundry'>): number =>
  garment.archived ? 2 : garment.inLaundry ? 1 : 0;

/**
 * The order a picker shows garments in: wearable pieces first, then those in the laundry, then
 * archived ones. Within each group the wardrobe's own order is kept.
 */
export function sortForPicker<T extends Pick<Garment, 'archived' | 'inLaundry'>>(
  garments: readonly T[],
): T[] {
  return garments
    .map((garment, index) => ({ garment, index }))
    .sort((a, b) => availabilityRank(a.garment) - availabilityRank(b.garment) || a.index - b.index)
    .map((entry) => entry.garment);
}

/** The categories that have at least one garment, in the taxonomy's order, with their counts. */
export function categoryCounts(
  garments: readonly Pick<Garment, 'category'>[],
): { category: Category; count: number }[] {
  const counts = new Map<Category, number>();
  for (const garment of garments) counts.set(garment.category, (counts.get(garment.category) ?? 0) + 1);
  return CATEGORIES.filter((category) => counts.has(category)).map((category) => ({
    category,
    count: counts.get(category) ?? 0,
  }));
}

/**
 * Toggles an id in a selection. With `max`, adding to a full selection drops the oldest pick
 * when `max` is 1 (so a single choice just moves) and is refused otherwise.
 */
export function toggleSelection(selected: readonly string[], id: string, max?: number): string[] {
  if (selected.includes(id)) return selected.filter((entry) => entry !== id);
  if (max !== undefined && selected.length >= max) return max === 1 ? [id] : [...selected];
  return [...selected, id];
}
