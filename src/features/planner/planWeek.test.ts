import { describe, expect, it } from 'vitest';

import { addDays, outfitKey, slotOf } from '@/engine';
import {
  demoWardrobe,
  FIXTURE_TODAY,
  makeWeather,
  makeWearLog,
  pick,
  rainyWeather,
} from '@/engine/testFixtures';
import { DEFAULT_STYLE_PROFILE } from '@/shared/domain';
import type { Occasion } from '@/shared/taxonomy';

import {
  chosenOutfit,
  nextOptionIndex,
  OPTIONS_PER_DAY,
  proposeDay,
  proposeWeek,
  repeatedPieces,
} from './planWeek';
import type { WeekDayRequest, WeekPlanSource } from './planWeek';

const garments = demoWardrobe();
const source: WeekPlanSource = { garments, profile: DEFAULT_STYLE_PROFILE, wearLogs: [] };

const OCCASIONS_OF_WEEK: Occasion[] = ['work', 'work', 'work', 'work', 'everyday', 'everyday', 'work'];

const week = (length = 7): WeekDayRequest[] =>
  Array.from({ length }, (_, index) => ({
    date: addDays(FIXTURE_TODAY, index),
    occasion: OCCASIONS_OF_WEEK[index] ?? 'everyday',
    weather: index === 2 ? rainyWeather(8) : makeWeather(12 + index),
  }));

const corePieces = (itemIds: readonly string[]): string[] =>
  itemIds.filter((id) => {
    const garment = garments.find((entry) => entry.id === id);
    return garment !== undefined && ['top', 'midlayer', 'onepiece'].includes(slotOf(garment));
  });

