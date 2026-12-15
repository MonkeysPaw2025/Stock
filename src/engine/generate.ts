/**
 * Outfit generation: shortlist each slot for the day, combine the shortlists into a bounded set of
 * candidates, score them, and return a varied handful of the best.
 */
import type { Garment, OutfitContext, OutfitScore, StyleProfile, WearLog } from '@/shared/domain';

import { accessoryKind, pickAccessories } from './accessories';
import { describePieces } from './describe';
import { clamp } from './math';
import { toPiece, type Piece } from './pieces';
import { seededUnit } from './random';
import { analyzePieces, createScoringEnv, VERDICT_THRESHOLDS } from './score';
import { pairScore } from './scoreColor';
import type { ScoringEnv } from './scoreTypes';
import { idealWarmth, warmthIndex, warmthTolerance } from './scoreWeather';
import { canDoubleLayer, canWearShirtOver, isAvailable, outfitKey, sortBySlot, type Slot } from './slots';
import { suitability, weatherFit } from './suitability';
import { isPluralName, joinList, nameInSentence, shortName, truncate } from './text';
import { buildWearUsage, freshnessAdjustment, isLongUnworn, recencyPenalty, type WearUsage } from './usage';

export { compareOutfits } from './compare';
export { describeOutfit } from './describe';
export { diagnoseWardrobe } from './diagnose';
export { suggestSwaps } from './swaps';

/** An outfit proposed by the engine. */
export interface GeneratedOutfit {
  /** Stable identity of the item set: `outfitKey(itemIds)`. Feed back as `excludeKeys` to avoid repeats. */
  key: string;
  /** Garment ids in display order (outer layers first, accessories last). */
  itemIds: string[];
  score: OutfitScore;
  /** Short name, for example "Navy blazer and beige chinos". At most 60 characters. */
  name: string;
  /** One or two sentences on why it works for the weather and the occasion. At most 400 characters. */
  rationale: string;
}

/** Input to {@link generateOutfits}. */
export interface GenerateOutfitsOptions {
  /** The whole wardrobe. Archived and in-laundry garments are skipped. */
  garments: readonly Garment[];
  /** The day, the occasion and the forecast (or `null`, in which case a mild dry day is assumed). */
  context: OutfitContext;
  profile?: StyleProfile | null;
  /** Wear history, used to avoid repeats and to bring unworn pieces back. */
  wearLogs?: readonly WearLog[];
  /** How many outfits to return. Default 3, at most 12. */
  count?: number;
  /**
   * Seed for variety. The same inputs and seed always give the same outfits; a different seed
   * shuffles close calls. Defaults to the context's date and occasion, so suggestions are stable
   * within a day and change the next.
   */
  seed?: string;
  /**
   * Garments every result must contain ("style this piece"). They are used even when in the
   * laundry or archived, because the request is explicit. Unknown ids are ignored. When two cannot
   * be worn together (two bottoms, say), earlier ids win and the rationale says what was left out.
   */
  mustIncludeIds?: readonly string[];
  /** Garments to leave out. An id that is also in `mustIncludeIds` is still included. */
  excludeItemIds?: readonly string[];
  /** Keys of outfits already shown, which will not be returned again. */
  excludeKeys?: readonly string[];
}

const DEFAULT_COUNT = 3;
const MAX_COUNT = 12;
/** Most garments in one generated outfit (the AI outfit schema allows 8). */
const MAX_ITEMS = 8;

/** How many garments of each slot survive the shortlist. */
const SHORTLIST_SIZE: Record<Slot, number> = {
  top: 8,
  midlayer: 5,
  bottom: 7,
  onepiece: 4,
  shoes: 6,
  outerwear: 6,
  accessory: 24,
};

