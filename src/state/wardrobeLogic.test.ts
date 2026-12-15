import { describe, expect, it } from 'vitest';

import { DEMO_GARMENTS } from '@/shared/demo';
import { GarmentSchema, OutfitSchema, PlanEntrySchema, WearLogSchema } from '@/shared/domain';
import type { GarmentAttributes } from '@/shared/domain';

import { StoreValidationError } from './errors';
import type { WardrobeData } from './types';
import {
  addDemoGarments,
  addGarments,
  EMPTY_WARDROBE,
  logWear,
  normalizeWardrobe,
  orphanedImageRefs,
  outfitKey,
  removeGarments,
  removeOutfit,
  removePlan,
  removeWearLog,
  saveOutfit,
  setPlan,
  updateGarment,
  updateOutfit,
  updateWearLog,
} from './wardrobeLogic';
import type { MutationContext } from './wardrobeLogic';

/** Deterministic ids (`id-1`, `id-2`, ...) and a clock that advances one second per reading. */
function makeContext(): MutationContext {
  let ids = 0;
  let seconds = 0;
  return {
    newId: () => `id-${(ids += 1)}`,
    now: () => new Date(Date.UTC(2026, 11, 15, 10, 0, (seconds += 1))).toISOString(),
  };
}

const attributes = (index: number): GarmentAttributes => {
  const found = DEMO_GARMENTS[index];
  if (!found) throw new Error(`No demo garment at ${index}`);
  return found;
};

/** A wardrobe of five garments: ids `id-1` to `id-5`. */
function seed(context: MutationContext): WardrobeData {
  return addGarments(
    EMPTY_WARDROBE,
    [0, 1, 2, 3, 4].map((index) => attributes(index)),
    context,
  ).data;
}

function expectValid(data: WardrobeData): void {
  for (const garment of data.garments) expect(GarmentSchema.safeParse(garment).success).toBe(true);
  for (const outfit of data.outfits) expect(OutfitSchema.safeParse(outfit).success).toBe(true);
  for (const log of data.wearLogs) expect(WearLogSchema.safeParse(log).success).toBe(true);
  for (const plan of data.plans) expect(PlanEntrySchema.safeParse(plan).success).toBe(true);
  // Normalising valid data must find nothing to repair.
  expect(normalizeWardrobe(data).dropped).toBe(0);
}

describe('garments', () => {
  it('adds garments with defaults, ids and matching timestamps', () => {
    const context = makeContext();
    const { data, garments } = addGarments(
      EMPTY_WARDROBE,
      [
        { ...attributes(0), brand: '  Acme ', notes: '   ', price: 30 },
        { ...attributes(1), imageRef: 'stock-file:a.jpg', source: 'photo' },
      ],
      context,
    );
    expect(garments.map((garment) => garment.id)).toEqual(['id-1', 'id-2']);
    expect(garments[0]).toMatchObject({
      brand: 'Acme',
      notes: null,
      price: 30,
      imageRef: null,
      purchasedOn: null,
      favorite: false,
      inLaundry: false,
      archived: false,
      source: 'manual',
    });
    expect(garments[1]).toMatchObject({ imageRef: 'stock-file:a.jpg', source: 'photo' });
    expect(garments[0]?.createdAt).toBe(garments[0]?.updatedAt);
    expect(data.garments).toEqual(garments);
    expectValid(data);
  });

  it('normalises colours to upper case on the way in', () => {
    const { garments } = addGarments(
      EMPTY_WARDROBE,
      [{ ...attributes(0), colors: [{ hex: '#fafafa', name: 'White' }] }],
      makeContext(),
    );
    expect(garments[0]?.colors[0]?.hex).toBe('#FAFAFA');
  });

  it('rejects an invalid garment and adds none of the batch', () => {
    const data = seed(makeContext());
    const attempt = () =>
      addGarments(data, [attributes(5), { ...attributes(6), name: '   ' }], makeContext());
    expect(attempt).toThrow(StoreValidationError);
    try {
      attempt();
    } catch (error) {
      expect((error as StoreValidationError).issues.join(' ')).toContain('name');
    }
    expect(data.garments).toHaveLength(5);
  });

  it('updates a garment, stamps updatedAt, and never changes id or createdAt', () => {
    const context = makeContext();
    const data = seed(context);
    const before = data.garments[0];
    const { data: next, garment } = updateGarment(
      data,
      'id-1',
      { name: ' Linen tee ', favorite: true, brand: '' },
      context,
    );
    expect(garment).toMatchObject({
      id: 'id-1',
      name: 'Linen tee',
      favorite: true,
      brand: null,
      createdAt: before?.createdAt,
    });
    expect(garment?.updatedAt).not.toBe(before?.updatedAt);
    expect(next.garments[0]).toBe(garment);
    expect(next.garments[1]).toBe(data.garments[1]);
    expectValid(next);
  });

  it('treats a patch that changes nothing as a no-op, timestamp included', () => {
    const context = makeContext();
    const data = seed(context);
    const result = updateGarment(data, 'id-1', { favorite: false, name: undefined }, context);
    expect(result.data).toBe(data);
    expect(result.garment).toBe(data.garments[0]);
  });

  it('ignores an unknown id and refuses an invalid patch', () => {
    const context = makeContext();
    const data = seed(context);
    expect(updateGarment(data, 'nope', { favorite: true }, context)).toEqual({ data, garment: null });
    expect(() => updateGarment(data, 'id-1', { formality: 7 }, context)).toThrow(StoreValidationError);
    expect(() => updateGarment(data, 'id-1', { notes: 'x'.repeat(501) }, context)).toThrow(
      StoreValidationError,
    );
  });
});

