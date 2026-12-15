import { describe, expect, it } from 'vitest';

import { ShopAdviceResponseSchema } from '@/shared/api';
import type { GarmentAttributes } from '@/shared/domain';

import { paletteFor } from './colorQuiz';
import { evaluatePurchase, type PurchaseEvaluation } from './purchase';
import { byName, demoWardrobe, makeAttributes, makeProfile, makeWearLog, pick } from './testFixtures';

const TODAY = '2026-12-15';
const wardrobe = demoWardrobe();

const whiteTee = makeAttributes('Plain white tee', 'tshirt', '#F7F7F7', 'White');
const rainJacket = makeAttributes('Green rain jacket', 'raincoat', '#1F4D3A', 'Forest', {
  waterproof: true,
  material: 'synthetic',
});

/** The evaluation has the same field limits as the server's shop advice, minus the candidate itself. */
function expectWithinContract(result: PurchaseEvaluation, candidate: GarmentAttributes): void {
  expect(() => ShopAdviceResponseSchema.parse({ candidate, ...result })).not.toThrow();
  expect(result.pairsWithIds.length).toBeLessThanOrEqual(12);
  expect(result.duplicateIds.length).toBeLessThanOrEqual(6);
  expect(result.newOutfitCount).toBeGreaterThanOrEqual(0);
  expect(Number.isInteger(result.newOutfitCount)).toBe(true);
  for (const text of [result.headline, ...result.reasons]) expect(text).not.toMatch(/undefined|NaN|!/);
}

