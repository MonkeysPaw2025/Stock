/**
 * Formality sub-score: how consistent the pieces are with each other and how close the outfit
 * sits to what the occasion asks for. Internal to the engine.
 */
import { FORMALITY_LABELS } from '@/shared/taxonomy';

import { clamp } from './math';
import type { Piece } from './pieces';
import { addNote, type NoteSink, type ScoringEnv } from './scoreTypes';
import type { Slot } from './slots';
import { nameInSentence, occasionPhrase, shortName, theName, verb } from './text';

/** How much each slot sets the overall formality of an outfit. */
const FORMALITY_WEIGHT: Record<Slot, number> = {
  onepiece: 1.6,
  top: 1,
  midlayer: 0.8,
  bottom: 1,
  shoes: 0.9,
  outerwear: 0.6,
  accessory: 0.15,
};

/** Points lost by the gap between the most and least formal piece worn under the outer layer (index = levels apart). */
const SPREAD_PENALTY = [0, 0, 8, 26, 46] as const;
/** Extra points lost when a two-level spread has loungewear at the bottom (a shirt with joggers). */
const LOUNGE_MIX_PENALTY = 8;
/** Points lost per formality level between the outfit and the occasion's ideal. */
const IDEAL_RATE = 12;
/** Extra points per level below the occasion's minimum: under-dressing is the worse mistake. */
const UNDERDRESSED_RATE = 28;
/** Extra points per level above the occasion's maximum. */
const OVERDRESSED_RATE = 14;
/** Points lost for a piece one level under the occasion's minimum, and for one further under. */
const STEP_CASUAL_PENALTY = 4;
const TOO_CASUAL_PENALTY = 9;
/** Points lost for a piece more than one level over the occasion's maximum. */
const TOO_DRESSY_PENALTY = 7;
/** Points lost when an outer layer is two, or three or more, levels from what is under it. */
const OUTER_MISMATCH_PENALTY = [0, 0, 6, 12, 12] as const;

/** Shoes other than trainers and boots cost this much on an active day. */
const ACTIVE_SHOE_PENALTY = 18;
/** Denim and tailored bottoms cost this much on an active day. */
const ACTIVE_BOTTOM_PENALTY = 8;

const ACTIVE_SHOES: ReadonlySet<string> = new Set(['sneakers', 'boots']);
const STIFF_BOTTOMS: ReadonlySet<string> = new Set(['jeans', 'trousers', 'chinos', 'skirt']);

/**
 * Points one piece costs on an active day for being impractical, whatever its formality: shoes
 * that are not trainers or boots, and denim or tailored bottoms.
 */
export function activePenalty(piece: Piece): number {
  if (piece.slot === 'shoes') return ACTIVE_SHOES.has(piece.garment.subcategory) ? 0 : ACTIVE_SHOE_PENALTY;
  if (piece.slot === 'bottom')
    return STIFF_BOTTOMS.has(piece.garment.subcategory) ? ACTIVE_BOTTOM_PENALTY : 0;
  return 0;
}

const formalityLabel = (level: number): string => {
  const rounded = clamp(Math.round(level), 1, 5) as 1 | 2 | 3 | 4 | 5;
  return FORMALITY_LABELS[rounded].toLowerCase();
};

/**
 * Whether an outer layer is there to do a job in today's weather: something waterproof in the
 * wet, or a properly warm coat in the cold. Such a layer comes off indoors, so being more casual
 * than the clothes under it is not held against the outfit.
 */
function isFunctionalOuter(piece: Piece, env: ScoringEnv): boolean {
  if (piece.slot !== 'outerwear') return false;
  const { band, wet } = env.conditions;
  if (wet && piece.garment.waterproof) return true;
  return (band === 'freezing' || band === 'cold') && piece.garment.warmth >= 4;
}

/**
 * Weighted mean formality of an outfit, 1 to 5 (0 for no pieces). A tie counts for more than other
 * accessories; an outer layer worn for the weather counts for half.
 */