describe('removing a garment', () => {
  /**
   * Garments id-1..id-5.
   * Outfits: A = {1,2,3}, B = {1,2}, C = {3,4,5}.
   * Plans: A on the 16th, B on the 17th, C on the 18th.
   * Logs: L1 = {1,2} as outfit B, L2 = {1} alone, L3 = {3,4,5} as outfit C, L4 = {1,3} as outfit A.
   */
  function scenario() {
    const context = makeContext();
    let data = seed(context);
    const a = saveOutfit(
      data,
      { name: 'A', itemIds: ['id-1', 'id-2', 'id-3'], occasion: 'work', source: 'manual', rationale: null },
      context,
    );
    data = a.data;
    const b = saveOutfit(
      data,
      { name: 'B', itemIds: ['id-1', 'id-2'], occasion: null, source: 'engine', rationale: 'Easy.' },
      context,
    );
    data = b.data;
    const c = saveOutfit(
      data,
      { name: 'C', itemIds: ['id-3', 'id-4', 'id-5'], occasion: null, source: 'ai', rationale: null },
      context,
    );
    data = c.data;
    data = setPlan(
      data,
      { date: '2026-12-16', outfitId: a.outfit.id, occasion: 'work', note: null },
      context,
    ).data;
    data = setPlan(
      data,
      { date: '2026-12-17', outfitId: b.outfit.id, occasion: null, note: null },
      context,
    ).data;
    data = setPlan(
      data,
      { date: '2026-12-18', outfitId: c.outfit.id, occasion: null, note: null },
      context,
    ).data;
    const log = (itemIds: string[], outfitId: string | null) => {
      const result = logWear(
        data,
        { date: '2026-12-14', itemIds, outfitId, occasion: null, rating: null, note: null },
        context,
      );
      data = result.data;
      return result.wearLog.id;
    };
    const logs = {
      l1: log(['id-1', 'id-2'], b.outfit.id),
      l2: log(['id-1'], null),
      l3: log(['id-3', 'id-4', 'id-5'], c.outfit.id),
      l4: log(['id-1', 'id-3'], a.outfit.id),
    };
    return { context, data, a: a.outfit, b: b.outfit, c: c.outfit, logs };
  }

  it('cascades through outfits, plans and wear logs', () => {
    const { context, data, a, b, c, logs } = scenario();
    const { data: next, removed } = removeGarments(data, ['id-1'], context);

    expect(removed.map((garment) => garment.id)).toEqual(['id-1']);
    expect(next.garments.map((garment) => garment.id)).toEqual(['id-2', 'id-3', 'id-4', 'id-5']);

    // A keeps two pieces and survives with a new timestamp; B is down to one and is deleted.
    expect(next.outfits.map((outfit) => outfit.id)).toEqual([a.id, c.id]);
    const survivingA = next.outfits[0];
    expect(survivingA?.itemIds).toEqual(['id-2', 'id-3']);
    expect(survivingA?.updatedAt).not.toBe(a.updatedAt);
    expect(survivingA?.createdAt).toBe(a.createdAt);
    // C never contained the garment: same object, untouched.
    expect(next.outfits[1]).toBe(c);

    // The plan for the deleted outfit goes; the others stay.
    expect(next.plans.map((plan) => [plan.date, plan.outfitId])).toEqual([
      ['2026-12-16', a.id],
      ['2026-12-18', c.id],
    ]);

    // History is kept: L1 loses the piece and its deleted outfit, L2 is left empty and deleted,
    // L3 is untouched, L4 loses the piece but keeps its surviving outfit.
    expect(next.wearLogs.map((log) => log.id)).toEqual([logs.l1, logs.l3, logs.l4]);
    expect(next.wearLogs[0]).toMatchObject({ itemIds: ['id-2'], outfitId: null });
    expect(next.wearLogs[1]).toBe(data.wearLogs[2]);
    expect(next.wearLogs[2]).toMatchObject({ itemIds: ['id-3'], outfitId: a.id });
    expect(b.id).not.toBe(a.id);
    expectValid(next);
  });

  it('keeps untouched collections identical when nothing referred to the garment', () => {
    const context = makeContext();
    let data = seed(context);
    data = saveOutfit(
      data,
      { name: 'A', itemIds: ['id-1', 'id-2'], occasion: null, source: 'manual', rationale: null },
      context,
    ).data;
    const { data: next } = removeGarments(data, ['id-5'], context);
    expect(next.outfits).toBe(data.outfits);
    expect(next.wearLogs).toBe(data.wearLogs);
    expect(next.plans).toBe(data.plans);
  });

  it('returns the same data for an unknown id', () => {
    const { context, data } = scenario();
    expect(removeGarments(data, ['nope'], context)).toEqual({ data, removed: [] });
    expect(removeGarments(data, ['nope'], context).data).toBe(data);
  });

  it('folds an outfit that shrinks into a copy of another one into that outfit', () => {
    const { context, data, a, b, c, logs } = scenario();
    const favourite = updateOutfit(data, a.id, { favorite: true }, context).data;
    // Without id-3, A = {1,2} has exactly the pieces of B.
    const { data: next } = removeGarments(favourite, ['id-3'], context);

    // One outfit per set of pieces: B stays (it was that set all along), A is folded into it.
    expect(next.outfits.map((outfit) => [outfit.id, outfit.itemIds])).toEqual([
      [b.id, ['id-1', 'id-2']],
      [c.id, ['id-4', 'id-5']],
    ]);
    expect(new Set(next.outfits.map((outfit) => outfitKey(outfit.itemIds))).size).toBe(next.outfits.length);
    // What the user had on A is not lost: the favourite flag, the plan and the history move to B.
    expect(next.outfits[0]).toMatchObject({ favorite: true, name: 'B', createdAt: b.createdAt });
    expect(next.outfits[0]?.updatedAt).not.toBe(b.updatedAt);
    expect(next.plans.map((plan) => [plan.date, plan.outfitId])).toEqual([
      ['2026-12-16', b.id],
      ['2026-12-17', b.id],
      ['2026-12-18', c.id],
    ]);
    const l4 = next.wearLogs.find((log) => log.id === logs.l4);
    expect(l4).toMatchObject({ itemIds: ['id-1'], outfitId: b.id });
    // The input is untouched.
    expect(favourite.outfits.map((outfit) => outfit.itemIds.length)).toEqual([3, 2, 3]);
    expect(favourite.plans[0]?.outfitId).toBe(a.id);
    expectValid(next);
  });

  it('folds two outfits that shrink into the same set, keeping the first', () => {
    const context = makeContext();
    let data = seed(context);
    const base = { occasion: null, source: 'manual' as const, rationale: null };
    const x = saveOutfit(data, { ...base, name: 'X', itemIds: ['id-1', 'id-2', 'id-4'] }, context);
    const y = saveOutfit(x.data, { ...base, name: 'Y', itemIds: ['id-2', 'id-1', 'id-5'] }, context);
    data = setPlan(
      y.data,
      { date: '2026-12-20', outfitId: y.outfit.id, occasion: null, note: null },
      context,
    ).data;
    const { data: next } = removeGarments(data, ['id-4', 'id-5'], context);
    expect(next.outfits.map((outfit) => [outfit.id, outfit.itemIds])).toEqual([
      [x.outfit.id, ['id-1', 'id-2']],
    ]);
    expect(next.plans.map((plan) => plan.outfitId)).toEqual([x.outfit.id]);
    expectValid(next);
  });

  it('removes several garments at once with one consistent result', () => {
    const { context, data, c } = scenario();
    const { data: next, removed } = removeGarments(data, ['id-1', 'id-2', 'id-3'], context);
    expect(removed).toHaveLength(3);
    // A and B are gone entirely; C = {4,5} survives.
    expect(next.outfits.map((outfit) => [outfit.id, outfit.itemIds])).toEqual([[c.id, ['id-4', 'id-5']]]);
    expect(next.plans.map((plan) => plan.outfitId)).toEqual([c.id]);
    expect(next.wearLogs.map((log) => log.itemIds)).toEqual([['id-4', 'id-5']]);
    expectValid(next);
  });
});