describe('evaluatePurchase', () => {
  it('flags a near-duplicate and advises against it', () => {
    const result = evaluatePurchase({ candidate: whiteTee, garments: wardrobe, today: TODAY });
    expect(result.duplicateIds).toEqual([byName(wardrobe, 'White crew tee').id]);
    expect(result.verdict).toBe('skip');
    expect(result.headline).toBe('Skip it: you already own this');
    expect(result.reasons[0]).toMatch(/You already own white crew tee, which you have not worn yet/);
    expectWithinContract(result, whiteTee);
  });

  it('does not call different colours, kinds, formality or patterns duplicates', () => {
    const cases = [
      makeAttributes('Burgundy tee', 'tshirt', '#6D1A2D', 'Burgundy'),
      makeAttributes('White long-sleeve', 'longsleeve', '#FAFAFA', 'White'),
      makeAttributes('White striped tee', 'tshirt', '#FAFAFA', 'White', { pattern: 'striped' }),
      makeAttributes('White dress tee', 'tshirt', '#FAFAFA', 'White', { formality: 4 }),
    ];
    for (const candidate of cases) {
      expect(
        evaluatePurchase({ candidate, garments: wardrobe, today: TODAY }).duplicateIds,
        candidate.name,
      ).toEqual([]);
    }
  });

  it('softens a duplicate of something worn a lot into a possible backup', () => {
    const tee = byName(wardrobe, 'White crew tee').id;
    const logs = Array.from({ length: 9 }, (_, index) =>
      makeWearLog(`l${index}`, `2026-11-${String(index + 10)}`, [tee]),
    );
    const result = evaluatePurchase({
      candidate: whiteTee,
      garments: wardrobe,
      wearLogs: logs,
      today: TODAY,
    });
    expect(result.verdict).toBe('consider');
    expect(result.duplicateIds).toEqual([tee]);
    expect(result.reasons[0]).toMatch(/worn it 9 times, so a second one could be a sensible backup/);
  });

  it('says buy for a clear gap-filler that works with the wardrobe', () => {
    const noRainwear = wardrobe.filter((garment) => !garment.waterproof);
    const result = evaluatePurchase({ candidate: rainJacket, garments: noRainwear, today: TODAY });
    expect(result.verdict).toBe('buy');
    expect(result.headline).toBe('A good buy: Green rain jacket fills a gap');
    expect(result.reasons[0]).toBe('Fills a gap: it would be your first waterproof outer layer.');
    expect(result.newOutfitCount).toBeGreaterThanOrEqual(6);
    expect(result.duplicateIds).toEqual([]);
    expect(result.pairsWithIds.length).toBeGreaterThan(0);
    for (const id of result.pairsWithIds) expect(noRainwear.some((garment) => garment.id === id)).toBe(true);
    expectWithinContract(result, rainJacket);

    // The same jacket is not a gap-filler when rainwear is already owned.
    const owned = evaluatePurchase({ candidate: rainJacket, garments: wardrobe, today: TODAY });
    expect(owned.reasons.join(' ')).not.toMatch(/Fills a gap/);
    expect(owned.verdict).not.toBe('buy');
  });

  it('says buy for a second pair of shoes when there is only one', () => {
    const oneShoe = wardrobe.filter(
      (garment) => garment.category !== 'shoes' || garment.name === 'White leather sneakers',
    );
    const boots = makeAttributes('Black leather boots', 'boots', '#111111', 'Black', {
      material: 'leather',
      seasons: ['autumn', 'winter'],
    });
    const result = evaluatePurchase({ candidate: boots, garments: oneShoe, today: TODAY });
    expect(result.verdict).toBe('buy');
    expect(result.reasons.join(' ')).toMatch(/second pair of shoes/);
  });

  it('lists main pieces before accessories in what it pairs with', () => {
    const sweater = makeAttributes('Burgundy lambswool sweater', 'sweater', '#6D1A2D', 'Burgundy', {
      material: 'wool',
      seasons: ['autumn', 'winter'],
    });
    const result = evaluatePurchase({ candidate: sweater, garments: wardrobe, today: TODAY });
    expect(result.newOutfitCount).toBeGreaterThan(0);
    const categories = result.pairsWithIds.map(
      (id) => wardrobe.find((garment) => garment.id === id)?.category,
    );
    const firstAccessory = categories.indexOf('accessory');
    if (firstAccessory >= 0)
      expect(categories.slice(firstAccessory).every((category) => category === 'accessory')).toBe(true);
    expect(categories[0]).not.toBe('accessory');
    expectWithinContract(result, sweater);
  });

  it('counts fewer outfits when little in the wardrobe goes with the piece', () => {
    const casualOnly = pick(
      wardrobe,
      'Charcoal hoodie',
      'Black joggers',
      'Black running shoes',
      'White crew tee',
    );
    const tie = makeAttributes('Silk tie', 'tie', '#6D1A2D', 'Burgundy', { material: 'silk' });
    const result = evaluatePurchase({ candidate: tie, garments: casualOnly, today: TODAY });
    expect(result.newOutfitCount).toBe(0);
    expect(result.verdict).not.toBe('buy');
    expect(result.reasons.join(' ')).toMatch(/Nothing you own makes a good outfit with it yet/);
    expectWithinContract(result, tie);
  });

  it('takes the profile into account', () => {
    const olive = makeAttributes('Olive overshirt', 'overshirt', '#6B6B2D', 'Olive');
    const neutral = evaluatePurchase({
      candidate: olive,
      garments: wardrobe,
      profile: makeProfile(),
      today: TODAY,
    });
    const avoided = evaluatePurchase({
      candidate: olive,
      garments: wardrobe,
      profile: makeProfile({ avoidedColors: ['#6B6B2D'] }),
      today: TODAY,
    });
    const liked = evaluatePurchase({
      candidate: olive,
      garments: wardrobe,
      profile: makeProfile({ likedColors: ['#6B6B2D'] }),
      today: TODAY,
    });
    expect(avoided.reasons).toContain('Olive is on your avoid list.');
    expect(liked.reasons).toContain('Olive is one of your liked colours.');
    const rank = { skip: 0, consider: 1, buy: 2 } as const;
    expect(rank[avoided.verdict]).toBeLessThanOrEqual(rank[neutral.verdict]);
    expect(rank[liked.verdict]).toBeGreaterThanOrEqual(rank[neutral.verdict]);

    const palette = makeProfile({
      colorProfile: {
        season: 'true_autumn',
        undertone: 'warm',
        depth: 'medium',
        chroma: 'soft',
        ...paletteFor('true_autumn'),
        source: 'quiz',
        analyzedAt: '2026-01-01T00:00:00.000Z',
      },
    });
    const rust = makeAttributes('Rust sweater', 'sweater', '#B4532A', 'Rust', { material: 'wool' });
    expect(
      evaluatePurchase({ candidate: rust, garments: wardrobe, profile: palette, today: TODAY }).reasons,
    ).toContain('Rust sits in your True Autumn palette.');
    const icy = makeAttributes('Icy blue sweater', 'sweater', '#CDE6F5', 'Icy blue', { material: 'wool' });
    expect(
      evaluatePurchase({ candidate: icy, garments: wardrobe, profile: palette, today: TODAY }).reasons.join(
        ' ',
      ),
    ).toMatch(/avoid side of your True Autumn palette/);
  });

  it('cannot judge against an empty wardrobe', () => {
    const result = evaluatePurchase({ candidate: whiteTee, garments: [], today: TODAY });
    expect(result).toMatchObject({
      verdict: 'consider',
      newOutfitCount: 0,
      pairsWithIds: [],
      duplicateIds: [],
    });
    expect(result.reasons).toHaveLength(1);
    const archived = evaluatePurchase({
      candidate: whiteTee,
      garments: wardrobe.map((garment) => ({ ...garment, archived: true })),
      today: TODAY,
    });
    expect(archived.verdict).toBe('consider');
    expect(archived.duplicateIds).toEqual([]);
  });

  it('is deterministic and leaves the wardrobe untouched', () => {
    const snapshot = JSON.stringify(wardrobe);
    const first = evaluatePurchase({ candidate: rainJacket, garments: wardrobe, today: TODAY });
    expect(evaluatePurchase({ candidate: rainJacket, garments: wardrobe, today: TODAY })).toEqual(first);
    expect(JSON.stringify(wardrobe)).toBe(snapshot);
    // An id clash with the stand-in for the candidate is handled.
    const clash = [...wardrobe, { ...byName(wardrobe, 'Steel watch'), id: 'candidate' }];
    expect(() => evaluatePurchase({ candidate: rainJacket, garments: clash, today: TODAY })).not.toThrow();
    expect(
      evaluatePurchase({ candidate: rainJacket, garments: clash, today: TODAY }).pairsWithIds,
    ).not.toContain('candidate-2');
  });
});
