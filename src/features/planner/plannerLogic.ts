/**
 * What the planner shows for a day, a week and a month. Pure: the screen binds these to the
 * stores and the clock.
 */
import {
  addDays,
  formatDayShort,
  monthIndexOf,
  MONTH_SHORT_NAMES,
  outfitKey,
  parseDayKey,
  yearOf,
} from '@/engine';
import type { DayKey, Garment, Outfit, PlanEntry, WearLog } from '@/shared/domain';

/** Where a day stands relative to today. */
export type DayKind = 'past' | 'today' | 'future';

/** Past, today or future. Day keys sort as text. */
export function dayKind(date: DayKey, today: DayKey): DayKind {
  return date === today ? 'today' : date < today ? 'past' : 'future';
}

/** A day's plan with its outfit resolved. */
export interface PlannedOutfit {
  plan: PlanEntry;
  outfit: Outfit;
}

/** Everything the planner knows about one day. */
export interface DaySummary {
  date: DayKey;
  kind: DayKind;
  /** The day's plan, when its outfit still exists. */
  planned: PlannedOutfit | null;
  /** What was logged as worn that day, newest first. Never for a future day. */
  worn: readonly WearLog[];
  /**
   * What the day's row leads with: what was worn once something is logged, otherwise the plan,
   * otherwise nothing. A past day never leads with a plan nobody wore: that is history, not a
   * task left undone.
   */
  lead: 'worn' | 'planned' | 'empty';
  /** The first worn outfit is the one that was planned. */
  wornAsPlanned: boolean;
}

/** What {@link summarizeDay} reads. */
export interface PlannerData {
  plans: readonly PlanEntry[];
  outfits: readonly Outfit[];
  wearLogs: readonly WearLog[];
}

const newestFirst = (a: WearLog, b: WearLog): number =>
  a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0;

/** Whether a wear log is of a given outfit: it names it, or holds exactly its pieces. */
export function logMatchesOutfit(
  log: Pick<WearLog, 'outfitId' | 'itemIds'>,
  outfit: Pick<Outfit, 'id' | 'itemIds'>,
): boolean {
  return log.outfitId === outfit.id || outfitKey(log.itemIds) === outfitKey(outfit.itemIds);
}

/** The planner's view of one day. */
export function summarizeDay(date: DayKey, today: DayKey, data: PlannerData): DaySummary {
  const kind = dayKind(date, today);
  const plan = data.plans.find((entry) => entry.date === date) ?? null;
  const outfit = plan ? (data.outfits.find((entry) => entry.id === plan.outfitId) ?? null) : null;
  const planned = plan && outfit ? { plan, outfit } : null;
  const worn = kind === 'future' ? [] : data.wearLogs.filter((log) => log.date === date).sort(newestFirst);
  const first = worn[0];
  const lead: DaySummary['lead'] = first ? 'worn' : planned && kind !== 'past' ? 'planned' : 'empty';
  return {
    date,
    kind,
    planned,
    worn,
    lead,
    wornAsPlanned: first !== undefined && planned !== null && logMatchesOutfit(first, planned.outfit),
  };
}

/** The planner's view of several days, in the order given. */
export function summarizeDays(dates: readonly DayKey[], today: DayKey, data: PlannerData): DaySummary[] {
  return dates.map((date) => summarizeDay(date, today, data));
}

/** "14 – 20 Dec", "28 Dec – 3 Jan", with the year when the week is not in today's year. */
export function weekTitle(days: readonly DayKey[], today: DayKey): string {
  const first = days[0];
  const last = days[days.length - 1];
  if (!first || !last) return '';
  const startMonth = MONTH_SHORT_NAMES[monthIndexOf(first)] ?? '';
  const endMonth = MONTH_SHORT_NAMES[monthIndexOf(last)] ?? '';
  const startDay = parseDayKey(first).getDate();
  const endDay = parseDayKey(last).getDate();
  const range =
    startMonth === endMonth
      ? `${startDay} – ${endDay} ${endMonth}`
      : `${startDay} ${startMonth} – ${endDay} ${endMonth}`;
  return yearOf(last) === yearOf(today) ? range : `${range} ${yearOf(last)}`;
}

