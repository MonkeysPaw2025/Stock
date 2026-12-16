import { describe, expect, it } from 'vitest';

import { byName, demoWardrobe, makeAttributes, makeGarment } from '@/engine/testFixtures';
import { deleteConfirmation, deletedMessage, outfitsUsing } from '@/features/common/pieceRemoval';
import { NAMED_COLORS } from '@/shared/taxonomy';
import type { Garment, Outfit } from '@/shared/domain';

import {
  archiveMessage,
  archiveTarget,
  bulkLabels,
  laundryMessage,
  laundryTarget,
  pruneSelection,
  selectedGarments,
} from './bulkActions';
import { COLOR_FAMILIES, colorFamiliesIn, colorFamilyOf, garmentColorFamilies } from './colorFamily';
import { outfitGrid, pieceColumns, pieceGrid } from './gridLayout';
import {
  DEFAULT_OUTFIT_FILTERS,
  filterOutfits,
  isFilteringOutfits,
  occasionsIn,
  outfitCountLabel,
  reconcileOutfitFilters,
} from './outfitFilters';
import {
  clearPieceFilters,
  DEFAULT_PIECE_FILTERS,
  filterPieces,
  furtherFilterCount,
  isFiltering,
  pieceCaptionKind,
  pieceCountLabel,
  selectPieces,
  sortPieces,
  toggleInOrder,
} from './pieceFilters';
import type { PieceFilters } from './pieceFilters';

const wardrobe = demoWardrobe();
const names = (garments: readonly { name: string }[]): string[] => garments.map((garment) => garment.name);
const withFilters = (patch: Partial<PieceFilters>): PieceFilters => ({ ...DEFAULT_PIECE_FILTERS, ...patch });
const NO_WEARS: ReadonlyMap<string, number> = new Map();

const outfit = (id: string, itemIds: string[], patch: Partial<Outfit> = {}): Outfit => ({
  id,
  name: id,
  itemIds,
  occasion: null,
  source: 'manual',
  rationale: null,
  favorite: false,
  createdAt: '2026-12-01T08:00:00.000Z',
  updatedAt: '2026-12-01T08:00:00.000Z',
  ...patch,
});

describe('colorFamilyOf', () => {
  it('puts every named colour in a family', () => {
    for (const color of NAMED_COLORS) {
      expect(COLOR_FAMILIES, color.name).toContain(colorFamilyOf(color.hex));
    }
  });

  it('buckets by the name the app gives a colour', () => {
    expect(colorFamilyOf('#1B2A49')).toBe('blue'); // Navy
    expect(colorFamilyOf('#111111')).toBe('black');
    expect(colorFamilyOf('#36383D')).toBe('black'); // Charcoal
    expect(colorFamilyOf('#F1E9D8')).toBe('white'); // Cream
    expect(colorFamilyOf('#C19A6B')).toBe('brown'); // Camel
    expect(colorFamilyOf('#6B6B2D')).toBe('green'); // Olive
    expect(colorFamilyOf('#6D1A2D')).toBe('red'); // Burgundy
    expect(colorFamilyOf('#D4A017')).toBe('orange'); // Mustard
    expect(colorFamilyOf('#B9A6D9')).toBe('pink'); // Lavender
  });

  it('reads a colour that is not a reference colour, and does not throw on nonsense', () => {
    expect(colorFamilyOf('#20355F')).toBe('blue');
    expect(COLOR_FAMILIES).toContain(colorFamilyOf('not a colour'));
  });

  it('lists the families of a garment without repeats, dominant first', () => {
    expect(garmentColorFamilies(byName(wardrobe, 'Navy striped long-sleeve'))).toEqual(['blue', 'white']);
    const twoBlues = makeGarment('g', {
      ...makeAttributes('Two blues', 'shirt', '#1B2A49', 'Navy'),
      colors: [
        { hex: '#1B2A49', name: 'Navy' },
        { hex: '#2F5DA8', name: 'Blue' },
      ],
    });
    expect(garmentColorFamilies(twoBlues)).toEqual(['blue']);
  });

  it('offers only the families the wardrobe has, in display order', () => {
    const present = colorFamiliesIn(wardrobe);
    expect(present).toEqual(COLOR_FAMILIES.filter((family) => present.includes(family)));
    expect(present).toContain('blue');
    expect(present).not.toContain('pink');
    expect(colorFamiliesIn([])).toEqual([]);
  });
});

