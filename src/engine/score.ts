/**
 * Outfit scoring: four sub-scores blended into a total, a verdict and a short list of specific
 * observations. Deterministic and free of side effects.
 */
import { VERDICT_THRESHOLDS } from '@/shared/domain';
import type {
  Garment,
  OutfitContext,
  OutfitScore,
  OutfitVerdict,
  StyleProfile,
  Weather,
} from '@/shared/domain';
import { OCCASION_INFO } from '@/shared/taxonomy';

import { orderPieces, toPiece, type Piece } from './pieces';
import { scoreCohesion } from './scoreCohesion';
import { scoreColor } from './scoreColor';
import { scoreFormality } from './scoreFormality';
import type { Dimension, NoteDraft, ScoringEnv } from './scoreTypes';
import { scoreWeather } from './scoreWeather';
import { truncate } from './text';
import { conditionsFor } from './weather';

export { NEUTRAL_WEATHER_SCORE } from './scoreWeather';

/**
 * Weight of each sub-score in the blend when there is a forecast. Without one, the weather weight
 * is dropped and the other three are scaled up to sum to 1, so a missing forecast neither helps
 * nor hurts.
 */
export const SCORE_WEIGHTS: Record<Dimension, number> = {
  color: 0.3,
  formality: 0.22,
  weather: 0.26,
  cohesion: 0.22,
};

/**
 * Share of the total that comes from the weakest sub-score rather than the weighted mean. One
 * badly wrong dimension (dressed for the wrong weather, say) should not be averaged away.
 */
export const WEAKEST_LINK_SHARE = 0.25;

// Lowest total for each verdict. Defined with the verdict itself in the shared contract, so the UI
// kit (which may not import the engine) bands scores with the very same numbers.
export { VERDICT_THRESHOLDS };

/** Highest total an outfit can reach without a wearable core (a top and a bottom, or a one-piece). */
export const INCOMPLETE_OUTFIT_CAP = 49;

/** Most notes returned with a score. */
const MAX_NOTES = 6;
const MAX_PROBLEM_NOTES = 4;
const MAX_PRAISE_NOTES = 3;
const MAX_NOTE_LENGTH = 160;

/** The verdict for a total score: see {@link VERDICT_THRESHOLDS}. */
export function verdictFor(total: number): OutfitVerdict {
  if (total >= VERDICT_THRESHOLDS.great) return 'great';
  if (total >= VERDICT_THRESHOLDS.good) return 'good';
  if (total >= VERDICT_THRESHOLDS.fair) return 'fair';
  return 'off';
}

/** Feels-like range, in Celsius, that a day at home is scored at whatever the forecast says. */
export const INDOOR_TEMPERATURE_RANGE_C = { min: 17, max: 25 } as const;

/** What a forecast means for someone staying in: room temperature, dry, no wind. */
function indoorWeather(weather: Weather): Weather {
  const { min, max } = INDOOR_TEMPERATURE_RANGE_C;
  const feelsLikeC = Math.min(max, Math.max(min, weather.feelsLikeC));
  return {
    ...weather,
    temperatureC: feelsLikeC,
    feelsLikeC,
    precipitationProbability: 0,
    precipitationMm: 0,
    windKph: 0,
    condition: 'cloudy',
  };
}

/**
 * Derives the per-call scoring environment from an outfit context. A lounge day is spent indoors,
 * so its forecast is replaced by the indoor equivalent. Internal.
 */
export function createScoringEnv(context: OutfitContext): ScoringEnv {
  const indoors = context.occasion === 'lounge';
  const weather = indoors && context.weather ? indoorWeather(context.weather) : context.weather;
  return {
    context: indoors ? { ...context, weather } : context,
    conditions: conditionsFor(weather),
    occasion: OCCASION_INFO[context.occasion],
    indoors,
  };
}

/** A score together with the unranked notes behind it, tagged by sub-score. Internal. */
export interface Analysis {
  score: OutfitScore;
  /** False when the outfit has no wearable core. */
  valid: boolean;
  drafts: NoteDraft[];
}

function pickNotes(drafts: readonly NoteDraft[], total: number): string[] {
  const seen = new Set<string>();
  const unique = drafts.filter((draft) => {
    if (seen.has(draft.text)) return false;
    seen.add(draft.text);
    return true;
  });
  const byWeight = (a: NoteDraft, b: NoteDraft): number => b.weight - a.weight;
  const problems = unique
    .filter((draft) => draft.kind === 'problem' && draft.weight >= 2)
    .sort(byWeight)
    .slice(0, MAX_PROBLEM_NOTES);
  const praise = unique
    .filter((draft) => draft.kind === 'praise')
    .sort(byWeight)
    .slice(0, Math.min(MAX_PRAISE_NOTES, MAX_NOTES - problems.length));
  const ordered = total >= VERDICT_THRESHOLDS.good ? [...praise, ...problems] : [...problems, ...praise];
  return ordered.slice(0, MAX_NOTES).map((draft) => truncate(draft.text, MAX_NOTE_LENGTH));
}

