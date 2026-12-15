import { describe, expect, it } from 'vitest';

import { OutfitScoreSchema, type Garment, type OutfitContext } from '@/shared/domain';
import { OCCASIONS } from '@/shared/taxonomy';

import { paletteFor } from './colorQuiz';
import {
  INCOMPLETE_OUTFIT_CAP,
  NEUTRAL_WEATHER_SCORE,
  SCORE_WEIGHTS,
  VERDICT_THRESHOLDS,
  WEAKEST_LINK_SHARE,
  scoreOutfit,
  verdictFor,
} from './score';
import {
  demoWardrobe,
  makeAttributes,
  makeContext,
  makeGarment,
  makeProfile,
  makeWeather,
  pick,
  rainyWeather,
} from './testFixtures';

const wardrobe = demoWardrobe();
const outfit = (...names: string[]): Garment[] => pick(wardrobe, ...names);
const score = (items: Garment[], context: OutfitContext) => scoreOutfit(items, context);

const mild = makeContext('everyday', makeWeather(18));
const basics = outfit('White crew tee', 'Dark indigo jeans', 'White leather sneakers');

describe('score shape', () => {
  it('always satisfies the outfit score schema', () => {
    const outfits = [
      basics,
      outfit('White crew tee'),
      outfit(
        'Charcoal hoodie',
        'Navy tailored trousers',
        'Black oxfords',
        'Khaki shorts',
        'Black running shoes',
      ),
      [],
      wardrobe.slice(0, 10),
    ];
    const weathers = [null, makeWeather(-5), makeWeather(31), rainyWeather(10)];
    for (const items of outfits) {
      for (const occasion of OCCASIONS) {
        for (const weather of weathers) {
          const result = score(items, makeContext(occasion, weather));
          expect(() => OutfitScoreSchema.parse(result)).not.toThrow();
          for (const value of [
            result.total,
            result.color,
            result.formality,
            result.weather,
            result.cohesion,
          ]) {
            expect(Number.isInteger(value)).toBe(true);
          }
          expect(result.verdict).toBe(verdictFor(result.total));
          expect(result.notes.length).toBeLessThanOrEqual(6);
        }
      }
    }
  });

  it('maps totals to verdicts at the documented thresholds', () => {
    expect(verdictFor(100)).toBe('great');
    expect(verdictFor(VERDICT_THRESHOLDS.great)).toBe('great');
    expect(verdictFor(VERDICT_THRESHOLDS.great - 1)).toBe('good');
    expect(verdictFor(VERDICT_THRESHOLDS.good)).toBe('good');
    expect(verdictFor(VERDICT_THRESHOLDS.good - 1)).toBe('fair');
    expect(verdictFor(VERDICT_THRESHOLDS.fair)).toBe('fair');
    expect(verdictFor(VERDICT_THRESHOLDS.fair - 1)).toBe('off');
    expect(verdictFor(0)).toBe('off');
  });

  it('blends sub-scores as documented', () => {
    const result = score(
      outfit('Charcoal hoodie', 'Beige chinos', 'Brown penny loafers'),
      makeContext('work', rainyWeather(11)),
    );
    const parts = [
      [SCORE_WEIGHTS.color, result.color],
      [SCORE_WEIGHTS.formality, result.formality],
      [SCORE_WEIGHTS.weather, result.weather],
      [SCORE_WEIGHTS.cohesion, result.cohesion],
    ] as const;
    const mean = parts.reduce((sum, [weight, value]) => sum + weight * value, 0);
    const weakest = Math.min(...parts.map(([, value]) => value));
    // Sub-scores are rounded for display, so allow a point of drift.
    expect(
      Math.abs(result.total - ((1 - WEAKEST_LINK_SHARE) * mean + WEAKEST_LINK_SHARE * weakest)),
    ).toBeLessThanOrEqual(1);
    expect(Object.values(SCORE_WEIGHTS).reduce((sum, weight) => sum + weight, 0)).toBeCloseTo(1, 10);
  });

  it('does not depend on the order of the items', () => {
    const items = outfit(
      'Camel wool coat',
      'Grey merino sweater',
      'Light blue Oxford shirt',
      'Charcoal wool trousers',
      'Brown suede chelsea boots',
    );
    const context = makeContext('work', makeWeather(4));
    const forward = score(items, context);
    const backward = score([...items].reverse(), context);
    expect(backward.total).toBe(forward.total);
    expect([backward.color, backward.formality, backward.weather, backward.cohesion]).toEqual([
      forward.color,
      forward.formality,
      forward.weather,
      forward.cohesion,
    ]);
  });

  it('writes specific notes that name pieces or colours', () => {
    const good = score(
      outfit('Olive polo', 'Beige chinos', 'Brown penny loafers'),
      makeContext('smart_casual', makeWeather(24)),
    );
    expect(good.notes.length).toBeGreaterThan(0);
    expect(good.notes.join(' ')).toMatch(/olive/i);
    const bad = score(
      outfit('White dress shirt', 'Navy tailored trousers', 'Navy blazer', 'Black running shoes'),
      makeContext('formal', makeWeather(18)),
    );
    expect(bad.notes.some((note) => note.includes('Black running shoes'))).toBe(true);
    for (const note of [...good.notes, ...bad.notes]) {
      expect(note.length).toBeLessThanOrEqual(160);
      expect(note).not.toContain('!');
      expect(note).not.toMatch(/undefined|NaN|null/);
    }
  });
});

