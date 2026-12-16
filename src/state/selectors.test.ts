import { describe, expect, it } from 'vitest';

import { DEMO_GARMENTS } from '@/shared/demo';
import type { Garment, WearLog } from '@/shared/domain';

import {
  computeItemLimit,
  countsTowardItemLimit,
  pickGarments,
  selectActiveGarments,
  selectGarmentIndex,
  selectLastWornDays,
  selectLimitedGarmentCount,
  selectWearCounts,
  selectWearLogsByDay,
} from './selectors';

const NOW = '2026-12-15T10:00:00.000Z';

const garment = (id: string, archived = false): Garment => {
  const attributes = DEMO_GARMENTS[0];
  if (!attributes) throw new Error('No demo garments');
  return {
    ...attributes,
    id,
    imageRef: null,
    brand: null,
    price: null,
    purchasedOn: null,
    notes: null,
    favorite: false,
    inLaundry: false,
    archived,
    source: 'manual',
    createdAt: NOW,
    updatedAt: NOW,
  };
};

const log = (id: string, date: string, itemIds: string[]): WearLog => ({
  id,
  date,
  itemIds,
  outfitId: null,
  occasion: null,
  rating: null,
  note: null,
  createdAt: NOW,
});

describe('computeItemLimit', () => {
  it('counts down to the free limit and stops there', () => {
    expect(computeItemLimit(0, false, 10)).toEqual({ limit: 10, used: 0, remaining: 10, canAdd: true });
    expect(computeItemLimit(9, false, 10)).toEqual({ limit: 10, used: 9, remaining: 1, canAdd: true });
    expect(computeItemLimit(10, false, 10)).toEqual({ limit: 10, used: 10, remaining: 0, canAdd: false });
  });

  it('never reports a negative remainder when the wardrobe is already over (a restored backup, a lapsed Pro)', () => {
    expect(computeItemLimit(32, false, 10)).toEqual({ limit: 10, used: 32, remaining: 0, canAdd: false });
  });

  it('has no limit for Pro', () => {
    expect(computeItemLimit(500, true, 10)).toEqual({
      limit: null,
      used: 500,
      remaining: null,
      canAdd: true,
    });
  });

  it('has no limit when the limit is disabled or misconfigured', () => {
    for (const freeLimit of [0, -5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(computeItemLimit(50, false, freeLimit)).toEqual({
        limit: null,
        used: 50,
        remaining: null,
        canAdd: true,
      });
    }
  });

  it('tolerates odd counts', () => {
    expect(computeItemLimit(-3, false, 10)).toMatchObject({ used: 0, remaining: 10 });
    expect(computeItemLimit(2.9, false, 10.7)).toEqual({ limit: 10, used: 2, remaining: 8, canAdd: true });
  });
});

describe('what counts towards the free limit', () => {
  const sample = (id: string): Garment => ({ ...garment(id), source: 'demo' });
  const photographed = (id: string): Garment => ({ ...garment(id), source: 'photo' });

  it('leaves sample pieces out and counts everything the user added', () => {
    expect(countsTowardItemLimit({ source: 'demo' })).toBe(false);
    expect(countsTowardItemLimit({ source: 'manual' })).toBe(true);
    expect(countsTowardItemLimit({ source: 'photo' })).toBe(true);

    const garments = [sample('s1'), garment('a'), sample('s2'), photographed('b'), sample('s3')];
    expect(selectLimitedGarmentCount(garments)).toBe(2);
    expect(selectLimitedGarmentCount([])).toBe(0);
  });

  it('still counts archived and in-laundry pieces', () => {
    const garments = [garment('a', true), { ...garment('b'), inLaundry: true }, sample('s1')];
    expect(selectLimitedGarmentCount(garments)).toBe(2);
  });

  it('keeps the whole free allowance after the sample wardrobe is loaded', () => {
    const samples = DEMO_GARMENTS.map((_, index) => sample(`s${index}`));
    expect(samples.length).toBeGreaterThan(10);
    expect(computeItemLimit(selectLimitedGarmentCount(samples), false, 10)).toEqual({
      limit: 10,
      used: 0,
      remaining: 10,
      canAdd: true,
    });

    const withOwn = [...samples, ...Array.from({ length: 10 }, (_, index) => garment(`own${index}`))];
    expect(computeItemLimit(selectLimitedGarmentCount(withOwn), false, 10)).toEqual({
      limit: 10,
      used: 10,
      remaining: 0,
      canAdd: false,
    });
  });

  it('is memoised on the garments array', () => {
    const garments = [garment('a'), sample('s1')];
    expect(selectLimitedGarmentCount(garments)).toBe(1);
    garments.push(garment('late'));
    // Same array object: the cached count is returned, as for every other selector here.
    expect(selectLimitedGarmentCount(garments)).toBe(1);
    expect(selectLimitedGarmentCount([...garments])).toBe(2);
  });
});

describe('memoised selectors', () => {
  it('return the same result for the same array and a new one for a new array', () => {
    const garments = [garment('a'), garment('b', true), garment('c')];
    const active = selectActiveGarments(garments);
    expect(active.map((item) => item.id)).toEqual(['a', 'c']);
    expect(selectActiveGarments(garments)).toBe(active);
    expect(selectGarmentIndex(garments)).toBe(selectGarmentIndex(garments));

    const copy = [...garments];
    expect(selectActiveGarments(copy)).not.toBe(active);
    expect(selectActiveGarments(copy)).toEqual(active);
  });

  it('pick garments in the requested order and skip missing ones', () => {
    const garments = [garment('a'), garment('b'), garment('c')];
    const picked = pickGarments(selectGarmentIndex(garments), ['c', 'ghost', 'a']);
    expect(picked.map((item) => item.id)).toEqual(['c', 'a']);
    expect(picked[0]).toBe(garments[2]);
  });
});

describe('wear history selectors', () => {
  const logs = [
    log('w1', '2026-12-10', ['a', 'b']),
    log('w2', '2026-12-12', ['a']),
    log('w3', '2026-12-11', ['b', 'c', 'c']),
    log('w4', '2026-12-12', ['c']),
  ];

  it('counts each log once per garment, even if the log repeats an id', () => {
    const counts = selectWearCounts(logs);
    expect(Object.fromEntries(counts)).toEqual({ a: 2, b: 2, c: 2 });
    expect(counts.get('never')).toBeUndefined();
    expect(selectWearCounts(logs)).toBe(counts);
  });

  it('finds the most recent day whatever the order of the logs', () => {
    expect(Object.fromEntries(selectLastWornDays(logs))).toEqual({
      a: '2026-12-12',
      b: '2026-12-11',
      c: '2026-12-12',
    });
  });

  it('groups logs by day in logging order', () => {
    const byDay = selectWearLogsByDay(logs);
    expect(byDay.get('2026-12-12')?.map((item) => item.id)).toEqual(['w2', 'w4']);
    expect(byDay.get('2026-12-13')).toBeUndefined();
    expect(selectWearLogsByDay(logs).get('2026-12-12')).toBe(byDay.get('2026-12-12'));
  });
});