/** Top-and-bottom (or one-piece) combinations that are completed and fully scored. */
const CORE_LIMIT = 40;
/** How many cores any one top-half piece, or any one bottom, may appear in. */
const CORE_CAP_UPPER = 5;
const CORE_CAP_BOTTOM = 8;
/** Shoe and outerwear alternatives tried per core. */
const SHOE_OPTIONS = 2;
const OUTER_OPTIONS = 2;
/** Outerwear from this warmth level up is a proper coat for a freezing day. */
const WARM_COAT = 4;

/** Seeded noise added to each garment's shortlist value, and to each candidate's rank. */
const SHORTLIST_JITTER = 6;
const RANK_JITTER = 1.5;

/** Garments whose weather fit is under this are dropped before combining, while enough others remain. */
const WEATHER_FIT_FLOOR = 65;
const MIN_AFTER_PREFILTER = 2;

/** Results never fall below a "fair" total, or more than this far below the best, when better exist. */
const QUALITY_FLOOR = VERDICT_THRESHOLDS.fair;
const QUALITY_WINDOW = 25;
/** When nothing reaches the floor, only candidates this close to the best are returned. */
const FALLBACK_WINDOW = 10;

/** Results should differ by at least this many non-accessory pieces when the wardrobe allows. */
const MIN_DIFFERENCE = 2;

const QUICK_SPREAD_PENALTY = [0, 0, 6, 18, 32] as const;

interface MustInclude {
  tops: Piece[];
  mid: Piece | null;
  bottom: Piece | null;
  onepiece: Piece | null;
  outers: Piece[];
  shoes: Piece | null;
  accessories: Piece[];
  /** Requested pieces that could not be combined with earlier ones, with the piece that blocked each. */
  leftOut: { piece: Piece; blockedBy: Piece }[];
}

interface Shortlists {
  top: Piece[];
  midlayer: Piece[];
  bottom: Piece[];
  onepiece: Piece[];
  shoes: Piece[];
  outerwear: Piece[];
  accessory: Piece[];
}

interface Core {
  pieces: Piece[];
  quick: number;
}

interface Candidate {
  key: string;
  pieces: Piece[];
  coreIds: Set<string>;
  total: number;
  rank: number;
}

const SINGLE_ACCESSORY_KINDS: ReadonlySet<string> = new Set([
  'belt',
  'watch',
  'scarf',
  'gloves',
  'sunglasses',
  'tie',
  'hat',
]);

/** Whether two pieces cannot be part of the same outfit. */
function blocks(a: Piece, b: Piece): boolean {
  if (a.slot === b.slot) {
    switch (a.slot) {
      case 'top':
        return !canWearShirtOver(a.garment, b.garment);
      case 'outerwear':
        return !canDoubleLayer(a.garment, b.garment);
      case 'accessory': {
        const kind = accessoryKind(a);
        return SINGLE_ACCESSORY_KINDS.has(kind) && kind === accessoryKind(b);
      }
      case 'onepiece':
      case 'midlayer':
      case 'bottom':
      case 'shoes':
        return true;
    }
  }
  const pair = (x: Slot, y: Slot): boolean =>
    (a.slot === x && b.slot === y) || (a.slot === y && b.slot === x);
  return pair('onepiece', 'bottom') || pair('onepiece', 'top');
}

function resolveMustInclude(ids: readonly string[], byId: ReadonlyMap<string, Piece>): MustInclude {
  const must: MustInclude = {
    tops: [],
    mid: null,
    bottom: null,
    onepiece: null,
    outers: [],
    shoes: null,
    accessories: [],
    leftOut: [],
  };
  const accepted: Piece[] = [];
  for (const id of new Set(ids)) {
    const piece = byId.get(id);
    if (!piece) continue;
    const blocker = accepted.find((other) => blocks(piece, other));
    if (blocker) {
      must.leftOut.push({ piece, blockedBy: blocker });
      continue;
    }
    accepted.push(piece);
    switch (piece.slot) {
      case 'top':
        must.tops.push(piece);
        break;
      case 'midlayer':
        must.mid = piece;
        break;
      case 'bottom':
        must.bottom = piece;
        break;
      case 'onepiece':
        must.onepiece = piece;
        break;
      case 'outerwear':
        must.outers.push(piece);
        break;
      case 'shoes':
        must.shoes = piece;
        break;
      case 'accessory':
        must.accessories.push(piece);
        break;
    }
  }
  return must;
}

