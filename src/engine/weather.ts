/**
 * Weather helpers: temperature bands, rain protection, display formatting, and the reduced view
 * of a forecast that scoring and generation work from.
 */
import type { Settings, Weather, WeatherCondition } from '@/shared/domain';

/** Coarse feel of a day, coldest to hottest. */
export type TemperatureBand = 'freezing' | 'cold' | 'cool' | 'mild' | 'warm' | 'hot';

/** Display unit system, as stored in `Settings.units`. */
export type Units = Settings['units'];

/** All bands, coldest first. */
export const TEMPERATURE_BANDS = ['freezing', 'cold', 'cool', 'mild', 'warm', 'hot'] as const;

/**
 * Lower bound, in feels-like degrees Celsius, at which each band starts. A band runs from its own
 * bound up to (not including) the next one:
 *
 * | band     | feels like        |
 * | -------- | ----------------- |
 * | freezing | below 1 C         |
 * | cold     | 1 C to under 9 C  |
 * | cool     | 9 C to under 15 C |
 * | mild     | 15 C to under 21 C|
 * | warm     | 21 C to under 27 C|
 * | hot      | 27 C and above    |
 */
export const TEMPERATURE_BAND_MIN_C: Record<TemperatureBand, number> = {
  freezing: Number.NEGATIVE_INFINITY,
  cold: 1,
  cool: 9,
  mild: 15,
  warm: 21,
  hot: 27,
};

/** The band a feels-like temperature falls into. See {@link TEMPERATURE_BAND_MIN_C}. `NaN` reads as mild. */
export function temperatureBand(feelsLikeC: number): TemperatureBand {
  if (Number.isNaN(feelsLikeC)) return 'mild';
  if (feelsLikeC >= TEMPERATURE_BAND_MIN_C.hot) return 'hot';
  if (feelsLikeC >= TEMPERATURE_BAND_MIN_C.warm) return 'warm';
  if (feelsLikeC >= TEMPERATURE_BAND_MIN_C.mild) return 'mild';
  if (feelsLikeC >= TEMPERATURE_BAND_MIN_C.cool) return 'cool';
  if (feelsLikeC >= TEMPERATURE_BAND_MIN_C.cold) return 'cold';
  return 'freezing';
}

const WET_CONDITIONS: ReadonlySet<WeatherCondition> = new Set(['drizzle', 'rain', 'snow', 'storm']);

/**
 * Whether the day calls for a waterproof layer and water-tolerant shoes. True when the condition
 * is drizzle, rain, snow or storm, when the chance of precipitation is 50% or more, or when at
 * least 2 mm is forecast with a chance of 30% or more. `null` weather is never wet.
 */
export function needsRainProtection(weather: Weather | null): boolean {
  if (!weather) return false;
  if (WET_CONDITIONS.has(weather.condition)) return true;
  if (weather.precipitationProbability >= 50) return true;
  return weather.precipitationMm >= 2 && weather.precipitationProbability >= 30;
}

/** Celsius to Fahrenheit, unrounded. */
export function cToF(celsius: number): number {
  return (celsius * 9) / 5 + 32;
}

/**
 * A temperature for display, rounded to a whole degree in the requested units, with a degree sign
 * and no unit letter: `formatTemperature(12.4, 'metric')` is `"12°"`, `formatTemperature(12.4,
 * 'imperial')` is `"54°"`. Conversion happens before rounding, and values that round to zero
 * never print as `"-0°"`.
 */
export function formatTemperature(celsius: number, units: Units): string {
  const value = units === 'imperial' ? cToF(celsius) : celsius;
  if (!Number.isFinite(value)) return '--°';
  const rounded = Math.round(value);
  return `${rounded === 0 ? 0 : rounded}°`;
}

/**
 * The few facts about a day that outfit logic needs. Built by {@link conditionsFor}; when there is
 * no forecast the day is treated as mild and dry and `hasWeather` is false.
 */
export interface Conditions {
  /** False when no forecast was available and the other fields are assumptions. */
  hasWeather: boolean;
  band: TemperatureBand;
  /** Rain, snow or a good chance of either: see {@link needsRainProtection}. */
  wet: boolean;
  snowy: boolean;
  /** Daytime, clear or partly cloudy, and at least mild: sunglasses and sun hats make sense. */
  bright: boolean;
  /** Sustained wind of 35 km/h or more. */
  windy: boolean;
}

/** Reduces a forecast (or its absence) to the {@link Conditions} scoring and generation use. */
export function conditionsFor(weather: Weather | null): Conditions {
  if (!weather) {
    return { hasWeather: false, band: 'mild', wet: false, snowy: false, bright: false, windy: false };
  }
  const band = temperatureBand(weather.feelsLikeC);
  const sunny = weather.condition === 'clear' || weather.condition === 'partly_cloudy';
  return {
    hasWeather: true,
    band,
    wet: needsRainProtection(weather),
    snowy: weather.condition === 'snow',
    bright: sunny && weather.isDay && (band === 'mild' || band === 'warm' || band === 'hot'),
    windy: weather.windKph >= 35,
  };
}

const BAND_ADJECTIVE: Record<TemperatureBand, string> = {
  freezing: 'Freezing',
  cold: 'Cold',
  cool: 'Cool',
  mild: 'Mild',
  warm: 'Warm',
  hot: 'Hot',
};

/** How the sky reads after "and" or "with" in a sentence, for each condition. */
function skyPhrase(weather: Weather): string {
  switch (weather.condition) {
    case 'clear':
      return weather.isDay ? 'and clear' : 'with a clear night';
    case 'partly_cloudy':
      return 'with some cloud';
    case 'cloudy':
      return 'and overcast';
    case 'fog':
      return 'and foggy';
    case 'drizzle':
      return 'with drizzle';
    case 'rain':
      return 'and rainy';
    case 'snow':
      return 'with snow';
    case 'storm':
      return 'and stormy';
  }
}

/**
 * Short words for a day's conditions without any number, for use mid-sentence: `"cold and
 * rainy"`, `"warm with some cloud"`. Returns `null` when there is no forecast.
 */
export function weatherPhrase(weather: Weather | null): string | null {
  if (!weather) return null;
  return `${BAND_ADJECTIVE[temperatureBand(weather.feelsLikeC)].toLowerCase()} ${skyPhrase(weather)}`;
}

/**
 * One short sentence describing a day, for example `"Cold and rainy, feels like 4°."` or
 * `"Warm with some cloud, feels like 24°. Rain likely later."`. Returns `"No forecast
 * available."` for `null`.
 *
 * @param units Units for the temperature. Defaults to metric.
 */
export function describeWeather(weather: Weather | null, units: Units = 'metric'): string {
  if (!weather) return 'No forecast available.';
  const band = temperatureBand(weather.feelsLikeC);
  const base = `${BAND_ADJECTIVE[band]} ${skyPhrase(weather)}, feels like ${formatTemperature(weather.feelsLikeC, units)}.`;
  const extras: string[] = [];
  if (!WET_CONDITIONS.has(weather.condition) && needsRainProtection(weather))
    extras.push('Rain likely later.');
  if (weather.windKph >= 35) extras.push('Windy.');
  return [base, ...extras].join(' ');
}
