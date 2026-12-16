/**
 * The usual week (`StyleProfile.weekdayOccasions`): one occasion per weekday. Pure.
 *
 * Arrays are indexed like the profile's: 0 is Sunday, 6 is Saturday. Onboarding and the profile
 * both edit this list; these are the reads and writes they share.
 */
import { OCCASIONS } from '@/shared/taxonomy';
import type { Occasion } from '@/shared/taxonomy';

/** Index into a week: 0 is Sunday. */
export type WeekdayIndex = 0 | 1 | 2 | 3 | 4 | 5 | 6;

const EVERY_WEEKDAY: readonly WeekdayIndex[] = [0, 1, 2, 3, 4, 5, 6];

/** The order the days are listed in: Monday first, the weekend last. */
export const WEEKDAY_DISPLAY_ORDER: readonly WeekdayIndex[] = [1, 2, 3, 4, 5, 6, 0];

/** Monday to Friday. */
export const WORKDAYS: readonly WeekdayIndex[] = [1, 2, 3, 4, 5];

/**
 * A week that is safe to read and store: exactly seven known occasions, Sunday first, whatever
 * was stored. Unknown or missing days read as "everyday".
 */
export function normalizeWeek(occasions: readonly Occasion[] | null | undefined): Occasion[] {
  return EVERY_WEEKDAY.map((day) => {
    const occasion = occasions?.[day];
    return occasion !== undefined && OCCASIONS.includes(occasion) ? occasion : 'everyday';
  });
}

/** The week with one day changed. Returns a new array; the input is left alone. */
export function setWeekdayOccasion(
  occasions: readonly Occasion[] | null | undefined,
  weekday: WeekdayIndex,
  occasion: Occasion,
): Occasion[] {
  const next = normalizeWeek(occasions);
  next[weekday] = occasion;
  return next;
}
