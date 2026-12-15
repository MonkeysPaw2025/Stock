/**
 * Naming and explaining an outfit in plain words.
 */
import type { Garment, OutfitContext } from '@/shared/domain';

import { groupPieces, orderPieces, toPiece, type Piece } from './pieces';
import { analyzePieces, createScoringEnv } from './score';
import type { Dimension, NoteDraft, NoteTopic, ScoringEnv } from './scoreTypes';
import {
  colorWord,
  joinList,
  nameInSentence,
  occasionPhrase,
  shortName,
  theName,
  truncate,
  upperFirst,
  verb,
} from './text';

/** Longest outfit name produced (the outfit schema allows 60). */
const MAX_NAME_LENGTH = 60;
/** Longest rationale produced (the outfit schema allows 400). */
const MAX_RATIONALE_LENGTH = 400;
/** A sub-score at or above this is described in positive terms. */
const POSITIVE_THRESHOLD = 75;
/** A too-light or too-warm problem costing at least this many points is stated in the rationale. */
const STATED_WARMTH_PROBLEM = 10;
/** A structural problem costing at least this many points (a tie with no shirt, two pairs of shoes) is stated too. */
const STATED_STRUCTURE_PROBLEM = 20;

const topProblem = (drafts: readonly NoteDraft[], dimension: Dimension): NoteDraft | null => {
  let best: NoteDraft | null = null;
  for (const draft of drafts) {
    if (draft.dimension !== dimension || draft.kind !== 'problem') continue;
    if (!best || draft.weight > best.weight) best = draft;
  }
  return best;
};

/** The weightiest weather problem about one subject: too light or too warm, or nothing waterproof. */
const weatherProblem = (drafts: readonly NoteDraft[], topic: NoteTopic): NoteDraft | null => {
  let best: NoteDraft | null = null;
  for (const draft of drafts) {
    if (draft.dimension !== 'weather' || draft.kind !== 'problem' || draft.topic !== topic) continue;
    if (!best || draft.weight > best.weight) best = draft;
  }
  return best;
};

function outfitName(pieces: readonly Piece[]): string {
  const groups = groupPieces(pieces);
  const onepiece = groups.onepiece[0];
  const outer = groups.outerwear[0];
  const upper = outer ?? groups.midlayer[0] ?? groups.top[0];
  const bottom = groups.bottom[0];
  const shoes = groups.shoes[0];

  let first: Piece | undefined;
  let second: Piece | undefined;
  let joiner = 'and';
  if (onepiece) {
    first = onepiece;
    second = outer ?? groups.midlayer[0];
    if (!second && shoes) {
      second = shoes;
      joiner = 'with';
    }
  } else {
    first = upper ?? bottom;
    second = upper ? (bottom ?? shoes) : shoes;
    if (upper && !bottom && shoes) joiner = 'with';
  }
  first ??= pieces[0];
  if (!first) return 'Empty outfit';
  if (!second || second === first) return truncate(shortName(first.garment), MAX_NAME_LENGTH);
  return truncate(`${shortName(first.garment)} ${joiner} ${nameInSentence(second.garment)}`, MAX_NAME_LENGTH);
}

