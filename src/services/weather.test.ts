import { afterEach, describe, expect, it, vi } from 'vitest';

import { WeatherSchema } from '@/shared/domain';

import {
  conditionForWmoCode,
  fetchForecast,
  fetchWeather,
  fetchWeatherBundle,
  parseForecastResponse,
  parsePlaceSearchResponse,
  searchPlaces,
  WeatherError,
  WMO_CODE_CONDITIONS,
} from './weather';

/** Shape recorded from api.open-meteo.com/v1/forecast with the parameters the app sends. */
const FORECAST_FIXTURE = {
  latitude: 52.52,
  longitude: 13.419998,
  generationtime_ms: 0.11,
  utc_offset_seconds: 3600,
  timezone: 'Europe/Berlin',
  timezone_abbreviation: 'GMT+1',
  elevation: 38,
  current_units: {
    time: 'iso8601',
    interval: 'seconds',
    temperature_2m: '°C',
    apparent_temperature: '°C',
    is_day: '',
    precipitation: 'mm',
    weather_code: 'wmo code',
    wind_speed_10m: 'km/h',
  },
  current: {
    time: '2026-12-15T14:30',
    interval: 900,
    temperature_2m: 3.4,
    apparent_temperature: -0.6,
    is_day: 1,
    precipitation: 0.2,
    weather_code: 61,
    wind_speed_10m: 14.8,
  },
  daily_units: { time: 'iso8601', weather_code: 'wmo code' },
  daily: {
    time: ['2026-12-15', '2026-12-16', '2026-12-17'],
    weather_code: [61, 3, 71],
    temperature_2m_max: [4.9, 6.1, 0.5],
    temperature_2m_min: [1.2, 2.3, -3.5],
    apparent_temperature_max: [1.6, 3.0, -4.1],
    apparent_temperature_min: [-2.4, -1.0, -8.3],
    precipitation_probability_max: [78, 20, 65],
    precipitation_sum: [4.6, 0, 2.1],
    wind_speed_10m_max: [22.3, 15.1, 18.7],
  },
};

