import { describe, expect, it } from 'vitest';

import { generateOutfits, outfitKey, scoreOutfit } from '@/engine';
import { byName, demoWardrobe, FIXTURE_TODAY } from '@/engine/testFixtures';
import { GenerateOutfitsRequestSchema } from '@/shared/api';
import { DEFAULT_STYLE_PROFILE, OutfitScoreSchema } from '@/shared/domain';
import type { OutfitContext, Weather, WearLog } from '@/shared/domain';

import {
  buildGenerateRequest,
  canSaveOutfit,
  engineSuggestionPage,
  nextSuggestionPage,
  SHOW_DIFFERENT_MESSAGES,
  suggestionFromGenerated,
  toSuggestions,
  unavailableMustIncludeIds,
} from './suggestions';
import type { SuggestionPageInput } from './suggestions';

const sky: Weather = {
  temperatureC: 14,
  feelsLikeC: 13,
  highC: 16,
  lowC: 9,
  precipitationProbability: 10,
  precipitationMm: 0,
  windKph: 10,
  condition: 'partly_cloudy',
  isDay: true,
  locationName: 'Lisbon',
  fetchedAt: '2026-12-15T08:00:00.000Z',
};

const context: OutfitContext = { date: FIXTURE_TODAY, occasion: 'everyday', weather: sky };
const wardrobe = demoWardrobe();
const id = (name: string): string => byName(wardrobe, name).id;

const tee = id('White crew tee');
const jeans = id('Dark indigo jeans');
const blazer = id('Navy blazer');
const chinos = id('Beige chinos');

describe('suggestionFromGenerated', () => {
  it('keeps the engine score and marks the source', () => {
    const [first] = generateOutfits({ garments: wardrobe, context });
    if (!first) throw new Error('the demo wardrobe should generate outfits');
    const suggestion = suggestionFromGenerated(first);
    expect(suggestion).toEqual({
      key: first.key,
      itemIds: first.itemIds,
      name: first.name,
      rationale: first.rationale,
      score: first.score,
      source: 'engine',
    });
    // A copy, so a caller sorting it cannot disturb the engine's result.
    expect(suggestion.itemIds).not.toBe(first.itemIds);
  });
});

