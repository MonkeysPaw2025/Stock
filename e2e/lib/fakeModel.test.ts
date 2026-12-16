import { describe, expect, it } from 'vitest';

import { toGarmentSummaries } from '@/engine';
import type { GenerateOutfitsRequest, StylistChatRequest } from '@/shared/api';
import { COLOR_SEASONS } from '@/shared/taxonomy';

import {
  guardAnalysis,
  guardChat,
  guardColorAnalysis,
  guardGeneratedOutfits,
  guardOutfitBattle,
  guardOutfitCheck,
  guardShopAdvice,
} from '../../server/ai/guard';
import { AiUnusableInputError } from '../../server/errors';
import {
  STUB_OUTFIT_NAMES,
  replyDeltas,
  stubAnalysis,
  stubChatReply,
  stubColorAnalysis,
  stubGenerateOutfits,
  stubOutfitBattle,
  stubOutfitCheck,
  stubShopAdvice,
} from './fakeModel';
import { readPhoto } from './photoReader';
import { PHOTO_COLORS, blankPhoto, flatLayPhoto, garmentPhoto, personPhoto } from './photos';
import { seed } from './seed';

const TODAY = '2026-12-15';

async function sampleWardrobe() {
  const built = await seed('sample', { today: TODAY });
  return { built, garments: toGarmentSummaries(built.wardrobe.garments, built.wardrobe.wearLogs, TODAY) };
}

const outfitRequest = (
  garments: GenerateOutfitsRequest['garments'],
  overrides: Partial<GenerateOutfitsRequest> = {},
): GenerateOutfitsRequest => ({
  garments,
  context: { occasion: 'everyday', weather: null, date: TODAY },
  profile: null,
  count: 3,
  mustIncludeIds: [],
  avoidItemSets: [],
  ...overrides,
});

const read = async (photo: Promise<{ buffer: Buffer }>) => readPhoto((await photo).buffer);

describe('stub outfits', () => {
  it('builds as many wearable outfits as asked for, from the ids that were sent', async () => {
    const { garments } = await sampleWardrobe();
    const request = outfitRequest(garments, { count: 6 });
    const response = stubGenerateOutfits(request);
    expect(response.outfits).toHaveLength(6);
    expect(response.outfits.map((outfit) => outfit.name)).toEqual([...STUB_OUTFIT_NAMES]);
    // The server's own guard drops anything unwearable, repeated or made of unknown ids.
    expect(guardGeneratedOutfits(response, request)).toEqual(response);
  });

  it('is the same every time', async () => {
    const { garments } = await sampleWardrobe();
    expect(stubGenerateOutfits(outfitRequest(garments))).toEqual(
      stubGenerateOutfits(outfitRequest(garments)),
    );
  });

  it('keeps required pieces in and avoided sets out', async () => {
    const { built, garments } = await sampleWardrobe();
    const required = built.garment('Camel wool coat').id;
    const first = stubGenerateOutfits(outfitRequest(garments, { mustIncludeIds: [required] }));
    expect(first.outfits).toHaveLength(3);
    expect(first.outfits.every((outfit) => outfit.itemIds.includes(required))).toBe(true);

    const again = outfitRequest(garments, {
      mustIncludeIds: [required],
      avoidItemSets: first.outfits.map((outfit) => outfit.itemIds),
    });
    const second = stubGenerateOutfits(again);
    expect(guardGeneratedOutfits(second, again).outfits).toHaveLength(3);
  });

  it('dresses for the weather it is given', async () => {
    const { built, garments } = await sampleWardrobe();
    const wet = stubGenerateOutfits(
      outfitRequest(garments, {
        context: {
          occasion: 'everyday',
          date: TODAY,
          weather: {
            temperatureC: 6,
            feelsLikeC: 3,
            highC: 8,
            lowC: 3,
            precipitationProbability: 85,
            precipitationMm: 7,
            windKph: 20,
            condition: 'rain',
            isDay: true,
            locationName: null,
            fetchedAt: `${TODAY}T08:00:00.000Z`,
          },
        },
      }),
    );
    const waterproof = new Set(
      built.wardrobe.garments.filter((garment) => garment.waterproof).map((garment) => garment.id),
    );
    expect(wet.outfits.every((outfit) => outfit.itemIds.some((id) => waterproof.has(id)))).toBe(true);
    expect(wet.outfits[0]?.rationale).toMatch(/rain/);
  });

  it('answers with nothing when nothing can be dressed, which the server reports as bad output', async () => {
    const { garments } = await sampleWardrobe();
    const shoesOnly = garments.filter((garment) => garment.subcategory === 'sneakers').slice(0, 2);
    const request = outfitRequest(shoesOnly);
    expect(stubGenerateOutfits(request).outfits).toEqual([]);
    expect(() => guardGeneratedOutfits(stubGenerateOutfits(request), request)).toThrow();
  });
});

