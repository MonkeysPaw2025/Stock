import { describe, expect, it } from 'vitest';

import type { Garment } from '@/shared/domain';

import { DORMANT_AFTER_DAYS, findWardrobeGaps, wardrobeInsights } from './insights';
import { demoWardrobe, makeAttributes, makeGarment, makeWearLog, pick } from './testFixtures';

const TODAY = '2026-12-15';

/** Six pieces with prices and creation dates chosen so every figure can be checked by hand. */
function handBuilt(): Garment[] {
  return [
    makeGarment('tee', makeAttributes('White tee', 'tshirt', '#FAFAFA', 'White'), {
      price: 20,
      createdAt: '2026-11-01T10:00:00.000Z',
    }),
    makeGarment('shirt', makeAttributes('Blue shirt', 'shirt', '#2F5DA8', 'Blue'), {
      price: 60,
      createdAt: '2026-09-01T10:00:00.000Z',
    }),
    makeGarment('jeans', makeAttributes('Indigo jeans', 'jeans', '#1B2A49', 'Navy'), {
      price: 90,
      createdAt: '2026-06-01T10:00:00.000Z',
    }),
    makeGarment('boots', makeAttributes('Brown boots', 'boots', '#6B4226', 'Brown'), {
      price: null,
      createdAt: '2026-06-01T10:00:00.000Z',
    }),
    makeGarment('coat', makeAttributes('Red coat', 'coat', '#C62828', 'Red'), {
      price: 200,
      createdAt: '2026-12-01T10:00:00.000Z',
    }),
    makeGarment('old', makeAttributes('Old sweater', 'sweater', '#8A8D91', 'Grey'), {
      price: 500,
      archived: true,
      createdAt: '2025-01-01T10:00:00.000Z',
    }),
  ];
}

const logs = [
  makeWearLog('1', '2026-12-14', ['tee', 'jeans', 'boots']),
  makeWearLog('2', '2026-12-10', ['tee', 'jeans', 'boots']),
  makeWearLog('3', '2026-11-16', ['tee', 'jeans']),
  makeWearLog('4', '2026-11-15', ['tee', 'jeans', 'boots']),
  makeWearLog('5', '2026-09-20', ['shirt', 'jeans', 'old']),
  makeWearLog('6', '2026-12-25', ['coat', 'jeans']),
];

describe('wardrobeInsights on a hand-built history', () => {
  const insights = wardrobeInsights(handBuilt(), logs, TODAY);

  it('counts items, categories and colours', () => {
    expect(insights.totalItems).toBe(6);
    expect(insights.activeItems).toBe(5);
    expect(insights.byCategory).toEqual([
      { category: 'top', count: 2 },
      { category: 'bottom', count: 1 },
      { category: 'onepiece', count: 0 },
      { category: 'outerwear', count: 1 },
      { category: 'shoes', count: 1 },
      { category: 'accessory', count: 0 },
    ]);
    expect(insights.colors).toEqual([
      { name: 'White', hex: '#FAFAFA', count: 1 },
      { name: 'Brown', hex: '#6B4226', count: 1 },
      { name: 'Red', hex: '#C62828', count: 1 },
      { name: 'Blue', hex: '#2F5DA8', count: 1 },
      { name: 'Navy', hex: '#1B2A49', count: 1 },
    ]);
    // White, navy and brown are neutrals; blue and red are not.
    expect(insights.neutralShare).toBeCloseTo(3 / 5, 10);
  });

  it('ranks wear, ignoring a log dated in the future and archived pieces', () => {
    expect(insights.mostWorn).toEqual([
      { itemId: 'jeans', count: 5 },
      { itemId: 'tee', count: 4 },
      { itemId: 'boots', count: 3 },
      { itemId: 'shirt', count: 1 },
    ]);
    expect(insights.neverWorn).toEqual(['coat']);
    // 16 November is 29 days back and counts; 15 November is 30 days back and does not.
    expect(insights.wearsLast30Days).toBe(3);
  });

  it('finds dormant pieces, counting never-worn ones from the day they were added', () => {
    // The shirt was last worn 86 days ago. The coat is unworn but only two weeks old.
    expect(insights.dormant).toEqual([{ itemId: 'shirt', daysSince: 86 }]);
    // By March the Christmas-day log is in the past, so the coat and jeans count from then.
    const later = wardrobeInsights(handBuilt(), logs, '2027-03-01');
    expect(later.dormant).toEqual([
      { itemId: 'shirt', daysSince: 162 },
      { itemId: 'tee', daysSince: 77 },
      { itemId: 'boots', daysSince: 77 },
      { itemId: 'jeans', daysSince: 66 },
      { itemId: 'coat', daysSince: 66 },
    ]);
    // Without that log the coat was never worn, and counts from the day it was added (1 December).
    const neverWorn = wardrobeInsights(handBuilt(), logs.slice(0, 5), '2027-03-01');
    expect(neverWorn.neverWorn).toEqual(['coat']);
    expect(neverWorn.dormant.find((entry) => entry.itemId === 'coat')).toEqual({
      itemId: 'coat',
      daysSince: 90,
    });
    for (const entry of neverWorn.dormant) expect(entry.daysSince).toBeGreaterThanOrEqual(DORMANT_AFTER_DAYS);
    // Exactly at the threshold counts as dormant; one day short does not.
    expect(
      wardrobeInsights(handBuilt(), logs.slice(0, 5), '2027-01-30').dormant.some(
        (entry) => entry.itemId === 'coat',
      ),
    ).toBe(true);
    expect(
      wardrobeInsights(handBuilt(), logs.slice(0, 5), '2027-01-29').dormant.some(
        (entry) => entry.itemId === 'coat',
      ),
    ).toBe(false);
  });

  it('computes cost per wear and total value from priced pieces only', () => {
    expect(insights.costPerWear).toEqual([
      { itemId: 'tee', value: 5 },
      { itemId: 'jeans', value: 18 },
      { itemId: 'shirt', value: 60 },
    ]);
    expect(insights.totalValue).toBe(370);
    const unpriced = handBuilt().map((garment) => ({ ...garment, price: null }));
    expect(wardrobeInsights(unpriced, logs, TODAY).totalValue).toBeNull();
    expect(wardrobeInsights(unpriced, logs, TODAY).costPerWear).toEqual([]);
  });

  it('rounds cost per wear to cents', () => {
    const garments = [makeGarment('a', makeAttributes('Tee', 'tshirt', '#FAFAFA', 'White'), { price: 10 })];
    const three = [1, 2, 3].map((day) => makeWearLog(`l${day}`, `2026-12-0${day}`, ['a']));
    expect(wardrobeInsights(garments, three, TODAY).costPerWear).toEqual([{ itemId: 'a', value: 3.33 }]);
  });

  it('lists gaps as user-facing sentences', () => {
    expect(insights.gaps).toEqual([
      'Only one pair of shoes, so every outfit ends the same way',
      'No waterproof outer layer for rainy days',
    ]);
  });
});

