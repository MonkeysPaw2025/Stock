import { describe, expect, it } from 'vitest';

import { needsRainProtection, temperatureBand } from '@/engine';
import { parseForecastResponse, parsePlaceSearchResponse } from '@/services/weather';

import { shiftDay } from './seed';
import { forecastFixture, geocodingFixture } from './weather';

const TODAY = '2026-12-15';

describe('forecast fixtures', () => {
  it.each([
    ['mild', 'mild', 'clear', false],
    ['cold-wet', 'cold', 'rain', true],
    ['hot', 'hot', 'clear', false],
    ['snow', 'freezing', 'snow', true],
  ] as const)('"%s" reads as %s and %s in the app', (scenario, band, condition, wet) => {
    const bundle = parseForecastResponse(forecastFixture(scenario, TODAY, 7), { locationName: 'Lisbon' });
    expect(temperatureBand(bundle.current.feelsLikeC)).toBe(band);
    expect(bundle.current.condition).toBe(condition);
    expect(needsRainProtection(bundle.current)).toBe(wet);
    expect(bundle.current.isDay).toBe(true);
    expect(Object.keys(bundle.forecast)).toEqual(
      Array.from({ length: 7 }, (_unused, day) => shiftDay(TODAY, day)),
    );
    // Today's entry in the daily forecast tells the same story as the current conditions.
    expect(temperatureBand(bundle.forecast[TODAY]?.feelsLikeC ?? Number.NaN)).toBe(band);
  });

  it('returns as many days as were asked for', () => {
    const bundle = parseForecastResponse(forecastFixture('mild', TODAY, 3));
    expect(Object.keys(bundle.forecast)).toHaveLength(3);
  });
});

describe('place search fixture', () => {
  it('finds places by the start of their name', () => {
    const places = parsePlaceSearchResponse(geocodingFixture('ber'));
    expect(places.map((place) => place.label)).toEqual([
      'Berlin, Land Berlin, Germany',
      'Berlin, New Hampshire, United States',
      'Bergen, Vestland, Norway',
    ]);
  });

  it('answers the way the service does when nothing matches', () => {
    expect(geocodingFixture('zzz')).not.toHaveProperty('results');
    expect(parsePlaceSearchResponse(geocodingFixture('zzz'))).toEqual([]);
  });
});
