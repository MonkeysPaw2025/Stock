import { describe, expect, it } from 'vitest';

import {
  byName,
  demoWardrobe,
  FIXTURE_TODAY,
  makeWearLog,
  makeWeather,
  rainyWeather,
} from '@/engine/testFixtures';
import type { Outfit, PlanEntry } from '@/shared/domain';
import { OCCASIONS } from '@/shared/taxonomy';

import {
  asSentence,
  emptyWardrobeHelp,
  greetingFor,
  greetingName,
  occasionsForToday,
  picksCaption,
  resolveTodayLead,
} from './todayLogic';

const garments = demoWardrobe();
const tee = byName(garments, 'White crew tee');
const jeans = byName(garments, 'Dark indigo jeans');
const blazer = byName(garments, 'Navy blazer');

const outfit = (id: string, itemIds: string[]): Outfit => ({
  id,
  name: 'Office blue',
  itemIds,
  occasion: 'work',
  source: 'manual',
  rationale: null,
  favorite: false,
  createdAt: '2026-12-01T08:00:00.000Z',
  updatedAt: '2026-12-01T08:00:00.000Z',
});

const plan = (date: string, outfitId: string): PlanEntry => ({
  id: `p-${date}`,
  date,
  outfitId,
  occasion: 'work',
  note: null,
  createdAt: '2026-12-10T08:00:00.000Z',
});

const base = { today: FIXTURE_TODAY, wearLogs: [], plans: [], outfits: [], garments, hasPicks: true };

describe('resolveTodayLead', () => {
  it('shows picks when nothing is decided and the wardrobe can make outfits', () => {
    expect(resolveTodayLead(base)).toEqual({ kind: 'picks' });
  });

  it('says the wardrobe is not enough when there are no picks', () => {
    expect(resolveTodayLead({ ...base, garments: [], hasPicks: false })).toEqual({ kind: 'empty' });
  });

  it('leads with the outfit planned for today', () => {
    const saved = outfit('o-1', [tee.id, jeans.id]);
    const lead = resolveTodayLead({ ...base, outfits: [saved], plans: [plan(FIXTURE_TODAY, 'o-1')] });
    expect(lead).toMatchObject({ kind: 'planned', outfit: { id: 'o-1' }, plan: { date: FIXTURE_TODAY } });
  });

  it('ignores a plan for another day', () => {
    const saved = outfit('o-1', [tee.id, jeans.id]);
    expect(resolveTodayLead({ ...base, outfits: [saved], plans: [plan('2026-12-16', 'o-1')] })).toEqual({
      kind: 'picks',
    });
  });

  it('ignores a plan whose outfit is gone, or whose pieces are all gone', () => {
    expect(resolveTodayLead({ ...base, plans: [plan(FIXTURE_TODAY, 'o-missing')] })).toEqual({
      kind: 'picks',
    });
    const ghost = outfit('o-2', ['gone-1', 'gone-2']);
    expect(resolveTodayLead({ ...base, outfits: [ghost], plans: [plan(FIXTURE_TODAY, 'o-2')] })).toEqual({
      kind: 'picks',
    });
  });

  it('shows what was worn instead of the plan or the picks', () => {
    const saved = outfit('o-1', [tee.id, jeans.id]);
    const log = makeWearLog('w-1', FIXTURE_TODAY, [blazer.id, jeans.id]);
    const lead = resolveTodayLead({
      ...base,
      outfits: [saved],
      plans: [plan(FIXTURE_TODAY, 'o-1')],
      wearLogs: [log],
    });
    expect(lead).toEqual({ kind: 'worn', logs: [log] });
  });

  it('shows what was worn even when the wardrobe could not make an outfit', () => {
    const log = makeWearLog('w-1', FIXTURE_TODAY, [tee.id]);
    expect(resolveTodayLead({ ...base, hasPicks: false, wearLogs: [log] }).kind).toBe('worn');
  });

  it('lists the newest log first and leaves other days out', () => {
    const morning = makeWearLog('w-1', FIXTURE_TODAY, [tee.id, jeans.id], {
      createdAt: `${FIXTURE_TODAY}T07:00:00.000Z`,
    });
    const evening = makeWearLog('w-2', FIXTURE_TODAY, [blazer.id, jeans.id], {
      createdAt: `${FIXTURE_TODAY}T18:00:00.000Z`,
    });
    const yesterday = makeWearLog('w-0', '2026-12-14', [tee.id, jeans.id]);
    const lead = resolveTodayLead({ ...base, wearLogs: [yesterday, morning, evening] });
    expect(lead.kind === 'worn' ? lead.logs.map((log) => log.id) : null).toEqual(['w-2', 'w-1']);
  });

  it('does not count a log whose pieces were all removed', () => {
    const log = makeWearLog('w-1', FIXTURE_TODAY, ['gone']);
    expect(resolveTodayLead({ ...base, wearLogs: [log] })).toEqual({ kind: 'picks' });
  });
});