const compareIds = (a: Piece, b: Piece): number =>
  a.garment.id < b.garment.id ? -1 : a.garment.id > b.garment.id ? 1 : 0;

/**
 * Ranks the garments of one slot for the day and keeps the best few. At most half the shortlist
 * may share a colour, so a wardrobe with ten white shirts still offers other options.
 */
function shortlist(
  pieces: readonly Piece[],
  slot: Slot,
  env: ScoringEnv,
  usage: WearUsage,
  seed: string,
  unary: Map<Piece, number>,
): Piece[] {
  // Prefilter: clearly wrong for the day (shorts in the cold, a parka in the heat) goes first.
  const suited = pieces.filter((piece) => weatherFit(piece, env) >= WEATHER_FIT_FLOOR);
  const considered = suited.length >= Math.min(MIN_AFTER_PREFILTER, pieces.length) ? suited : pieces;
  const scored = considered.map((piece) => {
    const value =
      suitability(piece, env) -
      1.5 * recencyPenalty(piece, usage) +
      (piece.garment.favorite ? 3 : 0) +
      (isLongUnworn(piece, usage) ? 2 : 0) +
      seededUnit(seed, piece.garment.id) * SHORTLIST_JITTER;
    unary.set(piece, value);
    return { piece, value };
  });
  scored.sort((a, b) => b.value - a.value || compareIds(a.piece, b.piece));

  const limit = SHORTLIST_SIZE[slot];
  const perColor = Math.max(2, Math.ceil(limit / 2));
  const colorCounts = new Map<string, number>();
  const kept: Piece[] = [];
  const skipped: Piece[] = [];
  for (const { piece } of scored) {
    if (kept.length >= limit) break;
    const used = colorCounts.get(piece.hex) ?? 0;
    if (used >= perColor) {
      skipped.push(piece);
      continue;
    }
    colorCounts.set(piece.hex, used + 1);
    kept.push(piece);
  }
  for (const piece of skipped) {
    if (kept.length >= limit) break;
    kept.push(piece);
  }

  // On a wet day the best waterproof outer layer always makes the shortlist, however casual it is.
  if (slot === 'outerwear' && env.conditions.wet && !kept.some((piece) => piece.garment.waterproof)) {
    const shell = scored.find(({ piece }) => piece.garment.waterproof)?.piece;
    if (shell) {
      if (kept.length >= limit) kept.pop();
      kept.push(shell);
    }
  }
  return kept;
}

const meanFormality = (pieces: readonly Piece[]): number => {
  let sum = 0;
  for (const piece of pieces) sum += piece.garment.formality;
  return pieces.length > 0 ? sum / pieces.length : 0;
};

/** Warmth the finished outfit can expect from shoes and outerwear, used to judge a bare core. */
function expectedExtraWarmth(env: ScoringEnv, hasOuterwear: boolean): number {
  const shoes = 0.8;
  if (!hasOuterwear) return shoes;
  switch (env.conditions.band) {
    case 'freezing':
      return shoes + 6;
    case 'cold':
      return shoes + 5.4;
    case 'cool':
      return shoes + 2.4;
    case 'mild':
    case 'warm':
    case 'hot':
      return shoes;
  }
}

