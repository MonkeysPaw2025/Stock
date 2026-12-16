/**
 * The outfit battle's rules, free of React: which mode to open in, which outfits a link names,
 * and the words around a result. The comparison itself is the engine's (`compareOutfits`) or the
 * AI server's; nothing here decides a winner.
 */
import type { OutfitComparison } from '@/engine';
import type { OutfitBattleResponse } from '@/shared/api';
import type { Outfit, OutfitVerdict } from '@/shared/domain';

/** The two kinds of battle. */
export type BattleMode = 'saved' | 'photos';
export type BattleSide = 'a' | 'b';

/**
 * Where the screen opens. A link that names outfits, or a wardrobe with two saved outfits,
 * opens the saved battle, which always works. With nothing to compare on the device, the photo
 * battle leads when the AI server can be used.
 */
export function initialBattleMode(input: {
  hasParams: boolean;
  savedCount: number;
  aiReady: boolean;
}): BattleMode {
  if (input.hasParams || input.savedCount >= 2) return 'saved';
  return input.aiReady ? 'photos' : 'saved';
}

/** The outfits in the two corners, by id. */
export interface BattleSlots {
  a: string | null;
  b: string | null;
}

/**
 * The corners a link asks for. An id that is not a saved outfit leaves its corner empty and is
 * reported as `missing`. The same outfit twice fills only the first corner.
 */
export function resolveSlots(
  a: string | null,
  b: string | null,
  outfits: readonly Pick<Outfit, 'id'>[],
): { slots: BattleSlots; missing: boolean } {
  const known = new Set(outfits.map((outfit) => outfit.id));
  const slotA = a !== null && known.has(a) ? a : null;
  const slotB = b !== null && known.has(b) && b !== slotA ? b : null;
  const missing = (a !== null && !known.has(a)) || (b !== null && !known.has(b));
  return { slots: { a: slotA, b: slotB }, missing };
}

/** The corners after an outfit was chosen for one of them. An outfit cannot face itself. */
export function withSlot(slots: BattleSlots, side: BattleSide, outfitId: string): BattleSlots {
  const other: BattleSide = side === 'a' ? 'b' : 'a';
  return { ...slots, [side]: outfitId, [other]: slots[other] === outfitId ? null : slots[other] };
}

/** The headline of a saved battle: the winner by name, or a tie. */
export function battleHeadline(winner: OutfitComparison['winner'], nameA: string, nameB: string): string {
  if (winner === 'tie') return 'Too close to call';
  return `${winner === 'a' ? nameA : nameB} takes it`;
}

/** The score line under the headline: "84 to 78, a clear win." */
export function marginLine(winner: OutfitComparison['winner'], scoreA: number, scoreB: number): string {
  const high = Math.round(Math.max(scoreA, scoreB));
  const low = Math.round(Math.min(scoreA, scoreB));
  if (winner === 'tie') return high === low ? `${high} each.` : `${high} to ${low}, which is nothing.`;
  const gap = high - low;
  if (gap >= 15) return `${high} to ${low}, and not a close one.`;
  if (gap >= 6) return `${high} to ${low}, a clear win.`;
  return `${high} to ${low}, by a nose.`;
}

/**
 * A kind word for the outfit that did not win. A battle is for one day and one plan; the other
 * outfit is still the user's, and usually still good.
 */
export function runnerUpLine(name: string, verdict: OutfitVerdict): string {
  switch (verdict) {
    case 'great':
      return `${name} lost nothing but the coin toss. Save it for the next day like this.`;
    case 'good':
      return `${name} is still a good outfit. Keep it for another day.`;
    case 'fair':
      return `${name} would do, and may suit a different plan better.`;
    case 'off':
      return `${name} is up against the day more than the other outfit. Try it for a different plan or weather.`;
  }
}

/** The side that won a photo battle, or `null` for a tie. */
export function photoWinner(result: Pick<OutfitBattleResponse, 'winner'>): BattleSide | null {
  return result.winner === 'tie' ? null : result.winner;
}