describe('greetingFor', () => {
  it('follows the time of day', () => {
    expect(greetingFor(5, null)).toBe('Good morning');
    expect(greetingFor(11, null)).toBe('Good morning');
    expect(greetingFor(12, null)).toBe('Good afternoon');
    expect(greetingFor(17, null)).toBe('Good afternoon');
    expect(greetingFor(18, null)).toBe('Good evening');
    expect(greetingFor(0, null)).toBe('Good evening');
    expect(greetingFor(4, null)).toBe('Good evening');
  });

  it('adds the name when there is one', () => {
    expect(greetingFor(8, 'Sam')).toBe('Good morning, Sam');
    expect(greetingFor(8, '  Sam ')).toBe('Good morning, Sam');
    expect(greetingFor(8, '   ')).toBe('Good morning');
    expect(greetingFor(8, undefined)).toBe('Good morning');
  });

  it('uses the first name of a long name, and no name when even that is long', () => {
    expect(greetingFor(8, 'Alexandria Montgomery-Fitzgerald')).toBe('Good morning, Alexandria');
    expect(greetingFor(8, 'Maria  Jose')).toBe('Good morning, Maria Jose');
    expect(greetingFor(8, 'Wolfeschlegelsteinhausenbergerdorff')).toBe('Good morning');
    expect(greetingName('Sam')).toBe('Sam');
    expect(greetingName('x'.repeat(18))).toBe('x'.repeat(18));
    expect(greetingName('x'.repeat(19))).toBeNull();
    expect(greetingName(null)).toBeNull();
  });

  it('copes with an hour that is not one', () => {
    expect(greetingFor(Number.NaN, null)).toBe('Good afternoon');
    expect(greetingFor(32, null)).toBe('Good morning');
    expect(greetingFor(-1, null)).toBe('Good evening');
  });
});

describe('occasionsForToday', () => {
  it('puts the default first and keeps every occasion exactly once', () => {
    const ordered = occasionsForToday('travel');
    expect(ordered[0]).toBe('travel');
    expect([...ordered].sort()).toEqual([...OCCASIONS].sort());
  });

  it('keeps the usual order when the default is already first', () => {
    expect(occasionsForToday('everyday')).toEqual([...OCCASIONS]);
  });
});

describe('picksCaption', () => {
  it('names the occasion and the weather in words', () => {
    expect(picksCaption({ occasion: 'work', weather: rainyWeather(4) })).toBe('For work, cold and rainy');
    expect(picksCaption({ occasion: 'smart_casual', weather: makeWeather(22) })).toMatch(
      /^For smart casual, warm /,
    );
  });

  it('reads well whatever shape the weather words take', () => {
    const snow = picksCaption({ occasion: 'work', weather: makeWeather(-6, { condition: 'snow' }) });
    expect(snow).toBe('For work, freezing with snow');
    for (const condition of [
      'clear',
      'partly_cloudy',
      'cloudy',
      'fog',
      'drizzle',
      'rain',
      'snow',
      'storm',
    ] as const) {
      const caption = picksCaption({ occasion: 'everyday', weather: makeWeather(12, { condition }) });
      expect(caption).toMatch(/^For everyday, [a-z]+ (and|with) [a-z ]+$/);
    }
  });

  it('leaves the weather out when there is none', () => {
    expect(picksCaption({ occasion: 'date', weather: null })).toBe('For date');
  });
});

describe('emptyWardrobeHelp', () => {
  it('offers the samples to an empty wardrobe', () => {
    expect(emptyWardrobeHelp([])).toEqual({ isEmpty: true, canLoadSamples: true, laundryCount: 0 });
  });

  it('does not offer the samples twice', () => {
    expect(emptyWardrobeHelp(garments).canLoadSamples).toBe(false);
    expect(emptyWardrobeHelp([{ ...tee, source: 'manual' }]).canLoadSamples).toBe(true);
  });

  it('counts laundry among pieces that are not archived', () => {
    const help = emptyWardrobeHelp([
      { ...tee, inLaundry: true },
      { ...jeans, inLaundry: true, archived: true },
      blazer,
    ]);
    expect(help.laundryCount).toBe(1);
    expect(help.isEmpty).toBe(false);
  });

  it('counts a wardrobe of archived pieces as empty', () => {
    expect(emptyWardrobeHelp([{ ...tee, archived: true }]).isEmpty).toBe(true);
  });
});

describe('asSentence', () => {
  it('adds one full stop and no more', () => {
    expect(asSentence('Add at least one bottom or a one-piece')).toBe(
      'Add at least one bottom or a one-piece.',
    );
    expect(asSentence('Every top is in the laundry.')).toBe('Every top is in the laundry.');
    expect(asSentence('  ')).toBe('');
  });
});