describe('stub chat', () => {
  const chat = (garments: StylistChatRequest['garments'], text: string): StylistChatRequest => ({
    messages: [{ role: 'user', text }],
    garments,
    profile: null,
    weather: null,
    date: TODAY,
  });

  it('answers a what-to-wear question with outfit cards from the wardrobe', async () => {
    const { garments } = await sampleWardrobe();
    const request = chat(garments, 'What should I wear tomorrow?');
    const response = stubChatReply(request);
    expect(response.outfits).toHaveLength(2);
    expect(response.reply).toContain(response.outfits[0]?.name);
    expect(guardChat(response, request)).toEqual(response);
  });

  it('answers anything else in words only, quoting the question', async () => {
    const { garments } = await sampleWardrobe();
    const response = stubChatReply(chat(garments, 'Is linen hard to iron?'));
    expect(response.outfits).toEqual([]);
    expect(response.reply).toContain('Is linen hard to iron?');
  });

  it('says so when the wardrobe is empty', () => {
    const response = stubChatReply(chat([], 'What should I wear?'));
    expect(response.outfits).toEqual([]);
    expect(response.reply).toMatch(/wardrobe is empty/);
  });

  it('streams a reply in several pieces that add up to it', async () => {
    const { garments } = await sampleWardrobe();
    const { reply } = stubChatReply(chat(garments, 'What should I wear tomorrow?'));
    const deltas = replyDeltas(reply);
    expect(deltas.length).toBeGreaterThan(5);
    expect(deltas.join('')).toBe(reply);
  });
});

