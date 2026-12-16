import { describe, expect, it } from 'vitest';

import { addDays, startOfWeek, weekOf } from '@/engine';
import { byName, demoWardrobe, FIXTURE_TODAY, makeWearLog } from '@/engine/testFixtures';
import type { Outfit, PlanEntry } from '@/shared/domain';
import type { Occasion } from '@/shared/taxonomy';

import {
  dayCaption,
  dayKind,
  logMatchesOutfit,
  openDaysAhead,
  plansInWindow,
  purposeLine,
  shiftMonth,
  sortOutfitsForDay,
  summarizeDay,
  summarizeDays,
  weekLabel,
  weekTitle,
} from './plannerLogic';

const garments = demoWardrobe();
const id = (name: string): string => byName(garments, name).id;
const tee = id('White crew tee');
const jeans = id('Dark indigo jeans');
const chinos = id('Beige chinos');
const blazer = id('Navy blazer');

const outfit = (outfitId: string, itemIds: string[], extra: Partial<Outfit> = {}): Outfit => ({
  id: outfitId,
  name: `Outfit ${outfitId}`,
  itemIds,
  occasion: null,
  source: 'manual',
  rationale: null,
  favorite: false,
  createdAt: '2026-12-01T08:00:00.000Z',
  updatedAt: '2026-12-01T08:00:00.000Z',
  ...extra,
});

const plan = (date: string, outfitId: string, occasion: Occasion | null = null): PlanEntry => ({
  id: `p-${date}`,
  date,
  outfitId,
  occasion,
  note: null,
  createdAt: '2026-12-10T08:00:00.000Z',
});

const yesterday = addDays(FIXTURE_TODAY, -1);
const tomorrow = addDays(FIXTURE_TODAY, 1);
const weekend = outfit('o-1', [tee, jeans]);
const office = outfit('o-2', [blazer, chinos]);

describe('dayKind', () => {
  it('sorts days around today', () => {
    expect(dayKind(FIXTURE_TODAY, FIXTURE_TODAY)).toBe('today');
    expect(dayKind(yesterday, FIXTURE_TODAY)).toBe('past');
    expect(dayKind(tomorrow, FIXTURE_TODAY)).toBe('future');
  });
});

describe('summarizeDay', () => {
  const data = {
    outfits: [weekend, office],
    plans: [
      plan(yesterday, 'o-2'),
      plan(FIXTURE_TODAY, 'o-1'),
      plan(tomorrow, 'o-2'),
      plan(addDays(FIXTURE_TODAY, 2), 'gone'),
    ],
    wearLogs: [
      makeWearLog('w1', yesterday, [tee, chinos], { createdAt: `${yesterday}T08:00:00.000Z` }),
      makeWearLog('w2', yesterday, [blazer, chinos], { createdAt: `${yesterday}T19:00:00.000Z` }),
    ],
  };

  it('leads a future day with its plan', () => {
    const summary = summarizeDay(tomorrow, FIXTURE_TODAY, data);
    expect(summary.lead).toBe('planned');
    expect(summary.planned?.outfit.id).toBe('o-2');
    expect(summary.worn).toEqual([]);
  });

  it('leads today with the plan until something is worn', () => {
    expect(summarizeDay(FIXTURE_TODAY, FIXTURE_TODAY, data).lead).toBe('planned');
    const worn = summarizeDay(FIXTURE_TODAY, FIXTURE_TODAY, {
      ...data,
      wearLogs: [makeWearLog('w3', FIXTURE_TODAY, [jeans, tee])],
    });
    expect(worn.lead).toBe('worn');
    expect(worn.wornAsPlanned).toBe(true);
  });

  it('shows a past day by what was worn, newest first', () => {
    const summary = summarizeDay(yesterday, FIXTURE_TODAY, data);
    expect(summary.lead).toBe('worn');
    expect(summary.worn.map((log) => log.id)).toEqual(['w2', 'w1']);
    expect(summary.wornAsPlanned).toBe(true);
  });

  it('never turns an unworn plan in the past into the lead', () => {
    const summary = summarizeDay(yesterday, FIXTURE_TODAY, { ...data, wearLogs: [] });
    expect(summary.lead).toBe('empty');
    expect(summary.planned?.outfit.id).toBe('o-2');
  });

  it('ignores a plan whose outfit is gone, and wear logs on a future day', () => {
    const later = addDays(FIXTURE_TODAY, 2);
    const summary = summarizeDay(later, FIXTURE_TODAY, {
      ...data,
      wearLogs: [makeWearLog('w9', later, [tee])],
    });
    expect(summary.planned).toBeNull();
    expect(summary.lead).toBe('empty');
    expect(summary.worn).toEqual([]);
  });

  it('summarises a list of days in order', () => {
    const days = [yesterday, FIXTURE_TODAY, tomorrow];
    expect(summarizeDays(days, FIXTURE_TODAY, data).map((entry) => entry.date)).toEqual(days);
  });
});

describe('logMatchesOutfit', () => {
  it('matches by id or by exact pieces', () => {
    expect(logMatchesOutfit({ outfitId: 'o-1', itemIds: [tee] }, weekend)).toBe(true);
    expect(logMatchesOutfit({ outfitId: null, itemIds: [jeans, tee] }, weekend)).toBe(true);
    expect(logMatchesOutfit({ outfitId: null, itemIds: [tee, chinos] }, weekend)).toBe(false);
  });
});

