import { describe, expect, it } from 'vitest';

import { GarmentSummarySchema, MAX_GARMENTS_PER_REQUEST, ProfileSummarySchema } from '@/shared/api';

import { paletteFor } from './colorQuiz';
import { daysSince, lastWornOn, toGarmentSummaries, toProfileSummary, wearCounts } from './history';
import { byName, demoWardrobe, makeProfile, makeWearLog, syntheticWardrobe } from './testFixtures';

const wardrobe = demoWardrobe();
const tee = byName(wardrobe, 'White crew tee').id;
const jeans = byName(wardrobe, 'Dark indigo jeans').id;
const sneakers = byName(wardrobe, 'White leather sneakers').id;

const logs = [
  makeWearLog('a', '2026-12-01', [tee, jeans, sneakers]),
  makeWearLog('b', '2026-12-10', [tee, sneakers]),
  makeWearLog('c', '2026-11-20', [jeans, jeans, 'deleted-garment']),
];

describe('wear counts and last worn', () => {
  it('counts each garment once per log', () => {
    expect(wearCounts(logs)).toEqual({ [tee]: 2, [jeans]: 2, [sneakers]: 2, 'deleted-garment': 1 });
    expect(wearCounts([])).toEqual({});
  });

  it('keeps the latest day per garment whatever the log order', () => {
    expect(lastWornOn(logs)).toEqual({
      [tee]: '2026-12-10',
      [jeans]: '2026-12-01',
      [sneakers]: '2026-12-10',
      'deleted-garment': '2026-11-20',
    });
    expect(lastWornOn([...logs].reverse())).toEqual(lastWornOn(logs));
  });

  it('measures days since a wear, never negative', () => {
    expect(daysSince('2026-12-10', '2026-12-15')).toBe(5);
    expect(daysSince('2026-12-15', '2026-12-15')).toBe(0);
    expect(daysSince('2026-12-20', '2026-12-15')).toBe(0);
    expect(daysSince(undefined, '2026-12-15')).toBeNull();
    expect(daysSince('garbage', '2026-12-15')).toBeNull();
  });
});

describe('toGarmentSummaries', () => {
  it('produces schema-valid summaries with usage signals', () => {
    const summaries = toGarmentSummaries(wardrobe, logs, '2026-12-15');
    expect(summaries).toHaveLength(wardrobe.length);
    for (const summary of summaries) expect(GarmentSummarySchema.parse(summary)).toEqual(summary);
    expect(summaries.find((summary) => summary.id === tee)).toMatchObject({
      name: 'White crew tee',
      wearCount: 2,
      lastWornDaysAgo: 5,
      favorite: false,
    });
    expect(summaries.find((summary) => summary.id === jeans)).toMatchObject({
      wearCount: 2,
      lastWornDaysAgo: 14,
    });
    expect(summaries.find((summary) => summary.name === 'Black oxfords')).toMatchObject({
      wearCount: 0,
      lastWornDaysAgo: null,
    });
    expect(summaries.map((summary) => summary.id)).toEqual(wardrobe.map((garment) => garment.id));
  });

  it('carries attributes only: no photo, brand, price or notes', () => {
    const rich = wardrobe.map((garment) => ({
      ...garment,
      imageRef: 'file:///secret.jpg',
      brand: 'Brand',
      price: 120,
      notes: 'private note',
    }));
    const [summary] = toGarmentSummaries(rich, [], '2026-12-15');
    expect(Object.keys(summary ?? {}).sort()).toEqual(
      [
        'category',
        'colors',
        'favorite',
        'fit',
        'formality',
        'id',
        'lastWornDaysAgo',
        'material',
        'name',
        'pattern',
        'seasons',
        'subcategory',
        'warmth',
        'waterproof',
        'wearCount',
      ].sort(),
    );
    expect(JSON.stringify(summary)).not.toMatch(/secret|Brand|private/);
  });

  it('leaves out archived and in-laundry garments', () => {
    const garments = wardrobe.map((garment) =>
      garment.id === tee
        ? { ...garment, inLaundry: true }
        : garment.id === jeans
          ? { ...garment, archived: true }
          : garment,
    );
    const ids = toGarmentSummaries(garments, logs, '2026-12-15').map((summary) => summary.id);
    expect(ids).not.toContain(tee);
    expect(ids).not.toContain(jeans);
    expect(ids).toHaveLength(wardrobe.length - 2);
  });

  it('trims an oversized wardrobe to the request limit, keeping favourites and worn pieces', () => {
    const big = syntheticWardrobe(MAX_GARMENTS_PER_REQUEST + 40);
    const worn = big[big.length - 1];
    if (!worn) throw new Error('fixture');
    const summaries = toGarmentSummaries(big, [makeWearLog('w', '2026-12-14', [worn.id])], '2026-12-15');
    expect(summaries).toHaveLength(MAX_GARMENTS_PER_REQUEST);
    const ids = new Set(summaries.map((summary) => summary.id));
    expect(ids.has(worn.id)).toBe(true);
    for (const garment of big) if (garment.favorite) expect(ids.has(garment.id)).toBe(true);
    // Input order is preserved among the kept garments.
    const positions = summaries.map((summary) => big.findIndex((garment) => garment.id === summary.id));
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
  });
});

describe('toProfileSummary', () => {
  it('keeps only what the model needs and validates', () => {
    const profile = makeProfile({
      displayName: 'Sam',
      presentation: 'menswear',
      vibes: ['classic', 'minimal'],
      goals: ['save_time'],
      fitPreference: 'slim',
      likedColors: ['#6b6b2d', '#6B6B2D', '#1B2A49'],
      avoidedColors: ['#E8A0B4'],
      colorProfile: {
        season: 'true_autumn',
        undertone: 'warm',
        depth: 'medium',
        chroma: 'soft',
        ...paletteFor('true_autumn'),
        source: 'quiz',
        analyzedAt: '2026-01-01T00:00:00.000Z',
      },
    });
    const summary = toProfileSummary(profile);
    expect(ProfileSummarySchema.parse(summary)).toEqual(summary);
    expect(summary).toMatchObject({
      presentation: 'menswear',
      vibes: ['classic', 'minimal'],
      fitPreference: 'slim',
      likedColors: ['#6B6B2D', '#1B2A49'],
      avoidedColors: ['#E8A0B4'],
    });
    expect(summary.paletteColors).toHaveLength(12);
    expect(summary.paletteColors).toContain('#D4A017');
    expect(JSON.stringify(summary)).not.toMatch(/Sam|save_time|weekday/);
  });

  it('has an empty palette without a colour analysis', () => {
    expect(toProfileSummary(makeProfile()).paletteColors).toEqual([]);
  });
});
