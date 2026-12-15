/**
 * Cohesion sub-score: is this a complete, sensibly layered outfit, and does it fit the person's
 * stated taste. Internal to the engine.
 */
import type { StyleProfile } from '@/shared/domain';
import { COLOR_SEASON_LABELS, VIBE_LABELS } from '@/shared/taxonomy';

import { clamp } from './math';
import { groupPieces, type Piece } from './pieces';
import { addNote, type NoteSink } from './scoreTypes';
import { canDoubleLayer, canWearShirtOver } from './slots';
import { colorWord, joinList, nameInSentence, shortName, theName, upperFirst, verb } from './text';
import { strongestVibe } from './vibes';

/** Result of the cohesion check. */
export interface CohesionResult {
  /** 0 to 100. */
  score: number;
  /**
   * Whether the outfit has a wearable core: a top and one bottom, or one one-piece, without both
   * at once. An outfit that fails this is capped at an "off" verdict however good the rest is.
   */
  valid: boolean;
}

/** Accessory kinds where a second one of the same kind is a mistake rather than a choice. */
const SINGLE_ACCESSORIES: ReadonlySet<string> = new Set([
  'belt',
  'watch',
  'scarf',
  'gloves',
  'sunglasses',
  'tie',
  'hat',
  'beanie',
]);

/** Points lost for a tie worn without a collared shirt. */
const TIE_WITHOUT_SHIRT_PENALTY = 40;

const listNames = (pieces: readonly Piece[]): string =>
  joinList(
    pieces.map((piece, index) => (index === 0 ? shortName(piece.garment) : nameInSentence(piece.garment))),
  );

function structureScore(pieces: readonly Piece[], notes: NoteSink): CohesionResult {
  const bySlot = groupPieces(pieces);
  const onepieces = bySlot.onepiece;
  const tops = bySlot.top;
  const midlayers = bySlot.midlayer;
  const bottoms = bySlot.bottom;
  const outerwear = bySlot.outerwear;
  const shoes = bySlot.shoes;
  const accessories = bySlot.accessory;
  let score = 100;
  const lose = (points: number, text: () => string): void => {
    score -= points;
    addNote(notes, 'cohesion', 'problem', points, text);
  };

  const [onepiece] = onepieces;
  const hasUpper = tops.length + midlayers.length > 0;
  if (onepiece) {
    const [bottom] = bottoms;
    const [top] = tops;
    if (bottom) {
      lose(
        35,
        () =>
          `${shortName(onepiece.garment)} already covers your legs, so ${theName(bottom.garment)} ${verb(bottom.garment, 'has', 'have')} no place here.`,
      );
    }
    if (top) {
      lose(
        15,
        () =>
          `${shortName(onepiece.garment)} already covers your top half; ${theName(top.garment)} ${verb(top.garment, 'is', 'are')} one piece too many.`,
      );
    }
    if (onepieces.length > 1) lose(30, () => `${listNames(onepieces)} cannot be worn together. Pick one.`);
  } else {
    if (!hasUpper) lose(45, () => 'Nothing on your top half yet. Add a top.');
    if (bottoms.length === 0) lose(45, () => 'No bottom yet. Add trousers, a skirt or shorts.');
  }

  if (bottoms.length > 1) lose(30, () => `${listNames(bottoms)} are ${bottoms.length} bottoms. Pick one.`);
  if (shoes.length > 1) lose(25, () => `${listNames(shoes)} are ${shoes.length} pairs of shoes. Pick one.`);
  if (shoes.length === 0 && pieces.length > 0) lose(15, () => 'No shoes yet, so the outfit is unfinished.');

  const [firstTop, secondTop] = tops;
  const shirtOverTee =
    tops.length === 2 && firstTop && secondTop && canWearShirtOver(firstTop.garment, secondTop.garment);
  if (tops.length > 1 && !shirtOverTee)
    lose(20, () => `${listNames(tops)} are ${tops.length} base tops. Pick one.`);
  if (midlayers.length > 1)
    lose(18, () => `${listNames(midlayers)} are ${midlayers.length} mid layers. One is enough.`);

  const [firstOuter, secondOuter] = outerwear;
  const doubleLayer =
    outerwear.length === 2 &&
    firstOuter &&
    secondOuter &&
    canDoubleLayer(firstOuter.garment, secondOuter.garment);
  if (outerwear.length > 1 && !doubleLayer)
    lose(
      22,
      () => `${listNames(outerwear)} are ${outerwear.length} outer layers that do not stack. Pick one.`,
    );

  const seenKinds = new Set<string>();
  for (const accessory of accessories) {
    const raw = accessory.garment.subcategory;
    if (!SINGLE_ACCESSORIES.has(raw)) continue;
    const kind = raw === 'beanie' ? 'hat' : raw;
    if (seenKinds.has(kind))
      lose(8, () => `${shortName(accessory.garment)} doubles up on an accessory you are already wearing.`);
    seenKinds.add(kind);
  }
  if (accessories.length > 4)
    lose(6, () => `${accessories.length} accessories is a lot. Two or three read as intentional.`);

  // A tie has nothing to sit on without a collared shirt.
  const tie = accessories.find((piece) => piece.garment.subcategory === 'tie');
  if (tie && !tops.some((piece) => piece.garment.subcategory === 'shirt')) {
    const under = midlayers[0] ?? tops[0] ?? onepiece;
    lose(TIE_WITHOUT_SHIRT_PENALTY, () =>
      under
        ? `${shortName(tie.garment)} needs a collared shirt under it, not ${theName(under.garment)}.`
        : `${shortName(tie.garment)} needs a collared shirt under it.`,
    );
  }

  // Layering order: a chunky knit under a light outer layer bunches.
  const heavyKnit = midlayers.find((piece) => piece.garment.warmth >= 4);
  const lightOuter = outerwear.find((piece) => piece.garment.warmth <= 2 && !piece.garment.waterproof);
  if (heavyKnit && lightOuter) {
    lose(
      6,
      () =>
        `${shortName(heavyKnit.garment)} under ${theName(lightOuter.garment)} will bunch. A lighter layer underneath sits better.`,
    );
  }

  // Warmth balance: summer pieces with deep-winter pieces pull in opposite directions.
  const bare = pieces.find(
    (piece) =>
      ((piece.slot === 'bottom' || piece.slot === 'onepiece') && piece.garment.warmth <= 1) ||
      piece.garment.subcategory === 'sandals',
  );
  const heavy = [...outerwear, ...midlayers].find((piece) => piece.garment.warmth >= 4);
  if (bare && heavy) {
    lose(
      10,
      () =>
        `${shortName(bare.garment)} with ${theName(heavy.garment)} ${verb(bare.garment, 'pulls', 'pull')} in opposite directions: one is for heat, the other for cold.`,
    );
  }

  const hasCore = onepieces.length > 0 || (hasUpper && bottoms.length > 0);
  const conflict = onepieces.length > 1 || bottoms.length > 1 || (onepieces.length > 0 && bottoms.length > 0);
  return { score, valid: hasCore && !conflict };
}

