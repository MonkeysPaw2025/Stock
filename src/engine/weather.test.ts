import { describe, expect, it } from 'vitest';

import { makeWeather, rainyWeather } from './testFixtures';
import {
  TEMPERATURE_BANDS,
  TEMPERATURE_BAND_MIN_C,
  cToF,
  conditionsFor,
  describeWeather,
  formatTemperature,
  needsRainProtection,
  temperatureBand,
  weatherPhrase,
} from './weather';

describe('temperatureBand', () => {
  it('uses the documented thresholds, lower bound inclusive', () => {
    expect(temperatureBand(-12)).toBe('freezing');
    expect(temperatureBand(0.9)).toBe('freezing');
    expect(temperatureBand(1)).toBe('cold');
    expect(temperatureBand(8.9)).toBe('cold');
    expect(temperatureBand(9)).toBe('cool');
    expect(temperatureBand(14.9)).toBe('cool');
    expect(temperatureBand(15)).toBe('mild');
    expect(temperatureBand(20.9)).toBe('mild');
    expect(temperatureBand(21)).toBe('warm');
    expect(temperatureBand(26.9)).toBe('warm');
    expect(temperatureBand(27)).toBe('hot');
    expect(temperatureBand(41)).toBe('hot');
  });

  it('agrees with the exported threshold table and never regresses as it gets warmer', () => {
    for (const band of TEMPERATURE_BANDS) {
      const min = TEMPERATURE_BAND_MIN_C[band];
      if (Number.isFinite(min)) expect(temperatureBand(min)).toBe(band);
    }
    let previous = 0;
    for (let celsius = -20; celsius <= 45; celsius += 0.5) {
      const index = TEMPERATURE_BANDS.indexOf(temperatureBand(celsius));
      expect(index).toBeGreaterThanOrEqual(previous);
      previous = index;
    }
    expect(temperatureBand(Number.NaN)).toBe('mild');
  });
});

describe('needsRainProtection', () => {
  it('is true for wet conditions and for likely rain', () => {
    expect(needsRainProtection(rainyWeather(12))).toBe(true);
    for (const condition of ['drizzle', 'rain', 'snow', 'storm'] as const) {
      expect(needsRainProtection(makeWeather(10, { condition, precipitationProbability: 0 }))).toBe(true);
    }
    expect(needsRainProtection(makeWeather(10, { condition: 'cloudy', precipitationProbability: 50 }))).toBe(
      true,
    );
    expect(
      needsRainProtection(
        makeWeather(10, { condition: 'cloudy', precipitationProbability: 35, precipitationMm: 3 }),
      ),
    ).toBe(true);
  });

  it('is false for dry days, slim chances and no forecast', () => {
    expect(needsRainProtection(makeWeather(18))).toBe(false);
    expect(needsRainProtection(makeWeather(10, { condition: 'cloudy', precipitationProbability: 49 }))).toBe(
      false,
    );
    expect(
      needsRainProtection(
        makeWeather(10, { condition: 'fog', precipitationProbability: 20, precipitationMm: 5 }),
      ),
    ).toBe(false);
    expect(needsRainProtection(null)).toBe(false);
  });
});

describe('temperature formatting', () => {
  it('converts Celsius to Fahrenheit', () => {
    expect(cToF(0)).toBe(32);
    expect(cToF(100)).toBe(212);
    expect(cToF(-40)).toBe(-40);
    expect(cToF(12)).toBeCloseTo(53.6, 10);
  });

  it('rounds to whole degrees in the requested units', () => {
    expect(formatTemperature(12, 'metric')).toBe('12°');
    expect(formatTemperature(12, 'imperial')).toBe('54°');
    expect(formatTemperature(12.4, 'metric')).toBe('12°');
    expect(formatTemperature(12.5, 'metric')).toBe('13°');
    expect(formatTemperature(-3.6, 'metric')).toBe('-4°');
    expect(formatTemperature(-17.8, 'imperial')).toBe('0°');
  });

  it('converts before rounding and never prints negative zero', () => {
    // 0.4 C is 32.72 F: rounding the Celsius value first would give 32.
    expect(formatTemperature(0.4, 'imperial')).toBe('33°');
    expect(formatTemperature(-0.4, 'metric')).toBe('0°');
    expect(formatTemperature(-0.2, 'metric')).not.toContain('-');
    expect(formatTemperature(Number.NaN, 'metric')).toBe('--°');
  });
});

describe('describing weather', () => {
  it('writes one short sentence with band, sky and feels-like', () => {
    expect(describeWeather(rainyWeather(4))).toBe('Cold and rainy, feels like 4°.');
    expect(describeWeather(makeWeather(24, { condition: 'partly_cloudy' }))).toBe(
      'Warm with some cloud, feels like 24°.',
    );
    expect(describeWeather(makeWeather(24, { condition: 'partly_cloudy' }), 'imperial')).toBe(
      'Warm with some cloud, feels like 75°.',
    );
    expect(describeWeather(null)).toBe('No forecast available.');
  });

  it('mentions rain that is only forecast, and strong wind', () => {
    const later = makeWeather(16, { condition: 'cloudy', precipitationProbability: 70, windKph: 40 });
    expect(describeWeather(later)).toBe('Mild and overcast, feels like 16°. Rain likely later. Windy.');
  });

  it('gives a number-free phrase for use inside sentences', () => {
    expect(weatherPhrase(rainyWeather(4))).toBe('cold and rainy');
    expect(weatherPhrase(null)).toBeNull();
  });
});

describe('conditionsFor', () => {
  it('assumes a mild dry day when there is no forecast', () => {
    expect(conditionsFor(null)).toEqual({
      hasWeather: false,
      band: 'mild',
      wet: false,
      snowy: false,
      bright: false,
      windy: false,
    });
  });

  it('flags wet, snowy, bright and windy days', () => {
    expect(conditionsFor(rainyWeather(8))).toMatchObject({
      hasWeather: true,
      band: 'cold',
      wet: true,
      snowy: false,
      bright: false,
    });
    expect(conditionsFor(makeWeather(-2, { condition: 'snow' }))).toMatchObject({
      band: 'freezing',
      wet: true,
      snowy: true,
    });
    expect(conditionsFor(makeWeather(26))).toMatchObject({ band: 'warm', bright: true });
    expect(conditionsFor(makeWeather(26, { isDay: false })).bright).toBe(false);
    expect(conditionsFor(makeWeather(5)).bright).toBe(false);
    expect(conditionsFor(makeWeather(15, { windKph: 50 })).windy).toBe(true);
  });
});
