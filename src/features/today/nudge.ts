/**
 * The one quiet nudge the Today screen may show, chosen from what the wardrobe data supports.
 * Pure. At most one is returned, and none unless the data clearly calls for it.
 */
import { DORMANT_AFTER_DAYS, wardrobeInsights } from '@/engine';
import type { WardrobeDiagnosis } from '@/engine';
import type { DayKey, Garment, WearLog } from '@/shared/domain';

/** Pieces in the laundry before it is worth mentioning. One or two is an ordinary week. */
export const LAUNDRY_NUDGE_MIN = 3;
/** Pieces unworn for two months before it is worth mentioning. */
export const DORMANT_NUDGE_MIN = 5;

/** Where a nudge's action leads. */
export type NudgeAction = 'open_wardrobe' | 'open_insights' | 'add_piece';

/** A nudge: one sentence, and optionally one thing to do about it. */
export interface TodayNudge {
  /**
   * - `today`: something about today's outfits (no shoes, nothing waterproof on a wet day).
   * - `laundry`: several pieces are in the laundry and left out of the picks.
   * - `dormant`: many pieces have not been worn for two months or more.
   */
  kind: 'today' | 'laundry' | 'dormant';
  /** Identifies the nudge, so one the user closed stays closed while it says the same thing. */
  key: string;
  message: string;
  action: NudgeAction | null;
  actionLabel: string | null;
}

/** What {@link pickTodayNudge} looks at. */
export interface TodayNudgeInput {
  garments: readonly Garment[];
  wearLogs: readonly WearLog[];
  today: DayKey;
  /** The engine's diagnosis for today's context. */
  diagnosis: Pick<WardrobeDiagnosis, 'canGenerate' | 'hints'>;
}

const plural = (count: number, one: string, many: string): string => (count === 1 ? one : many);

/**
 * Chooses the nudge, most relevant to getting dressed today first:
 *
 * 1. a gap that shapes today's outfits (the engine's first hint for today);
 * 2. three or more pieces in the laundry;
 * 3. five or more pieces unworn for two months.
 *
 * Returns `null` when the wardrobe cannot make an outfit at all: the screen then already says
 * what is missing, and a second message would only compete with it.
 */
export function pickTodayNudge(input: TodayNudgeInput): TodayNudge | null {
  if (!input.diagnosis.canGenerate) return null;

  const hint = input.diagnosis.hints[0]?.trim();
  if (hint) {
    // The engine words a fixable gap as an instruction ("Add a pair of shoes ..."). Anything
    // else is an observation about today's picks and gets no button.
    const fixable = hint.startsWith('Add ');
    return {
      kind: 'today',
      key: `today:${hint}`,
      message: /[.!?]$/.test(hint) ? hint : `${hint}.`,
      action: fixable ? 'add_piece' : null,
      actionLabel: fixable ? 'Add a piece' : null,
    };
  }

  const active = input.garments.filter((garment) => !garment.archived);
  const laundry = active.filter((garment) => garment.inLaundry).length;
  if (laundry >= LAUNDRY_NUDGE_MIN) {
    return {
      kind: 'laundry',
      key: `laundry:${laundry}`,
      message: `${laundry} pieces are in the laundry and left out of the picks. Mark them clean when they are back.`,
      action: 'open_wardrobe',
      actionLabel: 'Open the wardrobe',
    };
  }

  const dormant = wardrobeInsights(input.garments, input.wearLogs, input.today).dormant.length;
  if (dormant >= DORMANT_NUDGE_MIN) {
    const months = Math.round(DORMANT_AFTER_DAYS / 30);
    return {
      kind: 'dormant',
      key: `dormant:${dormant}`,
      message: `${dormant} pieces have not been worn for ${months} ${plural(months, 'month', 'months')} or more.`,
      action: 'open_insights',
      actionLabel: 'See which',
    };
  }

  return null;
}