function profileAdjustment(pieces: readonly Piece[], profile: StyleProfile, notes: NoteSink): number {
  const core = pieces.filter((piece) => piece.slot !== 'accessory');
  if (core.length === 0) return 0;
  let adjustment = 0;

  const liked = core.filter((piece) => piece.taste?.liked);
  if (liked[0]) {
    const piece = liked[0];
    adjustment += Math.min(6, liked.length * 3);
    addNote(
      notes,
      'cohesion',
      'praise',
      3,
      () => `${upperFirst(colorWord(piece.garment))} is one of your liked colours.`,
    );
  }

  const avoided = core.filter((piece) => piece.taste?.avoided);
  if (avoided[0]) {
    const piece = avoided[0];
    const penalty = Math.min(16, avoided.length * 8);
    adjustment -= penalty;
    addNote(
      notes,
      'cohesion',
      'problem',
      penalty,
      () =>
        `${upperFirst(colorWord(piece.garment))} is on your avoid list (${nameInSentence(piece.garment)}).`,
    );
  }

  if (profile.vibes.length > 0) {
    let sum = 0;
    for (const piece of core) sum += piece.taste?.vibe ?? 0;
    const fit = sum / core.length;
    adjustment += clamp(Math.round((fit - 0.4) * 12), -3, 6);
    if (fit >= 0.62) {
      addNote(notes, 'cohesion', 'praise', 4, () => {
        const vibe = strongestVibe(core, profile.vibes);
        return vibe ? `Leans ${VIBE_LABELS[vibe].toLowerCase()}, which fits your style.` : 'Fits your style.';
      });
    }
  }

  const analysis = profile.colorProfile;
  if (analysis) {
    const seasonLabel = COLOR_SEASON_LABELS[analysis.season];
    const nearFace = pieces.filter(
      (piece) =>
        piece.slot === 'top' ||
        piece.slot === 'midlayer' ||
        piece.slot === 'onepiece' ||
        piece.garment.subcategory === 'scarf',
    );
    const off = nearFace.find((piece) => piece.taste?.paletteAvoid);
    if (off) {
      adjustment -= 5;
      addNote(
        notes,
        'cohesion',
        'problem',
        5,
        () =>
          `${upperFirst(colorWord(off.garment))} near your face is on the avoid side of your ${seasonLabel} palette.`,
      );
    } else {
      let best: Piece | null = null;
      for (const piece of nearFace) {
        if ((piece.taste?.paletteFit ?? 0) > (best?.taste?.paletteFit ?? 0)) best = piece;
      }
      if (best && (best.taste?.paletteFit ?? 0) >= 0.7) {
        const match = best;
        adjustment += 4;
        addNote(
          notes,
          'cohesion',
          'praise',
          4,
          () =>
            `${shortName(match.garment)} ${verb(match.garment, 'is', 'are')} in your ${seasonLabel} palette.`,
        );
      }
    }
  }

  return adjustment;
}

/**
 * Cohesion sub-score, 0 to 100. Starts at 100.
 *
 * Structure: no top or no bottom (without a one-piece) costs 45 each; a one-piece with a separate
 * bottom costs 35, with a base top 15; no shoes costs 15; duplicate slots cost 18 to 30 (a shirt
 * over a tee, and a blazer, vest or overshirt under a coat, are allowed); a repeated accessory
 * kind costs 8; a tie without a collared shirt costs 40; a heavy knit under a light outer layer
 * costs 6; summer-weight pieces with winter-weight ones cost 10.
 *
 * Profile fit (only with a profile): liked colours add 3 each up to 6; avoided colours cost 8 each
 * up to 16; matching the chosen vibes moves the score by -3 to +6; a palette colour near the face
 * adds 4 and an "avoid" colour there costs 5.
 */
export function scoreCohesion(
  pieces: readonly Piece[],
  profile: StyleProfile | null,
  notes: NoteSink,
): CohesionResult {
  if (pieces.length === 0) return { score: 0, valid: false };
  const structure = structureScore(pieces, notes);
  const adjustment = profile ? profileAdjustment(pieces, profile, notes) : 0;
  return { score: clamp(structure.score + adjustment, 0, 100), valid: structure.valid };
}
