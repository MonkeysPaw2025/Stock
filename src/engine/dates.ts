/**
 * Calendar-day helpers. A `DayKey` is a local calendar day written `YYYY-MM-DD`.
 *
 * Only {@link dayKey} and {@link parseDayKey} touch local time. Every other function does its
 * arithmetic on the calendar date itself (through UTC), so results never shift across a daylight
 * saving change and never depend on the time zone of the device.
 */
import type { DayKey } from '@/shared/domain';
import type { Season } from '@/shared/taxonomy';

/** Day of the week, 0 = Sunday to 6 = Saturday (the same numbering as `Date#getDay`). */
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;

const MS_PER_DAY = 86_400_000;
const DAY_KEY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Full weekday names, index 0 = Sunday. */
export const WEEKDAY_NAMES = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

/** Three-letter weekday names, index 0 = Sunday. */
export const WEEKDAY_SHORT_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

/** Full month names, index 0 = January. */
export const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

/** Three-letter month names, index 0 = January. */
export const MONTH_SHORT_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

const pad = (value: number, width: number): string => String(value).padStart(width, '0');

const formatKey = (year: number, monthIndex: number, day: number): DayKey =>
  `${pad(year, 4)}-${pad(monthIndex + 1, 2)}-${pad(day, 2)}`;

interface DayParts {
  year: number;
  /** 0 = January. */
  monthIndex: number;
  day: number;
}

function readParts(key: DayKey): DayParts | null {
  const match = DAY_KEY_PATTERN.exec(key);
  if (!match) return null;
  const year = Number(match[1]);
  const monthIndex = Number(match[2]) - 1;
  const day = Number(match[3]);
  if (monthIndex < 0 || monthIndex > 11 || day < 1) return null;
  // Reject days that do not exist (31 April, 30 February) instead of letting them roll over.
  const check = new Date(Date.UTC(2000, 0, 1));
  check.setUTCFullYear(year, monthIndex, day);
  if (check.getUTCMonth() !== monthIndex || check.getUTCDate() !== day) return null;
  return { year, monthIndex, day };
}

function requireParts(key: DayKey): DayParts {
  const parts = readParts(key);
  if (!parts) throw new RangeError(`Invalid day key: ${JSON.stringify(key)}`);
  return parts;
}

/** Milliseconds since the epoch for midnight UTC on the calendar day. */
function toUtcMs(key: DayKey): number {
  const { year, monthIndex, day } = requireParts(key);
  const date = new Date(Date.UTC(2000, 0, 1));
  // `Date.UTC` maps years 0 to 99 onto 1900 to 1999; `setUTCFullYear` does not.
  date.setUTCFullYear(year, monthIndex, day);
  return date.getTime();
}

