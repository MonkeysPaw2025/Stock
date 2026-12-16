/**
 * Weather fixtures. The app reads the forecast and the place search from Open-Meteo
 * (`src/services/weather.ts`); here both hosts are answered in the browser with fixtures in the
 * service's documented response shape, so a flow chooses the weather and never touches the network.
 *
 * Scenarios (today's conditions; the following days vary a little around them):
 * - `mild`: 18 °C, mainly clear, dry.
 * - `cold-wet`: 6 °C, feels like 3, steady rain.
 * - `hot`: 31 °C, feels like 33, clear.
 * - `snow`: -3 °C, feels like -8, snowfall.
 * - `failure`: both hosts are unreachable (the request fails at the network level).
 */
import type { BrowserContext, Page, Route } from './pw';
import { localDayKey, shiftDay } from './seed';

export type WeatherScenario = 'mild' | 'cold-wet' | 'hot' | 'snow' | 'failure';

export const WEATHER_SCENARIOS: readonly WeatherScenario[] = ['mild', 'cold-wet', 'hot', 'snow', 'failure'];

export const FORECAST_HOST = 'api.open-meteo.com';
export const GEOCODING_HOST = 'geocoding-api.open-meteo.com';

interface DayPattern {
  /** WMO weather codes for consecutive days, repeated as needed. */
  codes: readonly number[];
  temperature: number;
  feelsLike: number;
  high: number;
  low: number;
  /** How far the feels-like high and low sit from the real ones. */
  feelsOffset: number;
  precipitationProbability: number;
  precipitationMm: number;
  wind: number;
  /** Day-to-day change of the highs and lows, repeated as needed. */
  drift: readonly number[];
}

const PATTERNS: Readonly<Record<Exclude<WeatherScenario, 'failure'>, DayPattern>> = {
  mild: {
    codes: [1, 2, 1, 3, 2, 1, 2],
    temperature: 18,
    feelsLike: 18,
    high: 21,
    low: 12,
    feelsOffset: 0,
    precipitationProbability: 5,
    precipitationMm: 0,
    wind: 9,
    drift: [0, 1, -1, 0, 2, 1, -2],
  },
  'cold-wet': {
    codes: [63, 61, 3, 63, 61, 80, 3],
    temperature: 6,
    feelsLike: 3,
    high: 8,
    low: 3,
    feelsOffset: -2,
    precipitationProbability: 85,
    precipitationMm: 7.5,
    wind: 26,
    drift: [0, -1, 1, 0, -2, 1, 0],
  },
  hot: {
    codes: [0, 0, 1, 0, 2, 0, 1],
    temperature: 31,
    feelsLike: 33,
    high: 34,
    low: 22,
    feelsOffset: 2,
    precipitationProbability: 0,
    precipitationMm: 0,
    wind: 8,
    drift: [0, 1, 0, -1, 1, 2, 0],
  },
  snow: {
    codes: [73, 71, 3, 73, 85, 71, 3],
    temperature: -3,
    feelsLike: -8,
    high: -1,
    low: -7,
    feelsOffset: -5,
    precipitationProbability: 80,
    precipitationMm: 4.2,
    wind: 17,
    drift: [0, -1, 0, 1, -2, 0, 1],
  },
};

const DRY_CODES: ReadonlySet<number> = new Set([0, 1, 2, 3, 45, 48]);

/**
 * A forecast response in the shape `api.open-meteo.com/v1/forecast` answers the app's request
 * with: current conditions plus one entry per day, today first.
 *
 * @param today The first day of the forecast. It must be the browser's local day.
 * @param days How many days to return, as the request's `forecast_days` asks.
 */
export function forecastFixture(
  scenario: Exclude<WeatherScenario, 'failure'>,
  today: string = localDayKey(),
  days = 7,
): Record<string, unknown> {
  const pattern = PATTERNS[scenario];
  const count = Math.max(1, Math.min(16, Math.floor(days)));
  const index = Array.from({ length: count }, (_unused, day) => day);
  const code = (day: number): number => pattern.codes[day % pattern.codes.length] ?? 3;
  const drift = (day: number): number => pattern.drift[day % pattern.drift.length] ?? 0;
  const dry = (day: number): boolean => DRY_CODES.has(code(day));
  return {
    latitude: 38.72,
    longitude: -9.14,
    generationtime_ms: 0.12,
    utc_offset_seconds: 0,
    timezone: 'GMT',
    timezone_abbreviation: 'GMT',
    elevation: 12,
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
      time: `${today}T12:00`,
      interval: 900,
      temperature_2m: pattern.temperature,
      apparent_temperature: pattern.feelsLike,
      is_day: 1,
      precipitation: dry(0) ? 0 : 0.4,
      weather_code: code(0),
      wind_speed_10m: pattern.wind,
    },
    daily_units: { time: 'iso8601', weather_code: 'wmo code' },
    daily: {
      time: index.map((day) => shiftDay(today, day)),
      weather_code: index.map(code),
      temperature_2m_max: index.map((day) => pattern.high + drift(day)),
      temperature_2m_min: index.map((day) => pattern.low + drift(day)),
      apparent_temperature_max: index.map((day) => pattern.high + drift(day) + pattern.feelsOffset),
      apparent_temperature_min: index.map((day) => pattern.low + drift(day) + pattern.feelsOffset),
      precipitation_probability_max: index.map((day) =>
        dry(day) ? Math.min(pattern.precipitationProbability, 20) : pattern.precipitationProbability,
      ),
      precipitation_sum: index.map((day) => (dry(day) ? 0 : pattern.precipitationMm)),
      wind_speed_10m_max: index.map((day) => pattern.wind + (day % 3)),
    },
  };
}

