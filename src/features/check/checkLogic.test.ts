import { describe, expect, it } from 'vitest';

import { byName, demoWardrobe, makeContext } from '@/engine/testFixtures';
import type { OutfitCheckResponse } from '@/shared/api';
import type { Outfit } from '@/shared/domain';

import {
  CHECK_VERDICTS,
  EMPTY_SELECTION,
  initialCheckMode,
  orderedCategories,
  selectionFromOutfit,
  selectionFromPieces,
  selectionName,
  usableLines,
} from './checkLogic';

const wardrobe = demoWardrobe();
const context = makeContext('everyday', null);
const tee = byName(wardrobe, 'White crew tee');
const jeans = byName(wardrobe, 'Dark indigo jeans');
const blazer = byName(wardrobe, 'Navy blazer');

const outfit: Outfit = {
  id: 'o-1',
  name: 'Weekend denim',
  itemIds: [tee.id, jeans.id],
  occasion: 'everyday',
  source: 'manual',
  rationale: null,
  favorite: false,
  createdAt: '2026-12-01T08:00:00.000Z',
  updatedAt: '2026-12-01T08:00:00.000Z',
};

describe('initialCheckMode', () => {
  it('opens the wardrobe way for a link that names an outfit, whatever the AI state', () => {
    expect(initialCheckMode({ hasOutfitParam: true, aiReady: true })).toBe('wardrobe');
    expect(initialCheckMode({ hasOutfitParam: true, aiReady: false })).toBe('wardrobe');
  });

  it('leads with the photo only when the AI server can be used', () => {
    expect(initialCheckMode({ hasOutfitParam: false, aiReady: true })).toBe('photo');
    expect(initialCheckMode({ hasOutfitParam: false, aiReady: false })).toBe('wardrobe');
  });
});

describe('selection', () => {
  it('starts from a saved outfit and stays tied to it while the pieces are the same', () => {
    const selection = selectionFromOutfit(outfit);
    expect(selection).toEqual({ itemIds: [tee.id, jeans.id], outfitId: 'o-1' });
    expect(selectionFromPieces([jeans.id, tee.id], selection, [outfit]).outfitId).toBe('o-1');
  });

  it('lets go of the saved outfit as soon as the pieces differ', () => {
    const selection = selectionFromOutfit(outfit);
    expect(selectionFromPieces([tee.id, jeans.id, blazer.id], selection, [outfit])).toEqual({
      itemIds: [tee.id, jeans.id, blazer.id],
      outfitId: null,
    });
    expect(selectionFromPieces([tee.id], selection, [outfit]).outfitId).toBeNull();
  });

  it('lets go of a saved outfit that has been deleted, and drops repeated pieces', () => {
    const selection = selectionFromOutfit(outfit);
    expect(selectionFromPieces([tee.id, jeans.id], selection, []).outfitId).toBeNull();
    expect(selectionFromPieces([tee.id, tee.id, jeans.id], EMPTY_SELECTION, [outfit])).toEqual({
      itemIds: [tee.id, jeans.id],
      outfitId: null,
    });
  });

  it('is named after the saved outfit, the single piece, or the pieces together', () => {
    expect(selectionName(selectionFromOutfit(outfit), [tee, jeans], [outfit], context)).toBe('Weekend denim');
    expect(selectionName({ itemIds: [tee.id], outfitId: null }, [tee], [outfit], context)).toBe(
      'White crew tee',
    );
    const made = selectionName(
      { itemIds: [tee.id, jeans.id], outfitId: null },
      [tee, jeans],
      [outfit],
      context,
    );
    expect(made.length).toBeGreaterThan(0);
    expect(made).not.toBe('Weekend denim');
    expect(selectionName(EMPTY_SELECTION, [], [outfit], context)).toBe('Nothing chosen');
  });
});

describe('the AI answer', () => {
  it('has words for every verdict', () => {
    expect(CHECK_VERDICTS.yes.tone).toBe('success');
    expect(CHECK_VERDICTS.almost.tone).toBe('warning');
    expect(CHECK_VERDICTS.no.tone).toBe('danger');
    for (const verdict of Object.values(CHECK_VERDICTS)) expect(verdict.label).not.toMatch(/!/);
  });

  it('shows the categories in one fixed order, each once', () => {
    const categories: OutfitCheckResponse['categories'] = [
      { key: 'occasion', score: 60, comment: 'A bit casual.' },
      { key: 'color', score: 90, comment: 'Calm palette.' },
      { key: 'fit', score: 70, comment: 'Sleeves run long.' },
      { key: 'color', score: 10, comment: 'A repeat.' },
    ];
    expect(orderedCategories(categories).map((category) => `${category.key}:${category.score}`)).toEqual([
      'color:90',
      'fit:70',
      'occasion:60',
    ]);
  });

  it('keeps the order of suggestions and drops blanks and repeats', () => {
    expect(usableLines(['Swap the shoes.', ' ', 'swap the shoes.', 'Add a belt.'])).toEqual([
      'Swap the shoes.',
      'Add a belt.',
    ]);
    expect(usableLines([])).toEqual([]);
  });
});
