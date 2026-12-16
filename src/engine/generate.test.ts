import { describe, expect, it } from 'vitest';

import { OutfitScoreSchema, type Garment, type OutfitContext, type Weather } from '@/shared/domain';
import { OCCASIONS, OCCASION_INFO } from '@/shared/taxonomy';

import { compareOutfits } from './compare';
import { describeOutfit } from './describe';
import { diagnoseWardrobe } from './diagnose';
import { generateOutfits, type GeneratedOutfit } from './generate';
import { scoreOutfit } from './score';
import { canDoubleLayer, canWearShirtOver, groupBySlot, isAvailable, outfitKey, slotOf } from './slots';
import { suggestSwaps } from './swaps';
import {
  byName,
  demoWardrobe,
  makeAttributes,
  makeContext,
  makeGarment,
  makeWearLog,
  makeWeather,
  pick,
  rainyWeather,
  syntheticWardrobe,
} from './testFixtures';

const wardrobe = demoWardrobe();
const idOf = (name: string): string => byName(wardrobe, name).id;

const WEATHERS: [string, Weather | null][] = [
  ['hot', makeWeather(31)],
  ['mild', makeWeather(18)],
  ['cold', makeWeather(3)],
  ['rainy', rainyWeather(12)],
  ['none', null],
];

function garmentsOf(outfit: GeneratedOutfit, garments: readonly Garment[]): Garment[] {
  return outfit.itemIds.map((id) => {
    const garment = garments.find((candidate) => candidate.id === id);
    if (!garment) throw new Error(`Outfit refers to unknown garment ${id}`);
    return garment;
  });
}

/** Asserts the structural rules every generated outfit must obey. */
function expectValidStructure(outfit: GeneratedOutfit, garments: readonly Garment[], label: string): void {
  const items = garmentsOf(outfit, garments);
  const slots = groupBySlot(items);
  expect(new Set(outfit.itemIds).size, `${label}: no repeated ids`).toBe(outfit.itemIds.length);
  expect(outfit.key, label).toBe(outfitKey(outfit.itemIds));

  const upper = slots.top.length + slots.midlayer.length;
  if (slots.onepiece.length > 0) {
    expect(slots.onepiece.length, `${label}: one one-piece`).toBe(1);
    expect(slots.bottom.length, `${label}: no bottom with a one-piece`).toBe(0);
    expect(slots.top.length, `${label}: no base top with a one-piece`).toBe(0);
  } else {
    expect(upper, `${label}: has a top`).toBeGreaterThanOrEqual(1);
    expect(slots.bottom.length, `${label}: exactly one bottom`).toBe(1);
  }
  expect(slots.shoes.length, `${label}: at most one pair of shoes`).toBeLessThanOrEqual(1);
  expect(slots.midlayer.length, `${label}: at most one mid layer`).toBeLessThanOrEqual(1);
  const [topA, topB] = slots.top;
  expect(
    slots.top.length <= 1 || (slots.top.length === 2 && topA && topB && canWearShirtOver(topA, topB)),
    `${label}: base tops`,
  ).toBeTruthy();
  const [outerA, outerB] = slots.outerwear;
  expect(
    slots.outerwear.length <= 1 ||
      (slots.outerwear.length === 2 && outerA && outerB && canDoubleLayer(outerA, outerB)),
    `${label}: outer layers`,
  ).toBeTruthy();
  expect(slots.accessory.length, `${label}: at most two accessories`).toBeLessThanOrEqual(2);
  expect(
    new Set(slots.accessory.map((garment) => garment.subcategory)).size,
    `${label}: accessory kinds`,
  ).toBe(slots.accessory.length);

  expect(outfit.itemIds.length).toBeGreaterThanOrEqual(2);
  expect(outfit.itemIds.length).toBeLessThanOrEqual(8);
  expect(outfit.name.length).toBeGreaterThan(0);
  expect(outfit.name.length).toBeLessThanOrEqual(60);
  expect(outfit.rationale.length).toBeGreaterThan(0);
  expect(outfit.rationale.length).toBeLessThanOrEqual(400);
  expect(`${outfit.name} ${outfit.rationale}`).not.toMatch(/undefined|NaN|!/);
  expect(() => OutfitScoreSchema.parse(outfit.score)).not.toThrow();
}

