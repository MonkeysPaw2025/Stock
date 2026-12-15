import { describe, expect, it } from 'vitest';

import { AiOutfitSchema } from '@/shared/api';

import { generateOutfits } from './generate';
import { toAiOutfits } from './outfitCards';
import { localStylistReply } from './stylist';
import {
  demoWardrobe,
  FIXTURE_TODAY,
  makeAttributes,
  makeContext,
  makeGarment,
  makeWeather,
} from './testFixtures';

describe('toAiOutfits', () => {
  it('turns generated outfits into cards the wire contract accepts, in order', () => {
    const outfits = generateOutfits({
      garments: demoWardrobe(),
      context: makeContext('work', makeWeather(14)),
      count: 6,
    });
    expect(outfits.length).toBeGreaterThan(0);
    const cards = toAiOutfits(outfits);
    expect(cards).toHaveLength(outfits.length);
    cards.forEach((card, index) => {
      expect(AiOutfitSchema.safeParse(card).success).toBe(true);
      expect(card).toEqual({
        name: outfits[index]?.name,
        itemIds: outfits[index]?.itemIds,
        rationale: outfits[index]?.rationale,
      });
    });
  });

  it('carries nothing but the card fields', () => {
    const [outfit] = generateOutfits({ garments: demoWardrobe(), context: makeContext('everyday') });
    expect(outfit).toBeDefined();
    const [card] = toAiOutfits(outfit ? [outfit] : []);
    expect(Object.keys(card ?? {}).sort()).toEqual(['itemIds', 'name', 'rationale']);
  });

  it('leaves out an outfit of one piece, which a card cannot hold', () => {
    // A dress is a complete outfit to the generator even when nothing else is owned.
    const dress = makeGarment('dress-1', makeAttributes('Black dress', 'dress', '#111111', 'Black'));
    const outfits = generateOutfits({ garments: [dress], context: makeContext('everyday') });
    expect(outfits.map((outfit) => outfit.itemIds)).toEqual([['dress-1']]);
    expect(toAiOutfits(outfits)).toEqual([]);
  });

  it('keeps the valid outfits when some cannot be cards', () => {
    const good = { name: 'Tee and jeans', itemIds: ['a', 'b'], rationale: 'Easy.' };
    expect(
      toAiOutfits([
        { name: 'Lone dress', itemIds: ['d'], rationale: 'Only piece.' },
        good,
        { name: '', itemIds: ['a', 'b'], rationale: 'No name.' },
        { name: 'Too many', itemIds: ['1', '2', '3', '4', '5', '6', '7', '8', '9'], rationale: 'Nine.' },
      ]),
    ).toEqual([good]);
  });

  it('accepts every outfit the offline stylist attaches to a reply', () => {
    const garments = demoWardrobe();
    for (const message of ['What should I wear today?', 'What should I wear to work tomorrow?']) {
      const reply = localStylistReply({
        message,
        garments,
        profile: null,
        weather: makeWeather(9),
        wearLogs: [],
        today: FIXTURE_TODAY,
      });
      expect(reply.outfits.length).toBeGreaterThan(0);
      expect(toAiOutfits(reply.outfits)).toHaveLength(reply.outfits.length);
    }
  });
});