describe('stub photo answers', () => {
  it('describes one garment, each piece of a flat lay, and the clothes on a figure', async () => {
    const one = guardAnalysis(
      stubAnalysis(await read(garmentPhoto({ shape: 'trousers', color: PHOTO_COLORS.camel }))),
    );
    expect(one.note).toBeNull();
    expect(one.garments).toHaveLength(1);
    expect(one.garments[0]?.attributes).toMatchObject({
      name: 'Camel trousers',
      category: 'bottom',
      subcategory: 'trousers',
    });
    expect(one.garments[0]?.box).not.toBeNull();

    const lay = guardAnalysis(
      stubAnalysis(
        await read(
          flatLayPhoto([
            { shape: 'tee', color: PHOTO_COLORS.olive },
            { shape: 'shoes', color: PHOTO_COLORS.black },
          ]),
        ),
      ),
    );
    expect(lay.garments.map((garment) => garment.attributes.name)).toEqual([
      'Olive t-shirt',
      'Black sneakers',
    ]);

    const worn = guardAnalysis(
      stubAnalysis(await read(personPhoto({ top: PHOTO_COLORS.red, bottom: PHOTO_COLORS.navy }))),
    );
    expect(worn.garments.map((garment) => garment.attributes.name)).toEqual(['Red t-shirt', 'Navy trousers']);
  });

  it('finds nothing in a blank photo and guesses at a busy one', async () => {
    expect(guardAnalysis(stubAnalysis(await read(blankPhoto())))).toEqual({
      garments: [],
      note: 'No clothing is visible in this photo.',
    });
    const busy = guardAnalysis(stubAnalysis(await read(garmentPhoto({ backdrop: 'busy' }))));
    expect(busy.garments).toHaveLength(1);
    expect(busy.garments[0]).toMatchObject({ box: null, confidence: 0.55 });
  });

  it('checks and compares outfits on figures, and refuses photos without one', async () => {
    const navy = await read(personPhoto({ top: PHOTO_COLORS.navy, bottom: PHOTO_COLORS.camel }));
    const check = guardOutfitCheck(stubOutfitCheck(navy));
    expect(check.categories).toHaveLength(5);
    expect(check.score).toBeGreaterThanOrEqual(58);
    expect(check.score).toBeLessThanOrEqual(92);
    expect(stubOutfitCheck(navy)).toEqual(check);

    const green = await read(personPhoto({ top: PHOTO_COLORS.green, bottom: PHOTO_COLORS.black }));
    const battle = guardOutfitBattle(stubOutfitBattle(navy, green));
    expect(battle.scoreA).toBe(check.score);
    expect(battle.winner).toBe(
      Math.abs(battle.scoreA - battle.scoreB) <= 2 ? 'tie' : battle.scoreA > battle.scoreB ? 'a' : 'b',
    );
    expect(stubOutfitBattle(navy, navy).winner).toBe('tie');

    const garmentOnly = await read(garmentPhoto());
    expect(() => stubOutfitCheck(garmentOnly)).toThrow(AiUnusableInputError);
    expect(() => stubOutfitBattle(navy, garmentOnly)).toThrow(AiUnusableInputError);
  });

  it('reads a colour season from the figure, by skin tone', async () => {
    const warm = guardColorAnalysis(stubColorAnalysis(await read(personPhoto())));
    expect(warm).toMatchObject({ season: 'true_autumn', undertone: 'warm', depth: 'medium' });
    expect(warm.palette).toHaveLength(8);
    const cool = guardColorAnalysis(stubColorAnalysis(await read(personPhoto({ skin: '#E6D3D8' }))));
    expect(cool).toMatchObject({ season: 'light_summer', undertone: 'cool', depth: 'light' });
    const deep = guardColorAnalysis(stubColorAnalysis(await read(personPhoto({ skin: '#5A3B2E' }))));
    expect(deep).toMatchObject({ season: 'deep_winter', undertone: 'neutral', depth: 'deep' });
    expect(COLOR_SEASONS).toContain(deep.season);
    await expect(read(blankPhoto()).then(stubColorAnalysis)).rejects.toThrow(AiUnusableInputError);
  });

  it('advises on a purchase against the wardrobe', async () => {
    const { built, garments } = await sampleWardrobe();
    const request = { garments };

    // The sample wardrobe has white sneakers: another pair is a duplicate.
    const duplicate = stubShopAdvice(
      await read(garmentPhoto({ shape: 'shoes', color: PHOTO_COLORS.white })),
      garments,
    );
    expect(guardShopAdvice(duplicate, request)).toEqual(duplicate);
    expect(duplicate.verdict).toBe('skip');
    expect(duplicate.duplicateIds).toEqual([built.garment('White leather sneakers').id]);

    // It has no dress at all.
    const fresh = stubShopAdvice(
      await read(garmentPhoto({ shape: 'dress', color: PHOTO_COLORS.red })),
      garments,
    );
    expect(fresh.verdict).toBe('buy');
    expect(fresh.candidate.name).toBe('Red dress');
    expect(fresh.pairsWithIds.length).toBeGreaterThanOrEqual(3);
    expect(fresh.pairsWithIds.every((id) => garments.some((garment) => garment.id === id))).toBe(true);

    expect(stubShopAdvice(await read(garmentPhoto({ shape: 'dress' })), garments.slice(0, 1)).verdict).toBe(
      'consider',
    );
    await expect(read(blankPhoto()).then((reading) => stubShopAdvice(reading, garments))).rejects.toThrow(
      AiUnusableInputError,
    );
  });
});