/** Cheap estimate of how promising a top-and-bottom (or one-piece) combination is. */
function quickScore(
  pieces: readonly Piece[],
  env: ScoringEnv,
  unary: ReadonlyMap<Piece, number>,
  hasOuterwear: boolean,
): number {
  let sum = 0;
  let lowestHarmony = 1;
  let minFormality = 5;
  let maxFormality = 1;
  for (let i = 0; i < pieces.length; i += 1) {
    const piece = pieces[i];
    if (!piece) continue;
    sum += unary.get(piece) ?? 0;
    minFormality = Math.min(minFormality, piece.garment.formality);
    maxFormality = Math.max(maxFormality, piece.garment.formality);
    for (let j = i + 1; j < pieces.length; j += 1) {
      const other = pieces[j];
      if (other) lowestHarmony = Math.min(lowestHarmony, pairScore(piece, other));
    }
  }
  let score = sum / Math.max(1, pieces.length) + 30 * (lowestHarmony - 0.85);
  score -= QUICK_SPREAD_PENALTY[clamp(maxFormality - minFormality, 0, 4)] ?? 0;

  const weather = env.context.weather;
  if (weather && env.conditions.hasWeather) {
    const estimate = warmthIndex(pieces) + expectedExtraWarmth(env, hasOuterwear);
    const ideal = idealWarmth(weather.feelsLikeC);
    const tolerance = warmthTolerance(ideal);
    const off = Math.max(0, ideal - tolerance.under - estimate, estimate - ideal - tolerance.over);
    score -= 4 * off;
  }
  return score;
}

function buildCores(
  must: MustInclude,
  lists: Shortlists,
  env: ScoringEnv,
  unary: ReadonlyMap<Piece, number>,
): Core[] {
  const { band } = env.conditions;
  const layering = band === 'freezing' || band === 'cold' || band === 'cool';
  const heat = band === 'warm' || band === 'hot';
  const hasOuterwear = must.outers.length > 0 || lists.outerwear.length > 0;
  const cores: Core[] = [];
  const add = (pieces: Piece[]): void => {
    cores.push({ pieces, quick: quickScore(pieces, env, unary, hasOuterwear) });
  };
  const mids = must.mid ? [must.mid] : lists.midlayer;

  // A requested tie needs a collared shirt: when one is available, every outfit is built on one.
  const shirts = lists.top.filter((top) => top.garment.subcategory === 'shirt');
  const shirtOnly =
    must.accessories.some((piece) => piece.garment.subcategory === 'tie') &&
    must.tops.length === 0 &&
    !must.onepiece &&
    shirts.length > 0;

  if (!must.onepiece) {
    const bottoms = must.bottom ? [must.bottom] : lists.bottom;
    const bases: Piece[][] =
      must.tops.length > 0 ? [must.tops] : (shirtOnly ? shirts : lists.top).map((top) => [top]);
    const uppers: Piece[][] = [];

    // A base top on its own.
    if (!must.mid) uppers.push(...bases);
    for (const mid of mids) {
      const cardigan = mid.garment.subcategory === 'cardigan';
      // A mid layer as the only top. A cardigan needs something under it whenever possible.
      const alone =
        !shirtOnly &&
        must.tops.length === 0 &&
        (must.mid !== null || !heat || bases.length === 0) &&
        (!cardigan || bases.length === 0);
      if (alone) uppers.push([mid]);
      // A base top under a mid layer: when it is cool enough, when both were asked for, or under a cardigan.
      const layered =
        layering ||
        (must.mid !== null && must.tops.length > 0) ||
        (cardigan && !heat) ||
        (cardigan && must.mid !== null);
      if (layered) for (const base of bases) uppers.push([...base, mid]);
    }
    for (const upper of uppers) {
      for (const bottom of bottoms) add([...upper, bottom]);
    }
  }

  if (!must.bottom && must.tops.length === 0 && !shirtOnly) {
    const onepieces = must.onepiece ? [must.onepiece] : lists.onepiece;
    for (const onepiece of onepieces) {
      if (!must.mid) add([onepiece]);
      if (must.mid || layering) for (const mid of mids) add([onepiece, mid]);
    }
  }

  cores.sort((a, b) => b.quick - a.quick);
  const required = new Set<Piece>([
    ...must.tops,
    ...(must.mid ? [must.mid] : []),
    ...(must.bottom ? [must.bottom] : []),
    ...(must.onepiece ? [must.onepiece] : []),
  ]);
  const uses = new Map<Piece, number>();
  const kept: Core[] = [];
  for (const core of cores) {
    if (kept.length >= CORE_LIMIT) break;
    const overused = core.pieces.some((piece) => {
      if (required.has(piece)) return false;
      const cap = piece.slot === 'bottom' ? CORE_CAP_BOTTOM : CORE_CAP_UPPER;
      return (uses.get(piece) ?? 0) >= cap;
    });
    if (overused) continue;
    for (const piece of core.pieces) uses.set(piece, (uses.get(piece) ?? 0) + 1);
    kept.push(core);
  }
  return kept;
}

