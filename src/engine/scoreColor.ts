/**
 * Colour sub-score: pairwise harmony across the outfit, the number of competing hues, tonal looks
 * and pattern mixing. Internal to the engine.
 */
import { colorDistance, hueDifference, pairHarmony } from './color';
import { clamp } from './math';
import type { Piece } from './pieces';
import { addNote, type NoteSink } from './scoreTypes';
import type { Slot } from './slots';
import { colorWord, joinList, nameInSentence, shortName, upperFirst } from './text';

/** How much of the outfit each slot's colour occupies. */
const COLOR_WEIGHT: Record<Slot, number> = {
  onepiece: 1.4,
  top: 1,
  midlayer: 1,
  bottom: 1,
  outerwear: 1,
  shoes: 0.5,
  accessory: 0.2,
};

/** A base top under a mid layer only shows at the collar and hem. */
const COVERED_TOP_WEIGHT = 0.5;
/** Colour score for an outfit with a single main piece: nothing to compare yet. */
const SINGLE_PIECE_SCORE = 72;
/** Hues within this many degrees belong to one colour family. */
const FAMILY_HUE_SPAN = 30;
/** Blue denim never scores below this against anything: it behaves as a neutral. */
const DENIM_FLOOR = 0.88;

interface Weighted {
  piece: Piece;
  weight: number;
}

/** Harmony of two pieces' dominant colours, with blue denim treated as a neutral. */
export function pairScore(a: Piece, b: Piece): number {
  const harmony = pairHarmony(a.hex, b.hex);
  const denim = (a.easy && !a.neutral) || (b.easy && !b.neutral);
  return denim ? Math.max(harmony, DENIM_FLOOR) : harmony;
}

/** Groups pieces whose hues sit within {@link FAMILY_HUE_SPAN} of a neighbour, across the 0/360 seam. */
function hueFamilies(pieces: readonly Piece[]): Piece[][] {
  const sorted = [...pieces].sort((a, b) => a.hue - b.hue);
  const families: Piece[][] = [];
  for (const piece of sorted) {
    const current = families[families.length - 1];
    const previous = current?.[current.length - 1];
    if (current && previous && hueDifference(previous.hue, piece.hue) <= FAMILY_HUE_SPAN) current.push(piece);
    else families.push([piece]);
  }
  const first = families[0];
  const last = families[families.length - 1];
  if (families.length > 1 && first && last) {
    const head = first[0];
    const tail = last[last.length - 1];
    if (head && tail && hueDifference(head.hue, tail.hue) <= FAMILY_HUE_SPAN) {
      first.unshift(...last);
      families.pop();
    }
  }
  return families;
}

function distinctColorWords(pieces: readonly Piece[], limit: number): string[] {
  const words: string[] = [];
  for (const piece of pieces) {
    const word = colorWord(piece.garment);
    if (!words.includes(word)) words.push(word);
  }
  return words.slice(0, limit);
}

function lightnessRange(pieces: readonly Piece[]): number {
  if (pieces.length === 0) return 0;
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (const piece of pieces) {
    min = Math.min(min, piece.lightness);
    max = Math.max(max, piece.lightness);
  }
  return max - min;
}

function isSingleColor(pieces: readonly Piece[]): boolean {
  const first = pieces[0];
  if (!first) return false;
  return pieces.every((piece) => colorDistance(first.hex, piece.hex) < 6);
}