describe('filterPieces', () => {
  const archivedCoat = { ...byName(wardrobe, 'Camel wool coat'), archived: true };
  const laundryTee = { ...byName(wardrobe, 'White crew tee'), inLaundry: true };
  const favoriteBlazer = { ...byName(wardrobe, 'Navy blazer'), favorite: true };
  const mixed = wardrobe.map((garment) =>
    garment.id === archivedCoat.id
      ? archivedCoat
      : garment.id === laundryTee.id
        ? laundryTee
        : garment.id === favoriteBlazer.id
          ? favoriteBlazer
          : garment,
  );

  it('hides archived pieces unless the archive is asked for', () => {
    expect(filterPieces(mixed, DEFAULT_PIECE_FILTERS)).toHaveLength(31);
    expect(names(filterPieces(mixed, withFilters({ scope: 'archived' })))).toEqual(['Camel wool coat']);
  });

  it('narrows to favourites and to the laundry', () => {
    expect(names(filterPieces(mixed, withFilters({ scope: 'favorites' })))).toEqual(['Navy blazer']);
    expect(names(filterPieces(mixed, withFilters({ scope: 'laundry' })))).toEqual(['White crew tee']);
  });

  it('leaves an archived favourite out of the favourites', () => {
    const archivedFavorite = mixed.map((garment) =>
      garment.id === favoriteBlazer.id ? { ...garment, archived: true } : garment,
    );
    expect(filterPieces(archivedFavorite, withFilters({ scope: 'favorites' }))).toEqual([]);
  });

  it('filters by category and by search words together', () => {
    expect(names(filterPieces(mixed, withFilters({ category: 'outerwear', query: 'navy' })))).toEqual([
      'Navy blazer',
      'Navy rain shell',
    ]);
  });

  it('matches a colour family on any of a piece’s colours', () => {
    const white = names(filterPieces(mixed, withFilters({ colors: ['white'] })));
    expect(white).toContain('Navy striped long-sleeve');
    expect(white).toContain('Cream cable-knit sweater');
    expect(white).not.toContain('Navy blazer');
  });

  it('matches any of the chosen seasons', () => {
    const summerOnly = names(filterPieces(mixed, withFilters({ seasons: ['summer'] })));
    expect(summerOnly).toContain('Khaki shorts');
    expect(summerOnly).not.toContain('Grey wool scarf');
    const either = names(filterPieces(mixed, withFilters({ seasons: ['summer', 'winter'] })));
    expect(either).toContain('Khaki shorts');
    expect(either).toContain('Grey wool scarf');
  });

  it('combines colour and season as "and"', () => {
    const result = filterPieces(mixed, withFilters({ colors: ['green'], seasons: ['summer'] }));
    expect(names(result)).toEqual(['Olive polo']);
  });
});