describe('weather', () => {
  it('scores the same outfit higher in the rain with the rain shell than without', () => {
    for (const temperature of [9, 14, 19, 24]) {
      const context = makeContext('everyday', rainyWeather(temperature));
      const without = score(basics, context);
      const withShell = score([...basics, ...outfit('Navy rain shell')], context);
      expect(withShell.weather, `${temperature}`).toBeGreaterThan(without.weather);
      expect(withShell.total).toBeGreaterThan(without.total);
    }
    const dry = score(basics, makeContext('everyday', rainyWeather(14)));
    expect(dry.notes.join(' ')).toMatch(/no waterproof layer/);
  });

  it('prefers a coat to no coat when it is freezing', () => {
    const context = makeContext('everyday', makeWeather(-3));
    const base = outfit(
      'Black turtleneck',
      'Grey merino sweater',
      'Charcoal wool trousers',
      'Brown suede chelsea boots',
    );
    const without = score(base, context);
    const withCoat = score([...base, ...outfit('Camel wool coat')], context);
    expect(withCoat.weather).toBeGreaterThan(without.weather + 20);
    expect(withCoat.total).toBeGreaterThan(without.total);
    expect(without.notes.join(' ')).toMatch(/no coat or jacket/);
    expect(without.verdict).not.toBe('great');
  });

  it('prefers shorts and a tee to a sweater and coat when it is hot', () => {
    const context = makeContext('everyday', makeWeather(31));
    const light = score(outfit('White crew tee', 'Khaki shorts', 'White leather sneakers'), context);
    const heavy = score(
      outfit('Grey merino sweater', 'Dark indigo jeans', 'White leather sneakers', 'Camel wool coat'),
      context,
    );
    expect(light.weather).toBeGreaterThan(heavy.weather + 40);
    expect(light.total).toBeGreaterThan(heavy.total + 15);
    expect(heavy.notes.join(' ')).toMatch(/Camel wool coat/);
  });

  it('penalises suede, canvas and sandals in the wet', () => {
    const wet = makeContext('everyday', rainyWeather(16));
    const core = outfit('White crew tee', 'Dark indigo jeans', 'Navy rain shell');
    const leather = score([...core, ...outfit('White leather sneakers')], wet);
    const suede = score([...core, ...outfit('Brown suede chelsea boots')], wet);
    const canvas = score(
      [
        ...core,
        makeGarment(
          'canvas',
          makeAttributes('Canvas plimsolls', 'sneakers', '#FAFAFA', 'White', { material: 'canvas' }),
        ),
      ],
      wet,
    );
    const sandals = score(
      [
        ...core,
        makeGarment(
          'sandals',
          makeAttributes('Leather sandals', 'sandals', '#6B4226', 'Brown', { material: 'leather' }),
        ),
      ],
      wet,
    );
    expect(suede.weather).toBeLessThan(leather.weather);
    expect(canvas.weather).toBeLessThan(leather.weather);
    expect(sandals.weather).toBeLessThan(leather.weather);
    expect(suede.notes.join(' ')).toMatch(/suede/);
  });

  it('gives a neutral weather score, not a penalty, without a forecast', () => {
    const none = makeContext('everyday', null);
    const light = score(outfit('White crew tee', 'Khaki shorts', 'White leather sneakers'), none);
    const heavy = score(
      outfit('Grey merino sweater', 'Dark indigo jeans', 'Brown suede chelsea boots', 'Black puffer'),
      none,
    );
    expect(light.weather).toBe(NEUTRAL_WEATHER_SCORE);
    expect(heavy.weather).toBe(NEUTRAL_WEATHER_SCORE);
    // The neutral value is left out of the blend, so a strong outfit still reaches the top.
    expect(score(basics, none).total).toBeGreaterThanOrEqual(score(basics, mild).total);
    expect(score(basics, none).total).toBeGreaterThan(90);
  });

  it('scores a lounge day at room temperature, whatever the forecast', () => {
    const cosy = outfit('Charcoal hoodie', 'Black joggers', 'Black running shoes');
    for (const weather of [makeWeather(-6), rainyWeather(4), makeWeather(12, { condition: 'snow' })]) {
      const result = score(cosy, makeContext('lounge', weather));
      expect(result.weather).toBeGreaterThanOrEqual(90);
      expect(result.notes.join(' ')).not.toMatch(/coat|jacket|waterproof|rain|snow/i);
    }
    // The same outfit outdoors on that day is badly under-dressed.
    expect(score(cosy, makeContext('everyday', makeWeather(-6))).weather).toBeLessThan(50);
    // A heatwave still reaches indoors: a hoodie at 34 degrees is scored as a warm room.
    expect(score(cosy, makeContext('lounge', makeWeather(34))).weather).toBeLessThan(
      score(cosy, makeContext('lounge', makeWeather(10))).weather,
    );
    // A coat on the sofa is too much.
    expect(
      score([...cosy, ...outfit('Camel wool coat')], makeContext('lounge', makeWeather(-6))).weather,
    ).toBeLessThan(80);
  });

  it('flags pieces whose season tags do not fit the temperature', () => {
    const winterOnly = makeGarment(
      'w',
      makeAttributes('Fleece-lined trousers', 'trousers', '#36383D', 'Charcoal', {
        seasons: ['winter'],
        warmth: 3,
      }),
    );
    const allYear = makeGarment(
      'a',
      makeAttributes('Plain trousers', 'trousers', '#36383D', 'Charcoal', { warmth: 3 }),
    );
    const context = makeContext('work', makeWeather(23));
    const top = outfit('Light blue Oxford shirt', 'Brown penny loafers');
    expect(score([...top, winterOnly], context).weather).toBeLessThan(
      score([...top, allYear], context).weather,
    );
  });
});

