/**
 * Swap suggestions: the best replacements for one piece of an outfit.
 */
import type { Garment, OutfitContext, OutfitScore, StyleProfile, WearLog } from '@/shared/domain';

import { clamp } from './math';
import { toPiece, type Piece } from './pieces';
import { analyzePieces, createScoringEnv } from './score';
import { isAvailable, sortBySlot } from './slots';
import { buildWearUsage, isLongUnworn, recencyPenalty } from './usage';

/** Input to {@link suggestSwaps}. */
export interface SuggestSwapsOptions {
  /** The outfit as it stands. Ids not found in `garments` are ignored. */
  itemIds: readonly string[];
  /** The piece to replace. Must be one of `itemIds`. */
  replaceItemId: string;
  /** The whole wardrobe. */
  garments: readonly Garment[];
  context: OutfitContext;
  profile?: StyleProfile | null;
  wearLogs?: readonly WearLog[];
  /** How many alternatives to return. Default 5, at most 20. */
  limit?: number;
}

/** One alternative for the replaced piece. */
export interface SwapSuggestion {
  /** The garment that takes the place of the replaced piece. */
  itemId: string;
  /** The full outfit with the swap applied, in display order. */
  itemIds: string[];
  /** Score of the outfit with the swap applied. */
  score: OutfitScore;
}

const DEFAULT_LIMIT = 5;
const MAX_LIMIT = 20;

/** Headwear is one kind; every other accessory only swaps with its own subcategory. */
const accessoryGroup = (garment: Garment): string =>
  garment.subcategory === 'beanie' ? 'hat' : garment.subcategory;

/**
 * The best alternatives for one piece of an outfit, best first.
 *
 * Alternatives are available garments (not archived, not in the laundry, not already in the outfit)
 * that fill the same slot. Two refinements: when the replaced piece is the outfit's only top, both
 * base tops and mid layers qualify, since either can be the only top; and an accessory is only
 * swapped for the same kind of accessory (a belt for a belt).
 *
 * Each alternative is scored in place with the same rules as `scoreOutfit`. Ties are broken in
 * favour of pieces that were not just worn. Returns an empty list when `replaceItemId` is not part
 * of the outfit or nothing else fits the slot.
 */
export function suggestSwaps(options: SuggestSwapsOptions): SwapSuggestion[] {
  const { garments, context, replaceItemId } = options;
  const profile = options.profile ?? null;
  const requested = options.limit ?? DEFAULT_LIMIT;
  const limit = clamp(Math.trunc(Number.isNaN(requested) ? DEFAULT_LIMIT : requested), 0, MAX_LIMIT);
  if (limit === 0) return [];

  const byId = new Map<string, Garment>();
  for (const garment of garments) if (!byId.has(garment.id)) byId.set(garment.id, garment);

  const outfitIds = [...new Set(options.itemIds)].filter((id) => byId.has(id));
  if (!outfitIds.includes(replaceItemId)) return [];
  const target = byId.get(replaceItemId);
  if (!target) return [];

  const targetPiece = toPiece(target, profile);
  const rest: Piece[] = [];
  for (const id of outfitIds) {
    if (id === replaceItemId) continue;
    const garment = byId.get(id);
    if (garment) rest.push(toPiece(garment, profile));
  }

  const isUpper = targetPiece.slot === 'top' || targetPiece.slot === 'midlayer';
  const onlyUpper = isUpper && !rest.some((piece) => piece.slot === 'top' || piece.slot === 'midlayer');
  const fits = (piece: Piece): boolean => {
    if (onlyUpper) return piece.slot === 'top' || piece.slot === 'midlayer';
    if (piece.slot !== targetPiece.slot) return false;
    return piece.slot !== 'accessory' || accessoryGroup(piece.garment) === accessoryGroup(target);
  };

  const env = createScoringEnv(context);
  const usage = buildWearUsage(options.wearLogs ?? [], garments, context.date);
  const inOutfit = new Set(outfitIds);

  const ranked: { piece: Piece; pieces: Piece[]; total: number; rank: number }[] = [];
  for (const garment of byId.values()) {
    if (inOutfit.has(garment.id) || !isAvailable(garment)) continue;
    const piece = toPiece(garment, profile);
    if (!fits(piece)) continue;
    const pieces = [...rest, piece];
    const total = analyzePieces(pieces, env, profile, false).score.total;
    const rank =
      total -
      0.5 * recencyPenalty(piece, usage) +
      (garment.favorite ? 0.5 : 0) +
      (isLongUnworn(piece, usage) ? 0.25 : 0);
    ranked.push({ piece, pieces, total, rank });
  }

  ranked.sort(
    (a, b) =>
      b.total - a.total ||
      b.rank - a.rank ||
      (a.piece.garment.id < b.piece.garment.id ? -1 : a.piece.garment.id > b.piece.garment.id ? 1 : 0),
  );
  return ranked.slice(0, limit).map(({ piece, pieces }) => ({
    itemId: piece.garment.id,
    itemIds: sortBySlot(pieces.map((entry) => entry.garment)).map((garment) => garment.id),
    score: analyzePieces(pieces, env, profile, true).score,
  }));
}