describe('generateOutfits', () => {
  it('returns structurally valid outfits for every occasion and weather', () => {
    for (const occasion of OCCASIONS) {
      for (const [label, weather] of WEATHERS) {
        const context = makeContext(occasion, weather);
        const outfits = generateOutfits({ garments: wardrobe, context, seed: 'structure' });
        expect(outfits, `${occasion}/${label}`).toHaveLength(3);
        for (const outfit of outfits) {
          expectValidStructure(outfit, wardrobe, `${occasion}/${label}`);
          const items = garmentsOf(outfit, wardrobe);
          // The demo wardrobe has shoes for everything, so every outfit must have a pair.
          expect(
            items.some((garment) => slotOf(garment) === 'shoes'),
            `${occasion}/${label}: shoes`,
          ).toBe(true);
          // The reported score is exactly what scoring the outfit again gives.
          expect(scoreOutfit(items, context)).toEqual(outfit.score);
        }
      }
    }
  });

  it('is deterministic for a fixed seed and varies across seeds', () => {
    const context = makeContext('everyday', makeWeather(14));
    const first = generateOutfits({ garments: wardrobe, context, seed: 'alpha', count: 4 });
    const again = generateOutfits({ garments: wardrobe, context, seed: 'alpha', count: 4 });
    expect(again).toEqual(first);
    // The order of the wardrobe does not matter either.
    expect(generateOutfits({ garments: [...wardrobe].reverse(), context, seed: 'alpha', count: 4 })).toEqual(
      first,
    );

    const signatures = new Set<string>();
    for (const seed of ['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta']) {
      signatures.add(
        generateOutfits({ garments: wardrobe, context, seed, count: 4 })
          .map((outfit) => outfit.key)
          .join(' / '),
      );
    }
    expect(signatures.size).toBeGreaterThanOrEqual(3);
  });

  it('defaults the seed to the day and occasion, so a new day brings new suggestions', () => {
    const today = generateOutfits({
      garments: wardrobe,
      context: makeContext('everyday', makeWeather(14), '2026-12-15'),
    });
    expect(
      generateOutfits({
        garments: wardrobe,
        context: makeContext('everyday', makeWeather(14), '2026-12-15'),
      }),
    ).toEqual(today);
    const laterDays = ['2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19'].map((date) =>
      generateOutfits({ garments: wardrobe, context: makeContext('everyday', makeWeather(14), date) })
        .map((outfit) => outfit.key)
        .join(' / '),
    );
    expect(
      new Set([today.map((outfit) => outfit.key).join(' / '), ...laterDays]).size,
    ).toBeGreaterThanOrEqual(2);
  });

  it('sorts best first and honours count', () => {
    for (const count of [1, 2, 5, 8]) {
      const outfits = generateOutfits({
        garments: wardrobe,
        context: makeContext('smart_casual', makeWeather(16)),
        seed: 'count',
        count,
      });
      expect(outfits).toHaveLength(count);
      for (let index = 1; index < outfits.length; index += 1) {
        expect(outfits[index - 1]?.score.total ?? 0).toBeGreaterThanOrEqual(outfits[index]?.score.total ?? 0);
      }
      expect(new Set(outfits.map((outfit) => outfit.key)).size).toBe(count);
    }
    expect(generateOutfits({ garments: wardrobe, context: makeContext('everyday'), count: 0 })).toEqual([]);
  });

  it('dresses for the weather', () => {
    const names = (outfit: GeneratedOutfit): string[] =>
      garmentsOf(outfit, wardrobe).map((garment) => garment.name);

    for (const outfit of generateOutfits({
      garments: wardrobe,
      context: makeContext('everyday', makeWeather(-4)),
      seed: 'w',
    })) {
      const items = garmentsOf(outfit, wardrobe);
      expect(
        items.some((garment) => slotOf(garment) === 'outerwear' && garment.warmth >= 4),
        names(outfit).join(', '),
      ).toBe(true);
      expect(names(outfit)).not.toContain('Khaki shorts');
      expect(outfit.score.weather).toBeGreaterThanOrEqual(85);
    }
    for (const outfit of generateOutfits({
      garments: wardrobe,
      context: makeContext('everyday', makeWeather(32)),
      seed: 'w',
    })) {
      const items = garmentsOf(outfit, wardrobe);
      expect(
        items.some((garment) => slotOf(garment) === 'outerwear' || slotOf(garment) === 'midlayer'),
        names(outfit).join(', '),
      ).toBe(false);
      expect(outfit.score.weather).toBeGreaterThanOrEqual(85);
    }
    for (const outfit of generateOutfits({
      garments: wardrobe,
      context: makeContext('everyday', rainyWeather(12)),
      seed: 'w',
    })) {
      const items = garmentsOf(outfit, wardrobe);
      expect(
        items.some((garment) => slotOf(garment) === 'outerwear' && garment.waterproof),
        names(outfit).join(', '),
      ).toBe(true);
      expect(names(outfit)).not.toContain('Brown suede chelsea boots');
    }
  });

  it('dresses a lounge day for indoors, without outerwear', () => {
    for (const weather of [makeWeather(-4), rainyWeather(8), makeWeather(30), null]) {
      for (const outfit of generateOutfits({
        garments: wardrobe,
        context: makeContext('lounge', weather),
        seed: 'home',
      })) {
        const items = garmentsOf(outfit, wardrobe);
        expect(items.some((garment) => slotOf(garment) === 'outerwear')).toBe(false);
        expect(outfit.score.weather).toBeGreaterThanOrEqual(70);
        expect(outfit.rationale).not.toMatch(/coat|freezing|rain/i);
      }
    }
  });

  it('only adds accessories that make sense for the day', () => {
    const accessoryNames = (weather: Weather | null, occasion: (typeof OCCASIONS)[number]): Set<string> => {
      const found = new Set<string>();
      for (const seed of ['a', 'b', 'c']) {
        for (const outfit of generateOutfits({
          garments: wardrobe,
          context: makeContext(occasion, weather),
          seed,
          count: 4,
        })) {
          for (const garment of garmentsOf(outfit, wardrobe))
            if (slotOf(garment) === 'accessory') found.add(garment.name);
        }
      }
      return found;
    };
    expect(accessoryNames(makeWeather(2), 'everyday').has('Grey wool scarf')).toBe(true);
    expect(accessoryNames(makeWeather(18), 'everyday').has('Grey wool scarf')).toBe(false);
    expect(accessoryNames(makeWeather(30), 'everyday').has('Grey wool scarf')).toBe(false);
    expect(accessoryNames(makeWeather(28), 'everyday').has('Navy cap')).toBe(true);
    expect(accessoryNames(makeWeather(4), 'everyday').has('Navy cap')).toBe(false);
    expect(accessoryNames(makeWeather(28, { isDay: false }), 'everyday').has('Navy cap')).toBe(false);
    expect(accessoryNames(null, 'lounge').has('Steel watch')).toBe(false);
    expect(accessoryNames(null, 'lounge').has('Brown leather belt')).toBe(false);
  });

  it('adds a tie only when the occasion calls for formality 4 or more', () => {
    const tie = makeGarment(
      'tie',
      makeAttributes('Navy silk tie', 'tie', '#1B2A49', 'Navy', { material: 'silk' }),
    );
    const withTie = [...wardrobe, tie];
    const usesTie = (occasion: (typeof OCCASIONS)[number]): boolean =>
      ['a', 'b', 'c'].some((seed) =>
        generateOutfits({
          garments: withTie,
          context: makeContext(occasion, makeWeather(17)),
          seed,
          count: 5,
        }).some((outfit) => outfit.itemIds.includes('tie')),
      );
    for (const occasion of OCCASIONS) {
      if (OCCASION_INFO[occasion].formality.ideal < 4) expect(usesTie(occasion), occasion).toBe(false);
    }
    expect(usesTie('formal')).toBe(true);
    // A tie always comes with a shirt.
    for (const outfit of generateOutfits({
      garments: withTie,
      context: makeContext('formal', makeWeather(17)),
      seed: 'a',
      count: 5,
    })) {
      if (outfit.itemIds.includes('tie'))
        expect(garmentsOf(outfit, withTie).some((garment) => garment.subcategory === 'shirt')).toBe(true);
    }
  });

  it('never uses garments that are in the laundry, archived or excluded', () => {
    const laundry = new Set([
      idOf('White crew tee'),
      idOf('Dark indigo jeans'),
      idOf('White leather sneakers'),
    ]);
    const archived = new Set([idOf('Olive field jacket'), idOf('Beige chinos')]);
    const excluded = [idOf('Black crew tee'), idOf('Steel watch')];
    const garments = wardrobe.map((garment) => ({
      ...garment,
      inLaundry: laundry.has(garment.id),
      archived: archived.has(garment.id),
    }));
    for (const occasion of OCCASIONS) {
      for (const [, weather] of WEATHERS) {
        for (const outfit of generateOutfits({
          garments,
          context: makeContext(occasion, weather),
          seed: 'avail',
          excludeItemIds: excluded,
          count: 4,
        })) {
          for (const garment of garmentsOf(outfit, garments)) {
            expect(isAvailable(garment), garment.name).toBe(true);
            expect(excluded).not.toContain(garment.id);
          }
        }
      }
    }
  });

  it('does not return outfits listed in excludeKeys', () => {
    const context = makeContext('everyday', makeWeather(18));
    const first = generateOutfits({ garments: wardrobe, context, seed: 'keys' });
    const next = generateOutfits({
      garments: wardrobe,
      context,
      seed: 'keys',
      excludeKeys: first.map((outfit) => outfit.key),
    });
    expect(next).toHaveLength(3);
    for (const outfit of next) expect(first.map((entry) => entry.key)).not.toContain(outfit.key);
  });

  it('includes every must-include piece in every result', () => {
    const must = [idOf('Olive field jacket'), idOf('Beige chinos')];
    for (const [label, weather] of WEATHERS) {
      const outfits = generateOutfits({
        garments: wardrobe,
        context: makeContext('everyday', weather),
        seed: 'must',
        mustIncludeIds: must,
      });
      expect(outfits.length, label).toBeGreaterThan(0);
      for (const outfit of outfits) {
        for (const id of must) expect(outfit.itemIds, label).toContain(id);
        expectValidStructure(outfit, wardrobe, `must/${label}`);
      }
    }
    // Shoes, a mid layer and an accessory can be required too.
    const mixed = [idOf('Brown suede chelsea boots'), idOf('Charcoal hoodie'), idOf('Navy cap')];
    for (const outfit of generateOutfits({
      garments: wardrobe,
      context: makeContext('everyday', makeWeather(12)),
      seed: 'must',
      mustIncludeIds: mixed,
    })) {
      for (const id of mixed) expect(outfit.itemIds).toContain(id);
    }
  });

  it('keeps as many conflicting must-include pieces as possible and says what was left out', () => {
    const chinos = idOf('Beige chinos');
    const jeans = idOf('Dark indigo jeans');
    const outfits = generateOutfits({
      garments: wardrobe,
      context: makeContext('everyday', makeWeather(18)),
      seed: 'conflict',
      mustIncludeIds: [chinos, jeans, idOf('Navy blazer')],
    });
    expect(outfits.length).toBeGreaterThan(0);
    for (const outfit of outfits) {
      expect(outfit.itemIds).toContain(chinos);
      expect(outfit.itemIds).toContain(idOf('Navy blazer'));
      expect(outfit.itemIds).not.toContain(jeans);
      expect(outfit.rationale).toMatch(
        /Dark indigo jeans could not be worn with beige chinos, so they were left out/,
      );
      expectValidStructure(outfit, wardrobe, 'conflict');
    }
    // Without a conflict the rationale says nothing of the kind.
    for (const outfit of generateOutfits({
      garments: wardrobe,
      context: makeContext('everyday', makeWeather(18)),
      seed: 'conflict',
      mustIncludeIds: [chinos],
    })) {
      expect(outfit.rationale).not.toMatch(/left out/);
    }
  });

  it('honours an explicit must-include even when the piece is in the laundry, and ignores unknown ids', () => {
    const tee = idOf('White crew tee');
    const garments = wardrobe.map((garment) =>
      garment.id === tee ? { ...garment, inLaundry: true } : garment,
    );
    const outfits = generateOutfits({
      garments,
      context: makeContext('everyday', makeWeather(20)),
      seed: 'laundry',
      mustIncludeIds: [tee, 'no-such-id'],
      excludeItemIds: [tee],
    });
    expect(outfits.length).toBeGreaterThan(0);
    for (const outfit of outfits) expect(outfit.itemIds).toContain(tee);
  });

  it('returns results that differ from each other by at least two main pieces', () => {
    const main = (outfit: GeneratedOutfit): Set<string> =>
      new Set(
        garmentsOf(outfit, wardrobe)
          .filter((garment) => slotOf(garment) !== 'accessory')
          .map((garment) => garment.id),
      );
    for (const occasion of OCCASIONS) {
      for (const [label, weather] of WEATHERS) {
        const outfits = generateOutfits({
          garments: wardrobe,
          context: makeContext(occasion, weather),
          seed: 'variety',
        });
        for (let i = 0; i < outfits.length; i += 1) {
          for (let j = i + 1; j < outfits.length; j += 1) {
            const a = outfits[i];
            const b = outfits[j];
            if (!a || !b) continue;
            const onlyA = [...main(a)].filter((id) => !main(b).has(id)).length;
            const onlyB = [...main(b)].filter((id) => !main(a).has(id)).length;
            expect(Math.max(onlyA, onlyB), `${occasion}/${label}`).toBeGreaterThanOrEqual(2);
          }
        }
      }
    }
  });

  it('never drops below a fair score when better options exist', () => {
    for (const occasion of OCCASIONS) {
      for (const [label, weather] of WEATHERS) {
        const outfits = generateOutfits({
          garments: wardrobe,
          context: makeContext(occasion, weather),
          seed: 'floor',
          count: 8,
        });
        const best = outfits[0]?.score.total ?? 0;
        for (const outfit of outfits) {
          expect(outfit.score.total, `${occasion}/${label}`).toBeGreaterThanOrEqual(55);
          expect(outfit.score.total, `${occasion}/${label}`).toBeGreaterThanOrEqual(best - 25);
        }
      }
    }
  });

  it('returns fewer outfits rather than poor ones', () => {
    // One strong outfit and one deliberately awful alternative for a formal day.
    const garments = [
      ...pick(wardrobe, 'White dress shirt', 'Navy tailored trousers', 'Black oxfords', 'Navy blazer'),
      makeGarment(
        'neon-tank',
        makeAttributes('Neon tank', 'tank', '#B5E61D', 'Lime', { pattern: 'graphic' }),
      ),
      makeGarment(
        'gym-shorts',
        makeAttributes('Orange gym shorts', 'shorts', '#E8792B', 'Orange', {
          formality: 1,
          pattern: 'checked',
        }),
      ),
    ];
    const outfits = generateOutfits({
      garments,
      context: makeContext('formal', makeWeather(18)),
      seed: 'floor',
      count: 6,
    });
    expect(outfits.length).toBeGreaterThanOrEqual(1);
    expect(outfits.length).toBeLessThan(6);
    const best = outfits[0]?.score.total ?? 0;
    expect(best).toBeGreaterThanOrEqual(85);
    for (const outfit of outfits) {
      expect(outfit.itemIds).not.toContain('neon-tank');
      expect(outfit.score.total).toBeGreaterThanOrEqual(best - 25);
    }
  });
});

