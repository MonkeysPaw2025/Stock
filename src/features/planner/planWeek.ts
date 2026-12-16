/**
 * "Plan my week": an outfit for each open day ahead, picked by the on-device engine for that
 * day's forecast and occasion, with no outfit used twice and the same pieces not leaned on.
 * Pure and deterministic: the same wardrobe, days and history give the same week.
 *
 * How variety is kept:
 * - Days are filled in order. Each earlier day (already planned, or just proposed) is handed to
 *   the engine as if it had been worn, so the engine's own "just worn" and "worn this fortnight"
 *   rules apply across the week.
 * - A set of pieces that is already on another day is never offered again.
 * - Among the engine's candidates for a day, one that reuses pieces from other days loses rank
 *   in proportion to what is reused: tops and one-pieces most, bottoms less, shoes and coats
 *   hardly (nobody owns seven coats).
 */
import { diagnoseWardrobe, generateOutfits, outfitKey, slotOf } from '@/engine';
import type { GeneratedOutfit, Slot } from '@/engine';
import type { DayKey, Garment, OutfitContext, StyleProfile, Weather, WearLog } from '@/shared/domain';
import type { Occasion } from '@/shared/taxonomy';

/** A day to fill. */
export interface WeekDayRequest {
  date: DayKey;
  occasion: Occasion;
  /** That day's forecast, or `null` when there is none (a mild, dry day is assumed). */
  weather: Weather | null;
}

/** An outfit that already sits on a day: planned earlier, or chosen in this proposal. */
export interface TakenDay {
  date: DayKey;
  itemIds: readonly string[];
}

/** The wardrobe and history every day of a proposal is picked from. */
export interface WeekPlanSource {
  garments: readonly Garment[];
  profile: StyleProfile | null;
  wearLogs: readonly WearLog[];
}

/** The proposal for one day. */
export interface WeekDayProposal {
  date: DayKey;
  occasion: Occasion;
  weather: Weather | null;
  /** Outfits for the day, best first. Every one has at least two pieces, so it can be saved. */
  options: GeneratedOutfit[];
  /** Why there is nothing to propose, in the engine's words, or `null` when there is. */
  missing: string | null;
}

/** Candidates the engine is asked for per day, and how many of them a day keeps as alternatives. */
const CANDIDATES_PER_DAY = 8;
export const OPTIONS_PER_DAY = 4;

/** Rank points a candidate loses for each other day in the week that already uses one of its pieces. */
const REUSE_PENALTY: Record<Slot, number> = {
  top: 6,
  midlayer: 5,
  onepiece: 7,
  bottom: 3,
  outerwear: 2,
  shoes: 1,
  accessory: 0,
};

