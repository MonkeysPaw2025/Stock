import { describe, expect, it } from 'vitest';

import { DORMANT_AFTER_DAYS } from '@/engine';
import {
  byName,
  demoWardrobe,
  FIXTURE_TODAY,
  makeAttributes,
  makeGarment,
  makeWearLog,
} from '@/engine/testFixtures';
import type { Garment } from '@/shared/domain';

import {
  buildInsightsView,
  colorTitle,
  costDetail,
  daysInWords,
  idleLabel,
  MAX_COLOR_LEGEND,
  MIN_PIECES_FOR_SPLITS,
  neutralSentence,
  perWearLabel,
  usageHeadline,
} from './insightsLogic';

const TODAY = FIXTURE_TODAY;
/** Added recently enough that an unworn piece is not yet dormant. */
const RECENT = '2026-12-01T09:00:00.000Z';

const recent = (garments: Garment[]): Garment[] =>
  garments.map((garment) => ({ ...garment, createdAt: RECENT, updatedAt: RECENT }));

describe('an empty wardrobe', () => {
  const view = buildInsightsView([], [], TODAY);

  it('is reported as empty, with nothing in any list', () => {
    expect(view.isEmpty).toBe(true);
    expect(view.activeCount).toBe(0);
    expect(view.hasWearData).toBe(false);
    expect(view.mostWorn).toEqual([]);
    expect(view.neverWorn).toEqual([]);
    expect(view.resting).toEqual([]);
    expect(view.gaps).toEqual([]);
    expect(view.facts).toEqual([]);
    expect(view.categorySentence).toBeNull();
    expect(view.neutralSentence).toBeNull();
  });
});

describe('a wardrobe with no wear history', () => {
  const garments = recent(demoWardrobe());
  const view = buildInsightsView(garments, [], TODAY);

  it('says nothing has been logged instead of counting zeros', () => {
    expect(view.hasWearData).toBe(false);
    expect(view.headline).toBe(`${garments.length} pieces, none logged as worn yet.`);
    expect(view.facts.find((fact) => fact.id === 'wears')).toBeUndefined();
    expect(view.mostWorn).toEqual([]);
    expect(view.cost.ranked).toEqual([]);
  });

  it('still describes what the wardrobe is made of', () => {
    expect(view.categories.reduce((sum, bar) => sum + bar.count, 0)).toBe(garments.length);
    expect(view.categorySentence).toMatch(/are the biggest group: \d+ of \d+ pieces$/);
    expect(view.colors.length).toBeGreaterThan(0);
    expect(view.neutralSentence).not.toBeNull();
  });
});