export function outfitFormality(pieces: readonly Piece[], env: ScoringEnv): number {
  let sum = 0;
  let weightSum = 0;
  for (const piece of pieces) {
    let weight = piece.garment.subcategory === 'tie' ? 0.4 : FORMALITY_WEIGHT[piece.slot];
    if (isFunctionalOuter(piece, env)) weight /= 2;
    sum += piece.garment.formality * weight;
    weightSum += weight;
  }
  return weightSum > 0 ? sum / weightSum : 0;
}

/**
 * Formality sub-score, 0 to 100. Starts at 100 and loses:
 *
 * - spread: 0, 0, 8, 26 or 46 points when the most and least formal pieces under the outer layer
 *   are 0 to 4 levels apart (16 for a two-level gap that starts at loungewear), plus 6 (two
 *   levels) or 12 (three or more) when an outer layer is far
 *   from the average of what it covers. A waterproof layer in the wet, or a warm coat in the cold,
 *   is never penalised for being more casual than what is under it;
 * - occasion: 12 points per level between the outfit's weighted formality and the occasion's
 *   ideal, plus 28 per level below the occasion's minimum or 14 per level above its maximum;
 * - outliers: 4 points for each piece one level below the minimum and 9 for each further below;
 *   7 for each piece more than one level above the maximum (garments, and a tie);
 * - practicality, on active days only: 18 for shoes that are not trainers or boots, 8 for jeans,
 *   tailored trousers, chinos or a skirt.
 */