describe('formality', () => {
  it('ranks the oxfords above running shoes for a formal occasion', () => {
    const context = makeContext('formal', makeWeather(18));
    const suit = outfit('White dress shirt', 'Navy tailored trousers', 'Navy blazer');
    const oxfords = score([...suit, ...outfit('Black oxfords')], context);
    const runners = score([...suit, ...outfit('Black running shoes')], context);
    expect(oxfords.formality).toBeGreaterThan(runners.formality + 30);
    expect(oxfords.total).toBeGreaterThan(runners.total);
    expect(oxfords.verdict).toBe('great');
  });

  it('scores the same outfit differently for different occasions', () => {
    const lounge = outfit('Charcoal hoodie', 'Black joggers', 'Black running shoes');
    const weather = makeWeather(16);
    expect(score(lounge, makeContext('lounge', weather)).formality).toBeGreaterThan(90);
    expect(score(lounge, makeContext('work', weather)).formality).toBeLessThan(40);
    expect(score(lounge, makeContext('formal', weather)).formality).toBeLessThan(
      score(lounge, makeContext('work', weather)).formality + 1,
    );
  });

  it('penalises a wide spread between pieces', () => {
    const context = makeContext('smart_casual', null);
    const even = score(outfit('Light blue Oxford shirt', 'Beige chinos', 'Brown penny loafers'), context);
    const spread = score(outfit('Charcoal hoodie', 'Navy tailored trousers', 'Black oxfords'), context);
    expect(spread.formality).toBeLessThan(even.formality - 30);
    expect(spread.notes.join(' ')).toMatch(/formality levels apart/);
  });

  it('wants practical pieces on an active day', () => {
    const context = makeContext('active', makeWeather(17));
    const kit = outfit('White crew tee', 'Black joggers');
    const trainers = score([...kit, ...outfit('Black running shoes')], context);
    const sandals = score(
      [
        ...kit,
        makeGarment(
          's',
          makeAttributes('Leather sandals', 'sandals', '#6B4226', 'Brown', { material: 'leather' }),
        ),
      ],
      context,
    );
    expect(trainers.formality).toBeGreaterThan(sandals.formality + 15);
    expect(sandals.notes.join(' ')).toMatch(/Leather sandals are not made for being active/);
    const jeans = score(outfit('White crew tee', 'Dark indigo jeans', 'Black running shoes'), context);
    expect(trainers.formality).toBeGreaterThan(jeans.formality);
    // The same sandals are fine for an everyday summer look.
    expect(
      score(
        [...kit, makeGarment('s', makeAttributes('Leather sandals', 'sandals', '#6B4226', 'Brown'))],
        makeContext('everyday', makeWeather(28)),
      ).notes.join(' '),
    ).not.toMatch(/active/);
  });

  it('does not punish a rain shell over office clothes in the rain', () => {
    const office = outfit(
      'Light blue Oxford shirt',
      'Charcoal wool trousers',
      'Brown penny loafers',
      'Navy blazer',
    );
    const wet = makeContext('work', rainyWeather(13));
    const withShell = score([...office, ...outfit('Navy rain shell')], wet);
    expect(withShell.formality).toBeGreaterThanOrEqual(score(office, wet).formality - 3);
    expect(withShell.total).toBeGreaterThan(score(office, wet).total);
  });
});

