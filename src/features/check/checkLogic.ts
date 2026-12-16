/**
 * The outfit check's rules, free of React: which way in to start with, the words for the AI
 * stylist's verdict, and what a selection of pieces is called.
 */
import { describeOutfit } from '@/engine';
import { CHECK_CATEGORY_KEYS } from '@/shared/api';
import type { CheckVerdict, OutfitCheckResponse } from '@/shared/api';
import type { Garment, Outfit, OutfitContext } from '@/shared/domain';

/** The two ways into the check. */
export type CheckMode = 'photo' | 'wardrobe';

/**
 * Where the screen opens. A link that names a saved outfit opens the wardrobe way with it. Otherwise
 * the photo way leads when the AI server can be used, and the wardrobe way, which always works,
 * when it cannot.
 */
export function initialCheckMode(input: { hasOutfitParam: boolean; aiReady: boolean }): CheckMode {
  if (input.hasOutfitParam) return 'wardrobe';
  return input.aiReady ? 'photo' : 'wardrobe';
}

/** The pieces being checked from the wardrobe, and the saved outfit they came from, if any. */
export interface CheckSelection {
  itemIds: string[];
  /** Set while the selection is exactly a saved outfit. Cleared as soon as the pieces change. */
  outfitId: string | null;
}

export const EMPTY_SELECTION: CheckSelection = { itemIds: [], outfitId: null };

/** A saved outfit as a selection. */
export function selectionFromOutfit(outfit: Pick<Outfit, 'id' | 'itemIds'>): CheckSelection {
  return { itemIds: [...outfit.itemIds], outfitId: outfit.id };
}

const sameSet = (a: readonly string[], b: readonly string[]): boolean => {
  if (new Set(a).size !== new Set(b).size) return false;
  const set = new Set(a);
  return b.every((id) => set.has(id));
};

/**
 * The selection after the user picked pieces by hand. It stays tied to the saved outfit only
 * while it is still the same set of pieces.
 */
export function selectionFromPieces(
  itemIds: readonly string[],
  previous: CheckSelection,
  outfits: readonly Outfit[],
): CheckSelection {
  const unique = [...new Set(itemIds)];
  const outfit = previous.outfitId ? outfits.find((entry) => entry.id === previous.outfitId) : undefined;
  return { itemIds: unique, outfitId: outfit && sameSet(outfit.itemIds, unique) ? outfit.id : null };
}

/** What the checked set of pieces is called: the saved outfit's name, or one made up from the pieces. */
export function selectionName(
  selection: CheckSelection,
  items: readonly Garment[],
  outfits: readonly Outfit[],
  context: OutfitContext,
): string {
  const outfit = selection.outfitId ? outfits.find((entry) => entry.id === selection.outfitId) : undefined;
  if (outfit) return outfit.name;
  if (items.length === 0) return 'Nothing chosen';
  if (items.length === 1) return items[0]?.name ?? 'One piece';
  return describeOutfit(items, context).name;
}

/** How the AI stylist's verdict reads. The words are the app's; the verdict is the server's. */
export const CHECK_VERDICTS: Record<CheckVerdict, { label: string; tone: 'success' | 'warning' | 'danger' }> =
  {
    yes: { label: 'Yes, wear it', tone: 'success' },
    almost: { label: 'Almost there', tone: 'warning' },
    no: { label: 'Not this one', tone: 'danger' },
  };

/**
 * The category scores in the app's fixed order (colour, fit, proportion, texture, occasion),
 * one row per category: a key the server repeated is shown once, as it first came.
 */
export function orderedCategories(
  categories: OutfitCheckResponse['categories'],
): OutfitCheckResponse['categories'] {
  const byKey = new Map<string, OutfitCheckResponse['categories'][number]>();
  for (const category of categories) if (!byKey.has(category.key)) byKey.set(category.key, category);
  return CHECK_CATEGORY_KEYS.flatMap((key) => {
    const category = byKey.get(key);
    return category ? [category] : [];
  });
}

/** Lines of text worth showing: trimmed, with blanks and repeats left out. */
export function usableLines(lines: readonly string[]): string[] {
  const seen = new Set<string>();
  const kept: string[] = [];
  for (const line of lines) {
    const text = line.trim();
    if (text.length === 0 || seen.has(text.toLowerCase())) continue;
    seen.add(text.toLowerCase());
    kept.push(text);
  }
  return kept;
}