describe('wear history', () => {
  const context = makeContext('everyday', makeWeather(18));
  const count = (outfits: GeneratedOutfit[], id: string): number =>
    outfits.filter((outfit) => outfit.itemIds.includes(id)).length;

  it('steers away from tops and bottoms worn in the last two days', () => {
    // Find the pieces the engine likes most, then say they were all worn yesterday.
    const seeds = ['r1', 'r2', 'r3', 'r4', 'r5', 'r6'];
    const baseline = seeds.flatMap((seed) => generateOutfits({ garments: wardrobe, context, seed }));
    const usage = new Map<string, number>();
    for (const outfit of baseline) {
      for (const garment of garmentsOf(outfit, wardrobe)) {
        const slot = slotOf(garment);
        if (slot === 'top' || slot === 'midlayer' || slot === 'bottom')
          usage.set(garment.id, (usage.get(garment.id) ?? 0) + 1);
      }
    }
    const favourites = [...usage.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([id]) => id);
    const before = favourites.reduce((sum, id) => sum + count(baseline, id), 0);

    const logs = [makeWearLog('yesterday', '2026-12-14', favourites)];
    const after = seeds
      .flatMap((seed) => generateOutfits({ garments: wardrobe, context, seed, wearLogs: logs }))
      .reduce((sum, outfit) => sum + favourites.filter((id) => outfit.itemIds.includes(id)).length, 0);
    expect(before).toBeGreaterThan(0);
    expect(after).toBeLessThan(before * 0.6);

    // A wear from three weeks ago carries no penalty.
    const old = [makeWearLog('old', '2026-11-20', favourites)];
    const afterOld = seeds
      .flatMap((seed) => generateOutfits({ garments: wardrobe, context, seed, wearLogs: old }))
      .reduce((sum, outfit) => sum + favourites.filter((id) => outfit.itemIds.includes(id)).length, 0);
    expect(afterOld).toBeGreaterThan(after);
  });

  it('avoids repeating an exact outfit worn in the last fourteen days', () => {
    const [top] = generateOutfits({ garments: wardrobe, context, seed: 'repeat', count: 1 });
    if (!top) throw new Error('expected an outfit');
    const mainIds = garmentsOf(top, wardrobe)
      .filter((garment) => slotOf(garment) !== 'accessory')
      .map((garment) => garment.id);
    const sameMain = (outfit: GeneratedOutfit): boolean =>
      outfitKey(
        garmentsOf(outfit, wardrobe)
          .filter((garment) => slotOf(garment) !== 'accessory')
          .map((garment) => garment.id),
      ) === outfitKey(mainIds);

    const recent = generateOutfits({
      garments: wardrobe,
      context,
      seed: 'repeat',
      wearLogs: [makeWearLog('w', '2026-12-08', top.itemIds)],
    });
    expect(recent.some(sameMain)).toBe(false);

    // The same wear a month ago does not block it.
    const longAgo = generateOutfits({
      garments: wardrobe,
      context,
      seed: 'repeat',
      count: 1,
      wearLogs: [makeWearLog('w', '2026-11-01', top.itemIds)],
    });
    expect(longAgo.some(sameMain)).toBe(true);
  });

  it('ignores logs dated after the planned day and malformed dates', () => {
    const plain = generateOutfits({ garments: wardrobe, context, seed: 'future' });
    const ids = plain[0]?.itemIds ?? [];
    const logs = [makeWearLog('future', '2026-12-20', ids), makeWearLog('bad', 'not-a-date', ids)];
    // Future wear does not count as "just worn"; only the general "has history" nudge may differ.
    expect(
      generateOutfits({ garments: wardrobe, context, seed: 'future', wearLogs: logs }).map(
        (outfit) => outfit.score.total,
      ),
    ).toEqual(plain.map((outfit) => outfit.score.total));
  });
});