describe('colour', () => {
  const patterned = (
    id: string,
    name: string,
    subcategory: 'shirt' | 'trousers',
    hex: string,
    colorName: string,
    pattern: 'checked' | 'floral' | 'striped',
  ) => makeGarment(id, makeAttributes(name, subcategory, hex, colorName, { pattern, formality: 3 }));

  it('scores two bold patterns below one', () => {
    const context = makeContext('smart_casual', null);
    const shoes = outfit('Brown penny loafers');
    const checkedShirt = patterned('cs', 'Checked shirt', 'shirt', '#1B2A49', 'Navy', 'checked');
    const plainShirt = makeGarment(
      'ps',
      makeAttributes('Plain shirt', 'shirt', '#1B2A49', 'Navy', { formality: 3 }),
    );
    const floralTrousers = patterned('ft', 'Floral trousers', 'trousers', '#D8C3A5', 'Beige', 'floral');
    const plainTrousers = makeGarment(
      'pt',
      makeAttributes('Plain trousers', 'trousers', '#D8C3A5', 'Beige', { formality: 3 }),
    );

    const none = score([plainShirt, plainTrousers, ...shoes], context);
    const one = score([checkedShirt, plainTrousers, ...shoes], context);
    const two = score([checkedShirt, floralTrousers, ...shoes], context);
    expect(two.color).toBeLessThan(one.color - 15);
    expect(one.color).toBeGreaterThanOrEqual(none.color - 1);
    expect(two.notes.join(' ')).toMatch(/two patterns/);
  });

  it('costs less to mix two quiet patterns than two bold ones', () => {
    const context = makeContext('smart_casual', null);
    const shoes = outfit('Brown penny loafers');
    const quiet = score(
      [
        patterned('a', 'Striped shirt', 'shirt', '#1B2A49', 'Navy', 'striped'),
        patterned('b', 'Striped trousers', 'trousers', '#D8C3A5', 'Beige', 'striped'),
        ...shoes,
      ],
      context,
    );
    const bold = score(
      [
        patterned('c', 'Checked shirt', 'shirt', '#1B2A49', 'Navy', 'checked'),
        patterned('d', 'Floral trousers', 'trousers', '#D8C3A5', 'Beige', 'floral'),
        ...shoes,
      ],
      context,
    );
    expect(quiet.color).toBeGreaterThan(bold.color);
  });

  it('penalises clashing saturated colours and more than three colour families', () => {
    const context = makeContext('everyday', null);
    const shoes = outfit('White leather sneakers');
    const piece = (
      id: string,
      subcategory: 'tshirt' | 'chinos' | 'jacket' | 'sweater',
      hex: string,
      name: string,
    ) => makeGarment(id, makeAttributes(`${name} ${subcategory}`, subcategory, hex, name));
    const neutral = score(
      [piece('1', 'tshirt', '#FAFAFA', 'White'), piece('2', 'chinos', '#1B2A49', 'Navy'), ...shoes],
      context,
    );
    const clash = score(
      [piece('3', 'tshirt', '#E8792B', 'Orange'), piece('4', 'chinos', '#6A3F8E', 'Purple'), ...shoes],
      context,
    );
    const rainbow = score(
      [
        piece('5', 'tshirt', '#C62828', 'Red'),
        piece('6', 'chinos', '#2E7D4F', 'Green'),
        piece('7', 'jacket', '#2F5DA8', 'Blue'),
        piece('8', 'sweater', '#F2D13D', 'Yellow'),
        ...shoes,
      ],
      context,
    );
    expect(clash.color).toBeLessThan(neutral.color - 20);
    expect(clash.notes.join(' ')).toMatch(/orange against purple/);
    expect(rainbow.color).toBeLessThan(clash.color + 10);
    expect(rainbow.notes.join(' ')).toMatch(/4 separate colours/);
  });

  it('rewards a tonal look with a clear lightness step', () => {
    const context = makeContext('everyday', null);
    const shoes = outfit('White leather sneakers');
    const tonal = score(
      [
        makeGarment(
          'lb',
          makeAttributes('Light blue shirt', 'shirt', '#A9C8E8', 'Light blue', { formality: 2 }),
        ),
        makeGarment('b', makeAttributes('Blue chinos', 'chinos', '#2F5DA8', 'Blue', { formality: 2 })),
        ...shoes,
      ],
      context,
    );
    const nearMiss = score(
      [
        makeGarment('b1', makeAttributes('Blue shirt', 'shirt', '#2B6FB8', 'Blue', { formality: 2 })),
        makeGarment('b2', makeAttributes('Blue chinos', 'chinos', '#2F5DA8', 'Blue', { formality: 2 })),
        ...shoes,
      ],
      context,
    );
    expect(tonal.color).toBeGreaterThan(nearMiss.color + 10);
    expect(tonal.notes.join(' ')).toMatch(/tonal/);
  });

  it('treats blue denim as a neutral', () => {
    const context = makeContext('everyday', null);
    const jeans = outfit('Light wash jeans', 'White leather sneakers');
    const red = makeGarment('r', makeAttributes('Red tee', 'tshirt', '#C62828', 'Red'));
    expect(score([red, ...jeans], context).color).toBeGreaterThan(85);
  });
});