function weatherSentence(
  pieces: readonly Piece[],
  env: ScoringEnv,
  weatherScore: number,
  drafts: readonly NoteDraft[],
): string | null {
  const { conditions } = env;
  if (!conditions.hasWeather) return null;
  if (weatherScore < POSITIVE_THRESHOLD) return topProblem(drafts, 'weather')?.text ?? null;
  // Indoors there is nothing to say about the weather unless something is wrong.
  if (env.indoors) return null;

  const { band, wet, snowy } = conditions;
  const groups = groupPieces(pieces);
  const outer = groups.outerwear[0];
  const mid = groups.midlayer[0];
  const under = mid ?? groups.top[0] ?? groups.onepiece[0];
  const day = `a ${band} day`;
  const shell = wet ? groups.outerwear.find((piece) => piece.garment.waterproof) : undefined;
  const wetWord = snowy ? 'snow' : 'rain';

  // The score can still be high with one thing wrong for the temperature (a blazer for a coat,
  // shorts in the cold). Say that rather than claim the outfit is warm or light enough.
  // Likewise a wet day with nothing waterproof on top: the rest may be right, but say it.
  const misjudged = weatherProblem(drafts, 'warmth');
  const unprotected = weatherProblem(drafts, 'unprotected')?.text ?? null;
  if (misjudged) {
    const covers = shell
      ? `${shortName(shell.garment)} ${verb(shell.garment, 'covers', 'cover')} the ${wetWord}.`
      : null;
    // A marginal miss is left to the notes; anything bigger is said here too.
    const stated = misjudged.weight >= STATED_WARMTH_PROBLEM ? misjudged.text : null;
    const parts = [covers, stated, unprotected].filter((part): part is string => part !== null);
    return parts.length > 0 ? parts.join(' ') : null;
  }

  let warmth: string;
  switch (band) {
    case 'freezing':
    case 'cold':
      warmth =
        outer && under
          ? `${nameInSentence(outer.garment)} over ${theName(under.garment)} holds up on ${day}`
          : `the layers hold up on ${day}`;
      break;
    case 'cool':
      if (outer)
        warmth = `${theName(outer.garment)} ${verb(outer.garment, 'takes', 'take')} the edge off ${day}`;
      else if (mid)
        warmth = `${theName(mid.garment)} ${verb(mid.garment, 'is', 'are')} enough for ${day} without a jacket`;
      else warmth = `the weight works for ${day}`;
      break;
    case 'mild':
      warmth = outer
        ? `${theName(outer.garment)} ${verb(outer.garment, 'is', 'are')} an easy layer for ${day}`
        : `the weight suits ${day}`;
      break;
    case 'warm':
      warmth = `light pieces suit ${day}`;
      break;
    case 'hot':
      warmth = `it stays light for ${day}`;
      break;
  }

  if (shell) {
    const covers = `${shortName(shell.garment)} ${verb(shell.garment, 'covers', 'cover')} the ${wetWord}`;
    if (shell !== outer) return `${covers}, and ${warmth}.`;
    const cold = band === 'freezing' || band === 'cold';
    if (cold && under)
      return `${covers} and, over ${theName(under.garment)}, ${verb(shell.garment, 'holds', 'hold')} up on ${day}.`;
    if (band === 'warm' || band === 'hot') return `${covers}, and the rest stays light for ${day}.`;
    return `${covers} on ${day}.`;
  }
  return unprotected ? `${upperFirst(warmth)}. ${unprotected}` : `${upperFirst(warmth)}.`;
}

/** What to say about colour: a clause to build a sentence on, or a problem that stands as its own sentence. */
interface ColorClause {
  text: string;
  /** True when `text` is a problem note (without its final full stop) rather than praise. */
  problem: boolean;
}

function colorClause(
  pieces: readonly Piece[],
  colorScore: number,
  drafts: readonly NoteDraft[],
): ColorClause {
  const main = pieces.filter((piece) => piece.slot !== 'accessory');
  const words = (list: readonly Piece[], limit: number): string[] => {
    const result: string[] = [];
    for (const piece of list) {
      const word = colorWord(piece.garment);
      if (!result.includes(word)) result.push(word);
    }
    return result.slice(0, limit);
  };
  if (colorScore < POSITIVE_THRESHOLD) {
    const problem = topProblem(drafts, 'color');
    if (problem) return { text: problem.text.replace(/\.$/, ''), problem: true };
  }
  return { text: colorPraise(main, words), problem: false };
}