/** How many of the other days use each piece. */
function countUses(taken: readonly TakenDay[], exceptDate: DayKey): Map<string, number> {
  const counts = new Map<string, number>();
  for (const day of taken) {
    if (day.date === exceptDate) continue;
    for (const id of new Set(day.itemIds)) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return counts;
}

/** Other days of the week as wear logs, so the engine's freshness rules see them. */
function asWearLogs(taken: readonly TakenDay[], exceptDate: DayKey): WearLog[] {
  return taken
    .filter((day) => day.date !== exceptDate && day.itemIds.length > 0)
    .map((day) => ({
      id: `week-${day.date}`,
      date: day.date,
      itemIds: [...day.itemIds],
      outfitId: null,
      occasion: null,
      rating: null,
      note: null,
      createdAt: `${day.date}T00:00:00.000Z`,
    }));
}

/**
 * Outfits for one day, best first, given what the other days of the week already hold.
 *
 * @param taken The other days' outfits: existing plans and the proposal so far. An entry for
 * this same day is ignored, so a day can be proposed again (after its occasion changed).
 */
export function proposeDay(
  day: WeekDayRequest,
  source: WeekPlanSource,
  taken: readonly TakenDay[],
): WeekDayProposal {
  const context: OutfitContext = { date: day.date, occasion: day.occasion, weather: day.weather };
  const others = taken.filter((entry) => entry.date !== day.date);
  const usedKeys = others.map((entry) => outfitKey(entry.itemIds));
  const counts = countUses(taken, day.date);
  const slots = new Map(source.garments.map((garment) => [garment.id, slotOf(garment)]));

  const candidates = generateOutfits({
    garments: source.garments,
    context,
    profile: source.profile,
    wearLogs: [...source.wearLogs, ...asWearLogs(taken, day.date)],
    count: CANDIDATES_PER_DAY,
    excludeKeys: usedKeys,
  }).filter((outfit) => new Set(outfit.itemIds).size >= 2);

  const reuse = (outfit: GeneratedOutfit): number => {
    let penalty = 0;
    for (const id of outfit.itemIds) {
      const slot = slots.get(id);
      if (slot) penalty += (counts.get(id) ?? 0) * REUSE_PENALTY[slot];
    }
    return penalty;
  };

  const options = candidates
    .map((outfit, index) => ({ outfit, index, rank: outfit.score.total - reuse(outfit) }))
    .sort((a, b) => b.rank - a.rank || a.index - b.index)
    .slice(0, OPTIONS_PER_DAY)
    .map((entry) => entry.outfit);

  let missing: string | null = null;
  if (options.length === 0) {
    const diagnosis = diagnoseWardrobe(source.garments, context);
    missing =
      diagnosis.missing[0] ?? 'Nothing in your wardrobe fits this day that is not already on another day';
  }
  return { date: day.date, occasion: day.occasion, weather: day.weather, options, missing };
}

/**
 * A proposal for every requested day, in the order given. Each day's first option is its pick;
 * the picks of earlier days count as taken for the later ones.
 *
 * @param planned Outfits that already sit on days in or around the window. They are kept, never
 * proposed again, and their pieces count as used.
 */
export function proposeWeek(
  days: readonly WeekDayRequest[],
  source: WeekPlanSource,
  planned: readonly TakenDay[] = [],
): WeekDayProposal[] {
  const taken: TakenDay[] = [...planned];
  const proposals: WeekDayProposal[] = [];
  for (const day of days) {
    const proposal = proposeDay(day, source, taken);
    proposals.push(proposal);
    const pick = proposal.options[0];
    if (pick) taken.push({ date: day.date, itemIds: pick.itemIds });
  }
  return proposals;
}

/** What the user has chosen for a day of the preview. */
export interface WeekDayChoice {
  date: DayKey;
  /** Index into the day's `options`. */
  optionIndex: number;
  /** Left out of the plan. */
  skipped: boolean;
}

/** The outfit a choice points at, or `null` when the day is skipped or has no options. */
export function chosenOutfit(
  proposal: WeekDayProposal,
  choice: WeekDayChoice | undefined,
): GeneratedOutfit | null {
  if (!choice || choice.skipped) return null;
  return proposal.options[choice.optionIndex] ?? null;
}

/**
 * The next alternative for a day: the following option that no other day of the preview has
 * chosen, wrapping around. Returns the current index when there is no other.
 */
export function nextOptionIndex(
  proposal: WeekDayProposal,
  currentIndex: number,
  takenKeys: readonly string[],
): number {
  const total = proposal.options.length;
  if (total <= 1) return currentIndex;
  const taken = new Set(takenKeys);
  for (let step = 1; step < total; step += 1) {
    const index = (currentIndex + step) % total;
    const option = proposal.options[index];
    if (option && !taken.has(option.key)) return index;
  }
  return currentIndex;
}

/** How many times each piece appears across a set of outfits, for pieces used more than once. */
export function repeatedPieces(outfits: readonly Pick<GeneratedOutfit, 'itemIds'>[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const outfit of outfits) {
    for (const id of new Set(outfit.itemIds)) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return new Map([...counts].filter(([, count]) => count > 1));
}