describe('outfits', () => {
  const input = { name: 'Weekend', occasion: null, source: 'manual' as const, rationale: null };

  it('returns the existing outfit for the same set of pieces, in any order, with duplicates', () => {
    const context = makeContext();
    let data = seed(context);
    const first = saveOutfit(data, { ...input, itemIds: ['id-1', 'id-2', 'id-3'] }, context);
    data = first.data;
    expect(first.created).toBe(true);

    const again = saveOutfit(
      data,
      { ...input, name: 'Other name', itemIds: ['id-3', 'id-1', 'id-2', 'id-1'] },
      context,
    );
    expect(again.created).toBe(false);
    expect(again.outfit).toBe(first.outfit);
    expect(again.data).toBe(data);
    expect(data.outfits).toHaveLength(1);

    // A different set is a different outfit, even if it overlaps.
    const subset = saveOutfit(data, { ...input, itemIds: ['id-1', 'id-2'] }, context);
    expect(subset.created).toBe(true);
    expect(subset.data.outfits).toHaveLength(2);
  });

  it('drops duplicate and unknown pieces, and needs two real ones', () => {
    const context = makeContext();
    const data = seed(context);
    const { outfit } = saveOutfit(data, { ...input, itemIds: ['id-2', 'ghost', 'id-2', 'id-4'] }, context);
    expect(outfit.itemIds).toEqual(['id-2', 'id-4']);
    expect(() => saveOutfit(data, { ...input, itemIds: ['id-1', 'ghost'] }, context)).toThrow(
      StoreValidationError,
    );
    expect(() => saveOutfit(data, { ...input, itemIds: ['id-1', 'id-1'] }, context)).toThrow(/two pieces/);
    expect(() => saveOutfit(data, { ...input, itemIds: [] }, context)).toThrow(StoreValidationError);
    expect(() => saveOutfit(data, { ...input, name: ' ', itemIds: ['id-1', 'id-2'] }, context)).toThrow(
      StoreValidationError,
    );
  });

  it('updates an outfit under the same rules and stamps updatedAt', () => {
    const context = makeContext();
    let data = seed(context);
    const saved = saveOutfit(data, { ...input, itemIds: ['id-1', 'id-2'] }, context);
    data = saved.data;
    const { data: next, outfit } = updateOutfit(
      data,
      saved.outfit.id,
      { itemIds: ['id-3', 'id-4', 'ghost'], favorite: true },
      context,
    );
    expect(outfit).toMatchObject({
      itemIds: ['id-3', 'id-4'],
      favorite: true,
      createdAt: saved.outfit.createdAt,
    });
    expect(outfit?.updatedAt).not.toBe(saved.outfit.updatedAt);
    expect(() => updateOutfit(next, saved.outfit.id, { itemIds: ['id-3'] }, context)).toThrow(
      StoreValidationError,
    );
    expect(updateOutfit(next, 'nope', { favorite: true }, context).outfit).toBeNull();
    expect(updateOutfit(next, saved.outfit.id, { favorite: true }, context).data).toBe(next);
  });

  it('refuses to edit an outfit into a copy of another one, but allows reordering its own pieces', () => {
    const context = makeContext();
    const data = seed(context);
    const first = saveOutfit(data, { ...input, itemIds: ['id-1', 'id-2'] }, context);
    const second = saveOutfit(first.data, { ...input, itemIds: ['id-1', 'id-3'] }, context);

    const attempt = () => updateOutfit(second.data, second.outfit.id, { itemIds: ['id-2', 'id-1'] }, context);
    expect(attempt).toThrow(StoreValidationError);
    expect(attempt).toThrow('You already have an outfit with these pieces.');

    const reordered = updateOutfit(second.data, second.outfit.id, { itemIds: ['id-3', 'id-1'] }, context);
    expect(reordered.outfit?.itemIds).toEqual(['id-3', 'id-1']);
    const keys = reordered.data.outfits.map((outfit) => outfitKey(outfit.itemIds));
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('removing an outfit removes its plans and unlinks, but keeps, its wear logs', () => {
    const context = makeContext();
    let data = seed(context);
    const a = saveOutfit(data, { ...input, itemIds: ['id-1', 'id-2'] }, context);
    data = a.data;
    const b = saveOutfit(data, { ...input, itemIds: ['id-3', 'id-4'] }, context);
    data = b.data;
    data = setPlan(
      data,
      { date: '2026-12-16', outfitId: a.outfit.id, occasion: null, note: null },
      context,
    ).data;
    data = setPlan(
      data,
      { date: '2026-12-17', outfitId: b.outfit.id, occasion: null, note: null },
      context,
    ).data;
    data = logWear(
      data,
      {
        date: '2026-12-14',
        itemIds: ['id-1', 'id-2'],
        outfitId: a.outfit.id,
        occasion: null,
        rating: 5,
        note: 'Good',
      },
      context,
    ).data;

    const { data: next, removed } = removeOutfit(data, a.outfit.id);
    expect(removed).toBe(true);
    expect(next.outfits).toEqual([b.outfit]);
    expect(next.plans.map((plan) => plan.outfitId)).toEqual([b.outfit.id]);
    expect(next.wearLogs).toHaveLength(1);
    expect(next.wearLogs[0]).toMatchObject({
      itemIds: ['id-1', 'id-2'],
      outfitId: null,
      rating: 5,
      note: 'Good',
    });
    expect(next.garments).toBe(data.garments);
    expect(removeOutfit(next, a.outfit.id)).toEqual({ data: next, removed: false });
    expectValid(next);
  });

  it('builds the same key for the same set regardless of order', () => {
    expect(outfitKey(['b', 'a', 'c'])).toBe(outfitKey(['c', 'b', 'a', 'a']));
    expect(outfitKey(['a', 'b'])).not.toBe(outfitKey(['a', 'b', 'c']));
    // Ids that merely concatenate to the same text are still different sets.
    expect(outfitKey(['ab', 'c'])).not.toBe(outfitKey(['a', 'bc']));
  });
});

describe('plans', () => {
  it('keeps one plan per day: a second plan replaces the first', () => {
    const context = makeContext();
    let data = seed(context);
    const a = saveOutfit(
      data,
      { name: 'A', itemIds: ['id-1', 'id-2'], occasion: null, source: 'manual', rationale: null },
      context,
    );
    data = a.data;
    const b = saveOutfit(
      data,
      { name: 'B', itemIds: ['id-3', 'id-4'], occasion: null, source: 'manual', rationale: null },
      context,
    );
    data = b.data;

    const first = setPlan(
      data,
      { date: '2026-12-20', outfitId: a.outfit.id, occasion: 'work', note: ' Offsite ' },
      context,
    );
    data = first.data;
    expect(first.plan).toMatchObject({ note: 'Offsite', occasion: 'work' });
    data = setPlan(
      data,
      { date: '2026-12-18', outfitId: a.outfit.id, occasion: null, note: null },
      context,
    ).data;
    const second = setPlan(
      data,
      { date: '2026-12-20', outfitId: b.outfit.id, occasion: null, note: null },
      context,
    );
    data = second.data;

    expect(data.plans.map((plan) => [plan.date, plan.outfitId])).toEqual([
      ['2026-12-18', a.outfit.id],
      ['2026-12-20', b.outfit.id],
    ]);
    expect(second.plan.id).not.toBe(first.plan.id);
    expectValid(data);

    const cleared = removePlan(data, '2026-12-20');
    expect(cleared.removed).toBe(true);
    expect(cleared.data.plans.map((plan) => plan.date)).toEqual(['2026-12-18']);
    expect(removePlan(cleared.data, '2026-12-20')).toEqual({ data: cleared.data, removed: false });
  });

  it('refuses a plan for an outfit that does not exist or a malformed day', () => {
    const context = makeContext();
    let data = seed(context);
    expect(() =>
      setPlan(data, { date: '2026-12-20', outfitId: 'ghost', occasion: null, note: null }, context),
    ).toThrow(/no longer exists/);
    const a = saveOutfit(
      data,
      { name: 'A', itemIds: ['id-1', 'id-2'], occasion: null, source: 'manual', rationale: null },
      context,
    );
    data = a.data;
    expect(() =>
      setPlan(data, { date: '20/12/2026', outfitId: a.outfit.id, occasion: null, note: null }, context),
    ).toThrow(StoreValidationError);
  });
});

describe('wear logs', () => {
  it('logs wear with cleaned input, allows several logs per day, and edits them', () => {
    const context = makeContext();
    let data = seed(context);
    const first = logWear(
      data,
      {
        date: '2026-12-14',
        itemIds: ['id-1', 'ghost', 'id-1', 'id-2'],
        outfitId: 'ghost-outfit',
        occasion: 'date',
        rating: 4,
        note: '  ',
      },
      context,
    );
    data = first.data;
    expect(first.wearLog).toMatchObject({ itemIds: ['id-1', 'id-2'], outfitId: null, rating: 4, note: null });
    data = logWear(
      data,
      { date: '2026-12-14', itemIds: ['id-3'], outfitId: null, occasion: null, rating: null, note: null },
      context,
    ).data;
    expect(data.wearLogs).toHaveLength(2);

    const edited = updateWearLog(data, first.wearLog.id, {
      rating: 2,
      itemIds: ['id-4', 'ghost'],
      note: 'Too warm',
    });
    expect(edited.wearLog).toMatchObject({
      rating: 2,
      itemIds: ['id-4'],
      note: 'Too warm',
      date: '2026-12-14',
    });
    expect(updateWearLog(edited.data, 'nope', { rating: 1 }).wearLog).toBeNull();
    expect(updateWearLog(edited.data, first.wearLog.id, { rating: 2 }).data).toBe(edited.data);

    const removed = removeWearLog(edited.data, first.wearLog.id);
    expect(removed.removed).toBe(true);
    expect(removed.data.wearLogs).toHaveLength(1);
    expectValid(removed.data);
  });

  it('refuses a log with no real pieces or an out-of-range rating', () => {
    const context = makeContext();
    const data = seed(context);
    const base = { date: '2026-12-14', outfitId: null, occasion: null, note: null };
    expect(() => logWear(data, { ...base, itemIds: ['ghost'], rating: null }, context)).toThrow(
      /at least one piece/,
    );
    expect(() => logWear(data, { ...base, itemIds: ['id-1'], rating: 6 }, context)).toThrow(
      StoreValidationError,
    );
    expect(() => logWear(data, { ...base, itemIds: ['id-1'], rating: 2.5 }, context)).toThrow(
      StoreValidationError,
    );
  });
});

describe('demo wardrobe', () => {
  it('adds every demo piece once, by name, and reports how many were added', () => {
    const context = makeContext();
    const first = addDemoGarments(EMPTY_WARDROBE, context);
    expect(first.added).toBe(DEMO_GARMENTS.length);
    expect(first.data.garments.every((garment) => garment.source === 'demo')).toBe(true);
    expect(addDemoGarments(first.data, context)).toEqual({ data: first.data, added: 0 });
  });

  it('skips a demo piece whose name the user already has, whatever its source', () => {
    const context = makeContext();
    const own = addGarments(EMPTY_WARDROBE, [{ ...attributes(0), source: 'manual' }], context).data;
    const { data, added } = addDemoGarments(own, context);
    expect(added).toBe(DEMO_GARMENTS.length - 1);
    expect(data.garments.filter((garment) => garment.name === attributes(0).name)).toHaveLength(1);
    expect(data.garments[0]?.source).toBe('manual');
  });
});

describe('normalizeWardrobe', () => {
  it('repairs data that did not come through the actions', () => {
    const context = makeContext();
    let data = seed(context);
    const a = saveOutfit(
      data,
      { name: 'A', itemIds: ['id-1', 'id-2', 'id-3'], occasion: null, source: 'manual', rationale: null },
      context,
    );
    data = a.data;
    const b = saveOutfit(
      data,
      { name: 'B', itemIds: ['id-4', 'id-5'], occasion: null, source: 'manual', rationale: null },
      context,
    );
    data = b.data;
    data = setPlan(
      data,
      { date: '2026-12-16', outfitId: a.outfit.id, occasion: null, note: null },
      context,
    ).data;
    data = setPlan(
      data,
      { date: '2026-12-17', outfitId: b.outfit.id, occasion: null, note: null },
      context,
    ).data;
    data = logWear(
      data,
      {
        date: '2026-12-14',
        itemIds: ['id-4', 'id-5'],
        outfitId: b.outfit.id,
        occasion: null,
        rating: null,
        note: null,
      },
      context,
    ).data;
    data = logWear(
      data,
      {
        date: '2026-12-13',
        itemIds: ['id-1', 'id-4'],
        outfitId: a.outfit.id,
        occasion: null,
        rating: null,
        note: null,
      },
      context,
    ).data;
    const [planA, planB] = data.plans;
    const [garment1] = data.garments;
    if (!planA || !planB || !garment1) throw new Error('scenario is incomplete');

    // As if the garments id-4 and id-5 had failed validation and been dropped on load, a garment
    // had been duplicated, and two plans had ended up on one day.
    const damaged: WardrobeData = {
      garments: [...data.garments.filter((garment) => !['id-4', 'id-5'].includes(garment.id)), garment1],
      outfits: data.outfits,
      plans: [planA, planB, { ...planA, id: 'dup-day', outfitId: a.outfit.id }],
      wearLogs: data.wearLogs,
    };
    const { data: repaired, dropped } = normalizeWardrobe(damaged);

    expect(repaired.garments.map((garment) => garment.id)).toEqual(['id-1', 'id-2', 'id-3']);
    expect(repaired.outfits.map((outfit) => outfit.id)).toEqual([a.outfit.id]);
    expect(repaired.plans.map((plan) => plan.id)).toEqual(['dup-day']);
    expect(repaired.wearLogs).toHaveLength(1);
    expect(repaired.wearLogs[0]).toMatchObject({ itemIds: ['id-1'], outfitId: a.outfit.id });
    // 1 duplicate garment + outfit B + 2 plans (B's, and the older one for the shared day) + 1 log.
    expect(dropped).toBe(5);
    expectValid(repaired);
  });

  it('returns the same records when there is nothing to repair', () => {
    const context = makeContext();
    let data = seed(context);
    data = saveOutfit(
      data,
      { name: 'A', itemIds: ['id-1', 'id-2'], occasion: null, source: 'manual', rationale: null },
      context,
    ).data;
    const { data: same, dropped } = normalizeWardrobe(data);
    expect(dropped).toBe(0);
    expect(same.garments).toEqual(data.garments);
    expect(same.outfits[0]).toBe(data.outfits[0]);
  });
});

describe('orphanedImageRefs', () => {
  it('lists refs that are no longer used, once each', () => {
    const context = makeContext();
    const { garments } = addGarments(
      EMPTY_WARDROBE,
      [
        { ...attributes(0), imageRef: 'stock-file:a.jpg' },
        { ...attributes(1), imageRef: 'stock-file:b.jpg' },
        { ...attributes(2), imageRef: 'stock-file:a.jpg' },
        attributes(3),
      ],
      context,
    );
    expect(orphanedImageRefs(garments, garments.slice(1, 2))).toEqual(['stock-file:a.jpg']);
    expect(orphanedImageRefs(garments, garments)).toEqual([]);
    expect(orphanedImageRefs(garments, []).sort()).toEqual(['stock-file:a.jpg', 'stock-file:b.jpg']);
  });
});