describe('sortPieces', () => {
  const stamped = (name: string, createdAt: string): Garment => ({ ...byName(wardrobe, name), createdAt });
  const pieces = [
    stamped('Navy blazer', '2026-03-01T10:00:00.000Z'),
    stamped('Beige chinos', '2026-05-01T10:00:00.000Z'),
    stamped('Olive polo', '2026-04-01T10:00:00.000Z'),
  ];

  it('puts the newest first', () => {
    expect(names(sortPieces(pieces, 'newest', NO_WEARS))).toEqual([
      'Beige chinos',
      'Olive polo',
      'Navy blazer',
    ]);
  });

  it('keeps pieces saved together in the order they were saved, also when newest first', () => {
    const batch = pieces.map((garment) => ({ ...garment, createdAt: '2026-06-01T10:00:00.000Z' }));
    expect(names(sortPieces(batch, 'newest', NO_WEARS))).toEqual([
      'Navy blazer',
      'Beige chinos',
      'Olive polo',
    ]);
    const older = { ...byName(wardrobe, 'Black oxfords'), createdAt: '2026-01-01T10:00:00.000Z' };
    expect(names(sortPieces([older, ...batch], 'newest', NO_WEARS))).toEqual([
      'Navy blazer',
      'Beige chinos',
      'Olive polo',
      'Black oxfords',
    ]);
  });

  it('orders by wear count both ways, with the name breaking ties', () => {
    const wears = new Map([
      [pieces[0]!.id, 2],
      [pieces[2]!.id, 9],
    ]);
    expect(names(sortPieces(pieces, 'most_worn', wears))).toEqual([
      'Olive polo',
      'Navy blazer',
      'Beige chinos',
    ]);
    expect(names(sortPieces(pieces, 'least_worn', wears))).toEqual([
      'Beige chinos',
      'Navy blazer',
      'Olive polo',
    ]);
    expect(names(sortPieces(pieces, 'most_worn', NO_WEARS))).toEqual([
      'Beige chinos',
      'Navy blazer',
      'Olive polo',
    ]);
  });

  it('orders by name without minding case, and numbers as numbers', () => {
    const named = [
      { ...pieces[0]!, id: 'a', name: 'tee 10' },
      { ...pieces[0]!, id: 'b', name: 'Tee 2' },
      { ...pieces[0]!, id: 'c', name: 'blazer' },
    ];
    expect(names(sortPieces(named, 'name', NO_WEARS))).toEqual(['blazer', 'Tee 2', 'tee 10']);
  });

  it('does not change the list it is given', () => {
    const before = names(pieces);
    sortPieces(pieces, 'name', NO_WEARS);
    expect(names(pieces)).toEqual(before);
  });
});

describe('selectPieces', () => {
  it('counts the whole wardrobe when nothing is filtered', () => {
    const selection = selectPieces(wardrobe, DEFAULT_PIECE_FILTERS, NO_WEARS);
    expect(selection.shown).toHaveLength(32);
    expect(selection.scopeTotal).toBe(32);
    expect(selection.allCategoriesCount).toBe(32);
    expect(selection.categories).toEqual([
      { category: 'top', count: 10 },
      { category: 'bottom', count: 7 },
      { category: 'outerwear', count: 6 },
      { category: 'shoes', count: 5 },
      { category: 'accessory', count: 4 },
    ]);
    expect(selection.archivedMatches).toBe(0);
  });

  it('keeps the category counts open while a category is chosen', () => {
    const selection = selectPieces(wardrobe, withFilters({ category: 'shoes', query: 'black' }), NO_WEARS);
    expect(names(selection.shown).sort()).toEqual(['Black oxfords', 'Black running shoes']);
    expect(selection.allCategoriesCount).toBe(
      wardrobe.filter((garment) => garment.colors.some((color) => color.name === 'Black')).length,
    );
    expect(selection.categories.find((entry) => entry.category === 'top')?.count).toBe(2);
    expect(selection.scopeTotal).toBe(32);
  });

  it('points to archived pieces when an empty result would have matched them', () => {
    const archived = wardrobe.map((garment) =>
      garment.name === 'Camel wool coat' ? { ...garment, archived: true } : garment,
    );
    const selection = selectPieces(archived, withFilters({ query: 'camel' }), NO_WEARS);
    expect(selection.shown).toEqual([]);
    expect(selection.archivedMatches).toBe(1);
    expect(
      selectPieces(archived, withFilters({ query: 'camel', scope: 'archived' }), NO_WEARS).archivedMatches,
    ).toBe(0);
    expect(selectPieces(archived, withFilters({ query: 'zzz' }), NO_WEARS).archivedMatches).toBe(0);
  });
});