/** How a week relates to the current one, for the line above the days. */
export function weekLabel(weekStart: DayKey, currentWeekStart: DayKey): string | null {
  if (weekStart === currentWeekStart) return 'This week';
  if (weekStart === addDays(currentWeekStart, 7)) return 'Next week';
  if (weekStart === addDays(currentWeekStart, -7)) return 'Last week';
  return null;
}

/** A month as a year and a 0-based month index, moved by whole months. */
export function shiftMonth(
  year: number,
  monthIndex: number,
  delta: number,
): { year: number; monthIndex: number } {
  const total = year * 12 + monthIndex + Math.trunc(delta);
  return { year: Math.floor(total / 12), monthIndex: ((total % 12) + 12) % 12 };
}

/**
 * The days "plan my week" may fill: today and the six days after it that have no plan. Today is
 * left alone once something was worn.
 */
export function openDaysAhead(
  today: DayKey,
  data: Pick<PlannerData, 'plans' | 'wearLogs'>,
  span = 7,
): DayKey[] {
  const planned = new Set(data.plans.map((plan) => plan.date));
  const wornToday = data.wearLogs.some((log) => log.date === today);
  const days: DayKey[] = [];
  for (let offset = 0; offset < span; offset += 1) {
    const date = addDays(today, offset);
    if (planned.has(date)) continue;
    if (offset === 0 && wornToday) continue;
    days.push(date);
  }
  return days;
}

/** The plans inside a window of days, with their outfits, for "plan my week" to work around. */
export function plansInWindow(
  from: DayKey,
  span: number,
  data: Pick<PlannerData, 'plans' | 'outfits'>,
): PlannedOutfit[] {
  const to = addDays(from, span - 1);
  const result: PlannedOutfit[] = [];
  for (const plan of data.plans) {
    if (plan.date < from || plan.date > to) continue;
    const outfit = data.outfits.find((entry) => entry.id === plan.outfitId);
    if (outfit) result.push({ plan, outfit });
  }
  return result;
}

/** One line under a day's outfit: the occasion and the note, whichever exist. */
export function dayCaption(parts: readonly (string | null | undefined)[]): string {
  return parts
    .filter((part): part is string => typeof part === 'string' && part.trim().length > 0)
    .join(' · ');
}

/**
 * Saved outfits in the order a day's picker offers them: outfits saved for the day's occasion
 * first, then favourites, then the rest, each group newest first. Outfits with a piece that is
 * archived or in the laundry go last.
 */
export function sortOutfitsForDay(
  outfits: readonly Outfit[],
  garments: readonly Pick<Garment, 'id' | 'archived' | 'inLaundry'>[],
  occasion: Outfit['occasion'],
): Outfit[] {
  const unavailable = new Set(
    garments.filter((garment) => garment.archived || garment.inLaundry).map((garment) => garment.id),
  );
  const rank = (outfit: Outfit): number => {
    if (outfit.itemIds.some((id) => unavailable.has(id))) return 3;
    if (occasion !== null && outfit.occasion === occasion) return 0;
    if (outfit.favorite) return 1;
    return 2;
  };
  return outfits
    .map((outfit, index) => ({ outfit, index, rank: rank(outfit) }))
    .sort(
      (a, b) =>
        a.rank - b.rank ||
        (a.outfit.createdAt < b.outfit.createdAt ? 1 : a.outfit.createdAt > b.outfit.createdAt ? -1 : 0) ||
        a.index - b.index,
    )
    .map((entry) => entry.outfit);
}

/** What a pick from one of the planner's pickers is for. */
export type PickTarget =
  /** The day's plan. */
  | { kind: 'plan' }
  /** A new wear log for the day. */
  | { kind: 'wear' }
  /** Correcting an existing wear log. */
  | { kind: 'correct'; logId: string };

/** The second line of a picker: what the choice is for. "To plan for Thu 17 Dec", "Worn today". */
export function purposeLine(target: PickTarget, date: DayKey, today: DayKey): string {
  const when = date === today ? 'today' : formatDayShort(date);
  if (target.kind === 'plan') return `To plan for ${when}`;
  if (target.kind === 'wear') return date === today ? 'Worn today' : `Worn on ${when}`;
  return 'In place of what was logged';
}