describe('wear findings', () => {
  const base = demoWardrobe();
  const tee = byName(base, 'White crew tee');
  const jeans = byName(base, 'Dark indigo jeans');
  const blazer = byName(base, 'Navy blazer');
  const coat = byName(base, 'Camel wool coat');
  const garments = base.map((garment): Garment => {
    if (garment.id === jeans.id) return { ...garment, price: 120 };
    if (garment.id === blazer.id) return { ...garment, price: 240 };
    if (garment.id === coat.id) return { ...garment, price: 300 };
    if (garment.id === tee.id) return { ...garment, createdAt: RECENT };
    return garment;
  });
  const logs = [
    makeWearLog('w1', '2026-12-14', [jeans.id, blazer.id]),
    makeWearLog('w2', '2026-12-10', [jeans.id]),
    makeWearLog('w3', '2026-12-01', [jeans.id]),
    // Long ago: the blazer's only other outing, and outside the last 30 days.
    makeWearLog('w4', '2026-07-01', [byName(base, 'Olive polo').id]),
    // In the future: ignored.
    makeWearLog('w5', '2026-12-20', [tee.id]),
  ];
  const view = buildInsightsView(garments, logs, TODAY);

  it('leads with how much of the wardrobe has been worn', () => {
    expect(view.hasWearData).toBe(true);
    expect(view.wornCount).toBe(3);
    expect(view.headline).toBe(`You have worn 3 of your ${garments.length} pieces.`);
    expect(view.facts.find((fact) => fact.id === 'wears')?.text).toBe('3 outfits worn in the last 30 days.');
  });

  it('ranks the most worn pieces with a share of the top count', () => {
    expect(view.mostWorn.map((piece) => [piece.garment.name, piece.count])).toEqual([
      ['Dark indigo jeans', 3],
      ['Olive polo', 1],
      ['Navy blazer', 1],
    ]);
    expect(view.mostWorn[0]?.fraction).toBe(1);
    expect(view.mostWorn[1]?.fraction).toBeCloseTo(1 / 3);
  });

  it('lists a piece as resting once it was worn and then left, never as unworn too', () => {
    expect(view.resting.map((piece) => piece.garment.name)).toEqual(['Olive polo']);
    expect(view.resting[0]?.lastWorn).toBe('2026-07-01');
    expect(view.resting[0]?.idleDays).toBeGreaterThanOrEqual(DORMANT_AFTER_DAYS);
    const unwornIds = new Set(view.neverWorn.map((piece) => piece.garment.id));
    expect(view.resting.some((piece) => unwornIds.has(piece.garment.id))).toBe(false);
    expect(view.neverWorn).toHaveLength(garments.length - 3);
  });

  it('puts the longest-sitting unworn pieces first and new ones last', () => {
    const last = view.neverWorn[view.neverWorn.length - 1];
    // The tee was added two weeks ago: not dormant, so it has no idle time and sorts last.
    expect(last?.garment.id).toBe(tee.id);
    expect(last?.idleDays).toBeNull();
    expect(view.neverWorn[0]?.idleDays).toBeGreaterThanOrEqual(DORMANT_AFTER_DAYS);
  });

  it('ranks cost per wear best first, with the price and the wears behind it', () => {
    expect(view.cost.pricedCount).toBe(3);
    expect(view.cost.ranked.map((piece) => [piece.garment.name, piece.perWear, piece.wears])).toEqual([
      ['Dark indigo jeans', 40, 3],
      ['Navy blazer', 240, 1],
    ]);
    expect(view.cost.unworn).toEqual({ count: 1, total: 300 });
    expect(view.facts.find((fact) => fact.id === 'value')?.text).toBe(
      '660 spent on the 3 pieces with a price.',
    );
  });

  it('leaves archived pieces out and says so', () => {
    const withArchived = garments.map((garment) =>
      garment.id === coat.id ? { ...garment, archived: true } : garment,
    );
    const next = buildInsightsView(withArchived, logs, TODAY);
    expect(next.archivedCount).toBe(1);
    expect(next.activeCount).toBe(garments.length - 1);
    expect(next.cost.unworn).toBeNull();
    expect(next.facts.find((fact) => fact.id === 'archived')?.text).toBe(
      '1 archived piece is left out of everything here.',
    );
    expect(next.neverWorn.some((piece) => piece.garment.id === coat.id)).toBe(false);
  });
});

describe('splits', () => {
  it('needs a few pieces before it says anything about them', () => {
    const three = recent(demoWardrobe().slice(0, MIN_PIECES_FOR_SPLITS - 1));
    const view = buildInsightsView(three, [], TODAY);
    expect(view.categorySentence).toBeNull();
    expect(view.neutralSentence).toBeNull();
    // The bars are still there, including kinds with nothing in them.
    expect(view.categories).toHaveLength(6);
    expect(view.categories.find((bar) => bar.category === 'shoes')?.count).toBe(0);
  });

  it('scales bars against the biggest group', () => {
    const view = buildInsightsView(recent(demoWardrobe()), [], TODAY);
    const biggest = Math.max(...view.categories.map((bar) => bar.count));
    for (const bar of view.categories) {
      expect(bar.fraction).toBeCloseTo(bar.count / biggest);
      expect(bar.share).toBeCloseTo(bar.count / view.activeCount);
    }
  });

  it('draws every colour in the band and names only the leading ones', () => {
    const hexes = [
      '#111111',
      '#111111',
      '#FAFAFA',
      '#C62828',
      '#2F5DA8',
      '#2E7D4F',
      '#F2D13D',
      '#6A3F8E',
      '#E8A0B4',
      '#1F7A7A',
      '#E8792B',
    ];
    const garments = hexes.map((hex, index) =>
      makeGarment(`c${index}`, makeAttributes(`Piece ${index}`, 'tshirt', hex, `Colour ${index}`), {
        createdAt: RECENT,
      }),
    );
    const view = buildInsightsView(garments, [], TODAY);
    // Ten different colours: one segment each, the biggest group first.
    expect(view.colors).toHaveLength(10);
    expect(view.colors[0]).toMatchObject({ name: 'Black', count: 2 });
    expect(view.colors.every((segment) => segment.hex !== null)).toBe(true);
    expect(view.colors.reduce((sum, segment) => sum + segment.count, 0)).toBe(hexes.length);
    // The legend names the first eight and counts the rest together.
    expect(view.colorLegend).toHaveLength(MAX_COLOR_LEGEND + 1);
    expect(view.colorLegend[view.colorLegend.length - 1]).toMatchObject({
      name: 'Other',
      hex: null,
      count: 2,
    });
    expect(view.colorLegend.reduce((sum, segment) => sum + segment.count, 0)).toBe(hexes.length);
  });

  it('has no "Other" entry when every colour fits in the legend', () => {
    const view = buildInsightsView(recent(demoWardrobe().slice(0, 5)), [], TODAY);
    expect(view.colorLegend).toEqual(view.colors);
  });
});

