import { describe, expect, it } from 'vitest';

import { wardrobeInsights } from '@/engine';
import { byName, demoWardrobe, FIXTURE_TODAY, makeWearLog } from '@/engine/testFixtures';
import { normalizeWeek, setWeekdayOccasion } from '@/features/common/week';
import { DEFAULT_STYLE_PROFILE } from '@/shared/domain';
import type { ColorProfile } from '@/shared/domain';
import type { Occasion } from '@/shared/taxonomy';

import {
  cleanDisplayName,
  colorProfileRowValue,
  colorProfileSourceLabel,
  colorsSummary,
  goalsSummary,
  headlineStats,
  MAX_NAME_LENGTH,
  MAX_PROFILE_COLORS,
  monogram,
  NOT_SET,
  profileColors,
  profileTagline,
  vibesSummary,
  weekSummary,
  withAvoidedColors,
  withLikedColors,
  withWorkdays,
  workdaysAre,
} from './profileLogic';

describe('the name', () => {
  it('is trimmed, has inner white space collapsed and is cut at the limit', () => {
    expect(cleanDisplayName('  Sam   Rivera \n')).toBe('Sam Rivera');
    expect(cleanDisplayName('x'.repeat(60))).toHaveLength(MAX_NAME_LENGTH);
    // The cut must not leave a trailing space behind.
    expect(cleanDisplayName(`${'x'.repeat(MAX_NAME_LENGTH - 1)} yz`)).toBe('x'.repeat(MAX_NAME_LENGTH - 1));
  });

  it('is null when nothing is left', () => {
    expect(cleanDisplayName('')).toBeNull();
    expect(cleanDisplayName('   \t ')).toBeNull();
  });

  it('gives an initial only for a name that starts with a letter', () => {
    expect(monogram('sam')).toBe('S');
    expect(monogram('  Émile')).toBe('É');
    expect(monogram('007')).toBeNull();
    expect(monogram(null)).toBeNull();
    expect(monogram('')).toBeNull();
  });
});

describe('row summaries', () => {
  it('lists style words in sentence case, and says so when there are none', () => {
    expect(vibesSummary(['minimal', 'classic'])).toBe('Minimal, classic');
    expect(vibesSummary([])).toBe(NOT_SET);
  });

  it('spells out one goal and counts the rest', () => {
    expect(goalsSummary([])).toBe(NOT_SET);
    expect(goalsSummary(['save_time'])).toBe('Get dressed faster');
    expect(goalsSummary(['save_time', 'wear_more', 'find_style'])).toBe('Get dressed faster and 2 more');
  });

  it('leads the tagline with style words and never says a bare "Both"', () => {
    expect(profileTagline({ presentation: 'both', vibes: ['minimal', 'classic'] })).toBe('Minimal, classic');
    expect(profileTagline({ presentation: 'both', vibes: [] })).toBe('Menswear and womenswear');
    expect(profileTagline({ presentation: 'menswear', vibes: [] })).toBe('Menswear');
  });

  it('names stored colours, dropping duplicates and anything that is not a colour', () => {
    expect(profileColors(['#1b2a49', '#1B2A49', 'nope', '#FAFAFA'])).toEqual([
      { hex: '#1B2A49', name: 'Navy' },
      { hex: '#FAFAFA', name: 'White' },
    ]);
  });

  it('summarises colours by name and counts what does not fit', () => {
    expect(colorsSummary([])).toBe(NOT_SET);
    expect(colorsSummary(['#1B2A49', '#FAFAFA'])).toBe('Navy, white');
    expect(colorsSummary(['#1B2A49', '#FAFAFA', '#6B6B2D', '#111111', '#C62828'])).toBe(
      'Navy, white, olive and 2 more',
    );
  });
});

describe('liked and avoided colours', () => {
  const profile = { likedColors: ['#1B2A49', '#FAFAFA'], avoidedColors: ['#E8792B', '#D4A017'] };

  it('takes a newly liked colour off the avoid list', () => {
    expect(withLikedColors(profile, ['#1B2A49', '#E8792B'])).toEqual({
      likedColors: ['#1B2A49', '#E8792B'],
      avoidedColors: ['#D4A017'],
    });
  });

  it('takes a newly avoided colour off the liked list', () => {
    expect(withAvoidedColors(profile, ['#E8792B', '#fafafa'])).toEqual({
      likedColors: ['#1B2A49'],
      avoidedColors: ['#E8792B', '#FAFAFA'],
    });
  });

  it('never stores more than the profile can hold', () => {
    const many = [
      '#111111',
      '#36383D',
      '#8A8D91',
      '#C9CBCE',
      '#FAFAFA',
      '#F1E9D8',
      '#D8C3A5',
      '#B98E62',
      '#C19A6B',
      '#6B4226',
    ];
    expect(withLikedColors(profile, many).likedColors).toHaveLength(MAX_PROFILE_COLORS);
    expect(withAvoidedColors(profile, many).avoidedColors).toHaveLength(MAX_PROFILE_COLORS);
  });
});

