import { describe, expect, it } from 'vitest';

import { AiOutfitSchema } from '../../src/shared/api';
import { WARDROBE, garment } from '../testSupport';
import {
  filterKnownIds,
  isWearableTogether,
  itemSetKey,
  sanitizeOutfits,
  type OutfitCandidate,
  type OutfitRules,
} from './outfits';

const candidate = (itemIds: string[], overrides: Partial<OutfitCandidate> = {}): OutfitCandidate => ({
  name: 'Look',
  itemIds,
  rationale: 'Works well together.',
  ...overrides,
});

const rules = (overrides: Partial<OutfitRules> = {}): OutfitRules => ({
  garments: WARDROBE,
  limit: 6,
  ...overrides,
});

const ids = (outfits: { itemIds: string[] }[]): string[][] => outfits.map((outfit) => outfit.itemIds);

describe('isWearableTogether', () => {
  const pieces = (...subcategories: Parameters<typeof garment>[1][]) =>
    subcategories.map((subcategory, index) => garment(String(index), subcategory));

  it('accepts ordinary outfits, with layers', () => {
    expect(isWearableTogether(pieces('tshirt', 'jeans', 'sneakers'))).toBe(true);
    expect(
      isWearableTogether(
        pieces('tshirt', 'shirt', 'sweater', 'jeans', 'blazer', 'coat', 'boots', 'belt', 'watch'),
      ),
    ).toBe(true);
    expect(isWearableTogether(pieces('dress', 'heels', 'bag'))).toBe(true);
  });

  it('rejects two bottoms, two pairs of shoes, two one-pieces', () => {
    expect(isWearableTogether(pieces('tshirt', 'jeans', 'chinos'))).toBe(false);
    expect(isWearableTogether(pieces('tshirt', 'jeans', 'sneakers', 'boots'))).toBe(false);
    expect(isWearableTogether(pieces('dress', 'jumpsuit'))).toBe(false);
  });

  it('treats a one-piece as top and bottom in one', () => {
    expect(isWearableTogether(pieces('dress', 'tshirt'))).toBe(false);
    expect(isWearableTogether(pieces('dress', 'shirt', 'heels'))).toBe(false);
    expect(isWearableTogether(pieces('jumpsuit', 'jeans'))).toBe(false);
    // A mid layer or outerwear over a one-piece is how they are actually worn.
    expect(isWearableTogether(pieces('dress', 'cardigan', 'flats'))).toBe(true);
    expect(isWearableTogether(pieces('dress', 'blazer', 'heels'))).toBe(true);
  });
});

describe('filterKnownIds', () => {
  it('keeps known ids once, in order, up to the cap', () => {
    const known = new Set(['a', 'b', 'c']);
    expect(filterKnownIds(['x', 'b', 'a', 'b', 'y', 'c'], known, 10)).toEqual(['b', 'a', 'c']);
    expect(filterKnownIds(['a', 'b', 'c'], known, 2)).toEqual(['a', 'b']);
    expect(filterKnownIds([], known, 2)).toEqual([]);
  });
});

