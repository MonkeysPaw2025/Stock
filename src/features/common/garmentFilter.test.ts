import { describe, expect, it } from 'vitest';

import { byName, demoWardrobe } from '@/engine/testFixtures';

import {
  categoryCounts,
  filterGarments,
  garmentMatchesQuery,
  queryWords,
  sortForPicker,
  toggleSelection,
} from './garmentFilter';

const wardrobe = demoWardrobe();
const names = (garments: readonly { name: string }[]): string[] => garments.map((garment) => garment.name);

describe('garmentMatchesQuery', () => {
  const coat = { ...byName(wardrobe, 'Camel wool coat'), brand: 'Écru Atelier' };

  it('matches the name, type, category, material, colour and brand', () => {
    for (const query of ['camel', 'coat', 'wool', 'outerwear', 'Camel wool', 'atelier', 'ecru', 'ÉCRU']) {
      expect(garmentMatchesQuery(coat, query), query).toBe(true);
    }
  });

  it('needs every word to match', () => {
    expect(garmentMatchesQuery(coat, 'camel coat')).toBe(true);
    expect(garmentMatchesQuery(coat, 'navy coat')).toBe(false);
    expect(garmentMatchesQuery(coat, 'coat linen')).toBe(false);
  });

  it('matches everything for a blank query', () => {
    expect(garmentMatchesQuery(coat, '')).toBe(true);
    expect(garmentMatchesQuery(coat, '   ')).toBe(true);
    expect(queryWords('  Navy   WOOL ')).toEqual(['navy', 'wool']);
  });

  it('finds a type by its label, not its id', () => {
    const oxfords = byName(wardrobe, 'Black oxfords');
    expect(garmentMatchesQuery(oxfords, 'dress shoes')).toBe(true);
    expect(garmentMatchesQuery(oxfords, 'dress_shoes')).toBe(false);
  });
});

describe('filterGarments', () => {
  it('filters by category, keeping the order', () => {
    const shoes = filterGarments(wardrobe, { category: 'shoes' });
    expect(shoes.length).toBeGreaterThan(0);
    expect(shoes.every((garment) => garment.category === 'shoes')).toBe(true);
    expect(names(shoes)).toEqual(names(wardrobe.filter((garment) => garment.category === 'shoes')));
  });

  it('filters by outfit slot, which is finer than the category', () => {
    const midlayers = filterGarments(wardrobe, { slots: ['midlayer'] });
    expect(names(midlayers)).toContain('Grey merino sweater');
    expect(names(midlayers)).not.toContain('White crew tee');
    const tops = filterGarments(wardrobe, { slots: ['top', 'midlayer'] });
    expect(names(tops)).toEqual(expect.arrayContaining(['White crew tee', 'Grey merino sweater']));
    expect(tops.every((garment) => garment.category === 'top')).toBe(true);
  });

  it('treats an empty slot list as no slot filter', () => {
    expect(filterGarments(wardrobe, { slots: [] })).toHaveLength(wardrobe.length);
    expect(filterGarments(wardrobe, { slots: null })).toHaveLength(wardrobe.length);
  });

  it('combines search, category and exclusions', () => {
    const blazer = byName(wardrobe, 'Navy blazer');
    const navyOuter = filterGarments(wardrobe, { query: 'navy', category: 'outerwear' });
    expect(names(navyOuter)).toEqual(['Navy blazer', 'Navy rain shell']);
    expect(
      names(filterGarments(wardrobe, { query: 'navy', category: 'outerwear', excludeIds: [blazer.id] })),
    ).toEqual(['Navy rain shell']);
  });

  it('keeps archived pieces unless told otherwise', () => {
    const garments = wardrobe.map((garment, index) =>
      index === 0 ? { ...garment, archived: true } : garment,
    );
    expect(filterGarments(garments, {})).toHaveLength(wardrobe.length);
    expect(filterGarments(garments, { includeArchived: false })).toHaveLength(wardrobe.length - 1);
  });

  it('returns nothing for a search with no match', () => {
    expect(filterGarments(wardrobe, { query: 'zebra' })).toEqual([]);
  });
});

describe('sortForPicker', () => {
  it('puts wearable pieces first, then laundry, then archived, each in wardrobe order', () => {
    const garments = [
      { id: 'a', archived: true, inLaundry: false },
      { id: 'b', archived: false, inLaundry: true },
      { id: 'c', archived: false, inLaundry: false },
      { id: 'd', archived: true, inLaundry: true },
      { id: 'e', archived: false, inLaundry: false },
      { id: 'f', archived: false, inLaundry: true },
    ];
    expect(sortForPicker(garments).map((garment) => garment.id)).toEqual(['c', 'e', 'b', 'f', 'a', 'd']);
    // The input is left alone.
    expect(garments[0]?.id).toBe('a');
  });
});

describe('categoryCounts', () => {
  it('lists only the categories present, in taxonomy order', () => {
    const counts = categoryCounts(wardrobe);
    expect(counts.map((entry) => entry.category)).toEqual([
      'top',
      'bottom',
      'outerwear',
      'shoes',
      'accessory',
    ]);
    expect(counts.reduce((sum, entry) => sum + entry.count, 0)).toBe(wardrobe.length);
    expect(categoryCounts([])).toEqual([]);
  });
});

describe('toggleSelection', () => {
  it('adds and removes', () => {
    expect(toggleSelection([], 'a')).toEqual(['a']);
    expect(toggleSelection(['a', 'b'], 'a')).toEqual(['b']);
    expect(toggleSelection(['a'], 'b')).toEqual(['a', 'b']);
  });

  it('moves a single choice and refuses to overfill a larger one', () => {
    expect(toggleSelection(['a'], 'b', 1)).toEqual(['b']);
    expect(toggleSelection(['a', 'b'], 'c', 2)).toEqual(['a', 'b']);
    expect(toggleSelection(['a', 'b'], 'b', 2)).toEqual(['a']);
  });
});
