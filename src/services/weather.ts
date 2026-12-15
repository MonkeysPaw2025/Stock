/**
 * Weather and place search, backed by the free Open-Meteo APIs (no key, no account).
 *
 * Everything that comes back from the network is treated as untrusted: responses are parsed
 * leniently (missing or `null` fields are tolerated field by field), turned into the app's
 * `Weather` shape, and that result is validated with the domain schema before it is returned.
 */
import { z } from 'zod';

import { WeatherSchema } from '@/shared/domain';
import type { DayKey, Weather, WeatherCondition } from '@/shared/domain';

import { createDeadline, toQuery } from './http';

const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';
const GEOCODING_URL = 'https://geocoding-api.open-meteo.com/v1/search';
const REQUEST_TIMEOUT_MS = 12_000;
const DAY_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/**
 * How long a fetched forecast counts as fresh, in milliseconds. Build configuration, re-exported
 * here because it is the weather service's freshness rule and the state layer, which enforces
 * it, reads services rather than `@/config`.
 */
export { WEATHER_TTL_MS } from '@/config';

/** Most forecast days Open-Meteo serves. */
export const MAX_FORECAST_DAYS = 16;
/** Days fetched when the caller does not say. */
export const DEFAULT_FORECAST_DAYS = 7;

const CURRENT_FIELDS = 'temperature_2m,apparent_temperature,is_day,precipitation,weather_code,wind_speed_10m';
const DAILY_FIELDS =
  'weather_code,temperature_2m_max,temperature_2m_min,apparent_temperature_max,apparent_temperature_min,' +
  'precipitation_probability_max,precipitation_sum,wind_speed_10m_max';

// ---------------------------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------------------------

/** Why a weather or place request failed. */
export type WeatherErrorCode = 'network' | 'timeout' | 'aborted' | 'bad_response' | 'invalid_location';

const WEATHER_ERROR_MESSAGES: Record<WeatherErrorCode, string> = {
  network: 'Could not reach the weather service. Check your connection.',
  timeout: 'The weather service took too long to answer.',
  aborted: 'The weather request was cancelled.',
  bad_response: 'The weather service sent an answer we could not read.',
  invalid_location: 'That location is not valid.',
};

/** Typed failure from the weather service. `message` is short and safe to show to the user. */
export class WeatherError extends Error {
  readonly code: WeatherErrorCode;