describe('week and month titles', () => {
  it('titles a week inside one month and across two', () => {
    expect(weekTitle(weekOf('2026-12-15'), FIXTURE_TODAY)).toBe('14 – 20 Dec');
    expect(weekTitle(weekOf('2026-11-30'), FIXTURE_TODAY)).toBe('30 Nov – 6 Dec');
  });

  it('adds the year when the week ends in another one', () => {
    expect(weekTitle(weekOf('2026-12-30'), FIXTURE_TODAY)).toBe('28 Dec – 3 Jan 2027');
    expect(weekTitle([], FIXTURE_TODAY)).toBe('');
  });

  it('labels the weeks around the current one', () => {
    const current = startOfWeek(FIXTURE_TODAY);
    expect(weekLabel(current, current)).toBe('This week');
    expect(weekLabel(addDays(current, 7), current)).toBe('Next week');
    expect(weekLabel(addDays(current, -7), current)).toBe('Last week');
    expect(weekLabel(addDays(current, 14), current)).toBeNull();
  });

  it('moves a month across the year boundary both ways', () => {
    expect(shiftMonth(2026, 11, 1)).toEqual({ year: 2027, monthIndex: 0 });
    expect(shiftMonth(2026, 0, -1)).toEqual({ year: 2025, monthIndex: 11 });
    expect(shiftMonth(2026, 5, 0)).toEqual({ year: 2026, monthIndex: 5 });
    expect(shiftMonth(2026, 5, -18)).toEqual({ year: 2024, monthIndex: 11 });
  });
});

describe('openDaysAhead', () => {
  it('offers today and the next six days that have no plan', () => {
    const days = openDaysAhead(FIXTURE_TODAY, { plans: [plan(tomorrow, 'o-1')], wearLogs: [] });
    expect(days).toHaveLength(6);
    expect(days[0]).toBe(FIXTURE_TODAY);
    expect(days).not.toContain(tomorrow);
    expect(days[days.length - 1]).toBe(addDays(FIXTURE_TODAY, 6));
  });

  it('leaves today alone once something was worn', () => {
    const days = openDaysAhead(FIXTURE_TODAY, {
      plans: [],
      wearLogs: [makeWearLog('w', FIXTURE_TODAY, [tee])],
    });
    expect(days[0]).toBe(tomorrow);
    expect(days).toHaveLength(6);
  });

  it('is empty when every day is planned', () => {
    const plans = Array.from({ length: 7 }, (_, index) => plan(addDays(FIXTURE_TODAY, index), 'o-1'));
    expect(openDaysAhead(FIXTURE_TODAY, { plans, wearLogs: [] })).toEqual([]);
  });
});

describe('plansInWindow', () => {
  it('returns the plans of the window whose outfit still exists', () => {
    const data = {
      outfits: [weekend],
      plans: [
        plan(yesterday, 'o-1'),
        plan(tomorrow, 'o-1'),
        plan(addDays(FIXTURE_TODAY, 3), 'gone'),
        plan(addDays(FIXTURE_TODAY, 9), 'o-1'),
      ],
    };
    expect(plansInWindow(FIXTURE_TODAY, 7, data).map((entry) => entry.plan.date)).toEqual([tomorrow]);
  });
});

describe('dayCaption', () => {
  it('joins what there is', () => {
    expect(dayCaption(['Work', null, 'Client lunch'])).toBe('Work · Client lunch');
    expect(dayCaption([null, undefined, '  '])).toBe('');
  });
});

describe('sortOutfitsForDay', () => {
  it('puts the occasion first, then favourites, then the rest, and unavailable outfits last', () => {
    const laundry = garments.map((garment) =>
      garment.id === blazer ? { ...garment, inLaundry: true } : garment,
    );
    const outfits = [
      outfit('plain', [tee, jeans]),
      outfit('fav', [tee, chinos], { favorite: true }),
      outfit('work', [jeans, chinos], { occasion: 'work' }),
      outfit('laundry', [blazer, chinos], { occasion: 'work', favorite: true }),
    ];
    expect(sortOutfitsForDay(outfits, laundry, 'work').map((entry) => entry.id)).toEqual([
      'work',
      'fav',
      'plain',
      'laundry',
    ]);
  });

  it('orders newest first inside a group', () => {
    const outfits = [
      outfit('old', [tee, jeans], { createdAt: '2026-11-01T08:00:00.000Z' }),
      outfit('new', [tee, chinos], { createdAt: '2026-12-01T08:00:00.000Z' }),
    ];
    expect(sortOutfitsForDay(outfits, garments, null).map((entry) => entry.id)).toEqual(['new', 'old']);
  });
});

describe('purposeLine', () => {
  it('says what a pick is for', () => {
    expect(purposeLine({ kind: 'plan' }, tomorrow, FIXTURE_TODAY)).toBe('To plan for Wed 16 Dec');
    expect(purposeLine({ kind: 'plan' }, FIXTURE_TODAY, FIXTURE_TODAY)).toBe('To plan for today');
    expect(purposeLine({ kind: 'wear' }, FIXTURE_TODAY, FIXTURE_TODAY)).toBe('Worn today');
    expect(purposeLine({ kind: 'wear' }, yesterday, FIXTURE_TODAY)).toBe('Worn on Mon 14 Dec');
    expect(purposeLine({ kind: 'correct', logId: 'w1' }, yesterday, FIXTURE_TODAY)).toBe(
      'In place of what was logged',
    );
  });
});
