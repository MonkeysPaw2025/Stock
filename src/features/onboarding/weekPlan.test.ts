import { describe, expect, it } from 'vitest';

import { setWeekdayOccasion } from '@/features/common/week';
import { DEFAULT_STYLE_PROFILE, StyleProfileSchema } from '@/shared/domain';

import { matchWeekPreset, WEEK_PRESETS, weekdayOccasionLabel, weekForPreset } from './weekPlan';

describe('week presets', () => {
  it('every preset is a week the profile schema accepts', () => {
    for (const preset of WEEK_PRESETS) {
      const parsed = StyleProfileSchema.safeParse({
        ...DEFAULT_STYLE_PROFILE,
        weekdayOccasions: preset.occasions,
      });
      expect(parsed.success, preset.id).toBe(true);
    }
  });

  it('the first preset is the default profile, so one tap is enough', () => {
    expect(WEEK_PRESETS[0]?.occasions).toEqual(DEFAULT_STYLE_PROFILE.weekdayOccasions);
    expect(matchWeekPreset(DEFAULT_STYLE_PROFILE.weekdayOccasions)).toBe('office');
  });

  it('presets are all different, so at most one matches', () => {
    const weeks = WEEK_PRESETS.map((preset) => preset.occasions.join(','));
    expect(new Set(weeks).size).toBe(WEEK_PRESETS.length);
    for (const preset of WEEK_PRESETS) expect(matchWeekPreset(preset.occasions)).toBe(preset.id);
  });

  it('the hybrid week is in the office from Tuesday to Thursday', () => {
    expect(weekForPreset('hybrid')).toEqual([
      'everyday',
      'everyday',
      'work',
      'work',
      'work',
      'everyday',
      'everyday',
    ]);
  });

  it('a week the user changed matches no preset', () => {
    const custom = setWeekdayOccasion(weekForPreset('office'), 5, 'smart_casual');
    expect(matchWeekPreset(custom)).toBeNull();
  });
});

describe('editing a week', () => {
  it('changes one day and leaves the input alone', () => {
    const before = weekForPreset('office');
    const after = setWeekdayOccasion(before, 6, 'active');
    expect(after[6]).toBe('active');
    expect(before[6]).toBe('everyday');
    expect(after.filter((occasion, index) => occasion !== before[index])).toEqual(['active']);
  });

  it('changing a day back makes the preset match again', () => {
    const changed = setWeekdayOccasion(weekForPreset('casual'), 3, 'work');
    expect(matchWeekPreset(setWeekdayOccasion(changed, 3, 'everyday'))).toBe('casual');
  });

  it('labels a day with its occasion', () => {
    expect(weekdayOccasionLabel(weekForPreset('smart'), 2)).toBe('Smart casual');
    expect(weekdayOccasionLabel(weekForPreset('smart'), 0)).toBe('Everyday');
  });
});
