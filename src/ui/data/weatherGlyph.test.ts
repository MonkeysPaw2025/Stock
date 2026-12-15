import { describe, expect, it } from 'vitest';

import { WeatherConditionSchema } from '@/shared/domain';

import { WEATHER_LABELS, weatherDescription, weatherGlyphName } from './weatherGlyph';

const CONDITIONS = WeatherConditionSchema.options;

describe('weatherGlyphName', () => {
  it('has a glyph and a label for every condition, day and night', () => {
    for (const condition of CONDITIONS) {
      expect(weatherGlyphName(condition, true)).toMatch(/-outline$/);
      expect(weatherGlyphName(condition, false)).toMatch(/-outline$/);
      expect(WEATHER_LABELS[condition].length).toBeGreaterThan(0);
    }
  });

  it('never shows a sun at night', () => {
    for (const condition of CONDITIONS) expect(weatherGlyphName(condition, false)).not.toContain('sunny');
  });

  it('gives each condition its own daytime glyph', () => {
    const names = CONDITIONS.map((condition) => weatherGlyphName(condition, true));
    expect(new Set(names).size).toBe(CONDITIONS.length);
  });

  it('only changes clear and partly cloudy skies at night', () => {
    for (const condition of CONDITIONS) {
      const changes = weatherGlyphName(condition, true) !== weatherGlyphName(condition, false);
      expect(changes, condition).toBe(condition === 'clear' || condition === 'partly_cloudy');
    }
  });
});

describe('weatherDescription', () => {
  it('mentions night only when the picture differs', () => {
    expect(weatherDescription('clear', true)).toBe('Clear');
    expect(weatherDescription('clear', false)).toBe('Clear, night');
    expect(weatherDescription('partly_cloudy', false)).toBe('Partly cloudy, night');
    expect(weatherDescription('rain', false)).toBe('Rain');
  });
});
