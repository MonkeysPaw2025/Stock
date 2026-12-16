import { describe, expect, it } from 'vitest';

import { addDays, diagnoseWardrobe } from '@/engine';
import {
  demoWardrobe,
  FIXTURE_TODAY,
  makeContext,
  makeWearLog,
  pick,
  rainyWeather,
} from '@/engine/testFixtures';
import type { Garment, WearLog } from '@/shared/domain';

import { DORMANT_NUDGE_MIN, LAUNDRY_NUDGE_MIN, pickTodayNudge } from './nudge';

/** Garments added a week ago, so none of them counts as unworn for months. */
const recent = (garments: Garment[]): Garment[] =>
  garments.map((garment) => ({ ...garment, createdAt: `${addDays(FIXTURE_TODAY, -7)}T09:00:00.000Z` }));

const wardrobe = recent(demoWardrobe());
const context = makeContext('everyday');

const nudgeFor = (garments: Garment[], wearLogs: WearLog[] = [], ctx = context) =>
  pickTodayNudge({ garments, wearLogs, today: FIXTURE_TODAY, diagnosis: diagnoseWardrobe(garments, ctx) });

describe('pickTodayNudge', () => {
  it('stays quiet for a healthy wardrobe', () => {
    expect(nudgeFor(wardrobe)).toBeNull();
  });

  it('stays quiet when the wardrobe cannot make an outfit: the screen already says why', () => {
    const topsOnly = pick(wardrobe, 'White crew tee', 'Black crew tee', 'Olive polo');
    expect(diagnoseWardrobe(topsOnly, context).canGenerate).toBe(false);
    expect(nudgeFor(topsOnly)).toBeNull();
  });

  it('passes on what shapes today: no shoes', () => {
    const noShoes = pick(wardrobe, 'White crew tee', 'Dark indigo jeans', 'Navy blazer');
    const nudge = nudgeFor(noShoes);
    expect(nudge).toMatchObject({ kind: 'today', action: 'add_piece', actionLabel: 'Add a piece' });
    expect(nudge?.message).toMatch(/shoes/);
    expect(nudge?.message.endsWith('.')).toBe(true);
    expect(nudge?.message.endsWith('..')).toBe(false);
  });

  it('gives an observation about today no button', () => {
    const casual = pick(wardrobe, 'White crew tee', 'Black joggers', 'Black running shoes');
    const nudge = nudgeFor(casual, [], makeContext('formal'));
    expect(nudge).toMatchObject({ kind: 'today', action: null, actionLabel: null });
    expect(nudge?.message).toMatch(/dressy enough/);
  });

  it('mentions a waterproof layer on a wet day', () => {
    const dry = wardrobe.filter((garment) => !garment.waterproof);
    expect(nudgeFor(dry, [], makeContext('everyday', rainyWeather(12)))?.message).toMatch(/waterproof/);
  });

  it('mentions the laundry from three pieces up, and not before', () => {
    const inLaundry = (count: number): Garment[] =>
      wardrobe.map((garment, index) => (index < count ? { ...garment, inLaundry: true } : garment));
    expect(nudgeFor(inLaundry(LAUNDRY_NUDGE_MIN - 1))).toBeNull();
    const nudge = nudgeFor(inLaundry(LAUNDRY_NUDGE_MIN));
    expect(nudge).toMatchObject({ kind: 'laundry', action: 'open_wardrobe' });
    expect(nudge?.message).toContain(`${LAUNDRY_NUDGE_MIN} pieces are in the laundry`);
  });

  it('does not count archived pieces as laundry', () => {
    const archived = wardrobe.map((garment, index) =>
      index < 5 ? { ...garment, inLaundry: true, archived: true } : garment,
    );
    expect(nudgeFor(archived)).toBeNull();
  });

  it('mentions pieces unworn for two months once there are enough of them', () => {
    const old = demoWardrobe().map((garment) => ({
      ...garment,
      createdAt: `${addDays(FIXTURE_TODAY, -120)}T09:00:00.000Z`,
    }));
    // Everything was worn last week except the first few pieces.
    const worn = old.slice(DORMANT_NUDGE_MIN).map((garment) => garment.id);
    const logs = [
      makeWearLog('w-1', addDays(FIXTURE_TODAY, -6), worn.slice(0, 10)),
      makeWearLog('w-2', addDays(FIXTURE_TODAY, -5), worn.slice(10, 20)),
      makeWearLog('w-3', addDays(FIXTURE_TODAY, -4), worn.slice(20)),
    ];
    const nudge = nudgeFor(old, logs);
    expect(nudge).toMatchObject({
      kind: 'dormant',
      action: 'open_insights',
      key: `dormant:${DORMANT_NUDGE_MIN}`,
    });
    expect(nudge?.message).toBe(`${DORMANT_NUDGE_MIN} pieces have not been worn for 2 months or more.`);

    const oneLess = [...logs, makeWearLog('w-4', addDays(FIXTURE_TODAY, -3), [old[0]?.id ?? ''])];
    expect(nudgeFor(old, oneLess)).toBeNull();
  });

  it('prefers what matters today over the laundry, and the laundry over old pieces', () => {
    const old = demoWardrobe().map((garment) => ({
      ...garment,
      createdAt: `${addDays(FIXTURE_TODAY, -120)}T09:00:00.000Z`,
    }));
    const withLaundry = old.map((garment, index) => (index < 4 ? { ...garment, inLaundry: true } : garment));
    expect(nudgeFor(withLaundry)?.kind).toBe('laundry');
    const noShoes = withLaundry.filter((garment) => garment.category !== 'shoes');
    expect(nudgeFor(noShoes)?.kind).toBe('today');
  });

  it('gives the same key for the same nudge and a new one when the numbers change', () => {
    const four = wardrobe.map((garment, index) => (index < 4 ? { ...garment, inLaundry: true } : garment));
    const five = wardrobe.map((garment, index) => (index < 5 ? { ...garment, inLaundry: true } : garment));
    expect(nudgeFor(four)?.key).toBe(nudgeFor(four)?.key);
    expect(nudgeFor(four)?.key).not.toBe(nudgeFor(five)?.key);
  });
});
