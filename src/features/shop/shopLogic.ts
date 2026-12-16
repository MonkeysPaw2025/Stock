/**
 * Purchase advice rules, free of React: which way in to start with, one shape for advice from
 * either source, and the words around a verdict. The verdict itself is the engine's
 * (`evaluatePurchase`) or the AI server's; nothing here decides it.
 */
import type { PurchaseEvaluation } from '@/engine';
import type { ShopAdviceResponse, ShopVerdict } from '@/shared/api';
import type { Garment, GarmentAttributes } from '@/shared/domain';

/** The two ways to say what the piece is. */
export type ShopMode = 'describe' | 'photo';

/** Where the screen opens: the photo way when the AI server can be used, otherwise the form. */
export function initialShopMode(input: { aiReady: boolean }): ShopMode {
  return input.aiReady ? 'photo' : 'describe';
}

/** Advice about one candidate piece, from the AI stylist or from the device. */
export interface ShopAdvice {
  /** Who judged it. Shown with the result, always. */
  source: 'ai' | 'device';
  candidate: GarmentAttributes;
  verdict: ShopVerdict;
  headline: string;
  reasons: string[];
  /** Good new outfits the piece would make. Only the device counts them; `null` for the AI stylist. */
  newOutfitCount: number | null;
  /** Wardrobe pieces it pairs with, all of them still in the wardrobe. */
  pairsWith: Garment[];
  /** Wardrobe pieces it would largely duplicate. */
  duplicates: Garment[];
}

const lookUp = (ids: readonly string[], garments: readonly Garment[]): Garment[] => {
  const index = new Map(garments.map((garment) => [garment.id, garment]));
  const found: Garment[] = [];
  const seen = new Set<string>();
  for (const id of ids) {
    const garment = index.get(id);
    if (!garment || seen.has(id)) continue;
    seen.add(id);
    found.push(garment);
  }
  return found;
};

const cleanReasons = (reasons: readonly string[]): string[] => {
  const kept: string[] = [];
  for (const reason of reasons) {
    const text = reason.trim();
    if (text.length > 0 && !kept.includes(text)) kept.push(text);
  }
  return kept;
};

/** The device's evaluation as advice. */
export function adviceFromEvaluation(
  candidate: GarmentAttributes,
  evaluation: PurchaseEvaluation,
  garments: readonly Garment[],
): ShopAdvice {
  return {
    source: 'device',
    candidate,
    verdict: evaluation.verdict,
    headline: evaluation.headline,
    reasons: cleanReasons(evaluation.reasons),
    newOutfitCount: evaluation.newOutfitCount,
    pairsWith: lookUp(evaluation.pairsWithIds, garments),
    duplicates: lookUp(evaluation.duplicateIds, garments),
  };
}

/**
 * The AI stylist's answer as advice. Ids that are not in the wardrobe are left out: a piece the
 * app cannot show is not listed. The stylist does not count outfits, so that stays unknown.
 */
export function adviceFromServer(response: ShopAdviceResponse, garments: readonly Garment[]): ShopAdvice {
  const duplicates = lookUp(response.duplicateIds, garments);
  const duplicateIds = new Set(duplicates.map((garment) => garment.id));
  return {
    source: 'ai',
    candidate: response.candidate,
    verdict: response.verdict,
    headline: response.headline,
    reasons: cleanReasons(response.reasons),
    newOutfitCount: null,
    // A piece cannot be both a partner and a duplicate; the duplicate is the stronger statement.
    pairsWith: lookUp(response.pairsWithIds, garments).filter((garment) => !duplicateIds.has(garment.id)),
    duplicates,
  };
}

/** How a verdict reads. `tone` colours the verdict's mark, never the whole card. */
export const SHOP_VERDICTS: Record<
  ShopVerdict,
  {
    label: string;
    tone: 'success' | 'warning' | 'neutral';
    icon: 'checkmark-circle' | 'help-circle' | 'close-circle';
  }
> = {
  buy: { label: 'Buy it', tone: 'success', icon: 'checkmark-circle' },
  consider: { label: 'Think it over', tone: 'warning', icon: 'help-circle' },
  skip: { label: 'Skip it', tone: 'neutral', icon: 'close-circle' },
};

/** The engine stops counting at this many outfits. */
export const NEW_OUTFIT_COUNT_CAP = 18;

/** "6 new outfits", "1 new outfit", "18 or more new outfits", "No new outfits". */
export function newOutfitsLabel(count: number): string {
  const whole = Math.max(0, Math.floor(count));
  if (whole === 0) return 'No new outfits';
  if (whole >= NEW_OUTFIT_COUNT_CAP) return `${NEW_OUTFIT_COUNT_CAP} or more new outfits`;
  return `${whole} new ${whole === 1 ? 'outfit' : 'outfits'}`;
}

/** What the outfit count is counted from, as the line under it. */
export function newOutfitsCaption(count: number, wardrobeSize: number): string {
  if (wardrobeSize === 0) return 'There is nothing in your wardrobe to wear it with yet.';
  return count > 0
    ? 'Good outfits it makes with pieces you already own.'
    : 'Nothing you own makes a good outfit with it yet.';
}

/** Identity of a candidate, to tell whether the piece on screen is the one that was added. */
export function candidateKey(candidate: GarmentAttributes): string {
  return [
    candidate.name,
    candidate.subcategory,
    candidate.colors.map((color) => color.hex).join(','),
    candidate.pattern,
    candidate.material,
    candidate.formality,
    candidate.warmth,
    candidate.fit,
  ].join('|');
}