function fromUtcMs(ms: number): DayKey {
  const date = new Date(ms);
  return formatKey(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

/** True when the value is a well-formed `YYYY-MM-DD` that names a real calendar day. */
export function isDayKey(value: string): value is DayKey {
  return readParts(value) !== null;
}

/**
 * The local calendar day of a `Date`, as `YYYY-MM-DD`.
 *
 * @throws RangeError for an invalid `Date` (one whose time is `NaN`), which names no day.
 */
export function dayKey(date: Date): DayKey {
  if (Number.isNaN(date.getTime())) throw new RangeError('Invalid date');
  return formatKey(date.getFullYear(), date.getMonth(), date.getDate());
}

/**
 * The `Date` at local midnight on the given day. Where a daylight saving change removes midnight,
 * the platform returns the first instant of that day instead.
 *
 * @throws RangeError when the key is not a real `YYYY-MM-DD` day. Use {@link isDayKey} to check.
 */
export function parseDayKey(key: DayKey): Date {
  const { year, monthIndex, day } = requireParts(key);
  const date = new Date(2000, 0, 1);
  date.setFullYear(year, monthIndex, day);
  date.setHours(0, 0, 0, 0);
  return date;
}

/**
 * The day `days` after `key` (negative moves back). Fractions are truncated.
 *
 * @throws RangeError when the key is not a real day, or `days` is not a finite number.
 */
export function addDays(key: DayKey, days: number): DayKey {
  if (!Number.isFinite(days)) throw new RangeError(`Invalid number of days: ${String(days)}`);
  return fromUtcMs(toUtcMs(key) + Math.trunc(days) * MS_PER_DAY);
}

/**
 * Whole calendar days from `from` to `to`: positive when `to` is later, 0 for the same day.
 *
 * @throws RangeError when either key is not a real day.
 */
export function daysBetween(from: DayKey, to: DayKey): number {
  return Math.round((toUtcMs(to) - toUtcMs(from)) / MS_PER_DAY);
}

/**
 * Day of the week for a day key, 0 = Sunday to 6 = Saturday.
 *
 * @throws RangeError when the key is not a real day.
 */
export function weekdayOf(key: DayKey): Weekday {
  return new Date(toUtcMs(key)).getUTCDay() as Weekday;
}

const NORTHERN_SEASON_BY_MONTH: readonly Season[] = [
  'winter',
  'winter',
  'spring',
  'spring',
  'spring',
  'summer',
  'summer',
  'summer',
  'autumn',
  'autumn',
  'autumn',
  'winter',
];

const OPPOSITE_SEASON: Record<Season, Season> = {
  spring: 'autumn',
  summer: 'winter',
  autumn: 'spring',
  winter: 'summer',
};

/**
 * Meteorological season of a day: March to May is spring, June to August summer, September to
 * November autumn, December to February winter. A negative latitude flips to the southern
 * hemisphere; `null` (unknown location) assumes the northern hemisphere.
 *
 * @throws RangeError when the key is not a real day.
 */
export function seasonFor(key: DayKey, latitude: number | null): Season {
  const northern = NORTHERN_SEASON_BY_MONTH[requireParts(key).monthIndex] ?? 'spring';
  return latitude !== null && latitude < 0 ? OPPOSITE_SEASON[northern] : northern;
}

const normalizeWeekday = (value: number): Weekday => (((Math.trunc(value) % 7) + 7) % 7) as Weekday;

/**
 * The first day of the week containing `key`, for a week that starts on `weekStartsOn`.
 *
 * @throws RangeError when the key is not a real day.
 */
export function startOfWeek(key: DayKey, weekStartsOn: Weekday = 1): DayKey {
  const offset = (weekdayOf(key) - normalizeWeekday(weekStartsOn) + 7) % 7;
  return addDays(key, -offset);
}

/**
 * The seven days of the week containing `key`, first day first.
 *
 * @throws RangeError when the key is not a real day.
 */
export function weekOf(key: DayKey, weekStartsOn: Weekday = 1): DayKey[] {
  const start = startOfWeek(key, weekStartsOn);
  return Array.from({ length: 7 }, (_, index) => addDays(start, index));
}

/**
 * Weeks of a month for a calendar view. Every row has exactly seven days and starts on
 * `weekStartsOn`; the first and last rows are padded with days from the neighbouring months, so
 * compare a cell's month with `monthIndex` to dim them. Four to six rows, depending on the month.
 *
 * `monthIndex` is 0 = January and may overflow (12 is January of the next year, -1 is December of
 * the previous one).
 */
export function monthGrid(year: number, monthIndex: number, weekStartsOn: Weekday = 1): DayKey[][] {
  const anchor = new Date(Date.UTC(2000, 0, 1));
  anchor.setUTCFullYear(Math.trunc(year), Math.trunc(monthIndex), 1);
  const firstOfMonth = fromUtcMs(anchor.getTime());
  anchor.setUTCMonth(anchor.getUTCMonth() + 1, 0);
  const lastOfMonth = fromUtcMs(anchor.getTime());

  const weeks: DayKey[][] = [];
  let cursor = startOfWeek(firstOfMonth, weekStartsOn);
  while (cursor <= lastOfMonth) {
    const start = cursor;
    weeks.push(Array.from({ length: 7 }, (_, index) => addDays(start, index)));
    cursor = addDays(cursor, 7);
  }
  return weeks;
}

/**
 * Three-letter weekday labels for a calendar header, starting on `weekStartsOn`
 * (for example `['Mon', 'Tue', ..., 'Sun']`).
 */
export function weekdayLabels(weekStartsOn: Weekday = 1): string[] {
  const start = normalizeWeekday(weekStartsOn);
  return Array.from({ length: 7 }, (_, index) => WEEKDAY_SHORT_NAMES[(start + index) % 7] ?? '');
}

/** Month index (0 = January) of a day key. Throws RangeError when the key is not a real day. */
export function monthIndexOf(key: DayKey): number {
  return requireParts(key).monthIndex;
}

/** Calendar year of a day key. Throws RangeError when the key is not a real day. */
export function yearOf(key: DayKey): number {
  return requireParts(key).year;
}

/**
 * Short absolute label, for example `"Tue 16 Dec"`.
 *
 * @throws RangeError when the key is not a real day.
 */
export function formatDayShort(key: DayKey): string {
  const { monthIndex, day } = requireParts(key);
  return `${WEEKDAY_SHORT_NAMES[weekdayOf(key)]} ${day} ${MONTH_SHORT_NAMES[monthIndex] ?? ''}`;
}

/**
 * Long absolute label, for example `"Tuesday 16 December"`. The year is appended when
 * `includeYear` is true (`"Tuesday 16 December 2025"`).
 *
 * @throws RangeError when the key is not a real day.
 */
export function formatDayLong(key: DayKey, includeYear = false): string {
  const { year, monthIndex, day } = requireParts(key);
  const label = `${WEEKDAY_NAMES[weekdayOf(key)]} ${day} ${MONTH_NAMES[monthIndex] ?? ''}`;
  return includeYear ? `${label} ${year}` : label;
}

/**
 * Label relative to a reference day: `"Today"`, `"Tomorrow"` or `"Yesterday"` when it applies,
 * otherwise the short absolute label (`"Tue 16 Dec"`), with the year added when it differs from
 * the reference year (`"Thu 1 Jan 2026"`).
 *
 * @param today The reference day. Always passed in so the result is reproducible.
 * @throws RangeError when either key is not a real day.
 */
export function formatDayRelative(key: DayKey, today: DayKey): string {
  const offset = daysBetween(today, key);
  if (offset === 0) return 'Today';
  if (offset === 1) return 'Tomorrow';
  if (offset === -1) return 'Yesterday';
  const short = formatDayShort(key);
  return yearOf(key) === yearOf(today) ? short : `${short} ${yearOf(key)}`;
}

/**
 * How long ago a day was, relative to a reference day: `"today"`, `"yesterday"`, `"3 days ago"`,
 * `"2 weeks ago"`, `"5 months ago"`, `"over a year ago"`. Days after the reference read
 * `"tomorrow"` or `"in 4 days"`.
 *
 * @throws RangeError when either key is not a real day.
 */
export function formatDaysAgo(key: DayKey, today: DayKey): string {
  const days = daysBetween(key, today);
  if (days === 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days === -1) return 'tomorrow';
  if (days < 0) return `in ${-days} days`;
  if (days < 14) return `${days} days ago`;
  if (days < 60) return `${Math.floor(days / 7)} weeks ago`;
  if (days < 365) return `${Math.floor(days / 30)} months ago`;
  return 'over a year ago';
}

/** Calendar title for a month, for example `"December 2026"`. `monthIndex` may overflow. */
export function formatMonthTitle(year: number, monthIndex: number): string {
  const anchor = new Date(Date.UTC(2000, 0, 1));
  anchor.setUTCFullYear(Math.trunc(year), Math.trunc(monthIndex), 1);
  return `${MONTH_NAMES[anchor.getUTCMonth()] ?? ''} ${anchor.getUTCFullYear()}`;
}
