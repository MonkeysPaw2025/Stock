import { describe, expect, it } from 'vitest';

import {
  asSentence,
  availabilityNote,
  categoryLabel,
  colorListLabel,
  dayInSentence,
  formalityLabel,
  formatCostPerWear,
  formatCount,
  formatList,
  formatOutfitCount,
  formatPercent,
  formatPieceCount,
  formatPrice,
  garmentFactsLabel,
  garmentStateLabel,
  garmentSubtitle,
  itemLimitLabel,
  lowerFirst,
  occasionLabel,
  occasionsLedBy,
  outfitSourceLabel,
  pluralize,
  seasonsLabel,
  subcategoryLabel,
  truncateText,
  warmthLabel,
  wearSummary,
} from './format';
import { OCCASIONS } from '@/shared/taxonomy';

describe('counts', () => {
  it('pluralises and groups digits', () => {
    expect(formatPieceCount(0)).toBe('0 pieces');
    expect(formatPieceCount(1)).toBe('1 piece');
    expect(formatPieceCount(12)).toBe('12 pieces');
    expect(formatOutfitCount(1)).toBe('1 outfit');
    expect(formatOutfitCount(1240)).toBe('1,240 outfits');
    expect(pluralize(2, 'match', 'matches')).toBe('2 matches');
    expect(formatCount(128400)).toBe('128,400');
  });

  it('tolerates odd numbers', () => {
    expect(formatPieceCount(-3)).toBe('0 pieces');
    expect(formatPieceCount(2.9)).toBe('2 pieces');
    expect(formatPieceCount(Number.NaN)).toBe('0 pieces');
  });
});

describe('formatPrice', () => {
  it('drops decimals for whole amounts and keeps two otherwise', () => {
    expect(formatPrice(120)).toBe('120');
    expect(formatPrice(0)).toBe('0');
    expect(formatPrice(1240.5)).toBe('1,240.50');
    expect(formatPrice(19.999)).toBe('20');
    expect(formatPrice(0.05)).toBe('0.05');
    expect(formatPrice(1_000_000)).toBe('1,000,000');
  });

  it('is null for an absent or unusable price', () => {
    expect(formatPrice(null)).toBeNull();
    expect(formatPrice(undefined)).toBeNull();
    expect(formatPrice(Number.NaN)).toBeNull();
    expect(formatPrice(-1)).toBeNull();
  });

  it('divides by wears for the cost per wear', () => {
    expect(formatCostPerWear(120, 4)).toBe('30');
    expect(formatCostPerWear(100, 3)).toBe('33.33');
    expect(formatCostPerWear(100, 0)).toBeNull();
    expect(formatCostPerWear(null, 3)).toBeNull();
  });
});

describe('lists and labels', () => {
  it('joins lists like a sentence', () => {
    expect(formatList([])).toBe('');
    expect(formatList(['a'])).toBe('a');
    expect(formatList(['a', 'b'])).toBe('a and b');
    expect(formatList(['a', 'b', 'c'])).toBe('a, b and c');
    expect(formatList(['a', '', 'c'])).toBe('a and c');
  });

  it('lower-cases a label for mid-sentence use without breaking acronyms', () => {
    expect(lowerFirst('Blazer')).toBe('blazer');
    expect(lowerFirst('T-shirt')).toBe('T-shirt');
    expect(lowerFirst('AI stylist')).toBe('AI stylist');
    expect(lowerFirst('')).toBe('');
  });

  it('ends a sentence with one full stop and no more', () => {
    expect(asSentence('Add at least one bottom or a one-piece')).toBe(
      'Add at least one bottom or a one-piece.',
    );
    expect(asSentence('Every top is in the laundry.')).toBe('Every top is in the laundry.');
    expect(asSentence('  ')).toBe('');
  });

  it('puts the current occasion first and keeps every other one once', () => {
    const order = occasionsLedBy('date');
    expect(order[0]).toBe('date');
    expect([...order].sort()).toEqual([...OCCASIONS].sort());
  });

  it('labels domain values', () => {
    expect(occasionLabel('smart_casual')).toBe('Smart casual');
    expect(occasionLabel(null)).toBe('Any occasion');
    expect(occasionLabel(null, 'No occasion')).toBe('No occasion');
    expect(subcategoryLabel('dress_shoes')).toBe('Dress shoes');
    expect(categoryLabel('top')).toBe('Top');
    expect(categoryLabel('accessory', true)).toBe('Accessories');
    expect(outfitSourceLabel('ai')).toBe('From the AI stylist');
    expect(outfitSourceLabel('engine')).toBe('Picked on this device');
  });

  it('describes colours and seasons', () => {
    expect(colorListLabel([{ name: 'Navy' }])).toBe('Navy');
    expect(colorListLabel([{ name: 'Navy' }, { name: 'White' }])).toBe('Navy and white');
    expect(seasonsLabel(['summer', 'spring'])).toBe('Spring and summer');
    expect(seasonsLabel(['winter'])).toBe('Winter');
    expect(seasonsLabel(['spring', 'summer', 'autumn', 'winter'])).toBe('All year');
    expect(seasonsLabel([])).toBe('No season');
  });

  it('summarises a garment', () => {
    expect(garmentSubtitle({ subcategory: 'blazer', colors: [{ hex: '#1B2A49', name: 'Navy' }] })).toBe(
      'Blazer · Navy',
    );
    expect(garmentSubtitle({ subcategory: 'blazer', colors: [] })).toBe('Blazer');
    expect(garmentFactsLabel({ material: 'wool', formality: 3, warmth: 3 })).toBe(
      'Wool · Smart casual · Medium warmth',
    );
    expect(garmentFactsLabel({ material: 'wool', formality: 4, warmth: 5 })).toBe(
      'Wool · Business · Very warm',
    );
    expect([1, 2, 3, 4, 5].map(warmthLabel)).toEqual([
      'Very light warmth',
      'Light warmth',
      'Medium warmth',
      'Warm',
      'Very warm',
    ]);
    expect(warmthLabel(9)).toBe('');
    expect(formalityLabel(3)).toBe('Smart casual');
    expect(formalityLabel(0)).toBe('');
    expect(garmentStateLabel({ archived: true, inLaundry: true })).toBe('Archived');
    expect(garmentStateLabel({ archived: false, inLaundry: true })).toBe('In the laundry');
    expect(garmentStateLabel({ archived: false, inLaundry: false })).toBeNull();
  });
});

