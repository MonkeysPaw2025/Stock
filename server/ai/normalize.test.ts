import { describe, expect, it } from 'vitest';

import {
  AnalyzeGarmentsResponseSchema,
  ColorAnalysisResponseSchema,
  MAX_DETECTED_GARMENTS,
  OutfitBattleResponseSchema,
  OutfitCheckResponseSchema,
  ShopAdviceResponseSchema,
  StylistChatResponseSchema,
  type GenerateOutfitsRequest,
} from '../../src/shared/api';
import { GarmentAttributesSchema } from '../../src/shared/domain';
import { AiBadOutputError } from '../errors';
import { WARDROBE } from '../testSupport';
import {
  guardAnalysis,
  guardChat,
  guardColorAnalysis,
  guardGeneratedOutfits,
  guardOutfitBattle,
  guardOutfitCheck,
  guardShopAdvice,
} from './guard';
import {
  isFlaggedUnusable,
  normalizeAnalysis,
  normalizeAttributes,
  normalizeBox,
  normalizeChat,
  normalizeColorAnalysis,
  normalizeGeneratedOutfits,
  normalizeOutfitBattle,
  normalizeOutfitCheck,
  normalizeShopAdvice,
} from './normalize';

/** A model-shaped garment: no category, loose values. */
const modelGarment = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  name: 'Navy striped long-sleeve',
  subcategory: 'longsleeve',
  colors: [
    { hex: '#1b2a49', name: 'Navy' },
    { hex: '#fafafa', name: 'White' },
  ],
  pattern: 'striped',
  material: 'cotton',
  formality: 2,
  warmth: 2,
  seasons: ['spring', 'autumn'],
  waterproof: false,
  fit: 'regular',
  ...overrides,
});

const IMAGE = { width: 1000, height: 800 };

const badOutput = (reason: string) =>
  expect.objectContaining({ name: 'AiBadOutputError', reason }) as unknown as AiBadOutputError;

describe('normalizeAttributes', () => {
  it('produces contract-valid attributes, with the category derived from the subcategory', () => {
    const attributes = normalizeAttributes(modelGarment());
    expect(attributes).toMatchObject({ category: 'top', subcategory: 'longsleeve' });
    expect(attributes?.colors).toEqual([
      { hex: '#1B2A49', name: 'Navy' },
      { hex: '#FAFAFA', name: 'White' },
    ]);
    expect(GarmentAttributesSchema.safeParse(attributes).success).toBe(true);
  });

  it('rounds and clamps levels to integers 1 to 5', () => {
    expect(normalizeAttributes(modelGarment({ formality: 7, warmth: 0.2 }))).toMatchObject({
      formality: 5,
      warmth: 1,
    });
    expect(normalizeAttributes(modelGarment({ formality: 3.6, warmth: '4' }))).toMatchObject({
      formality: 4,
      warmth: 4,
    });
  });

  it('drops a garment whose subcategory is a property name of every object, instead of crashing', () => {
    // Regression: "constructor" matched Object.prototype through the alias table and the lookup
    // that followed threw a TypeError (a 500 where an unusable garment should just be skipped).
    expect(normalizeAttributes(modelGarment({ subcategory: 'constructor' }))).toBeNull();
    const attributes = normalizeAttributes(
      modelGarment({
        pattern: 'constructor',
        material: 'constructor',
        fit: 'constructor',
        seasons: ['constructor'],
      }),
    );
    expect(attributes).toMatchObject({ pattern: 'other', material: 'other', fit: 'regular' });
    expect(GarmentAttributesSchema.safeParse(attributes).success).toBe(true);
  });

  it('falls back to the subcategory default when a level is not a number', () => {
    // A coat defaults to warmth 5, formality 4.
    expect(
      normalizeAttributes(modelGarment({ subcategory: 'coat', formality: 'smart', warmth: null })),
    ).toMatchObject({
      formality: 4,
      warmth: 5,
    });
  });

  it('maps near-miss enum values to the vocabulary where the meaning is the same', () => {
    expect(
      normalizeAttributes(
        modelGarment({
          subcategory: 'Dress Shoes',
          pattern: 'Plaid',
          material: 'Polyester',
          fit: 'Loose',
          seasons: ['Fall', 'WINTER'],
        }),
      ),
    ).toMatchObject({
      category: 'shoes',
      subcategory: 'dress_shoes',
      pattern: 'checked',
      material: 'synthetic',
      fit: 'relaxed',
      seasons: ['autumn', 'winter'],
    });
    expect(normalizeAttributes(modelGarment({ subcategory: 'trainers' }))?.subcategory).toBe('sneakers');
  });

  it('uses "other" for an unknown pattern or material, and drops unknown seasons', () => {
    expect(
      normalizeAttributes(
        modelGarment({
          pattern: 'paisley',
          material: 'unobtainium',
          seasons: ['monsoon', 'summer', 'summer'],
        }),
      ),
    ).toMatchObject({ pattern: 'other', material: 'other', seasons: ['summer'] });
  });

  it('treats no usable season as "any season"', () => {
    expect(normalizeAttributes(modelGarment({ seasons: [] }))?.seasons).toEqual([
      'spring',
      'summer',
      'autumn',
      'winter',
    ]);
  });

  it('cannot salvage a garment with an unknown subcategory or no valid colour', () => {
    expect(normalizeAttributes(modelGarment({ subcategory: 'spacesuit' }))).toBeNull();
    expect(
      normalizeAttributes(modelGarment({ colors: [{ hex: 'transparent', name: 'see-through' }] })),
    ).toBeNull();
    expect(normalizeAttributes(modelGarment({ colors: [] }))).toBeNull();
    expect(normalizeAttributes('a tee')).toBeNull();
  });

  it('keeps at most three colours and rebuilds a missing name from the attributes', () => {
    const attributes = normalizeAttributes(
      modelGarment({
        name: '',
        subcategory: 'jeans',
        colors: ['#111111', '#222222', '#333333', '#444444'].map((hex) => ({ hex, name: '' })),
      }),
    );
    expect(attributes?.colors).toHaveLength(3);
    expect(attributes?.name).toBe('Black jeans');
  });

  it('cuts an over-long name to the contract limit', () => {
    const attributes = normalizeAttributes(modelGarment({ name: 'Very '.repeat(40) }));
    expect(attributes?.name.length).toBeLessThanOrEqual(80);
    expect(GarmentAttributesSchema.safeParse(attributes).success).toBe(true);
  });
});

