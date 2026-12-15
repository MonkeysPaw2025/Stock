/**
 * Engine outfits in the card shape the rest of the app stores and shows.
 */
import { AiOutfitSchema } from '@/shared/api';
import type { AiOutfit } from '@/shared/api';

import type { GeneratedOutfit } from './generate';

/**
 * Generated outfits as `AiOutfit` cards (`{ name, itemIds, rationale }`): the shape the AI routes
 * return and chat messages store, so suggestions from the engine and from the server can share
 * one code path. Order is kept.
 *
 * An outfit the card contract cannot hold is left out rather than bent to fit. In practice that is
 * an outfit of a single piece, which the generator returns when a one-piece is all there is to
 * wear (no shoes, nothing to layer): a card needs at least two pieces, and so does a saved outfit.
 * Every outfit that is returned satisfies `AiOutfitSchema`.
 */
export function toAiOutfits(
  outfits: readonly Pick<GeneratedOutfit, 'name' | 'itemIds' | 'rationale'>[],
): AiOutfit[] {
  const cards: AiOutfit[] = [];
  for (const outfit of outfits) {
    const parsed = AiOutfitSchema.safeParse({
      name: outfit.name,
      itemIds: outfit.itemIds,
      rationale: outfit.rationale,
    });
    if (parsed.success) cards.push(parsed.data);
  }
  return cards;
}