describe('wardrobeInsights edge cases', () => {
  it('handles an empty wardrobe', () => {
    expect(wardrobeInsights([], [], TODAY)).toEqual({
      totalItems: 0,
      activeItems: 0,
      byCategory: [
        { category: 'top', count: 0 },
        { category: 'bottom', count: 0 },
        { category: 'onepiece', count: 0 },
        { category: 'outerwear', count: 0 },
        { category: 'shoes', count: 0 },
        { category: 'accessory', count: 0 },
      ],
      colors: [],
      mostWorn: [],
      neverWorn: [],
      dormant: [],
      costPerWear: [],
      totalValue: null,
      wearsLast30Days: 0,
      neutralShare: 0,
      gaps: [],
    });
  });

  it('groups close shades under one colour name, largest group first', () => {
    const wardrobe = demoWardrobe();
    const { colors } = wardrobeInsights(wardrobe, [], TODAY);
    expect(colors[0]).toEqual({ name: 'Black', hex: '#111111', count: 7 });
    expect(colors[1]).toEqual({ name: 'Navy', hex: '#1B2A49', count: 6 });
    expect(colors.reduce((sum, entry) => sum + entry.count, 0)).toBe(wardrobe.length);
    for (let index = 1; index < colors.length; index += 1) {
      expect(colors[index - 1]?.count ?? 0).toBeGreaterThanOrEqual(colors[index]?.count ?? 0);
    }
  });
});

describe('findWardrobeGaps', () => {
  const wardrobe = demoWardrobe();
  const ids = (garments: readonly Garment[]): string[] => findWardrobeGaps(garments).map((gap) => gap.id);

  it('finds nothing wrong with the demo capsule', () => {
    expect(ids(wardrobe)).toEqual([]);
  });

  it('spots missing rainwear, a single pair of shoes and nothing dressy', () => {
    expect(ids(wardrobe.filter((garment) => !garment.waterproof))).toEqual(['no_waterproof']);
    const oneShoe = wardrobe.filter(
      (garment) => garment.category !== 'shoes' || garment.name === 'White leather sneakers',
    );
    expect(ids(oneShoe)).toEqual(['single_shoes']);
    expect(ids(wardrobe.filter((garment) => garment.formality < 4))).toEqual(['nothing_dressy']);
    expect(ids(wardrobe.filter((garment) => garment.category !== 'outerwear'))).toEqual(['no_outerwear']);
  });

  it('spots tops heavily outnumbering bottoms', () => {
    const lopsided = wardrobe.filter(
      (garment) => garment.category !== 'bottom' || garment.name === 'Dark indigo jeans',
    );
    const gaps = findWardrobeGaps(lopsided);
    expect(gaps.map((gap) => gap.id)).toEqual(['tops_outnumber_bottoms']);
    expect(gaps[0]?.message).toBe(
      'Tops outnumber bottoms 10 to 1. One more bottom would unlock many new outfits',
    );
  });

  it('reports a wardrobe that cannot make an outfit', () => {
    expect(ids(pick(wardrobe, 'White crew tee'))).toEqual(['no_bottoms', 'no_shoes', 'no_outerwear']);
    expect(ids([])).toEqual([]);
  });

  it('ignores archived garments', () => {
    const archivedShells = wardrobe.map((garment) =>
      garment.waterproof ? { ...garment, archived: true } : garment,
    );
    expect(ids(archivedShells)).toEqual(['no_waterproof']);
  });
});