describe('normalizeBox', () => {
  it('converts pixels to fractions of the image', () => {
    expect(normalizeBox({ left: 100, top: 80, right: 600, bottom: 480 }, 1000, 800)).toEqual({
      x: 0.1,
      y: 0.1,
      width: 0.5,
      height: 0.5,
    });
  });

  it('clamps boxes that spill over the image and fixes swapped corners', () => {
    expect(normalizeBox({ left: -50, top: -10, right: 1200, bottom: 900 }, 1000, 800)).toEqual({
      x: 0,
      y: 0,
      width: 1,
      height: 1,
    });
    expect(normalizeBox({ left: 600, top: 480, right: 100, bottom: 80 }, 1000, 800)).toEqual({
      x: 0.1,
      y: 0.1,
      width: 0.5,
      height: 0.5,
    });
  });

  it('keeps x + width and y + height inside the image', () => {
    const box = normalizeBox({ left: 333, top: 111, right: 997, bottom: 799 }, 1000, 800);
    expect(box).not.toBeNull();
    if (box !== null) {
      expect(box.x + box.width).toBeLessThanOrEqual(1.0001);
      expect(box.y + box.height).toBeLessThanOrEqual(1.0001);
    }
  });

  it('returns null for missing, malformed or degenerate boxes', () => {
    expect(normalizeBox(null, 1000, 800)).toBeNull();
    expect(normalizeBox({ left: 1, top: 2, right: 3 }, 1000, 800)).toBeNull();
    expect(normalizeBox({ left: 'a', top: 0, right: 10, bottom: 10 }, 1000, 800)).toBeNull();
    expect(normalizeBox({ left: 100, top: 100, right: 105, bottom: 500 }, 1000, 800)).toBeNull();
    expect(normalizeBox({ left: 2000, top: 2000, right: 3000, bottom: 3000 }, 1000, 800)).toBeNull();
    expect(normalizeBox({ left: 0, top: 0, right: 10, bottom: 10 }, 0, 0)).toBeNull();
  });
});

