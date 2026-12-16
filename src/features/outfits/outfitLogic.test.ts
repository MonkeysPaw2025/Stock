import { describe, expect, it } from 'vitest';

import { addDays, outfitKey } from '@/engine';
import { byName, demoWardrobe, FIXTURE_TODAY, makeContext, makeWearLog, pick } from '@/engine/testFixtures';
import type { Outfit, PlanEntry } from '@/shared/domain';

import {
  BUILDER_ROWS,
  dayStripRange,
  deleteOutfitMessage,
  explainNoOutfits,
  groupByRow,
  isBuilderDirty,
  knownItemIds,
  MAX_OUTFIT_ITEMS,
  recentDays,
  rowOf,
  saveBlocker,
  setRowPieces,
  suggestedName,
  upcomingPlansOf,
  wearLogsOf,
  withoutPiece,
  wornSummary,
} from './outfitLogic';
import type { BuilderRow, BuilderRowId } from './outfitLogic';

const garments = demoWardrobe();
const id = (name: string): string => byName(garments, name).id;
const row = (rowId: BuilderRowId): BuilderRow => {
  const found = BUILDER_ROWS.find((entry) => entry.id === rowId);
  if (!found) throw new Error(`No row ${rowId}`);
  return found;
};

const tee = id('White crew tee');
const shirt = id('Light blue Oxford shirt');
const sweater = id('Grey merino sweater');
const jeans = id('Dark indigo jeans');
const chinos = id('Beige chinos');
const blazer = id('Navy blazer');
const coat = id('Camel wool coat');
const sneakers = id('White leather sneakers');
const belt = id('Brown leather belt');
const watch = id('Steel watch');

describe('builder rows', () => {
  it('cover every slot exactly once and never exceed an outfit', () => {
    const slots = BUILDER_ROWS.flatMap((entry) => entry.slots);
    expect(new Set(slots).size).toBe(slots.length);
    expect(slots).toHaveLength(7);
    expect(BUILDER_ROWS.reduce((sum, entry) => sum + entry.max, 0)).toBeLessThanOrEqual(MAX_OUTFIT_ITEMS + 1);
  });

  it('put each piece in its row', () => {
    expect(rowOf(byName(garments, 'White crew tee'))).toBe('top');
    expect(rowOf(byName(garments, 'Grey merino sweater'))).toBe('layer');
    expect(rowOf(byName(garments, 'Navy blazer'))).toBe('layer');
    expect(rowOf(byName(garments, 'Dark indigo jeans'))).toBe('bottom');
    expect(rowOf(byName(garments, 'Black oxfords'))).toBe('shoes');
    expect(rowOf(byName(garments, 'Steel watch'))).toBe('accessory');
  });

  it('group an outfit by row, outer layers first', () => {
    const rows = groupByRow(
      pick(garments, 'Grey merino sweater', 'Camel wool coat', 'White crew tee', 'Steel watch'),
    );
    expect(rows.layer.map((garment) => garment.name)).toEqual(['Camel wool coat', 'Grey merino sweater']);
    expect(rows.top.map((garment) => garment.name)).toEqual(['White crew tee']);
    expect(rows.bottom).toEqual([]);
    expect(rows.accessory).toHaveLength(1);
  });
});

describe('setRowPieces', () => {
  it('replaces the single piece of a one-piece row and keeps the others', () => {
    const next = setRowPieces([tee, jeans, sneakers], row('bottom'), [chinos], garments);
    expect(outfitKey(next)).toBe(outfitKey([tee, chinos, sneakers]));
  });

  it('returns the outfit in display order', () => {
    const next = setRowPieces([sneakers, jeans], row('layer'), [sweater, coat], garments);
    expect(next).toEqual([coat, sweater, jeans, sneakers]);
  });

  it('applies the row limit and ignores pieces of other rows and unknown ids', () => {
    const next = setRowPieces([], row('top'), [tee, shirt, id('Black crew tee'), jeans, 'nope'], garments);
    expect(outfitKey(next)).toBe(outfitKey([tee, shirt]));
  });

  it('empties a row', () => {
    expect(setRowPieces([tee, jeans, belt, watch], row('accessory'), [], garments)).toEqual([tee, jeans]);
  });

  it('drops ids that left the wardrobe', () => {
    expect(setRowPieces([tee, 'gone'], row('bottom'), [jeans], garments)).toEqual([tee, jeans]);
  });
});