/**
 * Scores prepared pieces. With `withNotes` false no sentences are built, which is what the
 * generator uses while searching. Internal: app code calls {@link scoreOutfit}.
 */
export function analyzePieces(
  unordered: readonly Piece[],
  env: ScoringEnv,
  profile: StyleProfile | null,
  withNotes: boolean,
): Analysis {
  const pieces = orderPieces(unordered);
  const drafts: NoteDraft[] = [];
  const sink = withNotes ? drafts : null;

  if (pieces.length === 0) {
    return {
      score: {
        total: 0,
        color: 0,
        formality: 0,
        weather: 0,
        cohesion: 0,
        verdict: 'off',
        notes: ['No pieces picked yet.'],
      },
      valid: false,
      drafts,
    };
  }

  const color = scoreColor(pieces, sink);
  const formality = scoreFormality(pieces, env, sink);
  const weather = scoreWeather(pieces, env, sink);
  const cohesion = scoreCohesion(pieces, profile, sink);

  const hasWeather = env.conditions.hasWeather;
  const parts: [Dimension, number][] = [
    ['color', color],
    ['formality', formality],
    ['cohesion', cohesion.score],
  ];
  if (hasWeather) parts.push(['weather', weather]);

  let weightSum = 0;
  let weighted = 0;
  let weakest = 100;
  for (const [dimension, value] of parts) {
    weightSum += SCORE_WEIGHTS[dimension];
    weighted += SCORE_WEIGHTS[dimension] * value;
    weakest = Math.min(weakest, value);
  }
  const mean = weightSum > 0 ? weighted / weightSum : 0;
  let total = (1 - WEAKEST_LINK_SHARE) * mean + WEAKEST_LINK_SHARE * weakest;
  if (!cohesion.valid) total = Math.min(total, INCOMPLETE_OUTFIT_CAP);
  total = Math.round(total);

  return {
    score: {
      total,
      color: Math.round(color),
      formality: Math.round(formality),
      weather: Math.round(weather),
      cohesion: Math.round(cohesion.score),
      verdict: verdictFor(total),
      notes: withNotes ? pickNotes(drafts, total) : [],
    },
    valid: cohesion.valid,
    drafts,
  };
}

/**
 * Scores an outfit for a day and an occasion.
 *
 * Sub-scores, each 0 to 100:
 * - `color`: pair harmony across the pieces, at most about three colour families, tonal looks
 *   with a lightness step rewarded, pattern mixing (one statement pattern is fine, two bold ones
 *   cost).
 * - `formality`: how far apart the pieces are from each other and from the occasion's window,
 *   plus practicality on active days (trainers rather than loafers, joggers rather than jeans).
 * - `weather`: total warmth against the feels-like temperature, rain and snow handling, season
 *   tags. With `context.weather` null this is the neutral {@link NEUTRAL_WEATHER_SCORE} and is
 *   left out of the total. A lounge day is spent indoors: the forecast is narrowed to room
 *   temperature ({@link INDOOR_TEMPERATURE_RANGE_C}) and rain is ignored, so nobody is told to
 *   wear a coat on the sofa.
 * - `cohesion`: a complete, sensibly layered outfit (a top and a bottom or a one-piece, shoes, no
 *   duplicate slots), plus fit with the profile's liked and avoided colours, vibes and palette.
 *
 * `total` is `0.75 x weighted mean + 0.25 x weakest sub-score` using {@link SCORE_WEIGHTS},
 * rounded, and capped at {@link INCOMPLETE_OUTFIT_CAP} when the outfit has no wearable core.
 * `verdict` follows {@link VERDICT_THRESHOLDS}: great from 85, good from 70, fair from 55, off
 * below. `notes` holds up to six short sentences that name the pieces or colours involved: praise
 * first when the outfit is good or better, problems first otherwise.
 *
 * @param items The garments worn together, in any order. Availability is not checked here.
 * @param profile Optional style profile. `null` or omitted scores without personal taste.
 */
export function scoreOutfit(
  items: readonly Garment[],
  context: OutfitContext,
  profile: StyleProfile | null = null,
): OutfitScore {
  const pieces = items.map((garment) => toPiece(garment, profile));
  return analyzePieces(pieces, createScoringEnv(context), profile, true).score;
}