describe('toSuggestions', () => {
  const options = { garments: wardrobe, context, profile: DEFAULT_STYLE_PROFILE, source: 'ai' as const };

  it('scores a valid server outfit with the engine', () => {
    const { suggestions, dropped } = toSuggestions(
      [{ name: 'Tee and jeans', itemIds: [tee, jeans], rationale: 'Simple and clean.' }],
      options,
    );
    expect(dropped).toEqual([]);
    expect(suggestions).toHaveLength(1);
    const [suggestion] = suggestions;
    expect(suggestion).toMatchObject({
      key: outfitKey([tee, jeans]),
      itemIds: [tee, jeans],
      name: 'Tee and jeans',
      rationale: 'Simple and clean.',
      source: 'ai',
    });
    expect(suggestion?.score).toEqual(
      scoreOutfit(
        [byName(wardrobe, 'White crew tee'), byName(wardrobe, 'Dark indigo jeans')],
        context,
        DEFAULT_STYLE_PROFILE,
      ),
    );
    expect(OutfitScoreSchema.safeParse(suggestion?.score).success).toBe(true);
  });

  it('drops an outfit that names a garment the wardrobe does not have, whole', () => {
    const { suggestions, dropped } = toSuggestions(
      [
        { name: 'Invented', itemIds: [tee, jeans, 'ghost-1'], rationale: 'r' },
        { name: 'Real', itemIds: [blazer, chinos], rationale: 'r' },
      ],
      options,
    );
    // Not patched up into "tee and jeans": the stylist did not suggest that.
    expect(suggestions.map((entry) => entry.name)).toEqual(['Real']);
    expect(dropped).toEqual([{ name: 'Invented', reason: 'unknown_garment' }]);
  });

  it('drops an outfit with fewer than two distinct pieces', () => {
    const { suggestions, dropped } = toSuggestions(
      [
        { name: 'One', itemIds: [tee], rationale: 'r' },
        { name: 'Same twice', itemIds: [tee, tee], rationale: 'r' },
        { name: 'None', itemIds: [], rationale: 'r' },
      ],
      options,
    );
    expect(suggestions).toEqual([]);
    expect(dropped.map((entry) => entry.reason)).toEqual([
      'too_few_pieces',
      'too_few_pieces',
      'too_few_pieces',
    ]);
  });

  it('reports the unknown garment rather than the size when both apply', () => {
    const { dropped } = toSuggestions([{ name: 'Ghost', itemIds: ['ghost-1'], rationale: 'r' }], options);
    expect(dropped).toEqual([{ name: 'Ghost', reason: 'unknown_garment' }]);
  });

  it('counts a repeated id once and keeps the first order', () => {
    const { suggestions } = toSuggestions(
      [{ name: 'Repeat', itemIds: [jeans, tee, jeans], rationale: 'r' }],
      options,
    );
    expect(suggestions[0]?.itemIds).toEqual([jeans, tee]);
  });

  it('drops repeats of an earlier outfit and of excluded keys, whatever the order of the ids', () => {
    const { suggestions, dropped } = toSuggestions(
      [
        { name: 'First', itemIds: [tee, jeans], rationale: 'r' },
        { name: 'Same set', itemIds: [jeans, tee], rationale: 'r' },
        { name: 'Shown already', itemIds: [chinos, blazer], rationale: 'r' },
      ],
      { ...options, excludeKeys: [outfitKey([blazer, chinos])] },
    );
    expect(suggestions.map((entry) => entry.name)).toEqual(['First']);
    expect(dropped).toEqual([
      { name: 'Same set', reason: 'duplicate' },
      { name: 'Shown already', reason: 'duplicate' },
    ]);
  });

  it('validates against the garments it is given, not against anything else', () => {
    const withoutJeans = wardrobe.filter((garment) => garment.id !== jeans);
    const { suggestions, dropped } = toSuggestions(
      [{ name: 'Tee and jeans', itemIds: [tee, jeans], rationale: 'r' }],
      {
        ...options,
        garments: withoutJeans,
      },
    );
    expect(suggestions).toEqual([]);
    expect(dropped[0]?.reason).toBe('unknown_garment');
  });

  it('scores the same outfit the same whatever its source', () => {
    const cards = [{ name: 'Tee and jeans', itemIds: [tee, jeans], rationale: 'r' }];
    const fromServer = toSuggestions(cards, options).suggestions[0];
    const fromDevice = toSuggestions(cards, { ...options, source: 'engine' }).suggestions[0];
    expect(fromServer?.score).toEqual(fromDevice?.score);
    expect(fromDevice?.source).toBe('engine');
  });

  it('handles an empty answer', () => {
    expect(toSuggestions([], options)).toEqual({ suggestions: [], dropped: [] });
  });
});

describe('canSaveOutfit', () => {
  it('needs two distinct pieces', () => {
    expect(canSaveOutfit([tee, jeans])).toBe(true);
    expect(canSaveOutfit([tee])).toBe(false);
    expect(canSaveOutfit([tee, tee])).toBe(false);
    expect(canSaveOutfit([])).toBe(false);
  });
});