describe('garment analysis', () => {
  it('normalises each garment and passes the strict schema', () => {
    const response = guardAnalysis(
      normalizeAnalysis(
        {
          garments: [
            { ...modelGarment(), box: { left: 100, top: 80, right: 600, bottom: 480 }, confidence: 1.4 },
            { ...modelGarment({ subcategory: 'spacesuit' }), box: null, confidence: 0.9 },
            { ...modelGarment({ subcategory: 'jeans' }), box: null, confidence: '0.5' },
          ],
          note: null,
        },
        IMAGE,
      ),
    );
    expect(response.garments).toHaveLength(2);
    expect(response.garments[0]).toMatchObject({
      box: { x: 0.1, y: 0.1, width: 0.5, height: 0.5 },
      confidence: 1,
    });
    expect(response.garments[1]).toMatchObject({
      attributes: { category: 'bottom' },
      box: null,
      confidence: 0.5,
    });
    expect(response.note).toBeNull();
  });

  it('caps the list at the contract maximum', () => {
    const many = Array.from({ length: 30 }, () => ({ ...modelGarment(), box: null, confidence: 0.8 }));
    expect(guardAnalysis(normalizeAnalysis({ garments: many, note: null }, IMAGE)).garments).toHaveLength(
      MAX_DETECTED_GARMENTS,
    );
  });

  it('returns an empty list with a note for a photo with no clothing', () => {
    expect(
      guardAnalysis(normalizeAnalysis({ garments: [], note: '  No clothing visible.  ' }, IMAGE)),
    ).toEqual({
      garments: [],
      note: 'No clothing visible.',
    });
    // A note is always present when nothing was found, even if the model left it out.
    expect(guardAnalysis(normalizeAnalysis({ garments: [], note: null }, IMAGE)).note).toMatch(
      /no clothing/i,
    );
    expect(guardAnalysis(normalizeAnalysis('nonsense', IMAGE)).garments).toEqual([]);
  });

  it('survives the guard a second time unchanged', () => {
    const once = guardAnalysis(
      normalizeAnalysis({ garments: [{ ...modelGarment(), box: null, confidence: 0.7 }], note: null }, IMAGE),
    );
    expect(guardAnalysis(once)).toEqual(once);
    expect(AnalyzeGarmentsResponseSchema.parse(once)).toEqual(once);
  });
});

describe('generated outfits', () => {
  const request: GenerateOutfitsRequest = {
    garments: [...WARDROBE],
    context: { occasion: 'everyday', weather: null, date: '2026-12-15' },
    profile: null,
    count: 2,
    mustIncludeIds: ['jeans'],
    avoidItemSets: [['tee', 'jeans']],
  };

  it('applies every request-bound rule and the requested count', () => {
    const reply = {
      outfits: [
        { name: 'Seen before', itemIds: ['jeans', 'tee'], rationale: 'Already shown.' },
        { name: 'No jeans', itemIds: ['tee', 'chinos'], rationale: 'Missing the required piece.' },
        { name: 'Ghost', itemIds: ['jeans', 'ghost', 'shirt'], rationale: 'One id is invented.' },
        { name: 'Two bottoms', itemIds: ['jeans', 'chinos', 'tee'], rationale: 'Impossible.' },
        { name: 'Smart', itemIds: ['shirt', 'jeans', 'blazer', 'loafers'], rationale: 'Sharp but relaxed.' },
        { name: 'Third valid', itemIds: ['tee', 'jeans', 'sneakers'], rationale: 'Over the count.' },
      ],
    };
    const response = guardGeneratedOutfits(normalizeGeneratedOutfits(reply, request), request);
    expect(response.outfits.map((outfit) => outfit.itemIds)).toEqual([
      ['jeans', 'shirt'],
      ['shirt', 'jeans', 'blazer', 'loafers'],
    ]);
  });

  it('is ai_bad_output when nothing valid remains', () => {
    const reply = {
      outfits: [{ name: 'Ghost', itemIds: ['ghost-1', 'ghost-2'], rationale: 'All invented.' }],
    };
    expect(() => guardGeneratedOutfits(normalizeGeneratedOutfits(reply, request), request)).toThrow(
      badOutput('empty'),
    );
    expect(() => guardGeneratedOutfits(normalizeGeneratedOutfits({}, request), request)).toThrow(
      badOutput('empty'),
    );
  });

  it('skips entries that are not outfit-shaped instead of failing the whole reply', () => {
    const reply = {
      outfits: [
        'tee and jeans',
        null,
        { name: 'Ok', itemIds: ['shirt', 'jeans', 7], rationale: 'Fine.' },
        { itemIds: 'jeans' },
      ],
    };
    expect(guardGeneratedOutfits(normalizeGeneratedOutfits(reply, request), request).outfits).toEqual([
      { name: 'Ok', itemIds: ['shirt', 'jeans'], rationale: 'Fine.' },
    ]);
  });
});