  constructor(code: WeatherErrorCode, options: { cause?: unknown } = {}) {
    super(WEATHER_ERROR_MESSAGES[code], options.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'WeatherError';
    this.code = code;
  }
}

/** Narrows an unknown thrown value to {@link WeatherError}. */
export function isWeatherError(value: unknown): value is WeatherError {
  return value instanceof WeatherError;
}

// ---------------------------------------------------------------------------------------------
// WMO weather codes
// ---------------------------------------------------------------------------------------------

/**
 * Every WMO weather interpretation code Open-Meteo emits (WMO code table 4677, the subset the
 * service documents), mapped to the app's coarse condition.
 */
export const WMO_CODE_CONDITIONS: Readonly<Record<number, WeatherCondition>> = {
  0: 'clear', // Clear sky
  1: 'clear', // Mainly clear
  2: 'partly_cloudy', // Partly cloudy
  3: 'cloudy', // Overcast
  45: 'fog', // Fog
  48: 'fog', // Depositing rime fog
  51: 'drizzle', // Drizzle: light
  53: 'drizzle', // Drizzle: moderate
  55: 'drizzle', // Drizzle: dense
  56: 'drizzle', // Freezing drizzle: light
  57: 'drizzle', // Freezing drizzle: dense
  61: 'rain', // Rain: slight
  63: 'rain', // Rain: moderate
  65: 'rain', // Rain: heavy
  66: 'rain', // Freezing rain: light
  67: 'rain', // Freezing rain: heavy
  71: 'snow', // Snow fall: slight
  73: 'snow', // Snow fall: moderate
  75: 'snow', // Snow fall: heavy
  77: 'snow', // Snow grains
  80: 'rain', // Rain showers: slight
  81: 'rain', // Rain showers: moderate
  82: 'rain', // Rain showers: violent
  85: 'snow', // Snow showers: slight
  86: 'snow', // Snow showers: heavy
  95: 'storm', // Thunderstorm: slight or moderate
  96: 'storm', // Thunderstorm with slight hail
  99: 'storm', // Thunderstorm with heavy hail
};

/**
 * Maps a WMO weather code to a condition. Codes outside the documented set fall back by range
 * (so an unexpected neighbour of a known code still reads sensibly), and anything unusable,
 * including values outside the table's 0 to 99, reads as `cloudy`, the condition that changes
 * outfit choices the least.
 */
export function conditionForWmoCode(code: number | null | undefined): WeatherCondition {
  if (typeof code !== 'number' || !Number.isFinite(code)) return 'cloudy';
  const known = WMO_CODE_CONDITIONS[Math.trunc(code)];
  if (known) return known;
  // Not a WMO code at all (a "missing value" sentinel such as 255, say): never guess a storm.
  if (code < 0 || code > 99) return 'cloudy';
  if (code >= 95) return 'storm';
  if ((code >= 70 && code < 80) || (code >= 85 && code < 90)) return 'snow';
  if (code >= 60 && code < 70) return 'rain';
  if (code >= 80 && code < 85) return 'rain';
  if (code >= 50 && code < 60) return 'drizzle';
  if (code >= 40 && code < 50) return 'fog';
  return 'cloudy';
}

/** Chance of precipitation assumed when the service gives a condition but no probability. */
const FALLBACK_PRECIPITATION_PROBABILITY: Record<WeatherCondition, number> = {
  clear: 0,
  partly_cloudy: 5,
  cloudy: 15,
  fog: 10,
  drizzle: 60,
  rain: 80,
  snow: 80,
  storm: 90,
};

// ---------------------------------------------------------------------------------------------
// Response parsing
// ---------------------------------------------------------------------------------------------

const NumberOrMissing = z.number().nullish();
const SeriesOrMissing = z.array(z.number().nullable()).nullish();

const ForecastResponseSchema = z.object({
  current: z
    .object({
      temperature_2m: NumberOrMissing,
      apparent_temperature: NumberOrMissing,
      is_day: NumberOrMissing,
      precipitation: NumberOrMissing,
      weather_code: NumberOrMissing,
      wind_speed_10m: NumberOrMissing,
    })
    .nullish(),
  daily: z
    .object({
      time: z.array(z.string()),
      weather_code: SeriesOrMissing,
      temperature_2m_max: SeriesOrMissing,
      temperature_2m_min: SeriesOrMissing,
      apparent_temperature_max: SeriesOrMissing,
      apparent_temperature_min: SeriesOrMissing,
      precipitation_probability_max: SeriesOrMissing,
      precipitation_sum: SeriesOrMissing,
      wind_speed_10m_max: SeriesOrMissing,
    })
    .nullish(),
});

const finite = (value: number | null | undefined): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;
const at = (series: readonly (number | null)[] | null | undefined, index: number): number | null =>
  finite(series?.[index]);
const clamp = (value: number, min: number, max: number): number => Math.min(Math.max(value, min), max);
const round1 = (value: number): number => Math.round(value * 10) / 10;

/** Today's conditions plus the daily forecast, as returned by one Open-Meteo request. */
export interface WeatherBundle {
  /** Conditions right now, with today's high, low and rain chance. */
  current: Weather;
  /** One entry per forecast day, keyed by the local date at the location. Includes today. */
  forecast: Record<DayKey, Weather>;
}

/** Context that is not part of the service's response. */
export interface WeatherParseOptions {
  /** Display name stored on every `Weather`. */
  locationName?: string | null;
  /** Timestamp stored as `fetchedAt`. Defaults to now. */
  fetchedAt?: string;
}

function validated(weather: Weather): Weather {
  const result = WeatherSchema.safeParse(weather);
  if (!result.success) throw new WeatherError('bad_response', { cause: result.error });
  return result.data;
}

/**
 * Turns a raw Open-Meteo forecast response into the app's weather shapes.
 *
 * Tolerates missing pieces: a day without both a high and a low is skipped, a missing rain
 * probability is estimated from the weather code, and missing current conditions fall back to
 * today's daily values.
 *
 * @throws WeatherError `bad_response` when the body has the wrong shape or not even a
 * temperature can be recovered from it.
 */
export function parseForecastResponse(raw: unknown, options: WeatherParseOptions = {}): WeatherBundle {
  const parsed = ForecastResponseSchema.safeParse(raw);
  if (!parsed.success) throw new WeatherError('bad_response', { cause: parsed.error });
  const { current, daily } = parsed.data;
  const fetchedAt = options.fetchedAt ?? new Date().toISOString();
  const locationName = options.locationName?.slice(0, 80) || null;

  const forecast: Record<DayKey, Weather> = {};
  let today: Weather | null = null;
  const dayCount = daily?.time.length ?? 0;
  for (let index = 0; index < dayCount; index += 1) {
    const day = daily?.time[index];
    const high = at(daily?.temperature_2m_max, index);
    const low = at(daily?.temperature_2m_min, index);
    if (day === undefined || !DAY_KEY_PATTERN.test(day) || high === null || low === null) continue;

    const condition = conditionForWmoCode(at(daily?.weather_code, index));
    const feelsHigh = at(daily?.apparent_temperature_max, index) ?? high;
    const feelsLow = at(daily?.apparent_temperature_min, index) ?? low;
    const probability =
      at(daily?.precipitation_probability_max, index) ?? FALLBACK_PRECIPITATION_PROBABILITY[condition];
    const weather = validated({
      temperatureC: round1((high + low) / 2),
      feelsLikeC: round1((feelsHigh + feelsLow) / 2),
      highC: Math.max(high, low),
      lowC: Math.min(high, low),
      precipitationProbability: clamp(probability, 0, 100),
      precipitationMm: Math.max(0, at(daily?.precipitation_sum, index) ?? 0),
      windKph: Math.max(0, at(daily?.wind_speed_10m_max, index) ?? 0),
      condition,
      isDay: true,
      locationName,
      fetchedAt,
    });
    forecast[day] = weather;
    if (index === 0) today = weather;
  }

  const temperature = finite(current?.temperature_2m) ?? today?.temperatureC ?? null;
  if (temperature === null) throw new WeatherError('bad_response');
  const currentCode = finite(current?.weather_code);
  const condition = currentCode === null ? (today?.condition ?? 'cloudy') : conditionForWmoCode(currentCode);

  return {
    current: validated({
      temperatureC: temperature,
      feelsLikeC: finite(current?.apparent_temperature) ?? temperature,
      highC: Math.max(today?.highC ?? temperature, temperature),
      lowC: Math.min(today?.lowC ?? temperature, temperature),
      precipitationProbability:
        today?.precipitationProbability ?? FALLBACK_PRECIPITATION_PROBABILITY[condition],
      precipitationMm: Math.max(0, today?.precipitationMm ?? finite(current?.precipitation) ?? 0),
      windKph: Math.max(0, finite(current?.wind_speed_10m) ?? today?.windKph ?? 0),
      condition,
      isDay: finite(current?.is_day) !== 0,
      locationName,
      fetchedAt,
    }),
    forecast,
  };
}

// ---------------------------------------------------------------------------------------------
// Requests
// ---------------------------------------------------------------------------------------------

async function getJson(url: string, signal: AbortSignal | undefined): Promise<unknown> {
  const deadline = createDeadline(REQUEST_TIMEOUT_MS, signal);
  try {
    let response: Response;
    try {
      response = await fetch(url, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: deadline.signal,
      });
    } catch (cause) {
      if (deadline.didTimeOut()) throw new WeatherError('timeout', { cause });
      if (signal?.aborted) throw new WeatherError('aborted', { cause });
      throw new WeatherError('network', { cause });
    }
    if (!response.ok) throw new WeatherError('bad_response');
    try {
      const body: unknown = await response.json();
      return body;
    } catch (cause) {
      if (deadline.didTimeOut()) throw new WeatherError('timeout', { cause });
      if (signal?.aborted) throw new WeatherError('aborted', { cause });
      throw new WeatherError('bad_response', { cause });
    }
  } finally {
    deadline.clear();
  }
}