function bestBy(pieces: readonly Piece[], value: (piece: Piece) => number, limit: number): Piece[] {
  return pieces
    .map((piece) => ({ piece, value: value(piece) }))
    .sort((a, b) => b.value - a.value || compareIds(a.piece, b.piece))
    .slice(0, limit)
    .map((entry) => entry.piece);
}

function shoeOptions(
  core: Core,
  must: MustInclude,
  lists: Shortlists,
  unary: ReadonlyMap<Piece, number>,
): (Piece | null)[] {
  if (must.shoes) return [must.shoes];
  if (lists.shoes.length === 0) return [null];
  const level = meanFormality(core.pieces);
  const anchor = core.pieces.find((piece) => piece.slot === 'bottom' || piece.slot === 'onepiece');
  return bestBy(
    lists.shoes,
    (shoe) =>
      (unary.get(shoe) ?? 0) +
      (anchor ? 25 * pairScore(shoe, anchor) : 0) -
      7 * Math.abs(shoe.garment.formality - level),
    SHOE_OPTIONS,
  );
}

/** The outerwear choices worth trying for a core: each entry is the outer layers of one candidate. */
function outerOptions(
  core: Core,
  must: MustInclude,
  lists: Shortlists,
  env: ScoringEnv,
  unary: ReadonlyMap<Piece, number>,
): Piece[][] {
  if (must.outers.length > 0) return [must.outers];
  const none: Piece[][] = [[]];
  if (lists.outerwear.length === 0) return none;

  // Nobody wears a jacket on the sofa.
  if (env.occasion.id === 'lounge') return none;

  const { band, wet, hasWeather } = env.conditions;
  const level = meanFormality(core.pieces);
  const mid = core.pieces.find((piece) => piece.slot === 'midlayer');
  const visible = core.pieces.filter((piece) => piece.slot !== 'top' || !mid);
  const value = (outer: Piece): number => {
    let harmony = 1;
    for (const piece of visible) harmony = Math.min(harmony, pairScore(outer, piece));
    const bulky =
      mid && mid.garment.warmth >= 4 && outer.garment.warmth <= 2 && !outer.garment.waterproof ? 10 : 0;
    return (unary.get(outer) ?? 0) + 25 * harmony - 6 * Math.abs(outer.garment.formality - level) - bulky;
  };
  const take = (limit: number, allow: (outer: Piece) => boolean = () => true): Piece[][] => {
    const allowed = lists.outerwear.filter(allow);
    const picks = bestBy(allowed, value, limit);
    // In the wet the best waterproof layer is always one of the options, whatever else ranks above it.
    if (wet && limit > 0 && !picks.some((outer) => outer.garment.waterproof)) {
      const [shell] = bestBy(
        allowed.filter((outer) => outer.garment.waterproof),
        value,
        1,
      );
      if (shell) picks.splice(Math.max(0, limit - 1), 1, shell);
    }
    // When it is freezing a proper coat is always one of the options: a blazer is not one.
    if (band === 'freezing' && limit > 0 && !picks.some((outer) => outer.garment.warmth >= WARM_COAT)) {
      const [coat] = bestBy(
        allowed.filter((outer) => outer.garment.warmth >= WARM_COAT),
        value,
        1,
      );
      // It takes the last place, unless that holds the waterproof pick for a wet day.
      if (coat) {
        const last = Math.max(0, picks.length - 1);
        const lastIsShell = wet && picks[last]?.garment.waterproof === true;
        picks.splice(lastIsShell && last > 0 ? 0 : last, 1, coat);
      }
    }
    const options = picks.map((outer) => [outer]);
    // A blazer, vest or overshirt can go under a shell or a coat: offer one such double layer too,
    // built on the best pick that has a partner (in the wet, one of the two must be waterproof).
    if (limit > 1 && (wet || band === 'freezing' || band === 'cold')) {
      for (const pick of picks) {
        const [partner] = bestBy(
          allowed.filter(
            (outer) =>
              outer !== pick &&
              canDoubleLayer(pick.garment, outer.garment) &&
              (!wet || pick.garment.waterproof || outer.garment.waterproof),
          ),
          value,
          1,
        );
        if (!partner) continue;
        options.push([pick, partner]);
        break;
      }
    }
    return options;
  };

  // Without a forecast a jacket is a guess: only offer one where it also dresses the outfit up.
  if (!hasWeather) {
    return env.occasion.formality.ideal >= 3
      ? [...none, ...take(1, (outer) => outer.garment.warmth <= 3)]
      : none;
  }

  switch (band) {
    case 'freezing':
    case 'cold': {
      const picks = take(OUTER_OPTIONS);
      return picks.length > 0 ? picks : none;
    }
    case 'cool': {
      const picks = take(OUTER_OPTIONS);
      // A sweater can carry a cool day alone; a bare base layer cannot.
      return mid || picks.length === 0 ? [...picks, ...none] : picks;
    }
    case 'mild':
      return wet
        ? [...take(OUTER_OPTIONS), ...none]
        : [...none, ...take(1, (outer) => outer.garment.warmth <= 3)];
    case 'warm':
      if (wet) return [...none, ...take(1, (outer) => outer.garment.waterproof && outer.garment.warmth <= 3)];
      if (env.occasion.formality.ideal >= 4) {
        return [...none, ...take(1, (outer) => outer.garment.formality >= 4 && outer.garment.warmth <= 3)];
      }
      return none;
    case 'hot':
      return wet
        ? [...none, ...take(1, (outer) => outer.garment.waterproof && outer.garment.warmth <= 2)]
        : none;
  }
}