describe('wearSummary', () => {
  it('reads naturally for none, one and many wears', () => {
    expect(wearSummary(0, null, '2026-12-15')).toBe('Never worn');
    expect(wearSummary(1, '2026-12-15', '2026-12-15')).toBe('Worn once, today');
    expect(wearSummary(4, '2026-12-01', '2026-12-15')).toBe('Worn 4 times, last 2 weeks ago');
    expect(wearSummary(4, null, '2026-12-15')).toBe('Worn 4 times');
  });
});

describe('dayInSentence', () => {
  it('lower-cases the relative days and keeps dates as they are', () => {
    expect(dayInSentence('2026-12-15', '2026-12-15')).toBe('today');
    expect(dayInSentence('2026-12-16', '2026-12-15')).toBe('tomorrow');
    expect(dayInSentence('2026-12-14', '2026-12-15')).toBe('yesterday');
    expect(dayInSentence('2026-12-18', '2026-12-15')).toBe('Fri 18 Dec');
    expect(dayInSentence('2027-01-02', '2026-12-15')).toBe('Sat 2 Jan 2027');
  });
});

describe('itemLimitLabel', () => {
  it('reads the limit and never shows more used than the limit', () => {
    expect(itemLimitLabel({ limit: 10, used: 7 })).toBe('7 of 10 free pieces used');
    expect(itemLimitLabel({ limit: 10, used: 14 })).toBe('10 of 10 free pieces used');
    expect(itemLimitLabel({ limit: null, used: 40 })).toBeNull();
  });
});

describe('formatPercent and truncateText', () => {
  it('formats a share', () => {
    expect(formatPercent(0.684)).toBe('68%');
    expect(formatPercent(2)).toBe('100%');
    expect(formatPercent(Number.NaN)).toBe('0%');
  });

  it('cuts on a word boundary', () => {
    expect(truncateText('Short', 20)).toBe('Short');
    expect(truncateText('Navy blazer with grey trousers and loafers', 24)).toBe('Navy blazer with grey…');
    expect(truncateText('Supercalifragilisticexpialidocious', 10)).toBe('Supercali…');
  });
});

describe('availabilityNote', () => {
  const piece = (name: string, state: { archived?: boolean; inLaundry?: boolean } = {}) => ({
    name,
    archived: state.archived ?? false,
    inLaundry: state.inLaundry ?? false,
  });

  it('says nothing when every piece can be worn', () => {
    expect(availabilityNote([piece('Tee'), piece('Jeans')])).toBeNull();
  });

  it('names the pieces under the reason', () => {
    expect(availabilityNote([piece('Navy blazer', { inLaundry: true }), piece('Jeans')])).toBe(
      'In the laundry: Navy blazer.',
    );
    expect(availabilityNote([piece('Tee', { inLaundry: true }), piece('Jeans', { inLaundry: true })])).toBe(
      'In the laundry: Tee and Jeans.',
    );
    expect(availabilityNote([piece('Old coat', { archived: true })])).toBe('Archived: Old coat.');
  });

  it('covers both reasons, and an archived piece in the laundry counts as archived', () => {
    expect(
      availabilityNote([
        piece('Tee', { inLaundry: true }),
        piece('Old coat', { archived: true, inLaundry: true }),
      ]),
    ).toBe('In the laundry: Tee. Archived: Old coat.');
  });

  it('counts instead of listing more than three', () => {
    const many = ['A', 'B', 'C', 'D'].map((name) => piece(name, { inLaundry: true }));
    expect(availabilityNote(many)).toBe('In the laundry: 4 pieces.');
  });
});
