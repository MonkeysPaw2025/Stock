/**
 * Comparing two outfits for the same day: the local counterpart of the photo "battle".
 */
import type { Garment, OutfitContext, OutfitScore, StyleProfile } from '@/shared/domain';

import { toPiece } from './pieces';
import { analyzePieces, createScoringEnv, SCORE_WEIGHTS, type Analysis } from './score';
import type { Dimension, NoteDraft } from './scoreTypes';
import { lowerFirst, truncate } from './text';

/** Result of {@link compareOutfits}. */
export interface OutfitComparison {
  winner: 'a' | 'b' | 'tie';
  scoreA: OutfitScore;
  scoreB: OutfitScore;
  /** The one thing that decided it, as a user-facing sentence. At most 200 characters. */
  deciding: string;
}

/** Totals this close (in points) are a tie. */
export const COMPARE_TIE_MARGIN = 2;

const MAX_DECIDING_LENGTH = 200;

const DIMENSION_LABELS: Record<Dimension, string> = {
  color: 'colour',
  formality: 'formality',
  weather: 'weather',
  cohesion: 'cohesion',
};

function topNote(
  drafts: readonly NoteDraft[],
  dimension: Dimension,
  kind: NoteDraft['kind'],
): NoteDraft | null {
  let best: NoteDraft | null = null;
  for (const draft of drafts) {
    if (draft.dimension !== dimension || draft.kind !== kind) continue;
    if (!best || draft.weight > best.weight) best = draft;
  }
  return best;
}

/**
 * Scores two outfits for the same context and names a winner.
 *
 * The winner is the higher total; totals within {@link COMPARE_TIE_MARGIN} points are a tie.
 * `deciding` names the sub-score where the winner gained the most (weighted as in the total) and
 * the concrete reason: the loser's main problem there if it has one ("What held B back: ..."),
 * otherwise the winner's main strength. Outfits are referred to as "A" and "B".
 */
export function compareOutfits(
  a: readonly Garment[],
  b: readonly Garment[],
  context: OutfitContext,
  profile: StyleProfile | null = null,
): OutfitComparison {
  const env = createScoringEnv(context);
  const analysisA = analyzePieces(
    a.map((garment) => toPiece(garment, profile)),
    env,
    profile,
    true,
  );
  const analysisB = analyzePieces(
    b.map((garment) => toPiece(garment, profile)),
    env,
    profile,
    true,
  );
  const scoreA = analysisA.score;
  const scoreB = analysisB.score;
  const gap = scoreA.total - scoreB.total;

  if (Math.abs(gap) <= COMPARE_TIE_MARGIN) {
    return {
      winner: 'tie',
      scoreA,
      scoreB,
      deciding:
        scoreA.total === scoreB.total
          ? `Too close to call: both score ${scoreA.total}. Wear the one you feel better in.`
          : `Too close to call: ${scoreA.total} against ${scoreB.total}. Wear the one you feel better in.`,
    };
  }

  const winner = gap > 0 ? 'a' : 'b';
  const [won, lost, wonLabel, lostLabel]: [Analysis, Analysis, string, string] =
    winner === 'a' ? [analysisA, analysisB, 'A', 'B'] : [analysisB, analysisA, 'B', 'A'];

  const dimensions: Dimension[] = env.conditions.hasWeather
    ? ['color', 'formality', 'weather', 'cohesion']
    : ['color', 'formality', 'cohesion'];
  let deciding: Dimension = 'color';
  let largest = Number.NEGATIVE_INFINITY;
  for (const dimension of dimensions) {
    const lead = SCORE_WEIGHTS[dimension] * (won.score[dimension] - lost.score[dimension]);
    if (lead > largest) {
      largest = lead;
      deciding = dimension;
    }
  }

  const label = DIMENSION_LABELS[deciding];
  const problem = topNote(lost.drafts, deciding, 'problem');
  const praise = topNote(won.drafts, deciding, 'praise');
  let sentence: string;
  // A note may open with its subject ("The blazer is...") or with a verb ("Reads casual..."), so
  // it follows a colon rather than being fitted into a sentence about the outfit.
  if (problem) sentence = `${wonLabel} wins on ${label}. What held ${lostLabel} back: ${lowerFirst(problem.text)}`;
  else if (praise) sentence = `${wonLabel} wins on ${label}. ${praise.text}`;
  else sentence = `${wonLabel} wins on ${label}: ${won.score[deciding]} against ${lost.score[deciding]}.`;

  return { winner, scoreA, scoreB, deciding: truncate(sentence, MAX_DECIDING_LENGTH) };
}