/** How many non-accessory pieces one outfit has that the other lacks (the larger of the two directions). */
function difference(a: Candidate, b: Candidate): number {
  let onlyA = 0;
  for (const id of a.coreIds) if (!b.coreIds.has(id)) onlyA += 1;
  let onlyB = 0;
  for (const id of b.coreIds) if (!a.coreIds.has(id)) onlyB += 1;
  return Math.max(onlyA, onlyB);
}

/** Rank points a candidate loses for each piece it shares with an already selected outfit, by slot. */
const OVERLAP_PENALTY: Record<Slot, number> = {
  top: 2,
  midlayer: 2,
  onepiece: 2,
  outerwear: 2,
  bottom: 1,
  shoes: 0.5,
  accessory: 0,
};

function overlapPenalty(candidate: Candidate, selected: readonly Candidate[]): number {
  let penalty = 0;
  for (const chosen of selected) {
    for (const piece of candidate.pieces) {
      if (chosen.coreIds.has(piece.garment.id)) penalty += OVERLAP_PENALTY[piece.slot];
    }
  }
  return penalty;
}

function selectVaried(candidates: readonly Candidate[], count: number): Candidate[] {
  if (candidates.length === 0) return [];
  let best = 0;
  for (const candidate of candidates) best = Math.max(best, candidate.total);
  const floor =
    best >= QUALITY_FLOOR ? Math.max(QUALITY_FLOOR, best - QUALITY_WINDOW) : best - FALLBACK_WINDOW;
  const eligible = candidates.filter((candidate) => candidate.total >= floor);

  // Greedy: each pick is the best remaining candidate once it has paid for the pieces it shares
  // with what was already picked. The difference rule is relaxed only when it cannot be met.
  const selected: Candidate[] = [];
  const remaining = new Set(eligible);
  for (let required = MIN_DIFFERENCE; required >= 1 && selected.length < count; required -= 1) {
    while (selected.length < count) {
      let next: Candidate | null = null;
      let nextValue = Number.NEGATIVE_INFINITY;
      for (const candidate of remaining) {
        if (!selected.every((chosen) => difference(chosen, candidate) >= required)) continue;
        const value = candidate.rank - overlapPenalty(candidate, selected);
        if (value > nextValue) {
          next = candidate;
          nextValue = value;
        }
      }
      if (!next) break;
      selected.push(next);
      remaining.delete(next);
    }
  }
  return selected;
}