describe('small helpers', () => {
  it('removes a piece', () => {
    expect(withoutPiece([tee, jeans], tee)).toEqual([jeans]);
    expect(withoutPiece([tee, jeans], 'nope')).toEqual([tee, jeans]);
  });

  it('keeps known ids once, in display order', () => {
    expect(knownItemIds([sneakers, 'gone', tee, tee, blazer], garments)).toEqual([blazer, tee, sneakers]);
  });

  it('names a set of pieces like the engine, and nothing for none', () => {
    const context = makeContext('everyday');
    expect(suggestedName([], context)).toBe('');
    expect(suggestedName(pick(garments, 'Navy blazer', 'Beige chinos'), context)).toBe(
      'Navy blazer and beige chinos',
    );
  });

  it('lists recent days, today first', () => {
    expect(recentDays(FIXTURE_TODAY, 3)).toEqual([
      FIXTURE_TODAY,
      addDays(FIXTURE_TODAY, -1),
      addDays(FIXTURE_TODAY, -2),
    ]);
    expect(recentDays(FIXTURE_TODAY, 0)).toEqual([FIXTURE_TODAY]);
  });
});

describe('saveBlocker', () => {
  it('needs two distinct pieces and a name', () => {
    expect(saveBlocker([], 'x')).toMatch(/at least two/);
    expect(saveBlocker([tee], 'x')).toMatch(/one more/);
    expect(saveBlocker([tee, tee], 'x')).toMatch(/one more/);
    expect(saveBlocker([tee, jeans], '  ')).toMatch(/name/);
    expect(saveBlocker([tee, jeans], 'Weekend')).toBeNull();
  });
});

describe('isBuilderDirty', () => {
  const initial = { name: 'Weekend', itemIds: [tee, jeans], occasion: 'everyday' as const };

  it('is clean for the same pieces in another order and a name that only differs in spacing', () => {
    expect(isBuilderDirty(initial, { name: ' Weekend ', itemIds: [jeans, tee], occasion: 'everyday' })).toBe(
      false,
    );
  });

  it('is dirty when pieces, name or occasion change', () => {
    expect(isBuilderDirty(initial, { ...initial, itemIds: [tee, jeans, belt] })).toBe(true);
    expect(isBuilderDirty(initial, { ...initial, name: 'Saturday' })).toBe(true);
    expect(isBuilderDirty(initial, { ...initial, occasion: null })).toBe(true);
  });

  it('is clean for an untouched empty builder', () => {
    const empty = { name: '', itemIds: [], occasion: null };
    expect(isBuilderDirty(empty, { ...empty })).toBe(false);
  });
});

describe('explainNoOutfits', () => {
  const available = [{ archived: false, inLaundry: false }];

  it('uses the engine words when the wardrobe cannot make an outfit', () => {
    const result = explainNoOutfits(
      { canGenerate: false, missing: ['Add at least one bottom or a one-piece'] },
      available,
      0,
    );
    expect(result.title).toBe('Not enough for an outfit yet');
    expect(result.body).toBe('Add at least one bottom or a one-piece.');
    expect(result.remedy).toBe('add_piece');
  });

  it('knows an empty wardrobe', () => {
    const result = explainNoOutfits(
      { canGenerate: false, missing: ['Add a few pieces to get started'] },
      [],
      0,
    );
    expect(result.title).toBe('Your wardrobe is empty');
  });

  it('points at the wardrobe when the laundry is what stands in the way', () => {
    const result = explainNoOutfits(
      {
        canGenerate: false,
        missing: ['Every top is in the laundry. Mark one as clean, or add a top or a one-piece'],
      },
      [{ archived: false, inLaundry: true }],
      0,
    );
    expect(result.remedy).toBe('open_wardrobe');
    expect(result.body.endsWith('one-piece.')).toBe(true);
  });

  it('blames the required pieces when the wardrobe itself is fine', () => {
    expect(explainNoOutfits({ canGenerate: true, missing: [] }, available, 1).body).toMatch(
      /around this piece/,
    );
    expect(explainNoOutfits({ canGenerate: true, missing: [] }, available, 2).body).toMatch(
      /all of these pieces/,
    );
    expect(explainNoOutfits({ canGenerate: true, missing: [] }, available, 2).remedy).toBe('loosen');
  });

  it('suggests another occasion otherwise', () => {
    expect(explainNoOutfits({ canGenerate: true, missing: [] }, available, 0).body).toMatch(
      /another occasion/,
    );
  });
});