/** Shape recorded from geocoding-api.open-meteo.com/v1/search. */
const PLACES_FIXTURE = {
  results: [
    {
      id: 2950159,
      name: 'Berlin',
      latitude: 52.52437,
      longitude: 13.41053,
      elevation: 74,
      feature_code: 'PPLC',
      country_code: 'DE',
      admin1_id: 2950157,
      timezone: 'Europe/Berlin',
      population: 3426354,
      country_id: 2921044,
      country: 'Germany',
      admin1: 'Land Berlin',
    },
    {
      id: 5083330,
      name: 'Berlin',
      latitude: 44.46867,
      longitude: -71.18508,
      country: 'United States',
      admin1: 'New Hampshire',
    },
    { id: 1, name: 'Berlin', latitude: 123, longitude: 0 },
    { id: 2, latitude: 1, longitude: 1 },
    'not an object',
  ],
  generationtime_ms: 0.6,
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

function stubFetch(implementation: (url: string, init?: RequestInit) => Promise<Response>) {
  const mock = vi.fn(implementation);
  vi.stubGlobal('fetch', mock);
  return mock;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('conditionForWmoCode', () => {
  it('maps every documented code to a valid condition', () => {
    const documented = [
      0, 1, 2, 3, 45, 48, 51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 71, 73, 75, 77, 80, 81, 82, 85, 86, 95, 96,
      99,
    ];
    expect(
      Object.keys(WMO_CODE_CONDITIONS)
        .map(Number)
        .sort((a, b) => a - b),
    ).toEqual(documented);
    for (const code of documented)
      expect(WeatherSchema.shape.condition.safeParse(conditionForWmoCode(code)).success).toBe(true);
  });

  it('groups codes the way an outfit cares about', () => {
    expect(conditionForWmoCode(0)).toBe('clear');
    expect(conditionForWmoCode(2)).toBe('partly_cloudy');
    expect(conditionForWmoCode(3)).toBe('cloudy');
    expect(conditionForWmoCode(48)).toBe('fog');
    expect(conditionForWmoCode(57)).toBe('drizzle');
    expect(conditionForWmoCode(67)).toBe('rain');
    expect(conditionForWmoCode(82)).toBe('rain');
    expect(conditionForWmoCode(77)).toBe('snow');
    expect(conditionForWmoCode(86)).toBe('snow');
    expect(conditionForWmoCode(99)).toBe('storm');
  });

  it('falls back sensibly for codes it has never seen', () => {
    expect(conditionForWmoCode(62)).toBe('rain');
    expect(conditionForWmoCode(97)).toBe('storm');
    expect(conditionForWmoCode(12)).toBe('cloudy');
    expect(conditionForWmoCode(null)).toBe('cloudy');
    expect(conditionForWmoCode(Number.NaN)).toBe('cloudy');
    // Out of the table altogether: a sentinel must not read as a storm.
    expect(conditionForWmoCode(255)).toBe('cloudy');
    expect(conditionForWmoCode(-1)).toBe('cloudy');
  });
});

describe('parseForecastResponse', () => {
  it('builds current conditions from the current block and today from the daily block', () => {
    const { current, forecast } = parseForecastResponse(FORECAST_FIXTURE, {
      locationName: 'Berlin, Germany',
      fetchedAt: '2026-12-15T13:30:00.000Z',
    });
    expect(current).toEqual({
      temperatureC: 3.4,
      feelsLikeC: -0.6,
      highC: 4.9,
      lowC: 1.2,
      precipitationProbability: 78,
      precipitationMm: 4.6,
      windKph: 14.8,
      condition: 'rain',
      isDay: true,
      locationName: 'Berlin, Germany',
      fetchedAt: '2026-12-15T13:30:00.000Z',
    });
    expect(Object.keys(forecast)).toEqual(['2026-12-15', '2026-12-16', '2026-12-17']);
    expect(forecast['2026-12-17']).toMatchObject({
      highC: 0.5,
      lowC: -3.5,
      temperatureC: -1.5,
      feelsLikeC: -6.2,
      condition: 'snow',
      precipitationProbability: 65,
      isDay: true,
    });
    for (const day of Object.values(forecast)) expect(WeatherSchema.safeParse(day).success).toBe(true);
  });

  it('reads night from is_day', () => {
    const night = { ...FORECAST_FIXTURE, current: { ...FORECAST_FIXTURE.current, is_day: 0 } };
    expect(parseForecastResponse(night).current.isDay).toBe(false);
  });

  it('fills in missing and null fields instead of failing', () => {
    const sparse = {
      current: { temperature_2m: 18, weather_code: null },
      daily: {
        time: ['2026-06-01', '2026-06-02', '2026-06-03'],
        weather_code: [80, null, 1],
        temperature_2m_max: [21, 24, null],
        temperature_2m_min: [12, 14, 9],
        precipitation_probability_max: [null, null, 10],
      },
    };
    const { current, forecast } = parseForecastResponse(sparse);
    // The third day has no high, so it is skipped rather than invented.
    expect(Object.keys(forecast)).toEqual(['2026-06-01', '2026-06-02']);
    // No probability: estimated from the weather code (showers), then from "unknown".
    expect(forecast['2026-06-01']?.precipitationProbability).toBe(80);
    expect(forecast['2026-06-02']).toMatchObject({
      condition: 'cloudy',
      precipitationProbability: 15,
      windKph: 0,
    });
    // No current code: today's daily condition is used; no apparent temperature: the real one.
    expect(current).toMatchObject({
      temperatureC: 18,
      feelsLikeC: 18,
      condition: 'rain',
      highC: 21,
      lowC: 12,
    });
    expect(current.locationName).toBeNull();
  });

  it('survives a response with no current block by using today', () => {
    const { current } = parseForecastResponse({ daily: FORECAST_FIXTURE.daily });
    expect(current).toMatchObject({
      temperatureC: 3.1,
      highC: 4.9,
      lowC: 1.2,
      condition: 'rain',
      isDay: true,
    });
  });

  it('survives a response with no daily block', () => {
    const { current, forecast } = parseForecastResponse({ current: FORECAST_FIXTURE.current });
    expect(forecast).toEqual({});
    expect(current).toMatchObject({
      temperatureC: 3.4,
      highC: 3.4,
      lowC: 3.4,
      precipitationMm: 0.2,
      precipitationProbability: 80,
    });
  });

  it('keeps the current temperature inside the reported range and clamps impossible values', () => {
    const odd = {
      current: { temperature_2m: 9, wind_speed_10m: -4 },
      daily: {
        time: ['2026-06-01'],
        temperature_2m_max: [5],
        temperature_2m_min: [7],
        precipitation_probability_max: [140],
        precipitation_sum: [-1],
      },
    };
    const { current, forecast } = parseForecastResponse(odd);
    expect(forecast['2026-06-01']).toMatchObject({
      highC: 7,
      lowC: 5,
      precipitationProbability: 100,
      precipitationMm: 0,
    });
    expect(current).toMatchObject({ highC: 9, lowC: 5, windKph: 0 });
  });

  it('ignores days whose key is not a date', () => {
    const { forecast } = parseForecastResponse({
      current: { temperature_2m: 1 },
      daily: { time: ['tomorrow', '2026-06-02'], temperature_2m_max: [1, 2], temperature_2m_min: [0, 1] },
    });
    expect(Object.keys(forecast)).toEqual(['2026-06-02']);
  });

  it('rejects bodies that are not a forecast', () => {
    for (const body of [
      null,
      'oops',
      [],
      { current: 'x' },
      { daily: { time: 'x' } },
      {},
      { error: true, reason: 'bad' },
    ]) {
      expect(() => parseForecastResponse(body), JSON.stringify(body)).toThrow(WeatherError);
    }
    try {
      parseForecastResponse({});
    } catch (error) {
      expect(error).toBeInstanceOf(WeatherError);
      expect((error as WeatherError).code).toBe('bad_response');
    }
  });
});

describe('fetchWeather and fetchForecast', () => {
  it('requests the documented fields and returns parsed weather', async () => {
    const fetchMock = stubFetch(async () => jsonResponse(FORECAST_FIXTURE));
    const weather = await fetchWeather(52.52, 13.42, { locationName: 'Berlin' });
    expect(weather).toMatchObject({ temperatureC: 3.4, condition: 'rain', locationName: 'Berlin' });

    const url = new URL(String(fetchMock.mock.calls[0]?.[0]));
    expect(url.origin + url.pathname).toBe('https://api.open-meteo.com/v1/forecast');
    expect(url.searchParams.get('latitude')).toBe('52.52');
    expect(url.searchParams.get('longitude')).toBe('13.42');
    expect(url.searchParams.get('timezone')).toBe('auto');
    expect(url.searchParams.get('current')).toBe(
      'temperature_2m,apparent_temperature,is_day,precipitation,weather_code,wind_speed_10m',
    );
    expect(url.searchParams.get('daily')).toBe(
      'weather_code,temperature_2m_max,temperature_2m_min,apparent_temperature_max,apparent_temperature_min,precipitation_probability_max,precipitation_sum,wind_speed_10m_max',
    );
  });

  it('clamps the number of forecast days', async () => {
    const fetchMock = stubFetch(async () => jsonResponse(FORECAST_FIXTURE));
    const forecast = await fetchForecast(52.52, 13.42, 99);
    expect(Object.keys(forecast)).toHaveLength(3);
    expect(new URL(String(fetchMock.mock.calls[0]?.[0])).searchParams.get('forecast_days')).toBe('16');
    await fetchForecast(52.52, 13.42, 0);
    expect(new URL(String(fetchMock.mock.calls[1]?.[0])).searchParams.get('forecast_days')).toBe('1');
  });

  it('rejects impossible coordinates without calling the network', async () => {
    const fetchMock = stubFetch(async () => jsonResponse(FORECAST_FIXTURE));
    await expect(fetchWeather(91, 0)).rejects.toMatchObject({ code: 'invalid_location' });
    await expect(fetchWeather(0, Number.NaN)).rejects.toMatchObject({ code: 'invalid_location' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('maps HTTP errors, unreadable bodies and network failures to typed errors', async () => {
    stubFetch(async () => jsonResponse({ error: true, reason: 'Latitude must be in range' }, 400));
    await expect(fetchWeather(1, 1)).rejects.toMatchObject({ name: 'WeatherError', code: 'bad_response' });

    stubFetch(async () => new Response('<html>502</html>', { status: 200 }));
    await expect(fetchWeather(1, 1)).rejects.toMatchObject({ code: 'bad_response' });

    stubFetch(async () => {
      throw new TypeError('Network request failed');
    });
    await expect(fetchWeather(1, 1)).rejects.toMatchObject({ code: 'network' });
  });

  it('reports a caller abort as aborted', async () => {
    stubFetch(
      (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
        }),
    );
    const controller = new AbortController();
    const pending = fetchWeatherBundle(1, 1, 3, { signal: controller.signal });
    controller.abort();
    await expect(pending).rejects.toMatchObject({ code: 'aborted' });
  });

  it('times out a request that never answers', async () => {
    vi.useFakeTimers();
    stubFetch(
      (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
        }),
    );
    const pending = fetchWeather(1, 1);
    const assertion = expect(pending).rejects.toMatchObject({ code: 'timeout' });
    await vi.advanceTimersByTimeAsync(12_000);
    await assertion;
  });
});

describe('searchPlaces', () => {
  it('keeps valid places, labels them, and drops malformed entries', () => {
    expect(parsePlaceSearchResponse(PLACES_FIXTURE)).toEqual([
      {
        id: '2950159',
        name: 'Berlin',
        region: 'Land Berlin',
        country: 'Germany',
        latitude: 52.52437,
        longitude: 13.41053,
        label: 'Berlin, Land Berlin, Germany',
      },
      {
        id: '5083330',
        name: 'Berlin',
        region: 'New Hampshire',
        country: 'United States',
        latitude: 44.46867,
        longitude: -71.18508,
        label: 'Berlin, New Hampshire, United States',
      },
    ]);
  });

  it('treats a response with no results key as nothing found', () => {
    expect(parsePlaceSearchResponse({ generationtime_ms: 0.3 })).toEqual([]);
    expect(() => parsePlaceSearchResponse('nope')).toThrow(WeatherError);
  });

  it('does not repeat the region when it equals the name, and caps the label length', () => {
    const [place] = parsePlaceSearchResponse({
      results: [
        {
          id: 9,
          name: 'Singapore',
          latitude: 1.29,
          longitude: 103.85,
          admin1: 'Singapore',
          country: 'S'.repeat(120),
        },
      ],
    });
    expect(place?.label.startsWith('Singapore, SSS')).toBe(true);
    expect(place?.label.length).toBe(80);
  });

  it('skips the network for very short queries and encodes the query otherwise', async () => {
    const fetchMock = stubFetch(async () => jsonResponse(PLACES_FIXTURE));
    expect(await searchPlaces(' a ')).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();

    const places = await searchPlaces('São Paulo & co');
    expect(places).toHaveLength(2);
    const url = new URL(String(fetchMock.mock.calls[0]?.[0]));
    expect(url.origin + url.pathname).toBe('https://geocoding-api.open-meteo.com/v1/search');
    expect(url.searchParams.get('name')).toBe('São Paulo & co');
    expect(url.searchParams.get('count')).toBe('8');
  });
});