function patternAdjustment(pieces: readonly Piece[], notes: NoteSink): number {
  const main = pieces.filter((piece) => piece.slot !== 'accessory' && piece.pattern !== 'none');
  const accents = pieces.filter((piece) => piece.slot === 'accessory' && piece.pattern !== 'none');
  const [first, second] = main;

  if (main.length === 0) return 0;
  if (main.length === 1 && first) {
    if (accents.length > 0) {
      const accent = accents[0];
      if (accent) {
        addNote(
          notes,
          'color',
          'problem',
          4,
          () =>
            `${upperFirst(nameInSentence(accent.garment))} adds a second pattern next to ${nameInSentence(first.garment)}.`,
        );
      }
      return -4;
    }
    addNote(
      notes,
      'color',
      'praise',
      2,
      () => `${shortName(first.garment)} is the only pattern, so it stays the focus.`,
    );
    return 0;
  }
  if (main.length === 2 && first && second) {
    const bold = main.filter((piece) => piece.pattern === 'bold').length;
    const penalty = bold === 2 ? 22 : bold === 1 ? 14 : 8;
    addNote(
      notes,
      'color',
      'problem',
      penalty,
      () =>
        `${shortName(first.garment)} and ${nameInSentence(second.garment)} are two patterns competing. Keep one and make the other solid.`,
    );
    return -penalty;
  }
  addNote(
    notes,
    'color',
    'problem',
    30,
    () => `${main.length} patterned pieces at once is busy. Keep one pattern and make the rest solid.`,
  );
  return -30;
}

function paletteAdjustment(main: readonly Piece[], lowestHarmony: number, notes: NoteSink): number {
  const chromatic = main.filter((piece) => !piece.easy);
  const families = hueFamilies(chromatic);
  const words = distinctColorWords(main, 3);

  if (families.length >= 4) {
    const penalty = 12 * (families.length - 3);
    addNote(notes, 'color', 'problem', penalty, () => {
      const names = families.map((family) => (family[0] ? colorWord(family[0].garment) : '')).filter(Boolean);
      return `${upperFirst(joinList(names))} is ${families.length} separate colours at once. Three is the most that holds together.`;
    });
    return -penalty;
  }
  if (main.length < 2) return 0;

  if (chromatic.length === 0) {
    if (isSingleColor(main)) {
      addNote(
        notes,
        'color',
        'praise',
        4,
        () => `Head-to-toe ${words[0] ?? 'one colour'} is a clean, deliberate look.`,
      );
      return 0;
    }
    const range = lightnessRange(main);
    const subject =
      words.length === 1
        ? `${upperFirst(words[0] ?? 'neutral')} throughout is`
        : `${upperFirst(joinList(words))} are`;
    const quantity = words.length === 1 ? 'neutral' : words.length === 2 ? 'both neutrals' : 'all neutrals';
    if (range >= 35) {
      addNote(
        notes,
        'color',
        'praise',
        5,
        () => `${subject} ${quantity}, with clear contrast between light and dark.`,
      );
      return 2;
    }
    if (range < 15 && main.length >= 3) {
      addNote(
        notes,
        'color',
        'problem',
        5,
        () =>
          `${subject} ${quantity} of a similar depth. One clearly lighter or darker piece would add definition.`,
      );
      return -5;
    }
    addNote(notes, 'color', 'praise', 4, () => `${subject} ${quantity}, so nothing competes.`);
    return 0;
  }

  const [family, otherFamily] = families;
  if (families.length === 1 && family) {
    const accent = family[0];
    if (family.length === 1 && accent) {
      const neutrals = distinctColorWords(
        main.filter((piece) => piece.easy),
        2,
      );
      addNote(notes, 'color', 'praise', 5, () =>
        neutrals.length > 0
          ? `${upperFirst(colorWord(accent.garment))} is the one accent against ${joinList(neutrals)}.`
          : `${upperFirst(colorWord(accent.garment))} carries the outfit on its own.`,
      );
      return 5;
    }
    if (isSingleColor(family)) {
      addNote(
        notes,
        'color',
        'praise',
        3,
        () => `Matching ${colorWord(family[0]?.garment ?? { colors: [] })} pieces read as a set.`,
      );
      return 2;
    }
    if (lightnessRange(family) >= 18) {
      addNote(
        notes,
        'color',
        'praise',
        6,
        () =>
          `${upperFirst(joinList(distinctColorWords(family, 3)))} are shades of one colour, light against dark, for a tonal look.`,
      );
      return 6;
    }
    return 0;
  }

  if (families.length === 2 && family && otherFamily && lowestHarmony >= 0.6) {
    const a = family[0];
    const b = otherFamily[0];
    if (a && b) {
      const gap = hueDifference(a.hue, b.hue);
      if (gap <= 50) {
        addNote(
          notes,
          'color',
          'praise',
          3,
          () =>
            `${upperFirst(colorWord(a.garment))} and ${colorWord(b.garment)} are neighbouring colours, so they blend.`,
        );
      } else if (gap >= 150) {
        addNote(
          notes,
          'color',
          'praise',
          3,
          () =>
            `${upperFirst(colorWord(a.garment))} and ${colorWord(b.garment)} are opposites, which gives the outfit some energy.`,
        );
      }
    }
  }
  return 0;
}