function leftOutSentence(must: MustInclude): string | null {
  if (must.leftOut.length === 0) return null;
  const names = joinList(
    must.leftOut.map(({ piece }, index) =>
      index === 0 ? shortName(piece.garment) : nameInSentence(piece.garment),
    ),
  );
  const first = must.leftOut[0];
  const blockers = new Set(must.leftOut.map(({ blockedBy }) => blockedBy));
  const plural = must.leftOut.length > 1 || (first !== undefined && isPluralName(first.piece.garment));
  const outcome = plural ? 'they were left out' : 'it was left out';
  if (first && blockers.size === 1) {
    return `${names} could not be worn with ${nameInSentence(first.blockedBy.garment)}, so ${outcome}.`;
  }
  return `${names} could not be combined with the other requested pieces, so ${outcome}.`;
}

/**
 * Builds outfits from the wardrobe for a day and an occasion.
 *
 * Structure: a base top (plus a mid layer when it is cool) with a bottom, or a one-piece; shoes
 * whenever a pair is available; outerwear driven by temperature and rain (on a freezing day a
 * proper coat is always tried, and a blazer can go under a coat or a shell); up to two accessories
 * that make sense (scarf, gloves and beanie only in the cold, sunglasses and caps only in bright
 * warm weather and never a casual cap with tailoring, a tie only on a shirt when the occasion's
 * ideal formality is 4 or more, a belt that matches leather shoes, a watch outside active and
 * lounge days). A tie in `mustIncludeIds` is built on a shirt whenever one is available.
 *
 * Selection: every candidate is scored with the same rules as `scoreOutfit`. Ranking then adds
 * freshness: pieces worn in the last two days and exact outfits worn in the last fourteen (from
 * `wearLogs`, relative to `context.date`) lose rank; favourites and long-unworn pieces gain a
 * little. Results differ from each other by at least two non-accessory pieces when the wardrobe
 * allows, never fall below a fair score (55) or more than 25 points under the best when better
 * options exist, and are returned best score first.
 *
 * Fewer than `count` outfits (possibly none) come back when the wardrobe cannot make more: use
 * `diagnoseWardrobe` to explain why. A wardrobe without shoes or outerwear still gets outfits,
 * just without those pieces.
 *
 * Deterministic: the same options and seed always return the same result. No clock, no
 * randomness.
 */