describe('small and awkward wardrobes', () => {
  const context = makeContext('everyday', makeWeather(18));

  it('returns nothing for an empty wardrobe or one with no complete outfit', () => {
    expect(generateOutfits({ garments: [], context })).toEqual([]);
    expect(
      generateOutfits({ garments: pick(wardrobe, 'White crew tee', 'Black crew tee'), context }),
    ).toEqual([]);
    expect(
      generateOutfits({ garments: pick(wardrobe, 'Dark indigo jeans', 'White leather sneakers'), context }),
    ).toEqual([]);
    expect(generateOutfits({ garments: pick(wardrobe, 'Steel watch', 'Camel wool coat'), context })).toEqual(
      [],
    );
  });

  it('still builds the best possible outfit without shoes or outerwear', () => {
    const tiny = pick(wardrobe, 'White crew tee', 'Dark indigo jeans');
    const outfits = generateOutfits({ garments: tiny, context: makeContext('everyday', makeWeather(2)) });
    expect(outfits).toHaveLength(1);
    expect(outfits[0]?.itemIds.sort()).toEqual(tiny.map((garment) => garment.id).sort());
    expect(outfits[0]?.score.notes.join(' ')).toMatch(/No shoes yet/);

    const noShoes = wardrobe.filter((garment) => slotOf(garment) !== 'shoes');
    const withoutShoes = generateOutfits({ garments: noShoes, context });
    expect(withoutShoes).toHaveLength(3);
    for (const outfit of withoutShoes)
      expect(garmentsOf(outfit, noShoes).some((garment) => slotOf(garment) === 'shoes')).toBe(false);

    const noOuter = wardrobe.filter((garment) => slotOf(garment) !== 'outerwear');
    const cold = generateOutfits({ garments: noOuter, context: makeContext('everyday', makeWeather(-2)) });
    expect(cold.length).toBeGreaterThan(0);
    // Without a coat the engine reaches for the warmest layers it has.
    const [warmest] = cold;
    if (!warmest) throw new Error('expected an outfit');
    expect(garmentsOf(warmest, noOuter).some((garment) => slotOf(garment) === 'midlayer')).toBe(true);
  });

  it('builds around a one-piece', () => {
    const dress = makeGarment('dress', makeAttributes('Black wrap dress', 'dress', '#111111', 'Black'));
    const outfits = generateOutfits({
      garments: [
        dress,
        ...pick(wardrobe, 'White leather sneakers', 'Grey merino sweater', 'Camel wool coat'),
      ],
      context: makeContext('smart_casual', makeWeather(8)),
    });
    expect(outfits.length).toBeGreaterThan(0);
    for (const outfit of outfits) {
      expect(outfit.itemIds).toContain('dress');
      expectValidStructure(outfit, [dress, ...wardrobe], 'dress');
    }
    expect(outfits[0]?.name).toMatch(/dress/i);
  });

  it('tolerates duplicate ids in the wardrobe', () => {
    const doubled = [...wardrobe, ...wardrobe];
    const outfits = generateOutfits({ garments: doubled, context, seed: 'dup' });
    expect(outfits).toEqual(generateOutfits({ garments: wardrobe, context, seed: 'dup' }));
  });
});

