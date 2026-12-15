/**
 * Slots: where a garment sits in an outfit, plus availability and outfit identity.
 */
import type { Garment, GarmentAttributes } from '@/shared/domain';
import { SUBCATEGORY_INFO } from '@/shared/taxonomy';

/**
 * The role a garment plays in an outfit. Tops are split by layer: a `top` is worn next to the
 * skin (tee, shirt), a `midlayer` goes over it (sweater, cardigan, hoodie). A mid layer can also
 * be worn alone, in which case it is the outfit's only top.
 */
export type Slot = 'onepiece' | 'top' | 'midlayer' | 'bottom' | 'outerwear' | 'shoes' | 'accessory';

/** Every slot, in display order: outer layers first, then head to toe, accessories last. */
export const SLOT_ORDER: readonly Slot[] = [
  'outerwear',
  'midlayer',
  'top',
  'onepiece',
  'bottom',
  'shoes',
  'accessory',
];

/** Sentence-case label for each slot. */
export const SLOT_LABELS: Record<Slot, string> = {
  onepiece: 'One-piece',
  top: 'Top',
  midlayer: 'Mid layer',
  bottom: 'Bottom',
  outerwear: 'Outerwear',
  shoes: 'Shoes',
  accessory: 'Accessory',
};

/** Outer layers that can go under another outer layer. */
const INNER_OUTERWEAR: ReadonlySet<string> = new Set(['blazer', 'vest', 'overshirt']);
/** Outer layers that go over everything. */
const SHELL_OUTERWEAR: ReadonlySet<string> = new Set(['coat', 'parka', 'raincoat']);
/** Base tops a shirt can be worn open over. */
const UNDER_SHIRT: ReadonlySet<string> = new Set(['tshirt', 'tank', 'longsleeve', 'turtleneck']);

const SLOT_RANK: Record<Slot, number> = {
  outerwear: 0,
  midlayer: 1,
  top: 2,
  onepiece: 3,
  bottom: 4,
  shoes: 5,
  accessory: 6,
};

/**
 * The slot of a garment, derived from its subcategory (the taxonomy's category and layer), so it
 * also works for attribute sets that are not in the wardrobe yet.
 */
export function slotOf(garment: Pick<GarmentAttributes, 'subcategory'>): Slot {
  const info = SUBCATEGORY_INFO[garment.subcategory];
  switch (info.category) {
    case 'top':
      return info.layer === 'mid' ? 'midlayer' : 'top';
    case 'bottom':
      return 'bottom';
    case 'onepiece':
      return 'onepiece';
    case 'outerwear':
      return 'outerwear';
    case 'shoes':
      return 'shoes';
    case 'accessory':
      return 'accessory';
  }
}

/** Order inside a slot when two pieces are layered: the one worn on the outside comes first. */
function layerRank(garment: Pick<GarmentAttributes, 'subcategory'>): number {
  if (SHELL_OUTERWEAR.has(garment.subcategory)) return 0;
  if (INNER_OUTERWEAR.has(garment.subcategory)) return 2;
  if (UNDER_SHIRT.has(garment.subcategory)) return 2;
  return 1;
}

/**
 * A copy of the garments in display order ({@link SLOT_ORDER}). Within a slot, layered pieces go
 * outside first (a coat before the blazer under it, a shirt before the tee under it); otherwise
 * garments in the same slot keep their input order.
 */
export function sortBySlot<T extends Pick<GarmentAttributes, 'subcategory'>>(garments: readonly T[]): T[] {
  return garments
    .map((garment, index) => ({ garment, index }))
    .sort((a, b) => compareForDisplay(a.garment, b.garment) || a.index - b.index)
    .map((entry) => entry.garment);
}

/**
 * Comparator behind {@link sortBySlot}: negative when `a` is displayed before `b`, 0 when they
 * share a slot and a layer.
 */
export function compareForDisplay(
  a: Pick<GarmentAttributes, 'subcategory'>,
  b: Pick<GarmentAttributes, 'subcategory'>,
): number {
  return SLOT_RANK[slotOf(a)] - SLOT_RANK[slotOf(b)] || layerRank(a) - layerRank(b);
}

/** Garments bucketed by slot, each bucket in input order. Every slot is present, possibly empty. */
export function groupBySlot<T extends Pick<GarmentAttributes, 'subcategory'>>(
  garments: readonly T[],
): Record<Slot, T[]> {
  const groups: Record<Slot, T[]> = {
    onepiece: [],
    top: [],
    midlayer: [],
    bottom: [],
    outerwear: [],
    shoes: [],
    accessory: [],
  };
  for (const garment of garments) groups[slotOf(garment)].push(garment);
  return groups;
}

/** Whether a garment can be worn today: not archived and not in the laundry. */
export function isAvailable(garment: Pick<Garment, 'archived' | 'inLaundry'>): boolean {
  return !garment.archived && !garment.inLaundry;
}

/**
 * Identity of an outfit as a set of garments: the same ids in any order, with or without
 * repeats, give the same key, and different sets always give different keys. Ids are sorted and
 * joined with `|`; a `|` or a backslash inside an id is escaped, so an id that happens to contain the
 * separator cannot make two sets look alike.
 *
 * The one definition of outfit identity: the generator's `key` and `excludeKeys` use it, and so
 * does the wardrobe store when it refuses to save the same outfit twice.
 */
export function outfitKey(itemIds: readonly string[]): string {
  return [...new Set(itemIds)]
    .sort()
    .map((id) => id.replace(/[\\|]/g, '\\$&'))
    .join('|');
}

/**
 * Whether two outerwear pieces make a sensible double layer: a blazer, vest or overshirt under a
 * coat, parka or raincoat. Any other two outer layers together count as a duplicate.
 */
export function canDoubleLayer(
  a: Pick<GarmentAttributes, 'subcategory'>,
  b: Pick<GarmentAttributes, 'subcategory'>,
): boolean {
  return (
    (INNER_OUTERWEAR.has(a.subcategory) && SHELL_OUTERWEAR.has(b.subcategory)) ||
    (INNER_OUTERWEAR.has(b.subcategory) && SHELL_OUTERWEAR.has(a.subcategory))
  );
}

/**
 * Whether two base-layer tops make a sensible pair: a shirt worn open over a tee, tank,
 * long-sleeve or turtleneck. Any other two base tops together count as a duplicate.
 */
export function canWearShirtOver(
  a: Pick<GarmentAttributes, 'subcategory'>,
  b: Pick<GarmentAttributes, 'subcategory'>,
): boolean {
  return (
    (a.subcategory === 'shirt' && UNDER_SHIRT.has(b.subcategory)) ||
    (b.subcategory === 'shirt' && UNDER_SHIRT.has(a.subcategory))
  );
}
