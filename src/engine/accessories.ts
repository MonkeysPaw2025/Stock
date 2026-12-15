/**
 * Choosing accessories that make sense for the day: warm ones only in the cold, sun ones only in
 * bright warm weather, a tie only for dressed-up occasions. Internal to the engine.
 */
import type { Occasion } from '@/shared/taxonomy';

import { colorDistance, pairHarmony } from './color';
import type { Piece } from './pieces';
import type { ScoringEnv } from './scoreTypes';

/** Accessories added by the generator when nothing forces more. */
export const MAX_AUTO_ACCESSORIES = 2;
/** An accessory needs at least this much reason to be included. */
const MIN_PRIORITY = 4;

/** A belt this close in colour to leather shoes counts as matching them. */
const BELT_MATCH_DISTANCE = 15;
/** A belt further than this from leather shoes is a visible mismatch when dressed up. */
const BELT_MISMATCH_DISTANCE = 22;

/** Headwear at or below this formality (a baseball cap, a bucket hat) is casual. */
const CASUAL_HEADWEAR_FORMALITY = 2;
/** Mean formality of the main pieces from which an outfit counts as dressed up. */
const DRESSY_OUTFIT_FORMALITY = 3.5;

const BELT_LOOP_BOTTOMS: ReadonlySet<string> = new Set(['jeans', 'trousers', 'chinos', 'shorts']);
const LEATHER_SHOES: ReadonlySet<string> = new Set(['loafers', 'dress_shoes', 'boots', 'heels', 'flats']);

/** How much a bag adds, by occasion. */
const BAG_PRIORITY: Record<Occasion, number> = {
  work: 5,
  travel: 5,
  date: 4,
  party: 4,
  formal: 4,
  smart_casual: 4,
  everyday: 2,
  active: 0,
  lounge: 0,
};

/** How much jewellery adds, by occasion. */
const JEWELRY_PRIORITY: Record<Occasion, number> = {
  date: 6,
  party: 6,
  formal: 6,
  smart_casual: 4,
  work: 2,
  everyday: 2,
  travel: 2,
  active: 0,
  lounge: 0,
};

/** One accessory kind per outfit: a beanie and a cap are both headwear. */
export function accessoryKind(piece: Piece): string {
  return piece.garment.subcategory === 'beanie' ? 'hat' : piece.garment.subcategory;
}

/**
 * How much sense an accessory makes with these main pieces today, 0 (leave it out) to 10.
 * Anything under 4 is not worth adding.
 */
export function accessoryPriority(accessory: Piece, main: readonly Piece[], env: ScoringEnv): number {
  const { band, bright } = env.conditions;
  const occasion = env.occasion;
  const { garment } = accessory;

  // Too far outside the occasion's formality window to belong.
  if (garment.formality < occasion.formality.min - 1 || garment.formality > occasion.formality.max + 1)
    return 0;

  switch (garment.subcategory) {
    case 'scarf':
      return band === 'freezing' ? 10 : band === 'cold' ? 9 : 0;
    case 'gloves':
      return band === 'freezing' ? 9 : band === 'cold' ? 6 : 0;
    case 'beanie':
      return band === 'freezing' ? 8 : band === 'cold' ? 5 : 0;
    case 'sunglasses':
      if (!bright) return 0;
      return band === 'warm' || band === 'hot' ? 8 : 5;
    case 'hat': {
      if (!bright || (band !== 'warm' && band !== 'hot')) return 0;
      // A casual cap does not go with tailoring: not for a dressed-up occasion, and not on top
      // of pieces that are business level or smarter on average.
      if (garment.formality <= CASUAL_HEADWEAR_FORMALITY) {
        if (occasion.formality.ideal >= 4) return 0;
        const worn = main.filter((piece) => piece.slot !== 'outerwear');
        let sum = 0;
        for (const piece of worn) sum += piece.garment.formality;
        if (worn.length > 0 && sum / worn.length >= DRESSY_OUTFIT_FORMALITY) return 0;
      }
      return 6;
    }
    case 'tie': {
      const hasShirt = main.some((piece) => piece.garment.subcategory === 'shirt');
      if (!hasShirt || occasion.formality.ideal < 4) return 0;
      return occasion.formality.ideal >= 5 ? 9 : 5;
    }
    case 'belt': {
      const bottom = main.find((piece) => piece.slot === 'bottom');
      if (!bottom || !BELT_LOOP_BOTTOMS.has(bottom.garment.subcategory)) return 0;
      if (occasion.id === 'active' || occasion.id === 'lounge') return 0;
      const shoes = main.find((piece) => piece.slot === 'shoes');
      const dressy = occasion.formality.ideal >= 3;
      let priority = dressy ? 6 : 4;
      if (shoes && LEATHER_SHOES.has(shoes.garment.subcategory)) {
        const distance = colorDistance(accessory.hex, shoes.hex);
        if (distance <= BELT_MATCH_DISTANCE) priority += 2;
        // A brown belt with black dress shoes is the classic mismatch.
        else if (distance > BELT_MISMATCH_DISTANCE && dressy) return 0;
      }
      return priority;
    }
    case 'watch':
      if (occasion.id === 'active' || occasion.id === 'lounge') return 0;
      return occasion.formality.ideal >= 3 ? 7 : 5;
    case 'bag':
      return BAG_PRIORITY[occasion.id];
    case 'jewelry':
      return JEWELRY_PRIORITY[occasion.id];
    default:
      // Not an accessory kind.
      return 0;
  }
}

/** Accessories worn near other pieces should not clash with what they sit against. */
function clashes(accessory: Piece, main: readonly Piece[]): boolean {
  const visible = accessory.garment.subcategory;
  if (
    visible !== 'scarf' &&
    visible !== 'hat' &&
    visible !== 'beanie' &&
    visible !== 'tie' &&
    visible !== 'bag'
  ) {
    return false;
  }
  const upper = main.filter(
    (piece) =>
      piece.slot === 'outerwear' ||
      piece.slot === 'midlayer' ||
      piece.slot === 'top' ||
      piece.slot === 'onepiece',
  );
  return upper.some((piece) => pairHarmony(accessory.hex, piece.hex) < 0.55);
}

/**
 * Picks accessories for an outfit. `required` accessories are always kept; up to
 * {@link MAX_AUTO_ACCESSORIES} in total are added from `candidates` (already ranked best first),
 * one per kind, most sensible first, never more than `maxTotal` altogether.
 */
export function pickAccessories(
  main: readonly Piece[],
  candidates: readonly Piece[],
  required: readonly Piece[],
  env: ScoringEnv,
  maxTotal: number,
): Piece[] {
  const chosen = [...required];
  const kinds = new Set(chosen.map(accessoryKind));
  const room = Math.min(
    Math.max(0, MAX_AUTO_ACCESSORIES - chosen.length),
    Math.max(0, maxTotal - chosen.length),
  );
  if (room === 0) return chosen;

  const ranked = candidates
    .map((piece, index) => ({ piece, index, priority: accessoryPriority(piece, main, env) }))
    .filter((entry) => entry.priority >= MIN_PRIORITY && !clashes(entry.piece, main))
    .sort((a, b) => b.priority - a.priority || a.index - b.index);

  let added = 0;
  for (const entry of ranked) {
    if (added >= room) break;
    const kind = accessoryKind(entry.piece);
    if (kinds.has(kind)) continue;
    kinds.add(kind);
    chosen.push(entry.piece);
    added += 1;
  }
  return chosen;
}