describe('performance', () => {
  const fastest = (garments: readonly Garment[], context: OutfitContext): number => {
    generateOutfits({ garments, context, seed: 'warm-up' });
    let best = Number.POSITIVE_INFINITY;
    for (let run = 0; run < 3; run += 1) {
      const started = performance.now();
      const outfits = generateOutfits({ garments, context, seed: `run-${run}`, wearLogs: [], count: 3 });
      best = Math.min(best, performance.now() - started);
      expect(outfits).toHaveLength(3);
    }
    return best;
  };

  it('generates from 60 garments in under 150 ms', () => {
    expect(fastest(syntheticWardrobe(60), makeContext('work', rainyWeather(8)))).toBeLessThan(150);
    expect(fastest(syntheticWardrobe(60), makeContext('everyday', makeWeather(24)))).toBeLessThan(150);
  });

  it('generates from 400 garments in under 1 s, with a profile and history', () => {
    const big = syntheticWardrobe(400);
    expect(fastest(big, makeContext('work', rainyWeather(8)))).toBeLessThan(1000);
    const logs = Array.from({ length: 200 }, (_, index) =>
      makeWearLog(`log-${index}`, '2026-12-01', [
        big[index]?.id ?? 'x',
        big[index + 100]?.id ?? 'y',
        big[index + 200]?.id ?? 'z',
      ]),
    );
    const started = performance.now();
    const outfits = generateOutfits({
      garments: big,
      context: makeContext('smart_casual', makeWeather(12)),
      wearLogs: logs,
      profile: {
        displayName: null,
        presentation: 'both',
        vibes: ['classic', 'minimal'],
        goals: [],
        fitPreference: 'regular',
        likedColors: ['#6B6B2D'],
        avoidedColors: ['#E8A0B4'],
        colorProfile: null,
        weekdayOccasions: ['everyday', 'work', 'work', 'work', 'work', 'work', 'everyday'],
      },
      count: 6,
      seed: 'big',
    });
    expect(performance.now() - started).toBeLessThan(1000);
    expect(outfits).toHaveLength(6);
    for (const outfit of outfits) expectValidStructure(outfit, big, 'synthetic');
  });
});