describe('the usual week', () => {
  const office = DEFAULT_STYLE_PROFILE.weekdayOccasions;

  it('folds runs of the same occasion, Monday first', () => {
    expect(weekSummary(office)).toBe('Work Mon to Fri · Everyday Sat, Sun');
  });

  it('reads a week of one occasion as a whole', () => {
    expect(weekSummary(Array<Occasion>(7).fill('everyday'))).toBe('Everyday all week');
  });

  it('names a single day and a pair of days as they are', () => {
    // Sunday first: everyday, work, everyday, work, work, date, everyday.
    const week: Occasion[] = ['everyday', 'work', 'everyday', 'work', 'work', 'date', 'everyday'];
    expect(weekSummary(week)).toBe('Work Mon · Everyday Tue · Work Wed, Thu · Date Fri · Everyday Sat, Sun');
  });

  it('reads anything that is not a week as an everyday week', () => {
    expect(normalizeWeek(null)).toEqual(Array(7).fill('everyday'));
    expect(normalizeWeek(['work', 'nonsense' as Occasion])).toEqual([
      'work',
      'everyday',
      'everyday',
      'everyday',
      'everyday',
      'everyday',
      'everyday',
    ]);
  });

  it('changes one day without touching the stored array', () => {
    const next = setWeekdayOccasion(office, 6, 'party');
    expect(next[6]).toBe('party');
    expect(office[6]).toBe('everyday');
    expect(next.slice(0, 6)).toEqual(office.slice(0, 6));
  });

  it('copies an occasion to Monday through Friday only', () => {
    const next = withWorkdays(office, 'smart_casual');
    expect(next).toEqual([
      'everyday',
      'smart_casual',
      'smart_casual',
      'smart_casual',
      'smart_casual',
      'smart_casual',
      'everyday',
    ]);
    expect(workdaysAre(next, 'smart_casual')).toBe(true);
    expect(workdaysAre(setWeekdayOccasion(next, 3, 'work'), 'smart_casual')).toBe(false);
  });
});

describe('the colour profile row', () => {
  const colorProfile = { season: 'true_autumn', source: 'quiz' } as ColorProfile;

  it('shows the season, or that the analysis has not been done', () => {
    expect(colorProfileRowValue(colorProfile)).toBe('True Autumn');
    expect(colorProfileRowValue(null)).toBe('Not done');
  });

  it('never passes a quiz result off as a photo reading', () => {
    expect(colorProfileSourceLabel('quiz')).toBe('From the colour quiz');
    expect(colorProfileSourceLabel('ai')).toBe('Read from a photo');
  });
});

describe('headline numbers', () => {
  const garments = demoWardrobe();

  it('has none for an empty wardrobe', () => {
    expect(headlineStats({ insights: wardrobeInsights([], [], FIXTURE_TODAY), outfitCount: 0 })).toEqual([]);
  });

  it('stands saved outfits in for wear figures until something has been worn', () => {
    const stats = headlineStats({ insights: wardrobeInsights(garments, [], FIXTURE_TODAY), outfitCount: 1 });
    expect(stats.map((stat) => stat.id)).toEqual(['pieces', 'outfits']);
    expect(stats[0]).toMatchObject({ value: String(garments.length), label: 'Pieces', caption: null });
    expect(stats[1]).toMatchObject({ value: '1', label: 'Saved outfit' });
  });

  it('shows wears and never-worn pieces once there is a history', () => {
    const tee = byName(garments, 'White crew tee');
    const jeans = byName(garments, 'Dark indigo jeans');
    const logs = [
      makeWearLog('w1', '2026-12-14', [tee.id, jeans.id]),
      makeWearLog('w2', '2026-10-01', [tee.id]),
    ];
    const archived = garments.map((garment, index) =>
      index === garments.length - 1 ? { ...garment, archived: true } : garment,
    );
    const stats = headlineStats({
      insights: wardrobeInsights(archived, logs, FIXTURE_TODAY),
      outfitCount: 3,
    });
    expect(stats.map((stat) => stat.id)).toEqual(['pieces', 'wears', 'unworn']);
    expect(stats[0]).toMatchObject({ value: String(garments.length - 1), caption: '1 archived' });
    // Only the log inside the last 30 days counts.
    expect(stats[1]).toMatchObject({ value: '1', label: 'Wear', caption: 'Last 30 days' });
    expect(stats[2]).toMatchObject({
      value: String(garments.length - 3),
      label: 'Never worn',
      caption: `Of ${garments.length - 1}`,
    });
  });
});