describe('buildGenerateRequest', () => {
  const base = {
    garments: wardrobe,
    wearLogs: [] as WearLog[],
    profile: DEFAULT_STYLE_PROFILE,
    context,
    today: FIXTURE_TODAY,
    count: 3,
  };

  it('builds a request the wire schema accepts', () => {
    const request = buildGenerateRequest(base);
    expect(request).not.toBeNull();
    expect(GenerateOutfitsRequestSchema.safeParse(request).success).toBe(true);
    expect(request?.garments).toHaveLength(wardrobe.length);
    expect(request?.count).toBe(3);
    expect(request?.mustIncludeIds).toEqual([]);
    expect(request?.avoidItemSets).toEqual([]);
  });

  it('sends the forecast without the name of the place', () => {
    const request = buildGenerateRequest(base);
    expect(request?.context.weather?.locationName).toBeNull();
    expect(request?.context.weather?.temperatureC).toBe(14);
    expect(JSON.stringify(request)).not.toContain('Lisbon');
  });

  it('sends attributes and usage only: no photos, prices, brands or notes', () => {
    const personal = wardrobe.map((garment, index) =>
      index === 0
        ? {
            ...garment,
            imageRef: 'file:///secret/photo.jpg',
            brand: 'SecretBrand',
            price: 1234,
            notes: 'secret note',
            purchasedOn: '2024-02-03',
          }
        : garment,
    );
    const body = JSON.stringify(buildGenerateRequest({ ...base, garments: personal }));
    for (const secret of ['secret/photo', 'SecretBrand', '1234', 'secret note', '2024-02-03']) {
      expect(body).not.toContain(secret);
    }
  });

  it('leaves out pieces that are archived or in the laundry, and required ids that go with them', () => {
    const garments = wardrobe.map((garment) =>
      garment.id === jeans
        ? { ...garment, inLaundry: true }
        : garment.id === blazer
          ? { ...garment, archived: true }
          : garment,
    );
    const mustIncludeIds = [tee, jeans, blazer, 'ghost-1'];
    const request = buildGenerateRequest({ ...base, garments, mustIncludeIds });
    if (!request) throw new Error('expected a request');
    expect(request.garments.map((garment) => garment.id)).not.toContain(jeans);
    expect(request.garments.map((garment) => garment.id)).not.toContain(blazer);
    expect(request.mustIncludeIds).toEqual([tee]);
    expect(unavailableMustIncludeIds(mustIncludeIds, request)).toEqual([jeans, blazer, 'ghost-1']);
  });

  it('stays inside the contract limits', () => {
    const shownItemSets = Array.from({ length: 30 }, (_, index) => [`a${index}`, `b${index}`]);
    const request = buildGenerateRequest({
      ...base,
      count: 40,
      mustIncludeIds: [tee, jeans, blazer, chinos, id('Camel wool coat'), tee],
      shownItemSets: [...shownItemSets, [], Array.from({ length: 11 }, (_, index) => `x${index}`)],
    });
    if (!request) throw new Error('expected a request');
    expect(GenerateOutfitsRequestSchema.safeParse(request).success).toBe(true);
    expect(request.count).toBe(6);
    expect(request.mustIncludeIds).toEqual([tee, jeans, blazer, chinos]);
    expect(request.avoidItemSets).toHaveLength(20);
    // The most recent sets are the ones kept.
    expect(request.avoidItemSets[19]).toEqual(['a29', 'b29']);
    expect(buildGenerateRequest({ ...base, count: 0 })?.count).toBe(1);
    expect(buildGenerateRequest({ ...base, count: Number.NaN })?.count).toBe(1);
  });

  it('is null when fewer than two pieces could be sent', () => {
    expect(buildGenerateRequest({ ...base, garments: [] })).toBeNull();
    expect(buildGenerateRequest({ ...base, garments: wardrobe.slice(0, 1) })).toBeNull();
    const allInLaundry = wardrobe.map((garment) => ({ ...garment, inLaundry: true }));
    expect(buildGenerateRequest({ ...base, garments: allInLaundry })).toBeNull();
  });

  it('sends no profile when there is none', () => {
    expect(buildGenerateRequest({ ...base, profile: null })?.profile).toBeNull();
  });
});