describe('diagnoseWardrobe', () => {
  const context = makeContext('everyday', makeWeather(18));

  it('says what is missing when no outfit can be built', () => {
    expect(diagnoseWardrobe([], context)).toMatchObject({ canGenerate: false });
    expect(diagnoseWardrobe([], context).missing).toHaveLength(1);
    expect(diagnoseWardrobe(pick(wardrobe, 'White crew tee', 'White leather sneakers'), context)).toEqual({
      canGenerate: false,
      missing: ['Add at least one bottom or a one-piece'],
      hints: [],
    });
    expect(diagnoseWardrobe(pick(wardrobe, 'Dark indigo jeans'), context).missing).toEqual([
      'Add at least one top or a one-piece',
    ]);
    expect(diagnoseWardrobe(pick(wardrobe, 'Steel watch'), context).missing).toEqual([
      'Add at least one top and one bottom, or a one-piece',
    ]);
  });

  it('agrees with generateOutfits about whether anything can be generated', () => {
    const cases = [
      [],
      pick(wardrobe, 'White crew tee'),
      pick(wardrobe, 'White crew tee', 'Dark indigo jeans'),
      pick(wardrobe, 'Grey merino sweater', 'Khaki shorts'),
      wardrobe,
    ];
    for (const garments of cases) {
      const diagnosis = diagnoseWardrobe(garments, context);
      expect(diagnosis.canGenerate).toBe(generateOutfits({ garments, context }).length > 0);
      expect(diagnosis.missing.length === 0).toBe(diagnosis.canGenerate);
    }
  });

  it('distinguishes pieces in the laundry from pieces not owned', () => {
    const garments = pick(wardrobe, 'White crew tee', 'Dark indigo jeans').map((garment) =>
      garment.name === 'Dark indigo jeans' ? { ...garment, inLaundry: true } : garment,
    );
    const diagnosis = diagnoseWardrobe(garments, context);
    expect(diagnosis.canGenerate).toBe(false);
    expect(diagnosis.missing[0]).toMatch(/Every bottom is in the laundry/);
  });

  it('gives non-blocking hints for the day', () => {
    const basics = pick(wardrobe, 'White crew tee', 'Dark indigo jeans');
    expect(diagnoseWardrobe(basics, context)).toEqual({
      canGenerate: true,
      missing: [],
      hints: ['Add a pair of shoes so outfits can be finished'],
    });
    const cold = diagnoseWardrobe(
      pick(wardrobe, 'White crew tee', 'Dark indigo jeans', 'White leather sneakers'),
      makeContext('formal', rainyWeather(3)),
    );
    expect(cold.canGenerate).toBe(true);
    expect(cold.hints).toEqual([
      'Add a coat or warm jacket for cold days',
      'Add a waterproof layer for wet days',
      'Nothing available is dressy enough for a formal occasion, so these are the closest options',
    ]);
    expect(diagnoseWardrobe(wardrobe, makeContext('work', rainyWeather(3))).hints).toEqual([]);
  });
});