function colorPraise(
  main: readonly Piece[],
  words: (list: readonly Piece[], limit: number) => string[],
): string {
  const accents = main.filter((piece) => !piece.easy);
  const neutrals = words(
    main.filter((piece) => piece.easy),
    2,
  );
  const accentWords = words(accents, 3);
  if (accentWords.length === 0) {
    const all = words(main, 3);
    return all.length === 1
      ? `${upperFirst(all[0] ?? 'one colour')} throughout keeps it clean`
      : `${upperFirst(joinList(all))} keep the palette neutral`;
  }
  if (accentWords.length === 1) {
    return neutrals.length > 0
      ? `${upperFirst(accentWords[0] ?? '')} is the accent against ${joinList(neutrals)}`
      : `${upperFirst(accentWords[0] ?? '')} carries the look`;
  }
  return `${upperFirst(joinList(accentWords))} work together`;
}

function styleSentence(
  pieces: readonly Piece[],
  env: ScoringEnv,
  colorScore: number,
  formalityScore: number,
  drafts: readonly NoteDraft[],
): string {
  const { text: clause, problem: colorProblem } = colorClause(pieces, colorScore, drafts);
  const occasion = occasionPhrase(env.occasion.id);
  if (formalityScore >= POSITIVE_THRESHOLD) {
    // A colour problem can end in advice ("Swap one for a neutral"), so it is not joined on.
    return colorProblem
      ? `${clause}. The formality suits ${occasion}.`
      : `${clause}, and the formality suits ${occasion}.`;
  }
  const problem = topProblem(drafts, 'formality');
  if (problem) return `${clause}. ${problem.text}`;
  return colorProblem
    ? `${clause}. The formality is off for ${occasion}.`
    : `${clause}, though the formality is off for ${occasion}.`;
}

/**
 * A short name and a one or two sentence rationale for an outfit.
 *
 * The name joins the two pieces that define the look, for example `"Navy blazer and beige
 * chinos"` or `"Black dress with white sneakers"` (at most 60 characters). The rationale says why
 * the outfit works for the weather and the occasion, naming real pieces and colours, and is honest
 * when it does not: a weak point is stated rather than glossed over, and an outfit that is too
 * light or too warm for the day is never described as right for it (at most 400 characters). It
 * never quotes a temperature, so it reads the same in metric and imperial.
 *
 * @param items The garments of the outfit, in any order.
 */
export function describeOutfit(
  items: readonly Garment[],
  context: OutfitContext,
): { name: string; rationale: string } {
  const pieces = items.map((garment) => toPiece(garment));
  if (pieces.length === 0) return { name: 'Empty outfit', rationale: 'No pieces picked yet.' };
  const env = createScoringEnv(context);
  const analysis = analyzePieces(pieces, env, null, true);
  return describePieces(
    pieces,
    env,
    analysis.score.color,
    analysis.score.formality,
    analysis.score.weather,
    analysis.drafts,
    analysis.valid,
  );
}

/** {@link describeOutfit} for pieces that were already analysed. Internal. */
export function describePieces(
  pieces: readonly Piece[],
  env: ScoringEnv,
  colorScore: number,
  formalityScore: number,
  weatherScore: number,
  drafts: readonly NoteDraft[],
  valid: boolean,
): { name: string; rationale: string } {
  // Display order, so the first piece of each slot is the outermost one.
  const ordered = orderPieces(pieces);
  const name = outfitName(ordered);
  if (!valid) {
    const problem = topProblem(drafts, 'cohesion');
    return {
      name,
      rationale: truncate(problem?.text ?? 'This is not a complete outfit yet.', MAX_RATIONALE_LENGTH),
    };
  }
  const weather = weatherSentence(ordered, env, weatherScore, drafts);
  const style = styleSentence(ordered, env, colorScore, formalityScore, drafts);
  const structure = topProblem(drafts, 'cohesion');
  const parts = [
    weather,
    style,
    structure && structure.weight >= STATED_STRUCTURE_PROBLEM ? structure.text : null,
  ];
  const rationale = parts.filter((part): part is string => part !== null).join(' ');
  return { name, rationale: truncate(upperFirst(rationale), MAX_RATIONALE_LENGTH) };
}
