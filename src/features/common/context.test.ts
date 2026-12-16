import { describe, expect, it } from 'vitest';

import { generateOutfits } from '@/engine';
import { demoWardrobe } from '@/engine/testFixtures';
import { DEFAULT_STYLE_PROFILE } from '@/shared/domain';
import type { Weather } from '@/shared/domain';

import {
  buildOutfitContext,
  contextForRequest,
  defaultOccasionFor,
  msUntilNextDay,
  suggestionSeed,
  weatherForDay,
  weatherForRequest,
} from './context';

const weather = (temperatureC: number, locationName: string | null = 'Lisbon'): Weather => ({
  temperatureC,
  feelsLikeC: temperatureC,
  highC: temperatureC + 3,
  lowC: temperatureC - 3,
  precipitationProbability: 10,
  precipitationMm: 0,
  windKph: 8,
  condition: 'clear',
  isDay: true,
  locationName,
  fetchedAt: '2026-12-15T08:00:00.000Z',
});

const TODAY = '2026-12-15';

describe('weatherForDay', () => {
  const now = weather(11);
  const forecast = { '2026-12-15': weather(12), '2026-12-16': weather(14) };

  it('prefers the forecast for the day', () => {
    expect(weatherForDay('2026-12-15', TODAY, { weather: now, forecast })).toBe(forecast['2026-12-15']);
    expect(weatherForDay('2026-12-16', TODAY, { weather: now, forecast })).toBe(forecast['2026-12-16']);
  });

  it('falls back to the current weather for today only', () => {
    expect(weatherForDay(TODAY, TODAY, { weather: now, forecast: {} })).toBe(now);
    expect(weatherForDay('2026-12-16', TODAY, { weather: now, forecast: {} })).toBeNull();
  });

  it('is null when nothing is known', () => {
    expect(weatherForDay(TODAY, TODAY, { weather: null, forecast: {} })).toBeNull();
    expect(weatherForDay('2026-12-30', TODAY, { weather: now, forecast })).toBeNull();
  });

  it('does not read inherited keys as forecast days', () => {
    expect(weatherForDay('constructor', TODAY, { weather: now, forecast })).toBeNull();
    expect(weatherForDay('__proto__', TODAY, { weather: now, forecast })).toBeNull();
  });
});

describe('defaultOccasionFor', () => {
  // 2026-12-15 is a Tuesday, 2026-12-19 a Saturday.
  it('uses the plan for that day first', () => {
    expect(defaultOccasionFor(TODAY, { date: TODAY, occasion: 'date' }, DEFAULT_STYLE_PROFILE)).toBe('date');
  });

  it('falls back to the weekday default when there is no plan or the plan has no occasion', () => {
    expect(defaultOccasionFor(TODAY, null, DEFAULT_STYLE_PROFILE)).toBe('work');
    expect(defaultOccasionFor('2026-12-19', null, DEFAULT_STYLE_PROFILE)).toBe('everyday');
    expect(defaultOccasionFor(TODAY, { date: TODAY, occasion: null }, DEFAULT_STYLE_PROFILE)).toBe('work');
  });

  it('ignores a plan for another day', () => {
    expect(defaultOccasionFor(TODAY, { date: '2026-12-16', occasion: 'party' }, DEFAULT_STYLE_PROFILE)).toBe(
      'work',
    );
  });

  it('survives a malformed day or a short weekday list', () => {
    expect(defaultOccasionFor('not-a-day', null, DEFAULT_STYLE_PROFILE)).toBe('everyday');
    expect(defaultOccasionFor(TODAY, null, { weekdayOccasions: [] })).toBe('everyday');
  });
});

describe('contexts', () => {
  it('builds the engine context', () => {
    const sky = weather(9);
    expect(buildOutfitContext(TODAY, 'work', sky)).toEqual({ date: TODAY, occasion: 'work', weather: sky });
    expect(buildOutfitContext(TODAY, 'lounge', null).weather).toBeNull();
  });

  it('strips the place name from what is sent, and nothing else', () => {
    const context = buildOutfitContext(TODAY, 'work', weather(9, 'Lisbon'));
    const sent = contextForRequest(context);
    expect(sent.weather?.locationName).toBeNull();
    expect(sent).toEqual({ ...context, weather: { ...weather(9, 'Lisbon'), locationName: null } });
    // The original is left alone.
    expect(context.weather?.locationName).toBe('Lisbon');
    expect(weatherForRequest(null)).toBeNull();
    expect(contextForRequest(buildOutfitContext(TODAY, 'work', null)).weather).toBeNull();
  });
});

describe('suggestionSeed', () => {
  it('is the engine default for round 0 and distinct afterwards', () => {
    const context = buildOutfitContext(TODAY, 'work', null);
    expect(suggestionSeed(context)).toBe('2026-12-15|work');
    expect(suggestionSeed(context, 0)).toBe('2026-12-15|work');
    expect(suggestionSeed(context, 2)).toBe('2026-12-15|work|2');
    expect(suggestionSeed(context, -1)).toBe('2026-12-15|work');
    expect(suggestionSeed({ date: '2026-12-16', occasion: 'work' })).not.toBe(suggestionSeed(context));
  });

  it('matches what the engine uses when no seed is given', () => {
    const context = buildOutfitContext(TODAY, 'everyday', null);
    const garments = demoWardrobe();
    const byDefault = generateOutfits({ garments, context });
    expect(byDefault.length).toBeGreaterThan(0);
    // An explicit round-0 seed and no seed at all are the same request.
    expect(generateOutfits({ garments, context, seed: suggestionSeed(context) })).toEqual(byDefault);
  });
});

describe('msUntilNextDay', () => {
  it('reaches just past the next local midnight', () => {
    const late = new Date(2026, 11, 15, 23, 59, 30, 0);
    expect(msUntilNextDay(late)).toBe(30_000 + 250);
    const morning = new Date(2026, 11, 15, 0, 0, 0, 0);
    expect(msUntilNextDay(morning)).toBe(24 * 60 * 60 * 1000 + 250);
  });

  it('never returns less than a second', () => {
    const edge = new Date(2026, 11, 15, 23, 59, 59, 999);
    expect(msUntilNextDay(edge)).toBeGreaterThanOrEqual(1000);
  });
});