function assertCoordinates(latitude: number, longitude: number): void {
  const valid =
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    Math.abs(latitude) <= 90 &&
    Math.abs(longitude) <= 180;
  if (!valid) throw new WeatherError('invalid_location');
}

/** Options for the weather requests. */
export interface WeatherRequestOptions {
  /** Cancels the request. */
  signal?: AbortSignal;
  /** Display name to store on the result (Open-Meteo does not name places). */
  locationName?: string | null;
}

/**
 * Fetches current conditions and the daily forecast in a single request.
 *
 * @param days Forecast length including today, 1 to {@link MAX_FORECAST_DAYS}.
 * @throws WeatherError
 */
export async function fetchWeatherBundle(
  latitude: number,
  longitude: number,
  days: number = DEFAULT_FORECAST_DAYS,
  options: WeatherRequestOptions = {},
): Promise<WeatherBundle> {
  assertCoordinates(latitude, longitude);
  const forecastDays = clamp(
    Math.floor(Number.isFinite(days) ? days : DEFAULT_FORECAST_DAYS),
    1,
    MAX_FORECAST_DAYS,
  );
  const url =
    FORECAST_URL +
    toQuery({
      latitude,
      longitude,
      current: CURRENT_FIELDS,
      daily: DAILY_FIELDS,
      timezone: 'auto',
      forecast_days: forecastDays,
    });
  const body = await getJson(url, options.signal);
  return parseForecastResponse(body, { locationName: options.locationName ?? null });
}