describe('proposeWeek', () => {
  const proposals = proposeWeek(week(), source);

  it('proposes an outfit for every day, with alternatives', () => {
    expect(proposals).toHaveLength(7);
    for (const proposal of proposals) {
      expect(proposal.missing).toBeNull();
      expect(proposal.options.length).toBeGreaterThan(0);
      expect(proposal.options.length).toBeLessThanOrEqual(OPTIONS_PER_DAY);
      for (const option of proposal.options) expect(new Set(option.itemIds).size).toBeGreaterThanOrEqual(2);
    }
  });

  it('keeps each day on its own date, occasion and forecast', () => {
    const requests = week();
    proposals.forEach((proposal, index) => {
      expect(proposal.date).toBe(requests[index]?.date);
      expect(proposal.occasion).toBe(requests[index]?.occasion);
      expect(proposal.weather).toEqual(requests[index]?.weather);
    });
  });

  it('never picks the same outfit for two days', () => {
    const keys = proposals.map((proposal) => proposal.options[0]?.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('does not lean on the same top: no top is picked more than twice in a week', () => {
    const counts = new Map<string, number>();
    for (const proposal of proposals) {
      for (const id of corePieces(proposal.options[0]?.itemIds ?? []))
        counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    expect(Math.max(...counts.values())).toBeLessThanOrEqual(2);
  });

  it('spreads the tops further than picking each day on its own would', () => {
    const alone = week().map((day) => proposeDay(day, source, []).options[0]);
    const distinct = (outfits: readonly ({ itemIds: string[] } | undefined)[]): number =>
      new Set(outfits.flatMap((outfit) => corePieces(outfit?.itemIds ?? []))).size;
    expect(distinct(proposals.map((proposal) => proposal.options[0]))).toBeGreaterThanOrEqual(
      distinct(alone),
    );
  });

  it('is deterministic', () => {
    expect(proposeWeek(week(), source)).toEqual(proposals);
  });

  it('works around what is already planned: that set is not offered on any day', () => {
    const planned = pick(garments, 'Light blue Oxford shirt', 'Navy tailored trousers', 'Black oxfords').map(
      (garment) => garment.id,
    );
    const first = proposeDay(week()[1] as WeekDayRequest, source, []);
    const takenSet = first.options[0]?.itemIds ?? planned;
    const withPlan = proposeWeek(week(), source, [{ date: addDays(FIXTURE_TODAY, 1), itemIds: takenSet }]);
    for (const proposal of withPlan) {
      if (proposal.date === addDays(FIXTURE_TODAY, 1)) continue;
      for (const option of proposal.options) expect(option.key).not.toBe(outfitKey(takenSet));
    }
  });

  it('says what is missing when the wardrobe cannot make an outfit', () => {
    const tops = garments.filter((garment) => garment.category === 'top');
    const result = proposeWeek(week(2), { ...source, garments: tops });
    for (const proposal of result) {
      expect(proposal.options).toEqual([]);
      expect(proposal.missing).toMatch(/bottom/i);
    }
  });

  it('runs out gracefully in a tiny wardrobe instead of repeating an outfit', () => {
    const tiny = pick(garments, 'White crew tee', 'Dark indigo jeans', 'White leather sneakers');
    const result = proposeWeek(week(3), { ...source, garments: tiny });
    const picks = result.map((proposal) => proposal.options[0]?.key).filter((key) => key !== undefined);
    expect(new Set(picks).size).toBe(picks.length);
    expect(result.some((proposal) => proposal.missing !== null)).toBe(true);
  });

  it('takes real wear history into account', () => {
    const day = week()[0] as WeekDayRequest;
    const fresh = proposeDay(day, source, []).options[0];
    expect(fresh).toBeDefined();
    const worn = proposeDay(
      day,
      { ...source, wearLogs: [makeWearLog('w1', addDays(FIXTURE_TODAY, -1), fresh?.itemIds ?? [])] },
      [],
    ).options[0];
    expect(worn?.key).not.toBe(fresh?.key);
  });
});

describe('proposeDay', () => {
  it('ignores its own earlier entry, so a day can be proposed again', () => {
    const day = week()[0] as WeekDayRequest;
    const first = proposeDay(day, source, []);
    const again = proposeDay(day, source, [{ date: day.date, itemIds: first.options[0]?.itemIds ?? [] }]);
    expect(again.options[0]?.key).toBe(first.options[0]?.key);
  });

  it('follows the occasion', () => {
    const day = week()[0] as WeekDayRequest;
    const work = proposeDay({ ...day, occasion: 'formal' }, source, []).options[0];
    const lounge = proposeDay({ ...day, occasion: 'lounge' }, source, []).options[0];
    expect(work?.key).not.toBe(lounge?.key);
  });
});

describe('choices', () => {
  const proposal = proposeDay(week()[0] as WeekDayRequest, source, []);

  it('resolves the chosen outfit, or nothing for a skipped day', () => {
    expect(chosenOutfit(proposal, { date: proposal.date, optionIndex: 1, skipped: false })).toBe(
      proposal.options[1],
    );
    expect(chosenOutfit(proposal, { date: proposal.date, optionIndex: 0, skipped: true })).toBeNull();
    expect(chosenOutfit(proposal, undefined)).toBeNull();
    expect(chosenOutfit(proposal, { date: proposal.date, optionIndex: 99, skipped: false })).toBeNull();
  });

  it('moves to the next option and wraps around', () => {
    const last = proposal.options.length - 1;
    expect(nextOptionIndex(proposal, 0, [])).toBe(1);
    expect(nextOptionIndex(proposal, last, [])).toBe(0);
  });

  it('skips options another day has taken, and stays put when there is no other', () => {
    const second = proposal.options[1]?.key ?? '';
    expect(nextOptionIndex(proposal, 0, [second])).toBe(2);
    const others = proposal.options.slice(1).map((option) => option.key);
    expect(nextOptionIndex(proposal, 0, others)).toBe(0);
    expect(nextOptionIndex({ ...proposal, options: proposal.options.slice(0, 1) }, 0, [])).toBe(0);
  });

  it('counts pieces used on more than one day', () => {
    const repeats = repeatedPieces([
      { itemIds: ['a', 'b'] },
      { itemIds: ['b', 'c', 'c'] },
      { itemIds: ['b'] },
    ]);
    expect([...repeats]).toEqual([['b', 3]]);
  });
});
