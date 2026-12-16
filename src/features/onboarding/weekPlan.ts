/**
 * The usual week: one occasion per weekday, with a few ready-made weeks so one tap is enough.
 * Pure. Arrays are indexed like `StyleProfile.weekdayOccasions`: 0 is Sunday, 6 is Saturday.
 */
import { normalizeWeek } from '@/features/common/week';
import type { WeekdayIndex } from '@/features/common/week';
import { OCCASION_INFO } from '@/shared/taxonomy';
import type { Occasion } from '@/shared/taxonomy';

/** Identifies a ready-made week. */
export type WeekPresetId = 'office' | 'hybrid' | 'smart' | 'casual';

/** A ready-made week. */
export interface WeekPreset {
  id: WeekPresetId;
  label: string;
  /** One line saying what the week looks like. */
  hint: string;
  /** Seven occasions, Sunday first. */
  occasions: readonly Occasion[];
}

const week = (
  weekday: Occasion,
  weekend: Occasion,
  overrides: Partial<Record<WeekdayIndex, Occasion>> = {},
): Occasion[] =>
  ([0, 1, 2, 3, 4, 5, 6] as const).map(
    (day) => overrides[day] ?? (day === 0 || day === 6 ? weekend : weekday),
  );

/**
 * The ready-made weeks, the most common first. `office` equals the profile's default, so a new
 * profile shows it as selected and "Continue" keeps it.
 */
export const WEEK_PRESETS: readonly WeekPreset[] = [
  { id: 'office', label: 'Office week', hint: 'Work Monday to Friday', occasions: week('work', 'everyday') },
  {
    id: 'hybrid',
    label: 'Hybrid',
    hint: 'Office Tuesday to Thursday',
    occasions: week('work', 'everyday', { 1: 'everyday', 5: 'everyday' }),
  },
  {
    id: 'smart',
    label: 'Smart casual',
    hint: 'Relaxed dress code on weekdays',
    occasions: week('smart_casual', 'everyday'),
  },
  {
    id: 'casual',
    label: 'No dress code',
    hint: 'Everyday clothes all week',
    occasions: week('everyday', 'everyday'),
  },
];

const sameWeek = (a: readonly Occasion[], b: readonly Occasion[]): boolean =>
  a.length === b.length && a.every((occasion, index) => occasion === b[index]);

/** The ready-made week these occasions equal, or `null` when the user has made their own. */
export function matchWeekPreset(occasions: readonly Occasion[]): WeekPresetId | null {
  const normalized = normalizeWeek(occasions);
  return WEEK_PRESETS.find((preset) => sameWeek(preset.occasions, normalized))?.id ?? null;
}

/** The occasions of a ready-made week, as a fresh array. */
export function weekForPreset(id: WeekPresetId): Occasion[] {
  const preset = WEEK_PRESETS.find((entry) => entry.id === id);
  return normalizeWeek(preset?.occasions);
}

/** The label of a day's occasion: "Work", "Smart casual". */
export function weekdayOccasionLabel(occasions: readonly Occasion[], weekday: WeekdayIndex): string {
  return OCCASION_INFO[normalizeWeek(occasions)[weekday] ?? 'everyday'].label;
}
