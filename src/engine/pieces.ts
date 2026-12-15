/**
 * The scorer's view of a garment: the handful of derived facts every sub-score needs, computed
 * once per garment per call. Internal to the engine.
 */
import type { Garment, StyleProfile } from '@/shared/domain';

import { chromaOf, colorDistance, hexToHsl, isNeutral, lightnessOf } from './color';
import { isPaletteAvoid, paletteFit } from './colorQuiz';
import { compareForDisplay, slotOf, type Slot } from './slots';
import { vibeAffinity } from './vibes';

/** How loud a garment's pattern is when judging pattern mixing. */
export type PatternWeight = 'none' | 'quiet' | 'bold';

/** How one garment relates to a person's stated taste. */
export interface Taste {
  /** Dominant colour is close to one of the liked colours. */
  liked: boolean;
  /** Dominant colour is close to one of the avoided colours. */
  avoided: boolean;
  /** Best affinity with any of the person's vibes, 0 to 1, or `null` when they chose none. */
  vibe: number | null;
  /** Closeness to the colour-analysis palette, 0 to 1, or `null` without an analysis. */
  paletteFit: number | null;
  /** Dominant colour is one of the analysis's "avoid" colours. */
  paletteAvoid: boolean;
}

/** The facts about a garment that do not depend on anyone's taste. */
export interface PieceBase {
  garment: Garment;
  slot: Slot;
  /** Dominant colour. */
  hex: string;
  /** CIE L* of the dominant colour. */
  lightness: number;
  /** Lab chroma of the dominant colour. */
  chroma: number;
  /** HSL hue of the dominant colour, degrees. */
  hue: number;
  neutral: boolean;
  /** Pairs like a neutral: a true neutral, or blue denim. */
  easy: boolean;
  pattern: PatternWeight;
}

/** A garment plus derived facts. */
export interface Piece extends PieceBase {
  /** `null` when scoring without a style profile. */
  taste: Taste | null;
}

/** Colours within this CIEDE2000 distance of a liked or avoided colour count as that colour. */
const TASTE_MATCH_DISTANCE = 14;

function patternWeight(garment: Garment): PatternWeight {
  switch (garment.pattern) {
    case 'solid':
    case 'textured':
      return 'none';
    case 'striped':
    case 'dotted':
      return 'quiet';
    case 'checked':
    case 'floral':
    case 'graphic':
    case 'other':
      return 'bold';
  }
}

function tasteFor(base: PieceBase, profile: StyleProfile): Taste {
  const near = (targets: readonly string[]): boolean =>
    targets.some((target) => colorDistance(base.hex, target) <= TASTE_MATCH_DISTANCE);
  let bestVibe: number | null = null;
  for (const vibe of profile.vibes) bestVibe = Math.max(bestVibe ?? 0, vibeAffinity(base, vibe));
  const analysis = profile.colorProfile;
  return {
    liked: near(profile.likedColors),
    avoided: near(profile.avoidedColors),
    vibe: bestVibe,
    paletteFit: analysis ? paletteFit(base.hex, analysis) : null,
    paletteAvoid: analysis ? isPaletteAvoid(base.hex, analysis) : false,
  };
}

/** Derives the scoring facts for one garment, including taste when a profile is given. */
export function toPiece(garment: Garment, profile: StyleProfile | null = null): Piece {
  const hex = garment.colors[0]?.hex ?? '#808080';
  const hsl = hexToHsl(hex);
  const neutral = isNeutral(hex);
  const blueDenim = garment.material === 'denim' && hsl.h >= 185 && hsl.h <= 255;
  const base: PieceBase = {
    garment,
    slot: slotOf(garment),
    hex,
    lightness: lightnessOf(hex),
    chroma: chromaOf(hex),
    hue: hsl.h,
    neutral,
    easy: neutral || blueDenim,
    pattern: patternWeight(garment),
  };
  return { ...base, taste: profile ? tasteFor(base, profile) : null };
}

/**
 * Pieces in display order (outer layers first), with ties broken by garment id. Scoring works on
 * this order so that the result, including the wording of notes, never depends on the order the
 * garments were passed in.
 */
export function orderPieces(pieces: readonly Piece[]): Piece[] {
  return [...pieces].sort(
    (a, b) =>
      compareForDisplay(a.garment, b.garment) ||
      (a.garment.id < b.garment.id ? -1 : a.garment.id > b.garment.id ? 1 : 0),
  );
}

/** Pieces of one slot, in input order. */
export function piecesIn(pieces: readonly Piece[], slot: Slot): Piece[] {
  return pieces.filter((piece) => piece.slot === slot);
}

/** Pieces bucketed by slot, each bucket in input order. Every slot is present, possibly empty. */
export function groupPieces(pieces: readonly Piece[]): Record<Slot, Piece[]> {
  const groups: Record<Slot, Piece[]> = {
    onepiece: [],
    top: [],
    midlayer: [],
    bottom: [],
    outerwear: [],
    shoes: [],
    accessory: [],
  };
  for (const piece of pieces) groups[piece.slot].push(piece);
  return groups;
}