describe('outfit check', () => {
  const reply = {
    photoUsable: true,
    score: 131.2,
    verdict: 'Almost',
    headline: '  Nearly\nthere  ',
    categories: [
      { key: 'color', score: 80.4, comment: 'Navy and white sit well together.' },
      { key: 'colour', score: 10, comment: 'A second entry for the same key.' },
      { key: 'fit', score: -5, comment: 'The sleeves run long.' },
      { key: 'vibes', score: 50, comment: 'Not a category.' },
      { key: 'texture', score: 60, comment: '   ' },
    ],
    strengths: ['Clean palette', '', 'Good shoes', 'Nice belt', 'Tidy hem', 'One too many'],
    suggestions: ['Hem the trousers'],
  };

  it('clamps scores, matches enums, dedupes categories and caps lists', () => {
    const response = guardOutfitCheck(normalizeOutfitCheck(reply));
    expect(response).toMatchObject({ score: 100, verdict: 'almost', headline: 'Nearly there' });
    expect(response.categories).toEqual([
      { key: 'color', score: 80, comment: 'Navy and white sit well together.' },
      { key: 'fit', score: 0, comment: 'The sleeves run long.' },
    ]);
    expect(response.strengths).toEqual(['Clean palette', 'Good shoes', 'Nice belt', 'Tidy hem']);
    expect(OutfitCheckResponseSchema.parse(response)).toEqual(response);
  });

  it('is ai_bad_output when a required part cannot be repaired', () => {
    expect(() => guardOutfitCheck(normalizeOutfitCheck({ ...reply, verdict: 'maybe' }))).toThrow(
      badOutput('invalid_shape'),
    );
    expect(() => guardOutfitCheck(normalizeOutfitCheck({ ...reply, categories: [] }))).toThrow(
      badOutput('invalid_shape'),
    );
    expect(() => guardOutfitCheck(normalizeOutfitCheck({ ...reply, headline: '' }))).toThrow(
      badOutput('invalid_shape'),
    );
    expect(() => guardOutfitCheck(normalizeOutfitCheck({ ...reply, score: 'great' }))).toThrow(
      badOutput('invalid_shape'),
    );
    expect(() => guardOutfitCheck(normalizeOutfitCheck(null))).toThrow(AiBadOutputError);
  });

  it('reads the unusable-photo flag only when it is explicitly false', () => {
    expect(isFlaggedUnusable({ photoUsable: false }, 'photoUsable')).toBe(true);
    expect(isFlaggedUnusable({ photoUsable: 'false' }, 'photoUsable')).toBe(true);
    expect(isFlaggedUnusable({ photoUsable: true }, 'photoUsable')).toBe(false);
    expect(isFlaggedUnusable({}, 'photoUsable')).toBe(false);
    expect(isFlaggedUnusable(null, 'photosUsable')).toBe(false);
  });
});

describe('outfit battle', () => {
  it('normalises scores and text', () => {
    const response = guardOutfitBattle(
      normalizeOutfitBattle({
        winner: 'B',
        scoreA: 61.5,
        scoreB: 300,
        headline: 'B by a sock',
        commentA: 'x'.repeat(500),
        commentB: 'Tidy.',
        deciding: 'The socks.',
      }),
    );
    expect(response).toMatchObject({ winner: 'b', scoreA: 62, scoreB: 100 });
    expect(response.commentA.length).toBeLessThanOrEqual(280);
    expect(OutfitBattleResponseSchema.parse(response)).toEqual(response);
  });

  it('is ai_bad_output without a winner', () => {
    expect(() => guardOutfitBattle(normalizeOutfitBattle({ winner: 'both' }))).toThrow(
      badOutput('invalid_shape'),
    );
  });
});