describe('suggestSwaps', () => {
  const context = makeContext('everyday', makeWeather(18));
  const base = pick(wardrobe, 'White crew tee', 'Dark indigo jeans', 'White leather sneakers').map(
    (garment) => garment.id,
  );

  it('offers same-slot alternatives, best first, with the swap applied', () => {
    const swaps = suggestSwaps({
      itemIds: base,
      replaceItemId: idOf('White leather sneakers'),
      garments: wardrobe,
      context,
    });
    expect(swaps.length).toBe(4);
    for (const swap of swaps) {
      expect(
        slotOf(byName(wardrobe, wardrobe.find((garment) => garment.id === swap.itemId)?.name ?? '')),
      ).toBe('shoes');
      expect(swap.itemIds).toContain(swap.itemId);
      expect(swap.itemIds).not.toContain(idOf('White leather sneakers'));
      expect(swap.itemIds).toContain(idOf('White crew tee'));
      expect(swap.itemIds).toHaveLength(3);
      const items = swap.itemIds
        .map((id) => wardrobe.find((garment) => garment.id === id))
        .filter((garment): garment is Garment => garment !== undefined);
      expect(scoreOutfit(items, context)).toEqual(swap.score);
    }
    for (let index = 1; index < swaps.length; index += 1) {
      expect(swaps[index - 1]?.score.total ?? 0).toBeGreaterThanOrEqual(swaps[index]?.score.total ?? 0);
    }
  });

  it('lets a sweater replace the only top, and limits results', () => {
    const swaps = suggestSwaps({
      itemIds: base,
      replaceItemId: idOf('White crew tee'),
      garments: wardrobe,
      context,
      limit: 20,
    });
    const names = swaps.map((swap) => wardrobe.find((garment) => garment.id === swap.itemId)?.name);
    expect(names).toContain('Grey merino sweater');
    expect(names).toContain('Black crew tee');
    expect(names).not.toContain('White crew tee');
    expect(
      suggestSwaps({
        itemIds: base,
        replaceItemId: idOf('White crew tee'),
        garments: wardrobe,
        context,
        limit: 2,
      }),
    ).toHaveLength(2);
    // With a sweater already on, only base tops can replace the tee.
    const layered = [...base, idOf('Grey merino sweater')];
    for (const swap of suggestSwaps({
      itemIds: layered,
      replaceItemId: idOf('White crew tee'),
      garments: wardrobe,
      context,
      limit: 20,
    })) {
      expect(wardrobe.filter((garment) => garment.id === swap.itemId).map(slotOf)).toEqual(['top']);
    }
  });

  it('skips unavailable garments and swaps accessories like for like', () => {
    const garments = wardrobe.map((garment) =>
      garment.name === 'Black oxfords'
        ? { ...garment, archived: true }
        : garment.name === 'Brown penny loafers'
          ? { ...garment, inLaundry: true }
          : garment,
    );
    const swaps = suggestSwaps({
      itemIds: base,
      replaceItemId: idOf('White leather sneakers'),
      garments,
      context,
    });
    expect(swaps.map((swap) => swap.itemId)).not.toContain(idOf('Black oxfords'));
    expect(swaps.map((swap) => swap.itemId)).not.toContain(idOf('Brown penny loafers'));
    expect(swaps).toHaveLength(2);

    const withWatch = [...base, idOf('Steel watch')];
    expect(
      suggestSwaps({ itemIds: withWatch, replaceItemId: idOf('Steel watch'), garments: wardrobe, context }),
    ).toEqual([]);
  });

  it('returns nothing when the piece is not in the outfit', () => {
    expect(
      suggestSwaps({ itemIds: base, replaceItemId: idOf('Black oxfords'), garments: wardrobe, context }),
    ).toEqual([]);
    expect(suggestSwaps({ itemIds: base, replaceItemId: 'missing', garments: wardrobe, context })).toEqual(
      [],
    );
  });

  it('puts the weather-appropriate option first', () => {
    const rainy = makeContext('everyday', rainyWeather(12));
    const outfit = [...base, idOf('Olive field jacket')];
    const [first] = suggestSwaps({
      itemIds: outfit,
      replaceItemId: idOf('Olive field jacket'),
      garments: wardrobe,
      context: rainy,
    });
    expect(wardrobe.find((garment) => garment.id === first?.itemId)?.waterproof).toBe(true);
  });
});