export function scoreFormality(pieces: readonly Piece[], env: ScoringEnv, notes: NoteSink): number {
  if (pieces.length === 0) return 0;
  const worn = pieces.filter((piece) => piece.slot !== 'accessory');
  const inner = worn.filter((piece) => piece.slot !== 'outerwear');
  const judged = inner.length > 0 ? inner : worn.length > 0 ? worn : pieces;
  const { min, ideal, max } = env.occasion.formality;
  const occasion = occasionPhrase(env.occasion.id);
  let score = 100;

  // Spread between the pieces themselves.
  let lowest = judged[0];
  let highest = judged[0];
  let innerSum = 0;
  for (const piece of judged) {
    innerSum += piece.garment.formality;
    if (lowest && piece.garment.formality < lowest.garment.formality) lowest = piece;
    if (highest && piece.garment.formality > highest.garment.formality) highest = piece;
  }
  const spread = lowest && highest ? highest.garment.formality - lowest.garment.formality : 0;
  // Loungewear is the hardest thing to dress up: a two-level gap that starts at lounge costs more
  // than the same gap between casual and business.
  const loungeMix =
    spread === 2 && lowest !== undefined && lowest.garment.formality === 1 ? LOUNGE_MIX_PENALTY : 0;
  const spreadPenalty = (SPREAD_PENALTY[clamp(spread, 0, 4)] ?? 0) + loungeMix;
  score -= spreadPenalty;
  if ((spread >= 3 || loungeMix > 0) && lowest && highest) {
    const low = lowest;
    const high = highest;
    addNote(
      notes,
      'formality',
      'problem',
      spreadPenalty,
      () =>
        `${shortName(low.garment)} (${formalityLabel(low.garment.formality)}) and ${nameInSentence(high.garment)} (${formalityLabel(high.garment.formality)}) are ${spread} formality levels apart.`,
    );
  }

  let outerPenalty = 0;
  if (inner.length > 0) {
    const innerMean = innerSum / judged.length;
    for (const piece of worn) {
      if (piece.slot !== 'outerwear') continue;
      if (isFunctionalOuter(piece, env) && piece.garment.formality < innerMean) continue;
      const gap = Math.round(Math.abs(piece.garment.formality - innerMean));
      const penalty = OUTER_MISMATCH_PENALTY[clamp(gap, 0, 4)] ?? 0;
      if (penalty === 0) continue;
      outerPenalty += penalty;
      const smarter = piece.garment.formality > innerMean;
      addNote(
        notes,
        'formality',
        'problem',
        penalty,
        () =>
          `${shortName(piece.garment)} ${verb(piece.garment, 'is', 'are')} ${smarter ? 'smarter' : 'more casual'} than what ${verb(piece.garment, 'it goes', 'they go')} over.`,
      );
    }
  }
  score -= outerPenalty;

  // Distance from the occasion.
  const level = outfitFormality(pieces, env);
  let occasionPenalty = IDEAL_RATE * Math.abs(level - ideal);
  if (level < min) occasionPenalty += UNDERDRESSED_RATE * (min - level);
  else if (level > max) occasionPenalty += OVERDRESSED_RATE * (level - max);
  score -= occasionPenalty;
  if (level < min - 0.15) {
    addNote(
      notes,
      'formality',
      'problem',
      occasionPenalty,
      () => `Reads ${formalityLabel(level)} overall, which is too relaxed for ${occasion}.`,
    );
  } else if (level > max + 0.4) {
    addNote(
      notes,
      'formality',
      'problem',
      occasionPenalty,
      () => `Reads ${formalityLabel(level)} overall, which is dressier than ${occasion} needs.`,
    );
  }

  // Individual pieces outside the occasion's window. A tie is the one accessory that sets the
  // tone of an outfit, so it is judged like a garment here.
  let outliers = 0;
  let outlierPenalty = 0;
  const judgedAlone = [...worn, ...pieces.filter((piece) => piece.garment.subcategory === 'tie')];
  for (const piece of judgedAlone) {
    const formality = piece.garment.formality;
    if (formality < min) {
      if (isFunctionalOuter(piece, env)) continue;
      const far = formality < min - 1;
      const penalty = far ? TOO_CASUAL_PENALTY : STEP_CASUAL_PENALTY;
      outlierPenalty += penalty;
      outliers += 1;
      if (outliers <= 2) {
        addNote(notes, 'formality', 'problem', penalty + (min - formality), () =>
          far
            ? `${shortName(piece.garment)} ${verb(piece.garment, 'is', 'are')} too casual for ${occasion}.`
            : `${shortName(piece.garment)} ${verb(piece.garment, 'is', 'are')} a step casual for ${occasion}.`,
        );
      }
    } else if (formality > max + 1) {
      outlierPenalty += TOO_DRESSY_PENALTY;
      outliers += 1;
      if (outliers <= 2) {
        addNote(
          notes,
          'formality',
          'problem',
          TOO_DRESSY_PENALTY + (formality - max),
          () =>
            `${shortName(piece.garment)} ${verb(piece.garment, 'is', 'are')} dressier than ${occasion} calls for.`,
        );
      }
    }
  }
  score -= outlierPenalty;

  // Being active is about what the clothes let you do, not only how dressed up they are.
  let practicalPenalty = 0;
  if (env.occasion.id === 'active') {
    for (const piece of worn) {
      const penalty = activePenalty(piece);
      if (penalty === 0) continue;
      practicalPenalty += penalty;
      addNote(notes, 'formality', 'problem', penalty, () =>
        piece.slot === 'shoes'
          ? `${shortName(piece.garment)} ${verb(piece.garment, 'is', 'are')} not made for being active. Trainers would be.`
          : `${shortName(piece.garment)} ${verb(piece.garment, 'is', 'are')} stiff for being active.`,
      );
    }
  }
  score -= practicalPenalty;

  if (
    spreadPenalty + outerPenalty + occasionPenalty + outlierPenalty + practicalPenalty <= 10 &&
    judged.length >= 2
  ) {
    const smartest = highest;
    addNote(notes, 'formality', 'praise', 5, () => {
      if (spread === 0)
        return `Every piece sits at the ${formalityLabel(level)} level, right for ${occasion}.`;
      return smartest
        ? `The pieces sit around the ${formalityLabel(level)} level, led by ${theName(smartest.garment)}, right for ${occasion}.`
        : `The pieces sit around the ${formalityLabel(level)} level, right for ${occasion}.`;
    });
  }

  return clamp(score, 0, 100);
}