/**
 * Fetches the weather for today at a location: conditions right now plus today's high, low and
 * chance of precipitation. Always metric.
 *
 * @throws WeatherError
 */
export async function fetchWeather(
  latitude: number,
  longitude: number,
  options: WeatherRequestOptions = {},
): Promise<Weather> {
  return (await fetchWeatherBundle(latitude, longitude, 1, options)).current;
}

/**
 * Fetches the daily forecast, keyed by local date at the location (today first).
 *
 * @param days Forecast length including today, 1 to {@link MAX_FORECAST_DAYS}.
 * @throws WeatherError
 */
export async function fetchForecast(
  latitude: number,
  longitude: number,
  days: number,
  options: WeatherRequestOptions = {},
): Promise<Record<DayKey, Weather>> {
  return (await fetchWeatherBundle(latitude, longitude, days, options)).forecast;
}

// ---------------------------------------------------------------------------------------------
// Place search
// ---------------------------------------------------------------------------------------------

/** A place the user can choose as their manual weather location. */
export interface Place {
  id: string;
  /** City or town name. */
  name: string;
  /** State, province or similar, when the service knows it. */
  region: string | null;
  country: string | null;
  latitude: number;
  longitude: number;
  /** "Name, Region, Country", at most 80 characters: fits `settings.location.name`. */
  label: string;
}

const PlaceResultSchema = z.object({
  id: z.union([z.number(), z.string()]).nullish(),
  name: z.string().min(1),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  admin1: z.string().nullish(),
  country: z.string().nullish(),
});

const PlaceSearchResponseSchema = z.object({
  results: z.array(z.unknown()).nullish(),
});

/**
 * Turns a raw Open-Meteo geocoding response into places. Entries that do not have a name and
 * valid coordinates are dropped. A response with no `results` key (the service's way of saying
 * "nothing found") yields an empty list.
 *
 * @throws WeatherError `bad_response` when the body is not an object of the expected shape.
 */
export function parsePlaceSearchResponse(raw: unknown): Place[] {
  const parsed = PlaceSearchResponseSchema.safeParse(raw);
  if (!parsed.success) throw new WeatherError('bad_response', { cause: parsed.error });
  const places: Place[] = [];
  for (const entry of parsed.data.results ?? []) {
    const result = PlaceResultSchema.safeParse(entry);
    if (!result.success) continue;
    const { name, latitude, longitude } = result.data;
    const region = result.data.admin1?.trim() || null;
    const country = result.data.country?.trim() || null;
    const parts = [name.trim(), region !== null && region !== name.trim() ? region : null, country];
    places.push({
      id: String(result.data.id ?? `${latitude},${longitude}`),
      name: name.trim(),
      region,
      country,
      latitude,
      longitude,
      label: parts
        .filter((part): part is string => part !== null && part.length > 0)
        .join(', ')
        .slice(0, 80),
    });
  }
  return places;
}

/**
 * Searches places by name for the manual location picker. Queries shorter than two characters
 * return an empty list without touching the network.
 *
 * @throws WeatherError
 */
export async function searchPlaces(query: string, options: { signal?: AbortSignal } = {}): Promise<Place[]> {
  const name = query.trim().slice(0, 80);
  if (name.length < 2) return [];
  const url = GEOCODING_URL + toQuery({ name, count: 8, language: 'en', format: 'json' });
  return parsePlaceSearchResponse(await getJson(url, options.signal));
}