describe('gaps', () => {
  it('carries the engine gaps with a kind for the icon', () => {
    const base = demoWardrobe();
    const garments = [
      byName(base, 'White crew tee'),
      byName(base, 'Dark indigo jeans'),
      byName(base, 'Navy blazer'),
    ];
    const view = buildInsightsView(garments, [], TODAY);
    expect(view.gaps.map((gap) => [gap.id, gap.kind])).toEqual([
      ['no_shoes', 'missing'],
      ['no_waterproof', 'weather'],
      ['no_warm_outer', 'weather'],
    ]);
    for (const gap of view.gaps) expect(gap.message.length).toBeGreaterThan(0);
  });
});

describe('wording', () => {
  it('words the headline for every share of the wardrobe', () => {
    expect(usageHeadline(0, 0)).toBe('Nothing in rotation.');
    expect(usageHeadline(0, 1)).toBe('One piece, not logged as worn yet.');
    expect(usageHeadline(0, 12)).toBe('12 pieces, none logged as worn yet.');
    expect(usageHeadline(5, 12)).toBe('You have worn 5 of your 12 pieces.');
    expect(usageHeadline(12, 12)).toBe('You have worn all 12 of your pieces.');
    expect(usageHeadline(1, 1)).toBe('Your one piece has been worn.');
  });

  it('reads the share of neutrals, and stays quiet for a tiny wardrobe', () => {
    expect(neutralSentence(0.5, MIN_PIECES_FOR_SPLITS - 1)).toBeNull();
    expect(neutralSentence(0.95, 20)).toMatch(/^95% neutrals\. Everything goes together/);
    expect(neutralSentence(0.6, 20)).toMatch(/^60% neutrals\. A calm base/);
    expect(neutralSentence(0.3, 20)).toMatch(/^30% neutrals\. Plenty of colour/);
    expect(neutralSentence(0.1, 20)).toMatch(/^Only 10% neutrals/);
  });

  it('names the colours that lead', () => {
    expect(colorTitle([])).toBe('The colours you own');
    expect(colorTitle([{ name: 'Navy', hex: '#1B2A49' }])).toBe('Navy is the one colour you own');
    expect(
      colorTitle([
        { name: 'Black', hex: '#111111' },
        { name: 'Navy', hex: '#1B2A49' },
        { name: 'Other', hex: null },
      ]),
    ).toBe('Black leads, then navy');
  });

  it('says how long a piece has sat', () => {
    const ago = (day: string): string => `on ${day}`;
    expect(idleLabel({ idleDays: 90, lastWorn: '2026-09-16' }, ago)).toBe('Last worn on 2026-09-16');
    expect(idleLabel({ idleDays: 90, lastWorn: null }, ago)).toBe('Never worn, added 3 months ago');
    expect(idleLabel({ idleDays: null, lastWorn: null }, ago)).toBe('Never worn');
  });

  it('turns days into a rough length of time', () => {
    expect(daysInWords(1)).toBe('1 day');
    expect(daysInWords(13)).toBe('13 days');
    expect(daysInWords(14)).toBe('2 weeks');
    expect(daysInWords(63)).toBe('2 months');
    expect(daysInWords(400)).toBe('over a year');
    expect(daysInWords(-5)).toBe('0 days');
  });

  it('formats cost per wear without a currency', () => {
    expect(perWearLabel(18.333)).toBe('18.33 a wear');
    expect(perWearLabel(80)).toBe('80 a wear');
    expect(costDetail({ price: 240, wears: 3 })).toBe('240 over 3 wears');
    expect(costDetail({ price: 1240.5, wears: 1 })).toBe('1,240.50 over 1 wear');
  });
});