/**
 * Colour sub-score, 0 to 100.
 *
 * Base: `100 x (0.55 x mean pair harmony + 0.45 x worst pair harmony)` over the visible pieces,
 * weighted by how much of the outfit each covers. Then: more than three colour families costs 12
 * each; an all-neutral outfit with strong light/dark contrast gains 2 and a murky one loses 5; a
 * single accent gains 5; a tonal look with a clear lightness step gains 6; two patterned pieces
 * cost 8 to 22 depending on how bold they are, three or more cost 30.
 */
export function scoreColor(pieces: readonly Piece[], notes: NoteSink): number {
  if (pieces.length === 0) return 0;
  const hasMid = pieces.some((piece) => piece.slot === 'midlayer');
  const weighted: Weighted[] = pieces.map((piece) => ({
    piece,
    weight: piece.slot === 'top' && hasMid ? COVERED_TOP_WEIGHT : COLOR_WEIGHT[piece.slot],
  }));
  const main = weighted.filter((entry) => entry.piece.slot !== 'accessory').map((entry) => entry.piece);
  if (main.length === 0) return 60;

  let score = SINGLE_PIECE_SCORE;
  let lowest = 1;
  let worst: { a: Piece; b: Piece } | null = null;

  if (main.length >= 2) {
    let sum = 0;
    let weightSum = 0;
    for (let i = 0; i < weighted.length; i += 1) {
      const left = weighted[i];
      if (!left) continue;
      for (let j = i + 1; j < weighted.length; j += 1) {
        const right = weighted[j];
        if (!right) continue;
        const harmony = pairScore(left.piece, right.piece);
        const weight = left.weight * right.weight;
        sum += harmony * weight;
        weightSum += weight;
        if (left.piece.slot === 'accessory' || right.piece.slot === 'accessory') continue;
        // Shoes sit far from the rest of the outfit, so a poor match there is less severe.
        const involvesShoes = left.piece.slot === 'shoes' || right.piece.slot === 'shoes';
        const effective = involvesShoes ? harmony + (1 - harmony) * 0.35 : harmony;
        if (effective < lowest) {
          lowest = effective;
          worst = { a: left.piece, b: right.piece };
        }
      }
    }
    const mean = weightSum > 0 ? sum / weightSum : lowest;
    score = 100 * (0.55 * mean + 0.45 * lowest);
  }

  if (worst && lowest < 0.58) {
    const { a, b } = worst;
    const sameFamily = !a.easy && !b.easy && hueDifference(a.hue, b.hue) <= 14;
    addNote(notes, 'color', 'problem', (0.9 - lowest) * 50, () =>
      sameFamily
        ? `${shortName(a.garment)} and ${nameInSentence(b.garment)} are close shades that almost match. Go clearly lighter or darker with one.`
        : `${shortName(a.garment)} and ${nameInSentence(b.garment)} compete: ${colorWord(a.garment)} against ${colorWord(b.garment)}. Swap one for a neutral.`,
    );
  }

  score += paletteAdjustment(main, lowest, notes);
  score += patternAdjustment(pieces, notes);
  return clamp(score, 0, 100);
}
