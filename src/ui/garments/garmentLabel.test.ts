import { describe, expect, it } from 'vitest';

import { garmentTileLabel, outfitPiecesLabel, wearCountBadge, wearCountPhrase } from './garmentLabel';

describe('wear counts', () => {
  it('reads naturally for zero, one and many', () => {
    expect(wearCountPhrase(0)).toBe('Never worn');
    expect(wearCountPhrase(1)).toBe('Worn once');
    expect(wearCountPhrase(12)).toBe('Worn 12 times');
  });

  it('treats junk as never worn', () => {
    expect(wearCountPhrase(-4)).toBe('Never worn');
    expect(wearCountPhrase(Number.NaN)).toBe('Never worn');
    expect(wearCountPhrase(2.9)).toBe('Worn 2 times');
  });

  it('keeps the badge short', () => {
    expect(wearCountBadge(0)).toBe('0×');
    expect(wearCountBadge(7)).toBe('7×');
    expect(wearCountBadge(99)).toBe('99×');
    expect(wearCountBadge(100)).toBe('99+');
  });
});

describe('garmentTileLabel', () => {
  it('is just the name when nothing else is shown', () => {
    expect(garmentTileLabel({ name: 'Navy blazer' })).toBe('Navy blazer');
    expect(garmentTileLabel({ name: 'Navy blazer', favorite: false, inLaundry: false, wearCount: null })).toBe(
      'Navy blazer',
    );
  });

  it('adds each badge in a fixed order', () => {
    expect(garmentTileLabel({ name: 'Navy blazer', favorite: true, inLaundry: true, wearCount: 3 })).toBe(
      'Navy blazer, favourite, in the laundry, worn 3 times',
    );
    expect(garmentTileLabel({ name: 'Old coat', archived: true })).toBe('Old coat, archived');
    // Archived wins over the laundry, as it does on the tile.
    expect(garmentTileLabel({ name: 'Old coat', archived: true, inLaundry: true })).toBe('Old coat, archived');
    expect(garmentTileLabel({ name: 'White tee', wearCount: 0 })).toBe('White tee, never worn');
  });

  it('never returns an empty label', () => {
    expect(garmentTileLabel({ name: '   ' })).toBe('Garment');
  });
});

describe('outfitPiecesLabel', () => {
  it('lists pieces with a final "and"', () => {
    expect(
      outfitPiecesLabel([{ subcategory: 'blazer' }, { subcategory: 'shirt' }, { subcategory: 'dress_shoes' }]),
    ).toBe('Outfit: blazer, shirt and dress shoes');
    expect(outfitPiecesLabel([{ subcategory: 'dress' }])).toBe('Outfit: dress');
    expect(outfitPiecesLabel([])).toBe('Empty outfit');
  });

  it('prefers garment names and falls back when a name is blank', () => {
    expect(
      outfitPiecesLabel([
        { subcategory: 'coat', name: 'Camel wool coat' },
        { subcategory: 'jeans', name: '  ' },
      ]),
    ).toBe('Outfit: Camel wool coat and jeans');
  });
});
