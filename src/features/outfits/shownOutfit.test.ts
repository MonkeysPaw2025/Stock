import { describe, expect, it } from 'vitest';

import { generateOutfits, scoreOutfit, suggestSwaps } from '@/engine';
import { byName, demoWardrobe, makeContext, makeWeather } from '@/engine/testFixtures';

import { applySwap, savedSourceOf, scoreDelta, shownFromSuggestion, sourceLine } from './shownOutfit';
import type { ShownOutfit } from './shownOutfit';

const garments = demoWardrobe();
const context = makeContext('work', makeWeather(14));

const suggestion = (source: 'engine' | 'ai') => {
  const [outfit] = generateOutfits({ garments, context, count: 1 });
  if (!outfit) throw new Error('The fixture wardrobe makes an outfit');
  return { ...outfit, source };
};

describe('shownFromSuggestion', () => {
  it('keeps the suggestion as it is, under its own key', () => {
    const given = suggestion('engine');
    const shown = shownFromSuggestion(given);
    expect(shown).toMatchObject({
      baseKey: given.key,
      itemIds: given.itemIds,
      name: given.name,
      rationale: given.rationale,
      score: given.score,
      origin: 'engine',
      adjusted: false,
    });
    expect(shown.itemIds).not.toBe(given.itemIds);
  });
});

describe('applySwap', () => {
  const shown = shownFromSuggestion(suggestion('ai'));
  const replaceItemId = shown.itemIds[0] as string;
  const [swap] = suggestSwaps({ itemIds: shown.itemIds, replaceItemId, garments, context });
  if (!swap) throw new Error('The fixture wardrobe has an alternative');
  const next = applySwap(shown, swap, garments, context);

  it('takes the alternative and its engine score', () => {
    expect(next.itemIds).toEqual(swap.itemIds);
    expect(next.itemIds).not.toContain(replaceItemId);
    expect(next.itemIds).toContain(swap.itemId);
    const items = swap.itemIds
      .map((id) => garments.find((garment) => garment.id === id))
      .filter((g) => g !== undefined);
    expect(next.score.total).toBe(scoreOutfit(items, context, null).total);
  });

  it('keeps the card identity and where it came from, and marks it as adjusted', () => {
    expect(next.baseKey).toBe(shown.baseKey);
    expect(next.origin).toBe('ai');
    expect(next.adjusted).toBe(true);
  });

  it('names and explains the new set of pieces, not the old one', () => {
    const replaced = garments.find((garment) => garment.id === replaceItemId);
    expect(next.name.length).toBeGreaterThan(0);
    expect(next.rationale.length).toBeGreaterThan(0);
    if (replaced) expect(next.rationale).not.toContain(replaced.name.toLowerCase());
  });

  it('skips ids that are no longer in the wardrobe when describing', () => {
    const gone = applySwap(
      shown,
      { itemIds: ['nope', byName(garments, 'White crew tee').id], score: swap.score },
      garments,
      context,
    );
    expect(gone.name).toBe('White crew tee');
  });
});

describe('where an outfit is said to come from', () => {
  const base: Pick<ShownOutfit, 'origin' | 'adjusted'> = { origin: 'engine', adjusted: false };

  it('names the source of an untouched suggestion', () => {
    expect(sourceLine(base)).toBe('Picked on this device');
    expect(sourceLine({ origin: 'ai', adjusted: false })).toBe('From the AI stylist');
    expect(savedSourceOf(base)).toBe('engine');
    expect(savedSourceOf({ origin: 'ai', adjusted: false })).toBe('ai');
  });

  it('never passes an adjusted outfit off as the stylist’s own', () => {
    expect(sourceLine({ origin: 'ai', adjusted: true })).toBe('From the AI stylist, adjusted by you');
    expect(sourceLine({ origin: 'engine', adjusted: true })).toBe('Adjusted by you');
    expect(savedSourceOf({ origin: 'ai', adjusted: true })).toBe('manual');
    expect(savedSourceOf({ origin: 'engine', adjusted: true })).toBe('manual');
  });
});

describe('scoreDelta', () => {
  it('writes the change the way it is shown', () => {
    expect(scoreDelta(88, 84)).toEqual({ label: '+4', direction: 'up' });
    expect(scoreDelta(80, 84)).toEqual({ label: '−4', direction: 'down' });
    expect(scoreDelta(84.4, 83.6)).toEqual({ label: 'Same', direction: 'same' });
  });
});