export function generateOutfits(options: GenerateOutfitsOptions): GeneratedOutfit[] {
  const { garments, context } = options;
  const profile = options.profile ?? null;
  const requested = options.count ?? DEFAULT_COUNT;
  const count = clamp(Math.trunc(Number.isNaN(requested) ? DEFAULT_COUNT : requested), 0, MAX_COUNT);
  if (count === 0 || garments.length === 0) return [];

  const env = createScoringEnv(context);
  const seed = options.seed ?? `${context.date}|${context.occasion}`;
  const excludedIds = new Set(options.excludeItemIds ?? []);
  const excludedKeys = new Set(options.excludeKeys ?? []);
  const mustIds = options.mustIncludeIds ?? [];
  const mustIdSet = new Set(mustIds);

  const byId = new Map<string, Piece>();
  const pool: Piece[] = [];
  for (const garment of garments) {
    if (byId.has(garment.id)) continue;
    const requested = mustIdSet.has(garment.id);
    if (!requested && (!isAvailable(garment) || excludedIds.has(garment.id))) continue;
    const piece = toPiece(garment, profile);
    byId.set(garment.id, piece);
    if (!requested) pool.push(piece);
  }

  const must = resolveMustInclude(mustIds, byId);
  const usage = buildWearUsage(options.wearLogs ?? [], garments, context.date);
  const unary = new Map<Piece, number>();
  const inSlot = (slot: Slot): Piece[] => pool.filter((piece) => piece.slot === slot);
  const lists: Shortlists = {
    top: shortlist(inSlot('top'), 'top', env, usage, seed, unary),
    midlayer: shortlist(inSlot('midlayer'), 'midlayer', env, usage, seed, unary),
    bottom: shortlist(inSlot('bottom'), 'bottom', env, usage, seed, unary),
    onepiece: shortlist(inSlot('onepiece'), 'onepiece', env, usage, seed, unary),
    shoes: shortlist(inSlot('shoes'), 'shoes', env, usage, seed, unary),
    outerwear: shortlist(inSlot('outerwear'), 'outerwear', env, usage, seed, unary),
    accessory: shortlist(inSlot('accessory'), 'accessory', env, usage, seed, unary),
  };
  for (const piece of byId.values()) {
    if (!unary.has(piece)) unary.set(piece, suitability(piece, env));
  }

  const candidates: Candidate[] = [];
  const seenKeys = new Set<string>();
  for (const core of buildCores(must, lists, env, unary)) {
    for (const shoes of shoeOptions(core, must, lists, unary)) {
      for (const outers of outerOptions(core, must, lists, env, unary)) {
        const main = shoes ? [...core.pieces, ...outers, shoes] : [...core.pieces, ...outers];
        const accessories = pickAccessories(
          main,
          lists.accessory,
          must.accessories,
          env,
          Math.max(must.accessories.length, MAX_ITEMS - main.length),
        );
        const pieces = [...main, ...accessories];
        const key = outfitKey(pieces.map((piece) => piece.garment.id));
        if (seenKeys.has(key) || excludedKeys.has(key)) continue;
        seenKeys.add(key);
        const analysis = analyzePieces(pieces, env, profile, false);
        if (!analysis.valid) continue;
        const total = analysis.score.total;
        candidates.push({
          key,
          pieces,
          coreIds: new Set(main.map((piece) => piece.garment.id)),
          total,
          rank: total + freshnessAdjustment(pieces, usage) + (seededUnit(seed, key) - 0.5) * 2 * RANK_JITTER,
        });
      }
    }
  }

  candidates.sort((a, b) => b.rank - a.rank || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const selected = selectVaried(candidates, count);
  const note = leftOutSentence(must);

  return selected
    .map((candidate) => {
      const analysis = analyzePieces(candidate.pieces, env, profile, true);
      const { score } = analysis;
      const described = describePieces(
        candidate.pieces,
        env,
        score.color,
        score.formality,
        score.weather,
        analysis.drafts,
        analysis.valid,
      );
      const ordered = sortBySlot(candidate.pieces.map((piece) => piece.garment));
      return {
        rank: candidate.rank,
        outfit: {
          key: candidate.key,
          itemIds: ordered.map((garment) => garment.id),
          score,
          name: described.name,
          rationale: truncate(note ? `${described.rationale} ${note}` : described.rationale, 400),
        } satisfies GeneratedOutfit,
      };
    })
    .sort((a, b) => b.outfit.score.total - a.outfit.score.total || b.rank - a.rank)
    .map((entry) => entry.outfit);
}