describe('colour analysis', () => {
  const colors = (count: number) =>
    Array.from({ length: count }, (_, index) => ({
      hex: `#${(index + 1).toString(16).padStart(2, '0')}aabb`,
      name: `Colour ${index}`,
    }));

  it('upper-cases hex values, drops invalid colours and caps the lists', () => {
    const response = guardColorAnalysis(
      normalizeColorAnalysis({
        photoUsable: true,
        season: 'Deep Winter',
        undertone: 'cool',
        depth: 'deep',
        chroma: 'clear',
        palette: [...colors(20), { hex: 'not-a-colour', name: 'Broken' }],
        avoid: colors(12),
        summary: 'Cool, clear colours tend to work best.',
      }),
    );
    expect(response.season).toBe('deep_winter');
    expect(response.palette).toHaveLength(16);
    expect(response.avoid).toHaveLength(8);
    for (const color of [...response.palette, ...response.avoid]) expect(color.hex).toMatch(/^#[0-9A-F]{6}$/);
    expect(ColorAnalysisResponseSchema.parse(response)).toEqual(response);
  });

  it('is ai_bad_output when fewer than four valid palette colours remain', () => {
    const reply = {
      season: 'true_summer',
      undertone: 'cool',
      depth: 'light',
      chroma: 'soft',
      avoid: [],
      summary: 'ok',
    };
    expect(() => guardColorAnalysis(normalizeColorAnalysis({ ...reply, palette: colors(3) }))).toThrow(
      badOutput('invalid_shape'),
    );
    expect(() =>
      guardColorAnalysis(normalizeColorAnalysis({ ...reply, palette: colors(5), season: 'monsoon' })),
    ).toThrow(badOutput('invalid_shape'));
  });
});

describe('purchase advice', () => {
  const request = { garments: [...WARDROBE] };
  const reply = {
    photoUsable: true,
    candidate: modelGarment({ subcategory: 'jacket', name: 'Olive field jacket' }),
    verdict: 'Buy',
    headline: 'Fills a gap',
    reasons: ['No casual jacket yet.', '', 'Pairs with the jeans.'],
    pairsWithIds: ['tee', 'ghost', 'jeans', 'tee'],
    duplicateIds: ['made-up'],
  };

  it('keeps only ids from the request and validates the candidate', () => {
    const response = guardShopAdvice(normalizeShopAdvice(reply, request), request);
    expect(response).toMatchObject({
      verdict: 'buy',
      candidate: { category: 'outerwear', subcategory: 'jacket' },
      reasons: ['No casual jacket yet.', 'Pairs with the jeans.'],
      pairsWithIds: ['tee', 'jeans'],
      duplicateIds: [],
    });
    expect(ShopAdviceResponseSchema.parse(response)).toEqual(response);
    expect(guardShopAdvice(response, request)).toEqual(response);
  });

  it('is ai_bad_output when the candidate cannot be described or no reason is given', () => {
    expect(() =>
      guardShopAdvice(
        normalizeShopAdvice({ ...reply, candidate: modelGarment({ subcategory: 'spacesuit' }) }, request),
        request,
      ),
    ).toThrow(badOutput('invalid_shape'));
    expect(() => guardShopAdvice(normalizeShopAdvice({ ...reply, reasons: [] }, request), request)).toThrow(
      badOutput('invalid_shape'),
    );
  });

  it('fixes a category that disagrees with the subcategory, whatever the source', () => {
    const response = guardShopAdvice(normalizeShopAdvice(reply, request), request);
    const inconsistent = { ...response, candidate: { ...response.candidate, category: 'shoes' as const } };
    expect(guardShopAdvice(inconsistent, request).candidate.category).toBe('outerwear');
  });
});

describe('stylist chat', () => {
  const request = { garments: [...WARDROBE] };

  it('keeps the reply and drops only the outfit cards that break a rule', () => {
    const response = guardChat(
      normalizeChat(
        {
          reply: '  Go with the tee and jeans.\n\nLoafers dress it up.  ',
          outfits: [
            { name: 'Easy', itemIds: ['tee', 'jeans', 'loafers'], rationale: 'Relaxed.' },
            { name: 'Invented', itemIds: ['ghost', 'tee'], rationale: 'Half made up.' },
            { name: 'Clash', itemIds: ['jeans', 'chinos'], rationale: 'Two bottoms.' },
          ],
        },
        request,
      ),
      request,
    );
    expect(response.reply).toBe('Go with the tee and jeans.\n\nLoafers dress it up.');
    expect(response.outfits).toEqual([
      { name: 'Easy', itemIds: ['tee', 'jeans', 'loafers'], rationale: 'Relaxed.' },
    ]);
    expect(StylistChatResponseSchema.parse(response)).toEqual(response);
  });

  it('allows a reply with no outfits, caps cards at four and the reply at the contract length', () => {
    expect(
      guardChat(normalizeChat({ reply: 'I can only help with clothes.', outfits: [] }, request), request)
        .outfits,
    ).toEqual([]);

    const pairs = [
      ['tee', 'jeans'],
      ['tee', 'chinos'],
      ['shirt', 'jeans'],
      ['shirt', 'chinos'],
      ['cardigan', 'jeans'],
    ];
    const long = normalizeChat(
      {
        reply: 'word '.repeat(3000),
        outfits: pairs.map((itemIds, index) => ({ name: `Look ${index}`, itemIds, rationale: 'Fine.' })),
      },
      request,
    );
    const response = guardChat(long, request);
    expect(response.outfits).toHaveLength(4);
    expect(response.reply.length).toBeLessThanOrEqual(6000);
  });

  it('is ai_bad_output when there is no reply text', () => {
    expect(() => guardChat(normalizeChat({ reply: '   ', outfits: [] }, request), request)).toThrow(
      badOutput('invalid_shape'),
    );
    expect(() => guardChat(normalizeChat({ outfits: [] }, request), request)).toThrow(
      badOutput('invalid_shape'),
    );
  });
});