describe('filter bookkeeping', () => {
  it('counts the further filters, not search or category', () => {
    expect(furtherFilterCount(DEFAULT_PIECE_FILTERS)).toBe(0);
    expect(furtherFilterCount(withFilters({ query: 'navy', category: 'top' }))).toBe(0);
    expect(
      furtherFilterCount(withFilters({ scope: 'laundry', colors: ['blue', 'red'], seasons: ['winter'] })),
    ).toBe(3);
  });

  it('knows when anything narrows the list', () => {
    expect(isFiltering(DEFAULT_PIECE_FILTERS)).toBe(false);
    expect(isFiltering(withFilters({ sort: 'name' }))).toBe(false);
    expect(isFiltering(withFilters({ query: '  ' }))).toBe(false);
    expect(isFiltering(withFilters({ query: 'a' }))).toBe(true);
    expect(isFiltering(withFilters({ category: 'top' }))).toBe(true);
    expect(isFiltering(withFilters({ scope: 'archived' }))).toBe(true);
  });

  it('clears the filters and keeps the order', () => {
    const cleared = clearPieceFilters(
      withFilters({ query: 'x', category: 'top', scope: 'laundry', colors: ['red'], sort: 'name' }),
    );
    expect(cleared).toEqual({ ...DEFAULT_PIECE_FILTERS, sort: 'name' });
  });

  it('words the count', () => {
    expect(pieceCountLabel(32, 32)).toBe('32 pieces');
    expect(pieceCountLabel(1, 1)).toBe('1 piece');
    expect(pieceCountLabel(5, 32)).toBe('5 of 32 pieces');
    expect(pieceCountLabel(0, 1)).toBe('0 of 1 piece');
    expect(pieceCountLabel(0, 0)).toBe('0 pieces');
  });

  it('toggles a value and keeps the given order', () => {
    const order = ['a', 'b', 'c'] as const;
    expect(toggleInOrder(['c'], 'a', order)).toEqual(['a', 'c']);
    expect(toggleInOrder(['a', 'c'], 'c', order)).toEqual(['a']);
  });

  it('shows the wear count under a tile only when ordering by wear', () => {
    expect(pieceCaptionKind('most_worn')).toBe('wear');
    expect(pieceCaptionKind('least_worn')).toBe('wear');
    expect(pieceCaptionKind('newest')).toBe('type');
    expect(pieceCaptionKind('name')).toBe('type');
  });
});

describe('outfit filters', () => {
  const outfits = [
    outfit('work', ['a', 'b'], { occasion: 'work', createdAt: '2026-12-01T08:00:00.000Z' }),
    outfit('date', ['a', 'c'], { occasion: 'date', favorite: true, createdAt: '2026-12-03T08:00:00.000Z' }),
    outfit('any', ['b', 'c'], { createdAt: '2026-12-02T08:00:00.000Z' }),
    outfit('work-2', ['c', 'd'], { occasion: 'work', favorite: true, createdAt: '2026-12-02T08:00:00.000Z' }),
  ];
  const ids = (list: readonly Outfit[]): string[] => list.map((entry) => entry.id);

  it('lists the newest first, and the later of two saved together first', () => {
    expect(ids(filterOutfits(outfits, DEFAULT_OUTFIT_FILTERS))).toEqual(['date', 'work-2', 'any', 'work']);
  });

  it('filters by occasion, by favourites, and by both', () => {
    expect(ids(filterOutfits(outfits, { occasion: 'work', favoritesOnly: false }))).toEqual([
      'work-2',
      'work',
    ]);
    expect(ids(filterOutfits(outfits, { occasion: null, favoritesOnly: true }))).toEqual(['date', 'work-2']);
    expect(ids(filterOutfits(outfits, { occasion: 'work', favoritesOnly: true }))).toEqual(['work-2']);
    expect(filterOutfits(outfits, { occasion: 'formal', favoritesOnly: false })).toEqual([]);
  });

  it('offers only the occasions in use, in taxonomy order', () => {
    expect(occasionsIn(outfits)).toEqual(['work', 'date']);
    expect(occasionsIn([])).toEqual([]);
  });

  it('drops an occasion filter that no outfit has any more', () => {
    const stale = { occasion: 'formal' as const, favoritesOnly: true };
    expect(reconcileOutfitFilters(stale, outfits)).toEqual({ occasion: null, favoritesOnly: true });
    const current = { occasion: 'work' as const, favoritesOnly: false };
    expect(reconcileOutfitFilters(current, outfits)).toBe(current);
  });

  it('words the count and knows when it is filtering', () => {
    expect(outfitCountLabel(4, 4)).toBe('4 outfits');
    expect(outfitCountLabel(1, 1)).toBe('1 outfit');
    expect(outfitCountLabel(2, 4)).toBe('2 of 4 outfits');
    expect(isFilteringOutfits(DEFAULT_OUTFIT_FILTERS)).toBe(false);
    expect(isFilteringOutfits({ occasion: null, favoritesOnly: true })).toBe(true);
  });
});