describe('sanitizeOutfits', () => {
  it('keeps a valid outfit as it is', () => {
    const outfits = sanitizeOutfits([candidate(['tee', 'jeans', 'sneakers'])], rules());
    expect(outfits).toEqual([
      { name: 'Look', itemIds: ['tee', 'jeans', 'sneakers'], rationale: 'Works well together.' },
    ]);
  });

  it('removes ids that were not in the request, and keeps the outfit when two valid ids remain', () => {
    expect(ids(sanitizeOutfits([candidate(['tee', 'made-up', 'jeans', 'also-made-up'])], rules()))).toEqual([
      ['tee', 'jeans'],
    ]);
  });

  it('drops an outfit left with fewer than two valid ids', () => {
    expect(
      sanitizeOutfits([candidate(['tee', 'made-up']), candidate(['made-up']), candidate([])], rules()),
    ).toEqual([]);
  });

  it('drops an outfit that lists an id twice, instead of quietly deduplicating it', () => {
    expect(sanitizeOutfits([candidate(['tee', 'jeans', 'tee'])], rules())).toEqual([]);
  });

  it('drops structurally impossible outfits', () => {
    const outfits = sanitizeOutfits(
      [
        candidate(['tee', 'jeans', 'chinos']),
        candidate(['tee', 'jeans', 'sneakers', 'loafers']),
        candidate(['dress', 'tee', 'sneakers']),
        candidate(['dress', 'jeans']),
        candidate(['dress', 'cardigan', 'loafers']),
      ],
      rules(),
    );
    expect(ids(outfits)).toEqual([['dress', 'cardigan', 'loafers']]);
  });

  it('enforces mustIncludeIds on every outfit', () => {
    const outfits = sanitizeOutfits(
      [
        candidate(['tee', 'jeans', 'sneakers']),
        candidate(['shirt', 'chinos', 'blazer', 'loafers']),
        candidate(['blazer', 'tee', 'jeans']),
      ],
      rules({ mustIncludeIds: ['blazer'] }),
    );
    expect(ids(outfits)).toEqual([
      ['shirt', 'chinos', 'blazer', 'loafers'],
      ['blazer', 'tee', 'jeans'],
    ]);
  });

  it('respects avoidItemSets regardless of order, and does not repeat a set within the answer', () => {
    const outfits = sanitizeOutfits(
      [
        candidate(['jeans', 'tee', 'sneakers']),
        candidate(['tee', 'chinos']),
        candidate(['chinos', 'tee']),
        candidate(['tee', 'jeans']),
      ],
      rules({ avoidItemSets: [['tee', 'sneakers', 'jeans']] }),
    );
    // A subset of an avoided set is a different outfit and stays.
    expect(ids(outfits)).toEqual([
      ['tee', 'chinos'],
      ['tee', 'jeans'],
    ]);
  });

  it('stops at the limit', () => {
    const outfits = sanitizeOutfits(
      [candidate(['tee', 'jeans']), candidate(['tee', 'chinos']), candidate(['shirt', 'jeans'])],
      rules({ limit: 2 }),
    );
    expect(outfits).toHaveLength(2);
  });

  it('cleans names and rationales to the contract limits, and drops an outfit with no rationale', () => {
    const outfits = sanitizeOutfits(
      [
        candidate(['tee', 'jeans'], { name: '   ', rationale: `  ${'Long. '.repeat(100)}` }),
        candidate(['shirt', 'chinos'], { name: 'N'.repeat(90) }),
        candidate(['tee', 'chinos'], { rationale: ' \n ' }),
      ],
      rules(),
    );
    expect(outfits).toHaveLength(2);
    expect(outfits[0]?.name).toBe('Outfit 1');
    expect(outfits[0]?.rationale.length).toBeLessThanOrEqual(400);
    expect(outfits[1]?.name.length).toBeLessThanOrEqual(60);
    for (const outfit of outfits) expect(AiOutfitSchema.safeParse(outfit).success).toBe(true);
  });

  it('keeps at most eight items', () => {
    const many = Array.from({ length: 12 }, (_, index) => garment(`belt-${index}`, 'belt'));
    const outfits = sanitizeOutfits(
      [candidate(['tee', 'jeans', ...many.map((item) => item.id)])],
      rules({ garments: [...WARDROBE, ...many] }),
    );
    expect(outfits[0]?.itemIds).toHaveLength(8);
    expect(outfits[0]?.itemIds.slice(0, 2)).toEqual(['tee', 'jeans']);
  });

  it('is idempotent: its own output passes through unchanged', () => {
    const constraints = rules({ mustIncludeIds: ['tee'], avoidItemSets: [['tee', 'chinos']] });
    const once = sanitizeOutfits(
      [
        candidate(['tee', 'jeans', 'ghost'], { name: '' }),
        candidate(['tee', 'chinos']),
        candidate(['tee', 'jeans', 'sneakers']),
      ],
      constraints,
    );
    expect(once).toHaveLength(2);
    expect(sanitizeOutfits(once, constraints)).toEqual(once);
  });
});

describe('itemSetKey', () => {
  it('is the same for any order and with repeats', () => {
    expect(itemSetKey(['b', 'a', 'c'])).toBe(itemSetKey(['c', 'b', 'a', 'a']));
    expect(itemSetKey(['a', 'b'])).not.toBe(itemSetKey(['a', 'b', 'c']));
    // Ids that contain the usual separators cannot collide.
    expect(itemSetKey(['a,b', 'c'])).not.toBe(itemSetKey(['a', 'b,c']));
  });
});