describe('pages of engine suggestions', () => {
  const page: SuggestionPageInput = {
    garments: wardrobe,
    context,
    profile: DEFAULT_STYLE_PROFILE,
    wearLogs: [],
    count: 3,
    mustIncludeIds: [],
    round: 0,
    shownItemSets: [],
  };

  it('gives the same first page as the engine does by default, every time', () => {
    const first = engineSuggestionPage(page);
    expect(first).toHaveLength(3);
    expect(first.map((entry) => entry.key)).toEqual(
      generateOutfits({
        garments: wardrobe,
        context,
        profile: DEFAULT_STYLE_PROFILE,
        wearLogs: [],
        count: 3,
      }).map((entry) => entry.key),
    );
    expect(engineSuggestionPage({ ...page })).toEqual(first);
    expect(first.every((entry) => entry.source === 'engine')).toBe(true);
  });

  it('changes with the day and the occasion', () => {
    const keys = (input: SuggestionPageInput): string =>
      engineSuggestionPage(input)
        .map((entry) => entry.key)
        .join(' / ');
    expect(keys({ ...page, context: { ...context, occasion: 'formal' } })).not.toBe(keys(page));
  });

  it('keeps required pieces in every outfit', () => {
    const outfits = engineSuggestionPage({ ...page, mustIncludeIds: [blazer] });
    expect(outfits.length).toBeGreaterThan(0);
    expect(outfits.every((entry) => entry.itemIds.includes(blazer))).toBe(true);
  });

  it('shows different outfits on the next page and never repeats one', () => {
    const first = engineSuggestionPage(page);
    const next = nextSuggestionPage(page, first);
    expect(next.result).toBe('different');
    expect(next.round).toBe(1);
    expect(next.shownItemSets).toEqual(first.map((entry) => entry.itemIds));

    const second = engineSuggestionPage({ ...page, round: next.round, shownItemSets: next.shownItemSets });
    expect(second.length).toBeGreaterThan(0);
    const seen = new Set(first.map((entry) => entry.key));
    for (const entry of second) expect(seen.has(entry.key)).toBe(false);
  });

  it('counts server outfits on screen as shown', () => {
    const [serverOutfit] = toSuggestions([{ name: 'Server', itemIds: [tee, jeans], rationale: 'r' }], {
      garments: wardrobe,
      context,
      source: 'ai',
    }).suggestions;
    if (!serverOutfit) throw new Error('expected a server suggestion');
    const next = nextSuggestionPage(page, [serverOutfit]);
    expect(next.shownItemSets).toEqual([[tee, jeans]]);
    const after = engineSuggestionPage({ ...page, round: next.round, shownItemSets: next.shownItemSets });
    expect(after.map((entry) => entry.key)).not.toContain(outfitKey([tee, jeans]));
  });

  it('says there is nothing else when the first page is all the wardrobe makes', () => {
    const tiny = wardrobe.filter((garment) => garment.id === tee || garment.id === jeans);
    const input = { ...page, garments: tiny };
    const first = engineSuggestionPage(input);
    expect(first).toHaveLength(1);
    expect(nextSuggestionPage(input, first)).toEqual({ result: 'nothing_else', round: 0, shownItemSets: [] });
  });

  it('starts over once every combination has been shown', () => {
    const small = wardrobe.filter((garment) => [tee, jeans, chinos].includes(garment.id));
    let input: SuggestionPageInput = { ...page, garments: small, count: 1 };
    let current = engineSuggestionPage(input);
    const results: string[] = [];
    for (let step = 0; step < 6 && results[results.length - 1] !== 'started_over'; step += 1) {
      const next = nextSuggestionPage(input, current);
      results.push(next.result);
      input = { ...input, round: next.round, shownItemSets: next.shownItemSets };
      current = engineSuggestionPage(input);
    }
    expect(results[0]).toBe('different');
    expect(results[results.length - 1]).toBe('started_over');
    expect(input.round).toBe(0);
    expect(input.shownItemSets).toEqual([]);
    expect(current).toEqual(engineSuggestionPage({ ...page, garments: small, count: 1 }));
  });

  it('has words only where the outfits do not speak for themselves', () => {
    expect(SHOW_DIFFERENT_MESSAGES.different).toBeNull();
    expect(SHOW_DIFFERENT_MESSAGES.started_over).toBeTruthy();
    expect(SHOW_DIFFERENT_MESSAGES.nothing_else).toBeTruthy();
  });
});