describe('describeOutfit', () => {
  it('names the outfit after its two defining pieces', () => {
    const work = pick(
      wardrobe,
      'Light blue Oxford shirt',
      'Beige chinos',
      'Navy blazer',
      'Brown penny loafers',
    );
    expect(describeOutfit(work, makeContext('work', makeWeather(17))).name).toBe(
      'Navy blazer and beige chinos',
    );
    expect(
      describeOutfit(
        pick(wardrobe, 'White crew tee', 'Dark indigo jeans', 'White leather sneakers'),
        makeContext('everyday'),
      ).name,
    ).toBe('White crew tee and dark indigo jeans');
    expect(
      describeOutfit(
        pick(wardrobe, 'Grey merino sweater', 'White crew tee', 'Dark indigo jeans'),
        makeContext('everyday'),
      ).name,
    ).toBe('Grey merino sweater and dark indigo jeans');
    const dress = makeGarment('dress', makeAttributes('Black wrap dress', 'dress', '#111111', 'Black'));
    expect(
      describeOutfit([dress, byName(wardrobe, 'White leather sneakers')], makeContext('date')).name,
    ).toBe('Black wrap dress with white leather sneakers');
  });

  it('explains the weather and the occasion without quoting a temperature', () => {
    const work = pick(
      wardrobe,
      'Light blue Oxford shirt',
      'Grey merino sweater',
      'Charcoal wool trousers',
      'Camel wool coat',
      'Brown suede chelsea boots',
    );
    const { rationale } = describeOutfit(work, makeContext('work', makeWeather(4)));
    expect(rationale).toMatch(/cold day/);
    expect(rationale).toMatch(/work/);
    expect(rationale).toMatch(/camel wool coat/i);
    expect(rationale).not.toMatch(/\d/);
    expect(rationale.length).toBeLessThanOrEqual(400);

    const rainy = describeOutfit(
      pick(wardrobe, 'White crew tee', 'Dark indigo jeans', 'White leather sneakers', 'Navy rain shell'),
      makeContext('everyday', rainyWeather(16)),
    );
    expect(rationale).not.toEqual(rainy.rationale);
    expect(rainy.rationale).toMatch(/Navy rain shell covers the rain/);
  });

  it('is honest about an outfit that does not suit the day', () => {
    const light = pick(wardrobe, 'White crew tee', 'Khaki shorts', 'White leather sneakers');
    expect(describeOutfit(light, makeContext('everyday', makeWeather(-3))).rationale).toMatch(
      /Too light for a freezing day/,
    );
    expect(
      describeOutfit(
        pick(wardrobe, 'Charcoal hoodie', 'Black joggers', 'Black running shoes'),
        makeContext('formal'),
      ).rationale,
    ).toMatch(/too relaxed|too casual/);
    expect(describeOutfit(pick(wardrobe, 'White crew tee'), makeContext('everyday')).rationale).toMatch(
      /No bottom yet/,
    );
    expect(describeOutfit([], makeContext('everyday'))).toEqual({
      name: 'Empty outfit',
      rationale: 'No pieces picked yet.',
    });
  });

  it('keeps long names within the schema limit', () => {
    const long = makeGarment(
      'long',
      makeAttributes(
        'An extraordinarily long name for a perfectly ordinary heavyweight cotton overshirt jacket',
        'overshirt',
        '#6B6B2D',
        'Olive',
      ),
    );
    const { name } = describeOutfit(
      [long, ...pick(wardrobe, 'White crew tee', 'Dark indigo jeans')],
      makeContext('everyday'),
    );
    expect(name.length).toBeLessThanOrEqual(60);
    expect(name).toBe('Olive overshirt and dark indigo jeans');
  });
});

describe('compareOutfits', () => {
  const tee = pick(wardrobe, 'White crew tee', 'Dark indigo jeans', 'White leather sneakers');

  it('picks the outfit that suits the weather and says why', () => {
    const context = makeContext('everyday', rainyWeather(12));
    const withShell = [...tee, byName(wardrobe, 'Navy rain shell')];
    const result = compareOutfits(withShell, tee, context);
    expect(result.winner).toBe('a');
    expect(result.scoreA).toEqual(scoreOutfit(withShell, context));
    expect(result.scoreB).toEqual(scoreOutfit(tee, context));
    expect(result.deciding).toMatch(/^A wins on weather/);
    expect(result.deciding.length).toBeLessThanOrEqual(200);
    expect(compareOutfits(tee, withShell, context).winner).toBe('b');
    expect(compareOutfits(tee, withShell, context).deciding).toMatch(/^B wins on weather/);
  });

  it('decides on formality for a formal occasion', () => {
    const suit = pick(wardrobe, 'White dress shirt', 'Navy tailored trousers', 'Navy blazer');
    const result = compareOutfits(
      [...suit, byName(wardrobe, 'Black running shoes')],
      [...suit, byName(wardrobe, 'Black oxfords')],
      makeContext('formal'),
    );
    expect(result.winner).toBe('b');
    expect(result.deciding).toMatch(/^B wins on formality\. What held A back: [a-z]/);
    expect(result.deciding).toMatch(/running shoes/i);
  });

  it('calls a tie when the totals are within two points', () => {
    const result = compareOutfits(tee, [...tee], makeContext('everyday'));
    expect(result.winner).toBe('tie');
    expect(result.deciding).toMatch(/Too close to call/);
    const near = compareOutfits(
      tee,
      pick(wardrobe, 'Black crew tee', 'Dark indigo jeans', 'White leather sneakers'),
      makeContext('everyday'),
    );
    expect(Math.abs(near.scoreA.total - near.scoreB.total) <= 2).toBe(near.winner === 'tie');
  });
});