describe('grid layout', () => {
  it('has three columns on a phone and four on the widest column', () => {
    expect(pieceColumns(358)).toBe(3); // 390 pt phone minus side padding
    expect(pieceColumns(528)).toBe(4); // 560 pt column minus side padding
    expect(pieceColumns(280)).toBe(2);
  });

  it('gives cells that fit the row exactly or leave less than a column of slack', () => {
    for (const width of [280, 320, 358, 396, 528, 700]) {
      const grid = pieceGrid(width);
      const used = grid.cellWidth * grid.columns + grid.gap * (grid.columns - 1);
      expect(used, String(width)).toBeLessThanOrEqual(width);
      expect(width - used, String(width)).toBeLessThan(grid.columns);
    }
  });

  it('lays outfits out two across, one on a very narrow window', () => {
    expect(outfitGrid(358)).toEqual({ columns: 2, cellWidth: 173, gap: 12 });
    expect(outfitGrid(240).columns).toBe(1);
    expect(outfitGrid(0).cellWidth).toBe(0);
  });
});

describe('bulk actions', () => {
  const tee = byName(wardrobe, 'White crew tee');
  const jeans = byName(wardrobe, 'Dark indigo jeans');
  const blazer = byName(wardrobe, 'Navy blazer');

  it('reads the selection in wardrobe order and forgets ids that are gone', () => {
    expect(names(selectedGarments(wardrobe, new Set([blazer.id, tee.id, 'gone'])))).toEqual([
      'White crew tee',
      'Navy blazer',
    ]);
    const selection = new Set([tee.id, 'gone']);
    expect([...pruneSelection(selection, wardrobe)]).toEqual([tee.id]);
    const intact = new Set([tee.id]);
    expect(pruneSelection(intact, wardrobe)).toBe(intact);
  });

  it('sends to the laundry unless everything selected is already there', () => {
    expect(laundryTarget([tee, jeans])).toBe(true);
    expect(laundryTarget([{ ...tee, inLaundry: true }, jeans])).toBe(true);
    expect(
      laundryTarget([
        { ...tee, inLaundry: true },
        { ...jeans, inLaundry: true },
      ]),
    ).toBe(false);
    expect(laundryTarget([])).toBe(true);
  });

  it('archives unless everything selected is archived', () => {
    expect(archiveTarget([tee])).toBe(true);
    expect(archiveTarget([{ ...tee, archived: true }])).toBe(false);
  });

  it('labels the buttons for what they will do', () => {
    expect(bulkLabels([tee])).toEqual({ laundry: 'Laundry', archive: 'Archive' });
    expect(bulkLabels([{ ...tee, inLaundry: true, archived: true }])).toEqual({
      laundry: 'Clean',
      archive: 'Restore',
    });
  });

  it('words the results', () => {
    expect(laundryMessage(3, true)).toBe('3 pieces moved to the laundry');
    expect(laundryMessage(1, false)).toBe('1 piece back in the wardrobe');
    expect(laundryMessage(0, true)).toBe('Already in the laundry');
    expect(archiveMessage(2, true)).toBe('2 pieces archived');
    expect(archiveMessage(1, false)).toBe('1 piece restored');
    expect(deletedMessage(1, 'Navy blazer')).toBe('Navy blazer deleted');
    expect(deletedMessage(3)).toBe('3 pieces deleted');
  });

  it('says what goes with a deleted piece', () => {
    const outfits = [
      outfit('one', [tee.id, jeans.id]),
      outfit('two', [blazer.id, jeans.id]),
      outfit('three', [blazer.id, 'x']),
    ];
    expect(names(outfitsUsing(outfits, new Set([tee.id])))).toEqual(['one']);

    const single = deleteConfirmation([jeans], outfits);
    expect(single.title).toBe('Delete Dark indigo jeans?');
    expect(single.message).toBe(
      'This cannot be undone. It is also taken out of 2 saved outfits. Days you logged stay in your history.',
    );
    expect(single.confirmLabel).toBe('Delete');

    const several = deleteConfirmation([tee, blazer], outfits);
    expect(several.title).toBe('Delete 2 pieces?');
    expect(several.message).toContain('They are also taken out of 3 saved outfits.');
    expect(several.confirmLabel).toBe('Delete 2');

    expect(deleteConfirmation([tee], []).message).toBe(
      'This cannot be undone. Days you logged stay in your history.',
    );
  });
});