describe('dayStripRange', () => {
  it('starts today for a day ahead', () => {
    expect(dayStripRange(FIXTURE_TODAY, addDays(FIXTURE_TODAY, 3))).toEqual({
      from: FIXTURE_TODAY,
      days: 14,
    });
  });

  it('starts at a past day so it can be selected', () => {
    const past = addDays(FIXTURE_TODAY, -2);
    expect(dayStripRange(FIXTURE_TODAY, past)).toEqual({ from: past, days: 14 });
  });

  it('stretches to a far day, up to 31 days', () => {
    expect(dayStripRange(FIXTURE_TODAY, addDays(FIXTURE_TODAY, 20)).days).toBe(21);
    expect(dayStripRange(FIXTURE_TODAY, addDays(FIXTURE_TODAY, 90)).days).toBe(31);
  });
});

describe('the outfit page', () => {
  const outfit: Pick<Outfit, 'id' | 'itemIds'> = { id: 'o-1', itemIds: [tee, jeans, sneakers] };

  it('finds wears by outfit id and by exact pieces, newest first', () => {
    const logs = [
      makeWearLog('a', addDays(FIXTURE_TODAY, -9), [tee, jeans], { outfitId: 'o-1' }),
      makeWearLog('b', addDays(FIXTURE_TODAY, -2), [sneakers, jeans, tee]),
      makeWearLog('c', addDays(FIXTURE_TODAY, -1), [tee, chinos]),
      makeWearLog('d', addDays(FIXTURE_TODAY, -5), [tee, jeans, sneakers], { outfitId: 'o-2' }),
    ];
    expect(wearLogsOf(outfit, logs).map((log) => log.id)).toEqual(['b', 'd', 'a']);
  });

  it('summarises wears', () => {
    expect(wornSummary([], FIXTURE_TODAY)).toBe('Not worn yet');
    expect(wornSummary([{ date: addDays(FIXTURE_TODAY, -1) }], FIXTURE_TODAY)).toBe('Worn once, yesterday');
    expect(wornSummary([{ date: FIXTURE_TODAY }, { date: addDays(FIXTURE_TODAY, -20) }], FIXTURE_TODAY)).toBe(
      'Worn 2 times, last today',
    );
  });

  it('lists the plans from today on, soonest first', () => {
    const plan = (date: string, outfitId: string): PlanEntry => ({
      id: `p-${date}`,
      date,
      outfitId,
      occasion: null,
      note: null,
      createdAt: '2026-12-01T08:00:00.000Z',
    });
    const plans = [
      plan(addDays(FIXTURE_TODAY, 4), 'o-1'),
      plan(addDays(FIXTURE_TODAY, -1), 'o-1'),
      plan(FIXTURE_TODAY, 'o-1'),
      plan(addDays(FIXTURE_TODAY, 2), 'o-2'),
    ];
    expect(upcomingPlansOf('o-1', plans, FIXTURE_TODAY).map((entry) => entry.date)).toEqual([
      FIXTURE_TODAY,
      addDays(FIXTURE_TODAY, 4),
    ]);
  });

  it('says what a delete takes with it', () => {
    expect(deleteOutfitMessage(0, 0)).toBe('The pieces themselves stay in your wardrobe.');
    expect(deleteOutfitMessage(1, 0)).toBe(
      'Its plan is removed too. The pieces themselves stay in your wardrobe.',
    );
    expect(deleteOutfitMessage(3, 2)).toBe(
      'Its 3 plans are removed too. Your wear history and the pieces themselves stay.',
    );
  });
});
