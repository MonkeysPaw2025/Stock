import { describe, expect, it } from 'vitest';

import type { Occasion } from '@/shared/taxonomy';

import { normalizeWeek, setWeekdayOccasion, WEEKDAY_DISPLAY_ORDER, WORKDAYS } from './week';

describe('normalizeWeek', () => {
  it('always returns seven known occasions', () => {
    expect(normalizeWeek(null)).toEqual(Array(7).fill('everyday'));
    expect(normalizeWeek(undefined)).toHaveLength(7);
    expect(normalizeWeek(['work'])).toEqual(['work', ...Array<Occasion>(6).fill('everyday')]);
    expect(normalizeWeek(Array<Occasion>(9).fill('party'))).toHaveLength(7);
    expect(normalizeWeek(['brunch' as Occasion, 'work'])[0]).toBe('everyday');
  });
});

describe('setWeekdayOccasion', () => {
  it('changes one day and leaves the input alone', () => {
    const before = normalizeWeek(null);
    const after = setWeekdayOccasion(before, 6, 'active');
    expect(after[6]).toBe('active');
    expect(before[6]).toBe('everyday');
    expect(after.filter((occasion) => occasion === 'everyday')).toHaveLength(6);
  });

  it('repairs a short week while it writes', () => {
    expect(setWeekdayOccasion(['work'], 3, 'date')).toEqual([
      'work',
      'everyday',
      'everyday',
      'date',
      'everyday',
      'everyday',
      'everyday',
    ]);
  });
});

describe('the display order', () => {
  it('lists every day once, Monday first and Sunday last', () => {
    expect(WEEKDAY_DISPLAY_ORDER[0]).toBe(1);
    expect(WEEKDAY_DISPLAY_ORDER[6]).toBe(0);
    expect([...WEEKDAY_DISPLAY_ORDER].sort()).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });

  it('has Monday to Friday as workdays', () => {
    expect(WORKDAYS).toEqual([1, 2, 3, 4, 5]);
  });
});
