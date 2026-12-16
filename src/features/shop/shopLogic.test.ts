import { describe, expect, it } from 'vitest';

import { evaluatePurchase } from '@/engine';
import { byName, demoWardrobe, FIXTURE_TODAY, makeAttributes } from '@/engine/testFixtures';
import type { ShopAdviceResponse } from '@/shared/api';

import {
  adviceFromEvaluation,
  adviceFromServer,
  candidateKey,
  initialShopMode,
  NEW_OUTFIT_COUNT_CAP,
  newOutfitsCaption,
  newOutfitsLabel,
  SHOP_VERDICTS,
} from './shopLogic';

const wardrobe = demoWardrobe();
const blazer = byName(wardrobe, 'Navy blazer');
const jeans = byName(wardrobe, 'Dark indigo jeans');
const tee = byName(wardrobe, 'White crew tee');
const candidate = makeAttributes('Camel overshirt', 'overshirt', '#C19A6B', 'Camel');

describe('initialShopMode', () => {
  it('leads with the photo only when the AI server can be used', () => {
    expect(initialShopMode({ aiReady: true })).toBe('photo');
    expect(initialShopMode({ aiReady: false })).toBe('describe');
  });
});

describe('adviceFromEvaluation', () => {
  it('carries the engine result as it is, with the pieces looked up', () => {
    const evaluation = evaluatePurchase({ candidate, garments: wardrobe, today: FIXTURE_TODAY });
    const advice = adviceFromEvaluation(candidate, evaluation, wardrobe);
    expect(advice.source).toBe('device');
    expect(advice.verdict).toBe(evaluation.verdict);
    expect(advice.headline).toBe(evaluation.headline);
    expect(advice.newOutfitCount).toBe(evaluation.newOutfitCount);
    expect(advice.pairsWith.map((garment) => garment.id)).toEqual(evaluation.pairsWithIds);
    expect(advice.duplicates.map((garment) => garment.id)).toEqual(evaluation.duplicateIds);
    expect(advice.reasons.length).toBeGreaterThan(0);
  });

  it('judges a copy of an owned piece as a duplicate of it', () => {
    const [color] = blazer.colors;
    if (!color) throw new Error('the blazer has a colour');
    const copy = makeAttributes('Another navy blazer', blazer.subcategory, color.hex, color.name, {
      formality: blazer.formality,
      warmth: blazer.warmth,
      material: blazer.material,
    });
    const advice = adviceFromEvaluation(
      copy,
      evaluatePurchase({ candidate: copy, garments: wardrobe, today: FIXTURE_TODAY }),
      wardrobe,
    );
    expect(advice.duplicates.map((garment) => garment.id)).toContain(blazer.id);
  });
});

describe('adviceFromServer', () => {
  const response: ShopAdviceResponse = {
    candidate,
    verdict: 'buy',
    headline: 'It fills a gap',
    reasons: [
      'Nothing you own is an overshirt.',
      ' ',
      'Nothing you own is an overshirt.',
      'It goes with your jeans.',
    ],
    pairsWithIds: [jeans.id, 'not-in-the-wardrobe', tee.id, jeans.id, blazer.id],
    duplicateIds: [blazer.id, 'also-gone'],
  };

  it('marks the advice as the AI stylist’s and leaves the outfit count unknown', () => {
    const advice = adviceFromServer(response, wardrobe);
    expect(advice.source).toBe('ai');
    expect(advice.verdict).toBe('buy');
    expect(advice.headline).toBe('It fills a gap');
    expect(advice.newOutfitCount).toBeNull();
  });

  it('shows only pieces that are in the wardrobe, once each', () => {
    const advice = adviceFromServer(response, wardrobe);
    expect(advice.pairsWith.map((garment) => garment.id)).toEqual([jeans.id, tee.id]);
    expect(advice.duplicates.map((garment) => garment.id)).toEqual([blazer.id]);
  });

  it('drops blank and repeated reasons', () => {
    expect(adviceFromServer(response, wardrobe).reasons).toEqual([
      'Nothing you own is an overshirt.',
      'It goes with your jeans.',
    ]);
  });

  it('lists nothing when the wardrobe has changed under it', () => {
    const advice = adviceFromServer(response, []);
    expect(advice.pairsWith).toEqual([]);
    expect(advice.duplicates).toEqual([]);
  });
});

describe('words', () => {
  it('has a two-word verdict for each answer', () => {
    expect(SHOP_VERDICTS.buy.label).toBe('Buy it');
    expect(SHOP_VERDICTS.consider.label).toBe('Think it over');
    expect(SHOP_VERDICTS.skip.label).toBe('Skip it');
  });

  it('counts new outfits, and admits where the count stops', () => {
    expect(newOutfitsLabel(0)).toBe('No new outfits');
    expect(newOutfitsLabel(1)).toBe('1 new outfit');
    expect(newOutfitsLabel(6)).toBe('6 new outfits');
    expect(newOutfitsLabel(NEW_OUTFIT_COUNT_CAP)).toBe('18 or more new outfits');
    expect(newOutfitsLabel(-3)).toBe('No new outfits');
  });

  it('explains the count', () => {
    expect(newOutfitsCaption(4, 20)).toMatch(/already own/);
    expect(newOutfitsCaption(0, 20)).toMatch(/Nothing you own/);
    expect(newOutfitsCaption(0, 0)).toMatch(/nothing in your wardrobe/);
  });
});

describe('candidateKey', () => {
  it('tells one candidate from another', () => {
    expect(candidateKey(candidate)).toBe(candidateKey({ ...candidate }));
    expect(candidateKey(candidate)).not.toBe(candidateKey({ ...candidate, name: 'Camel shirt' }));
    expect(candidateKey(candidate)).not.toBe(candidateKey({ ...candidate, formality: 5 }));
  });
});