describe('cohesion', () => {
  const none = makeContext('everyday', null);

  it('caps an outfit without a wearable core', () => {
    for (const items of [
      outfit('White crew tee'),
      outfit('Dark indigo jeans', 'White leather sneakers'),
      outfit('White crew tee', 'Beige chinos', 'Dark indigo jeans', 'White leather sneakers'),
    ]) {
      const result = score(items, none);
      expect(result.total).toBeLessThanOrEqual(INCOMPLETE_OUTFIT_CAP);
      expect(result.verdict).toBe('off');
    }
    expect(score(outfit('White crew tee'), none).notes.join(' ')).toMatch(/No bottom yet/);
    expect(score([], none)).toMatchObject({ total: 0, verdict: 'off' });
  });

  it('accepts a mid layer as the only top', () => {
    const result = score(
      outfit('Grey merino sweater', 'Dark indigo jeans', 'Brown suede chelsea boots'),
      none,
    );
    expect(result.cohesion).toBe(100);
  });

  it('costs points to leave out shoes or to double up a slot', () => {
    expect(score(outfit('White crew tee', 'Dark indigo jeans'), none).cohesion).toBe(85);
    expect(score([...basics, ...outfit('Black oxfords')], none).cohesion).toBeLessThan(80);
    expect(score([...basics, ...outfit('Black crew tee')], none).cohesion).toBeLessThan(85);
    expect(score([...basics, ...outfit('Camel wool coat', 'Black puffer')], none).cohesion).toBeLessThan(85);
  });

  it('allows sensible double layers and repeated accessories of different kinds', () => {
    expect(score([...basics, ...outfit('Navy blazer', 'Camel wool coat')], none).cohesion).toBe(100);
    expect(score([...basics, ...outfit('Light blue Oxford shirt')], none).cohesion).toBe(100);
    expect(
      score([...basics, ...outfit('Steel watch', 'Brown leather belt', 'Navy cap')], none).cohesion,
    ).toBe(100);
  });

  it('handles one-pieces: alone, with a knit, and wrongly with a bottom', () => {
    const dress = makeGarment('dress', makeAttributes('Black dress', 'dress', '#111111', 'Black'));
    const alone = score([dress, ...outfit('White leather sneakers')], none);
    const withKnit = score([dress, ...outfit('Grey merino sweater', 'White leather sneakers')], none);
    const withJeans = score([dress, ...outfit('Dark indigo jeans', 'White leather sneakers')], none);
    expect(alone.cohesion).toBe(100);
    expect(withKnit.cohesion).toBe(100);
    expect(withJeans.total).toBeLessThanOrEqual(INCOMPLETE_OUTFIT_CAP);
  });

  it('flags summer-weight pieces worn with winter-weight ones', () => {
    const result = score(
      outfit('White crew tee', 'Khaki shorts', 'White leather sneakers', 'Camel wool coat'),
      none,
    );
    expect(result.cohesion).toBeLessThan(95);
    expect(result.notes.join(' ')).toMatch(/opposite directions/);
  });

  it('rewards liked colours and penalises avoided ones', () => {
    const items = outfit('Olive polo', 'Beige chinos', 'Brown penny loafers');
    const context = makeContext('smart_casual', null);
    const plain = scoreOutfit(items, context, makeProfile());
    const liked = scoreOutfit(items, context, makeProfile({ likedColors: ['#6B6B2D'] }));
    const avoided = scoreOutfit(items, context, makeProfile({ avoidedColors: ['#6B6B2D'] }));
    expect(avoided.cohesion).toBeLessThan(plain.cohesion);
    expect(avoided.total).toBeLessThan(liked.total);
    expect(liked.notes.join(' ')).toMatch(/liked colours/);
    expect(avoided.notes.join(' ')).toMatch(/avoid list/);
  });

  it('uses the colour-analysis palette for pieces near the face', () => {
    const softAutumn = paletteFor('soft_autumn');
    const profile = makeProfile({
      colorProfile: {
        season: 'soft_autumn',
        undertone: 'warm',
        depth: 'medium',
        chroma: 'soft',
        ...softAutumn,
        source: 'quiz',
        analyzedAt: '2026-01-01T00:00:00.000Z',
      },
    });
    const context = makeContext('everyday', null);
    const cream = scoreOutfit(
      outfit('Cream cable-knit sweater', 'Dark indigo jeans', 'Brown suede chelsea boots'),
      context,
      profile,
    );
    const black = scoreOutfit(
      outfit('Black turtleneck', 'Dark indigo jeans', 'Brown suede chelsea boots'),
      context,
      profile,
    );
    expect(cream.notes.join(' ')).toMatch(/Cream cable-knit sweater is in your Soft Autumn palette/);
    expect(cream.notes.join(' ')).not.toMatch(/avoid side/);
    expect(cream.cohesion).toBeGreaterThan(black.cohesion);
    expect(black.notes.join(' ')).toMatch(/avoid side of your Soft Autumn palette/);
    // Black shoes are far from the face, so they are not held against the palette.
    const shoes = scoreOutfit(
      outfit('Cream cable-knit sweater', 'Dark indigo jeans', 'Black oxfords'),
      context,
      profile,
    );
    expect(shoes.notes.join(' ')).not.toMatch(/avoid side/);
  });

  it('nudges outfits that match the chosen vibes', () => {
    const context = makeContext('lounge', null);
    const sporty = outfit('Charcoal hoodie', 'Black joggers', 'Black running shoes');
    expect(scoreOutfit(sporty, context, makeProfile({ vibes: ['sporty'] })).cohesion).toBeGreaterThanOrEqual(
      scoreOutfit(sporty, context, makeProfile({ vibes: ['romantic'] })).cohesion,
    );
  });
});
