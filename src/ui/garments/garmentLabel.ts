/**
 * Words for garment tiles and outfit collages: what a screen reader says, and the short wear
 * count shown on a tile. Pure.
 */
import { SUBCATEGORY_INFO } from '@/shared/taxonomy';
import type { Subcategory } from '@/shared/taxonomy';

/** The parts of a garment a tile describes. */
export interface GarmentLabelInput {
  name: string;
  favorite?: boolean;
  inLaundry?: boolean;
  archived?: boolean;
  /** Times worn, or `null`/`undefined` when the tile does not show it. */
  wearCount?: number | null;
}

/** "Worn 3 times", "Worn once", "Never worn". */
export function wearCountPhrase(count: number): string {
  const times = Math.max(0, Math.floor(Number.isFinite(count) ? count : 0));
  if (times === 0) return 'Never worn';
  if (times === 1) return 'Worn once';
  return `Worn ${times} times`;
}

/** Compact wear count for a badge: "3×", capped at "99+". */
export function wearCountBadge(count: number): string {
  const times = Math.max(0, Math.floor(Number.isFinite(count) ? count : 0));
  return times > 99 ? '99+' : `${times}×`;
}

/** One sentence for a screen reader: the name, then whatever the badges show. */
export function garmentTileLabel(input: GarmentLabelInput): string {
  const parts = [input.name.trim() || 'Garment'];
  if (input.favorite) parts.push('favourite');
  // An archived piece is out of rotation whether or not it is also in the laundry.
  if (input.archived) parts.push('archived');
  else if (input.inLaundry) parts.push('in the laundry');
  if (input.wearCount !== null && input.wearCount !== undefined) {
    parts.push(wearCountPhrase(input.wearCount).toLowerCase());
  }
  return parts.join(', ');
}

/**
 * Describes an outfit by its pieces for a screen reader: "Outfit: blazer, shirt, trousers and
 * loafers". Uses garment names when given, otherwise the subcategory labels.
 */
export function outfitPiecesLabel(
  pieces: readonly { subcategory: Subcategory; name?: string | null }[],
): string {
  const names = pieces.map((piece) => piece.name?.trim() || SUBCATEGORY_INFO[piece.subcategory].label.toLowerCase());
  if (names.length === 0) return 'Empty outfit';
  if (names.length === 1) return `Outfit: ${names[0]}`;
  return `Outfit: ${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}
