/**
 * An outfit as the generator shows it: a suggestion, possibly with a piece swapped by the user.
 * Pure.
 */
import { describeOutfit } from '@/engine';
import type { SwapSuggestion } from '@/engine';
import type { OutfitSuggestion, SuggestionSource } from '@/features/common';
import type { Garment, OutfitContext, OutfitScore, OutfitSource } from '@/shared/domain';

/** One card of the generator. */
export interface ShownOutfit {
  /** Key of the suggestion the card started as. It stays the card's identity through swaps. */
  baseKey: string;
  itemIds: string[];
  name: string;
  rationale: string;
  /** The on-device engine's score for the context it is shown for. */
  score: OutfitScore;
  /** Who suggested the outfit the card started as. */
  origin: SuggestionSource;
  /** The user swapped a piece, so the outfit is no longer what was suggested. */
  adjusted: boolean;
}

/** A suggestion as a card, untouched. */
export function shownFromSuggestion(suggestion: OutfitSuggestion): ShownOutfit {
  return {
    baseKey: suggestion.key,
    itemIds: [...suggestion.itemIds],
    name: suggestion.name,
    rationale: suggestion.rationale,
    score: suggestion.score,
    origin: suggestion.source,
    adjusted: false,
  };
}

/**
 * The card after one of the engine's swap alternatives was taken. The name and the reason are
 * written again for the new set of pieces, and the card is marked as adjusted: what it shows is
 * no longer the stylist's (or the engine's) own suggestion.
 */
export function applySwap(
  shown: ShownOutfit,
  swap: Pick<SwapSuggestion, 'itemIds' | 'score'>,
  garments: readonly Garment[],
  context: OutfitContext,
): ShownOutfit {
  const index = new Map(garments.map((garment) => [garment.id, garment]));
  const items = swap.itemIds
    .map((id) => index.get(id))
    .filter((garment): garment is Garment => garment !== undefined);
  const described = describeOutfit(items, context);
  return {
    ...shown,
    itemIds: [...swap.itemIds],
    name: described.name,
    rationale: described.rationale,
    score: swap.score,
    adjusted: true,
  };
}

/** The source an outfit is saved with: an adjusted one is the user's own. */
export function savedSourceOf(shown: Pick<ShownOutfit, 'origin' | 'adjusted'>): OutfitSource {
  return shown.adjusted ? 'manual' : shown.origin;
}

/** The line above a card's name: where the outfit came from, in words. */
export function sourceLine(shown: Pick<ShownOutfit, 'origin' | 'adjusted'>): string {
  if (shown.adjusted)
    return shown.origin === 'ai' ? 'From the AI stylist, adjusted by you' : 'Adjusted by you';
  return shown.origin === 'ai' ? 'From the AI stylist' : 'Picked on this device';
}

/** A score change as it is written beside an alternative: "+4", "−2", "Same". */
export function scoreDelta(
  next: number,
  current: number,
): { label: string; direction: 'up' | 'down' | 'same' } {
  const delta = Math.round(next) - Math.round(current);
  if (delta > 0) return { label: `+${delta}`, direction: 'up' };
  if (delta < 0) return { label: `−${Math.abs(delta)}`, direction: 'down' };
  return { label: 'Same', direction: 'same' };
}
