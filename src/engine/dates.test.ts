import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  addDays,
  dayKey,
  daysBetween,
  formatDayLong,
  formatDayRelative,
  formatDayShort,
  formatDaysAgo,
  formatMonthTitle,
  isDayKey,
  monthGrid,
  parseDayKey,
  seasonFor,
  startOfWeek,
  weekOf,
  weekdayLabels,
  weekdayOf,
} from './dates';

describe('day keys', () => {
  it('formats the local calendar day with zero padding', () => {
    expect(dayKey(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
    expect(dayKey(new Date(2026, 11, 31, 0, 0))).toBe('2026-12-31');
  });

  it('parses to local midnight and round-trips', () => {
    const date = parseDayKey('2026-12-16');
    expect([date.getFullYear(), date.getMonth(), date.getDate()]).toEqual([2026, 11, 16]);
    expect([date.getHours(), date.getMinutes(), date.getSeconds(), date.getMilliseconds()]).toEqual([
      0, 0, 0, 0,
    ]);
    expect(dayKey(date)).toBe('2026-12-16');
  });

  it('rejects malformed keys and days that do not exist', () => {
    for (const bad of ['2026-1-5', '2026-13-01', '2026-00-10', '2026-02-30', '2025-02-29', 'tomorrow', '']) {
      expect(isDayKey(bad), bad).toBe(false);
      expect(() => parseDayKey(bad)).toThrow(RangeError);
      expect(() => addDays(bad, 1)).toThrow(RangeError);
    }
    expect(isDayKey('2024-02-29')).toBe(true);
  });
});

describe('day arithmetic', () => {
  it('crosses month and year boundaries', () => {
    expect(addDays('2026-01-31', 1)).toBe('2026-02-01');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2027-01-01', -1)).toBe('2026-12-31');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDays('2024-02-28', 1)).toBe('2024-02-29');
    expect(addDays('2024-02-28', 2)).toBe('2024-03-01');
    expect(addDays('2026-12-15', 0)).toBe('2026-12-15');
    expect(addDays('2026-12-15', 366)).toBe('2027-12-16');
  });

  it('counts whole days between keys, signed', () => {
    expect(daysBetween('2026-12-15', '2026-12-15')).toBe(0);
    expect(daysBetween('2026-12-15', '2026-12-16')).toBe(1);
    expect(daysBetween('2026-12-16', '2026-12-15')).toBe(-1);
    expect(daysBetween('2026-12-25', '2027-01-05')).toBe(11);
    expect(daysBetween('2024-01-01', '2025-01-01')).toBe(366);
    expect(daysBetween('2025-01-01', '2026-01-01')).toBe(365);
  });

  it('is the inverse of addDays over a long span', () => {
    let key = '2025-11-20';
    for (let step = 0; step < 500; step += 1) {
      const next = addDays(key, 1);
      expect(daysBetween(key, next)).toBe(1);
      expect(next > key).toBe(true);
      key = next;
    }
    expect(daysBetween('2025-11-20', key)).toBe(500);
  });

  it('gives the weekday with 0 as Sunday', () => {
    expect(weekdayOf('2026-12-15')).toBe(2);
    expect(weekdayOf('2026-12-13')).toBe(0);
    expect(weekdayOf('2026-12-19')).toBe(6);
    expect(weekdayOf('2000-01-01')).toBe(6);
    expect(weekdayOf('2024-02-29')).toBe(4);
  });
});

describe('daylight saving safety', () => {
  const originalZone = process.env.TZ;
  afterAll(() => {
    if (originalZone === undefined) delete process.env.TZ;
    else process.env.TZ = originalZone;
  });

  // Each zone changes its clocks on different days; Sao Paulo used to skip midnight itself.
  const zones: [string, string[]][] = [
    [
      'America/New_York',
      ['2026-03-07', '2026-03-08', '2026-03-09', '2026-10-31', '2026-11-01', '2026-11-02'],
    ],
    ['Europe/London', ['2026-03-28', '2026-03-29', '2026-03-30', '2026-10-24', '2026-10-25', '2026-10-26']],
    ['America/Sao_Paulo', ['2018-11-03', '2018-11-04', '2018-11-05', '2019-02-16', '2019-02-17']],
    ['Pacific/Auckland', ['2026-04-04', '2026-04-05', '2026-09-26', '2026-09-27', '2026-09-28']],
  ];

  for (const [zone, days] of zones) {
    describe(zone, () => {
      beforeAll(() => {
        process.env.TZ = zone;
      });

      it('round-trips keys around clock changes', () => {
        // Proves the zone switch took effect: this zone observed daylight saving that year.
        const year = Number((days[0] ?? '2026').slice(0, 4));
        expect(new Date(year, 0, 1, 12).getTimezoneOffset()).not.toBe(
          new Date(year, 6, 1, 12).getTimezoneOffset(),
        );
        for (const day of days) {
          expect(dayKey(parseDayKey(day))).toBe(day);
          // Late evening on the same local day still maps to that day.
          const evening = parseDayKey(day);
          evening.setHours(23, 30);
          expect(dayKey(evening)).toBe(day);
        }
      });

      it('steps exactly one calendar day at a time across clock changes', () => {
        for (let index = 1; index < days.length; index += 1) {
          const previous = days[index - 1];
          const current = days[index];
          if (previous === undefined || current === undefined) continue;
          const gap = daysBetween(previous, current);
          expect(addDays(previous, gap)).toBe(current);
          expect(addDays(current, -gap)).toBe(previous);
          expect(dayKey(parseDayKey(addDays(previous, 1)))).toBe(addDays(previous, 1));
        }
        expect(daysBetween('2026-01-01', '2026-12-31')).toBe(364);
      });
    });
  }
});

describe('seasons', () => {
  it('uses meteorological seasons in the north by default', () => {
    expect(seasonFor('2026-12-15', null)).toBe('winter');
    expect(seasonFor('2026-02-28', 51.5)).toBe('winter');
    expect(seasonFor('2026-03-01', 51.5)).toBe('spring');
    expect(seasonFor('2026-06-01', 40)).toBe('summer');
    expect(seasonFor('2026-09-01', 40)).toBe('autumn');
    expect(seasonFor('2026-11-30', 0)).toBe('autumn');
  });

  it('flips for negative latitudes', () => {
    expect(seasonFor('2026-12-15', -33.9)).toBe('summer');
    expect(seasonFor('2026-07-01', -33.9)).toBe('winter');
    expect(seasonFor('2026-04-10', -0.1)).toBe('autumn');
    expect(seasonFor('2026-10-10', -45)).toBe('spring');
  });
});

describe('calendar grids', () => {
  it('builds full weeks that cover the month, Monday first', () => {
    const grid = monthGrid(2026, 11, 1);
    expect(grid.every((week) => week.length === 7)).toBe(true);
    expect(grid[0]?.[0]).toBe('2026-11-30');
    expect(grid[0]?.[1]).toBe('2026-12-01');
    expect(grid[grid.length - 1]?.[6]).toBe('2027-01-03');
    expect(grid).toHaveLength(5);
    expect(grid.flat().filter((day) => day.startsWith('2026-12'))).toHaveLength(31);
    for (const week of grid) expect(weekdayOf(week[0] ?? '')).toBe(1);
  });

  it('respects the first day of the week', () => {
    const sundayFirst = monthGrid(2026, 11, 0);
    expect(sundayFirst[0]?.[0]).toBe('2026-11-29');
    for (const week of sundayFirst) expect(weekdayOf(week[0] ?? '')).toBe(0);
    expect(weekdayLabels(0)).toEqual(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']);
    expect(weekdayLabels(1)).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
    expect(weekdayLabels(6)[0]).toBe('Sat');
  });

  it('handles four-row and six-row months and month overflow', () => {
    // February 2026 starts on a Sunday and has 28 days.
    expect(monthGrid(2026, 1, 0)).toHaveLength(4);
    // March 2026 starts on a Sunday; with Monday first it needs six rows.
    expect(monthGrid(2026, 2, 1)).toHaveLength(6);
    expect(monthGrid(2026, 12, 1)).toEqual(monthGrid(2027, 0, 1));
    expect(monthGrid(2026, -1, 1)).toEqual(monthGrid(2025, 11, 1));
    expect(monthGrid(2024, 1, 1).flat()).toContain('2024-02-29');
  });

  it('finds the week of a day', () => {
    expect(startOfWeek('2026-12-15', 1)).toBe('2026-12-14');
    expect(startOfWeek('2026-12-13', 1)).toBe('2026-12-07');
    expect(startOfWeek('2026-12-13', 0)).toBe('2026-12-13');
    expect(weekOf('2027-01-01', 1)).toEqual([
      '2026-12-28',
      '2026-12-29',
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
      '2027-01-03',
    ]);
  });
});

describe('labels', () => {
  it('formats absolute days', () => {
    expect(formatDayShort('2026-12-16')).toBe('Wed 16 Dec');
    expect(formatDayShort('2025-12-16')).toBe('Tue 16 Dec');
    expect(formatDayShort('2026-01-01')).toBe('Thu 1 Jan');
    expect(formatDayLong('2026-12-16')).toBe('Wednesday 16 December');
    expect(formatDayLong('2026-12-16', true)).toBe('Wednesday 16 December 2026');
    expect(formatMonthTitle(2026, 11)).toBe('December 2026');
    expect(formatMonthTitle(2026, 12)).toBe('January 2027');
  });

  it('formats days relative to a given today', () => {
    expect(formatDayRelative('2026-12-15', '2026-12-15')).toBe('Today');
    expect(formatDayRelative('2026-12-16', '2026-12-15')).toBe('Tomorrow');
    expect(formatDayRelative('2026-12-14', '2026-12-15')).toBe('Yesterday');
    expect(formatDayRelative('2026-12-18', '2026-12-15')).toBe('Fri 18 Dec');
    expect(formatDayRelative('2027-01-01', '2026-12-31')).toBe('Tomorrow');
    expect(formatDayRelative('2027-01-04', '2026-12-31')).toBe('Mon 4 Jan 2027');
  });

  it('describes how long ago a day was', () => {
    expect(formatDaysAgo('2026-12-15', '2026-12-15')).toBe('today');
    expect(formatDaysAgo('2026-12-14', '2026-12-15')).toBe('yesterday');
    expect(formatDaysAgo('2026-12-10', '2026-12-15')).toBe('5 days ago');
    expect(formatDaysAgo('2026-11-24', '2026-12-15')).toBe('3 weeks ago');
    expect(formatDaysAgo('2026-06-15', '2026-12-15')).toBe('6 months ago');
    expect(formatDaysAgo('2025-06-15', '2026-12-15')).toBe('over a year ago');
    expect(formatDaysAgo('2026-12-16', '2026-12-15')).toBe('tomorrow');
    expect(formatDaysAgo('2026-12-19', '2026-12-15')).toBe('in 4 days');
  });
});