interface PlaceFixture {
  id: number;
  name: string;
  latitude: number;
  longitude: number;
  country: string;
  admin1: string;
}

/** The places the stubbed search knows. A query matches by the start of the name, ignoring case. */
export const PLACES: readonly PlaceFixture[] = [
  {
    id: 2267057,
    name: 'Lisbon',
    latitude: 38.71667,
    longitude: -9.13333,
    country: 'Portugal',
    admin1: 'Lisbon',
  },
  {
    id: 2950159,
    name: 'Berlin',
    latitude: 52.52437,
    longitude: 13.41053,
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
  {
    id: 3161732,
    name: 'Bergen',
    latitude: 60.39299,
    longitude: 5.32415,
    country: 'Norway',
    admin1: 'Vestland',
  },
  { id: 3143244, name: 'Oslo', latitude: 59.91273, longitude: 10.74609, country: 'Norway', admin1: 'Oslo' },
  { id: 360630, name: 'Cairo', latitude: 30.06263, longitude: 31.24967, country: 'Egypt', admin1: 'Cairo' },
  {
    id: 3413829,
    name: 'Reykjavik',
    latitude: 64.13548,
    longitude: -21.89541,
    country: 'Iceland',
    admin1: 'Capital Region',
  },
  { id: 1850147, name: 'Tokyo', latitude: 35.6895, longitude: 139.69171, country: 'Japan', admin1: 'Tokyo' },
];

/**
 * A place search response in the shape `geocoding-api.open-meteo.com/v1/search` answers with. As
 * the real service does, it leaves `results` out altogether when nothing matches.
 */
export function geocodingFixture(query: string): Record<string, unknown> {
  const wanted = query.trim().toLowerCase();
  const results = wanted === '' ? [] : PLACES.filter((place) => place.name.toLowerCase().startsWith(wanted));
  return results.length > 0
    ? {
        results: results.map((place) => ({
          ...place,
          elevation: 20,
          feature_code: 'PPLC',
          country_code: place.country.slice(0, 2).toUpperCase(),
          timezone: 'GMT',
        })),
        generationtime_ms: 0.6,
      }
    : { generationtime_ms: 0.4 };
}

/** One request the stub answered. */
export interface WeatherRequest {
  kind: 'forecast' | 'search';
  url: string;
  /** The scenario it was answered with. */
  scenario: WeatherScenario;
}

export interface WeatherStub {
  /** The scenario answering now. */
  readonly scenario: WeatherScenario;
  /** Changes the scenario for requests from now on. The app shows it at its next weather refresh. */
  set(scenario: WeatherScenario): void;
  /** Every weather request so far, oldest first. */
  readonly requests: readonly WeatherRequest[];
}

export interface StubWeatherOptions {
  /** The browser's local day, when it is not this machine's (a fixed clock, another time zone). */
  today?: string;
  /** Answer each request this many milliseconds late, to see the loading state. Default 0. */
  delayMs?: number;
}

const CORS = { 'access-control-allow-origin': '*' };

/**
 * Answers the forecast and place-search hosts for every page of a context (or for one page) with
 * the given scenario.
 */
export async function stubWeather(
  target: BrowserContext | Page,
  scenario: WeatherScenario = 'mild',
  options: StubWeatherOptions = {},
): Promise<WeatherStub> {
  let current = scenario;
  const requests: WeatherRequest[] = [];
  const pause = (): Promise<void> =>
    options.delayMs ? new Promise((resolve) => setTimeout(resolve, options.delayMs)) : Promise.resolve();

  const respond = async (route: Route, kind: WeatherRequest['kind']): Promise<void> => {
    const url = new URL(route.request().url());
    requests.push({ kind, url: url.href, scenario: current });
    await pause();
    if (current === 'failure') {
      await route.abort('failed');
      return;
    }
    const body =
      kind === 'forecast'
        ? forecastFixture(
            current,
            options.today ?? localDayKey(),
            Number(url.searchParams.get('forecast_days') ?? 7),
          )
        : geocodingFixture(url.searchParams.get('name') ?? '');
    await route.fulfill({ status: 200, headers: CORS, json: body });
  };

  await target.route(`https://${FORECAST_HOST}/**`, (route) => respond(route, 'forecast'));
  await target.route(`https://${GEOCODING_HOST}/**`, (route) => respond(route, 'search'));

  return {
    get scenario() {
      return current;
    },
    set(next) {
      current = next;
    },
    get requests() {
      return requests;
    },
  };
}
