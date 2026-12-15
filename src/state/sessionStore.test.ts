import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { HealthResponse } from '@/shared/api';
import type { Weather } from '@/shared/domain';

import type { DeviceCoordinatesResult } from '@/services/location';
import { WEATHER_TTL_MS } from '@/services/weather';
import type { WeatherBundle } from '@/services/weather';

const mocks = vi.hoisted(() => ({
  fetchWeatherBundle:
    vi.fn<
      (
        latitude: number,
        longitude: number,
        days?: number,
        options?: { locationName?: string | null },
      ) => Promise<WeatherBundle>
    >(),
  getDeviceCoordinates: vi.fn<() => Promise<DeviceCoordinatesResult>>(),
  health: vi.fn<() => Promise<HealthResponse>>(),
  apiConfigured: true,
}));

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: async () => null, setItem: async () => undefined, removeItem: async () => undefined },
}));
vi.mock('@/services/location', () => ({ getDeviceCoordinates: mocks.getDeviceCoordinates }));
vi.mock('@/services/weather', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/services/weather')>()),
  fetchWeatherBundle: mocks.fetchWeatherBundle,
}));
vi.mock('@/services/api', () => ({
  HEALTH_TIMEOUT_MS: 8000,
  api: {
    get configured() {
      return mocks.apiConfigured;
    },
    health: mocks.health,
  },
}));

const weatherAt = (fetchedAt: string, locationName: string | null = null): Weather => ({
  temperatureC: 12,
  feelsLikeC: 10,
  highC: 15,
  lowC: 8,
  precipitationProbability: 20,
  precipitationMm: 0,
  windKph: 9,
  condition: 'partly_cloudy',
  isDay: true,
  locationName,
  fetchedAt,
});

const bundle = (fetchedAt: string, locationName: string | null = null): WeatherBundle => ({
  current: weatherAt(fetchedAt, locationName),
  forecast: {
    '2026-12-15': weatherAt(fetchedAt, locationName),
    '2026-12-16': weatherAt(fetchedAt, locationName),
  },
});

const LISBON = { mode: 'manual', name: 'Lisbon', latitude: 38.72, longitude: -9.14 } as const;
const PORTO = { mode: 'manual', name: 'Porto', latitude: 41.15, longitude: -8.61 } as const;

/** Fresh stores for each test, hydrated from (empty) storage. */
async function boot() {
  vi.resetModules();
  const persistence = await import('./persistence');
  const { useProfileStore } = await import('./profileStore');
  const { useSessionStore } = await import('./sessionStore');
  await vi.waitFor(() => expect(persistence.hydrationStore.getState().profile.ready).toBe(true));
  return { useProfileStore, useSessionStore };
}

beforeEach(() => {
  vi.useRealTimers();
  mocks.fetchWeatherBundle.mockReset();
  mocks.getDeviceCoordinates.mockReset();
  mocks.health.mockReset();
  mocks.apiConfigured = true;
});

describe('refreshWeather', () => {
  it('reports off without touching the network when weather is turned off', async () => {
    const { useSessionStore } = await boot();
    expect(useSessionStore.getState().weatherStatus).toBe('idle');
    await useSessionStore.getState().refreshWeather();
    expect(useSessionStore.getState()).toMatchObject({
      weatherStatus: 'off',
      weather: null,
      forecast: {},
      weatherError: null,
    });
    expect(mocks.fetchWeatherBundle).not.toHaveBeenCalled();
    expect(mocks.getDeviceCoordinates).not.toHaveBeenCalled();
  });

  it('uses the saved coordinates in manual mode and names the place', async () => {
    const { useProfileStore, useSessionStore } = await boot();
    useProfileStore.getState().updateSettings({ location: LISBON });
    mocks.fetchWeatherBundle.mockResolvedValue(bundle(new Date().toISOString(), 'Lisbon'));

    const pending = useSessionStore.getState().refreshWeather();
    expect(useSessionStore.getState().weatherStatus).toBe('loading');
    await pending;

    expect(mocks.fetchWeatherBundle).toHaveBeenCalledWith(38.72, -9.14, expect.any(Number), {
      locationName: 'Lisbon',
    });
    expect(mocks.getDeviceCoordinates).not.toHaveBeenCalled();
    const state = useSessionStore.getState();
    expect(state.weatherStatus).toBe('ready');
    expect(state.weather?.locationName).toBe('Lisbon');
    expect(Object.keys(state.forecast)).toEqual(['2026-12-15', '2026-12-16']);
  });

  it('explains what is missing when manual mode has no place', async () => {
    const { useProfileStore, useSessionStore } = await boot();
    useProfileStore.getState().updateSettings({ location: { mode: 'manual' } });
    await useSessionStore.getState().refreshWeather();
    expect(useSessionStore.getState()).toMatchObject({ weatherStatus: 'error', weather: null });
    expect(useSessionStore.getState().weatherError).toMatch(/Choose a place/);
    expect(mocks.fetchWeatherBundle).not.toHaveBeenCalled();
  });

  it('asks the device in device mode and reports each way that can fail', async () => {
    const { useProfileStore, useSessionStore } = await boot();
    useProfileStore.getState().updateSettings({ location: { mode: 'device' } });

    mocks.getDeviceCoordinates.mockResolvedValueOnce({ status: 'denied', canAskAgain: false });
    await useSessionStore.getState().refreshWeather();
    expect(useSessionStore.getState().weatherStatus).toBe('error');
    expect(useSessionStore.getState().weatherError).toMatch(/system settings/);

    mocks.getDeviceCoordinates.mockResolvedValueOnce({ status: 'unavailable' });
    await useSessionStore.getState().refreshWeather();
    expect(useSessionStore.getState().weatherError).toMatch(/could not be found/);
    expect(mocks.fetchWeatherBundle).not.toHaveBeenCalled();

    mocks.getDeviceCoordinates.mockResolvedValueOnce({
      status: 'granted',
      latitude: 52.52,
      longitude: 13.41,
    });
    mocks.fetchWeatherBundle.mockResolvedValue(bundle(new Date().toISOString()));
    await useSessionStore.getState().refreshWeather();
    expect(mocks.fetchWeatherBundle).toHaveBeenCalledWith(52.52, 13.41, expect.any(Number), {
      locationName: null,
    });
    expect(useSessionStore.getState()).toMatchObject({ weatherStatus: 'ready', weatherError: null });
  });

  it('respects the freshness window unless forced', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-15T09:00:00.000Z') });
    const { useProfileStore, useSessionStore } = await boot();
    useProfileStore.getState().updateSettings({ location: LISBON });
    mocks.fetchWeatherBundle.mockImplementation(async () => bundle(new Date().toISOString(), 'Lisbon'));
    const { refreshWeather } = useSessionStore.getState();

    await refreshWeather();
    await refreshWeather();
    vi.setSystemTime(Date.now() + WEATHER_TTL_MS - 1000);
    await refreshWeather();
    expect(mocks.fetchWeatherBundle).toHaveBeenCalledTimes(1);

    await refreshWeather({ force: true });
    expect(mocks.fetchWeatherBundle).toHaveBeenCalledTimes(2);

    vi.setSystemTime(Date.now() + WEATHER_TTL_MS + 1000);
    await refreshWeather();
    expect(mocks.fetchWeatherBundle).toHaveBeenCalledTimes(3);
  });

  it('shares one fetch between overlapping calls', async () => {
    const { useProfileStore, useSessionStore } = await boot();
    useProfileStore.getState().updateSettings({ location: LISBON });
    let finish: (value: WeatherBundle) => void = () => undefined;
    mocks.fetchWeatherBundle.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const { refreshWeather } = useSessionStore.getState();

    const first = refreshWeather();
    const second = refreshWeather({ force: true });
    await vi.waitFor(() => expect(mocks.fetchWeatherBundle).toHaveBeenCalledTimes(1));
    finish(bundle(new Date().toISOString()));
    await Promise.all([first, second]);
    expect(mocks.fetchWeatherBundle).toHaveBeenCalledTimes(1);
    expect(useSessionStore.getState().weatherStatus).toBe('ready');
  });

  it('never throws, keeps earlier weather for the same place on failure, and retries next time', async () => {
    const { useProfileStore, useSessionStore } = await boot();
    useProfileStore.getState().updateSettings({ location: LISBON });
    const { WeatherError } = await import('@/services/weather');
    const { refreshWeather } = useSessionStore.getState();

    mocks.fetchWeatherBundle.mockResolvedValueOnce(bundle(new Date().toISOString(), 'Lisbon'));
    await refreshWeather();
    mocks.fetchWeatherBundle.mockRejectedValueOnce(new WeatherError('network'));
    await expect(refreshWeather({ force: true })).resolves.toBeUndefined();
    let state = useSessionStore.getState();
    expect(state.weatherStatus).toBe('error');
    expect(state.weatherError).toMatch(/weather service/);
    expect(state.weather?.locationName).toBe('Lisbon');

    mocks.fetchWeatherBundle.mockRejectedValueOnce(new Error('something unexpected'));
    await expect(refreshWeather()).resolves.toBeUndefined();
    state = useSessionStore.getState();
    expect(state.weatherError).toBe('The weather could not be loaded.');

    mocks.fetchWeatherBundle.mockResolvedValueOnce(bundle(new Date().toISOString(), 'Lisbon'));
    await refreshWeather();
    expect(useSessionStore.getState()).toMatchObject({ weatherStatus: 'ready', weatherError: null });
    expect(mocks.fetchWeatherBundle).toHaveBeenCalledTimes(4);
  });

  it('drops weather for the old place as soon as the place changes, and ignores a late answer for it', async () => {
    const { useProfileStore, useSessionStore } = await boot();
    const { refreshWeather } = useSessionStore.getState();
    useProfileStore.getState().updateSettings({ location: LISBON });
    mocks.fetchWeatherBundle.mockResolvedValueOnce(bundle(new Date().toISOString(), 'Lisbon'));
    await refreshWeather();

    // A slow refresh for Lisbon is still running when the user switches to Porto.
    let finishLisbon: (value: WeatherBundle) => void = () => undefined;
    mocks.fetchWeatherBundle.mockReturnValueOnce(new Promise((resolve) => (finishLisbon = resolve)));
    const slow = refreshWeather({ force: true });
    await vi.waitFor(() => expect(mocks.fetchWeatherBundle).toHaveBeenCalledTimes(2));

    useProfileStore.getState().updateSettings({ location: PORTO });
    mocks.fetchWeatherBundle.mockResolvedValueOnce(bundle(new Date().toISOString(), 'Porto'));
    const porto = refreshWeather();
    // Lisbon's weather must not be shown while Porto's loads.
    expect(useSessionStore.getState()).toMatchObject({
      weatherStatus: 'loading',
      weather: null,
      forecast: {},
    });
    await porto;
    expect(useSessionStore.getState().weather?.locationName).toBe('Porto');

    finishLisbon(bundle(new Date().toISOString(), 'Lisbon'));
    await slow;
    expect(useSessionStore.getState()).toMatchObject({ weatherStatus: 'ready' });
    expect(useSessionStore.getState().weather?.locationName).toBe('Porto');
  });

  it('clears the weather when it is turned off mid-fetch', async () => {
    const { useProfileStore, useSessionStore } = await boot();
    const { refreshWeather } = useSessionStore.getState();
    useProfileStore.getState().updateSettings({ location: LISBON });
    let finish: (value: WeatherBundle) => void = () => undefined;
    mocks.fetchWeatherBundle.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    const pending = refreshWeather();
    await vi.waitFor(() => expect(mocks.fetchWeatherBundle).toHaveBeenCalledTimes(1));

    useProfileStore.getState().updateSettings({ location: { mode: 'off' } });
    await refreshWeather();
    finish(bundle(new Date().toISOString(), 'Lisbon'));
    await pending;
    expect(useSessionStore.getState()).toMatchObject({ weatherStatus: 'off', weather: null, forecast: {} });
  });
});

describe('checkApi', () => {
  it('maps the health answer to a status', async () => {
    const { useSessionStore } = await boot();
    expect(useSessionStore.getState().apiStatus).toBe('unknown');

    mocks.health.mockResolvedValueOnce({ ok: true, aiConfigured: true, version: '1.0.0' });
    await useSessionStore.getState().checkApi();
    expect(useSessionStore.getState().apiStatus).toBe('ok');

    mocks.health.mockResolvedValueOnce({ ok: true, aiConfigured: false, version: '1.0.0' });
    await useSessionStore.getState().checkApi();
    expect(useSessionStore.getState().apiStatus).toBe('no_ai');

    mocks.health.mockRejectedValueOnce(new Error('offline'));
    await expect(useSessionStore.getState().checkApi()).resolves.toBeUndefined();
    expect(useSessionStore.getState().apiStatus).toBe('unreachable');
  });

  it('stays unconfigured and silent when the build has no server', async () => {
    mocks.apiConfigured = false;
    const { useSessionStore } = await boot();
    expect(useSessionStore.getState().apiStatus).toBe('unconfigured');
    await useSessionStore.getState().checkApi();
    expect(useSessionStore.getState().apiStatus).toBe('unconfigured');
    expect(mocks.health).not.toHaveBeenCalled();
  });

  it('shares one probe between overlapping calls', async () => {
    const { useSessionStore } = await boot();
    let finish: (value: HealthResponse) => void = () => undefined;
    mocks.health.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    const first = useSessionStore.getState().checkApi();
    const second = useSessionStore.getState().checkApi();
    finish({ ok: true, aiConfigured: true, version: '1.0.0' });
    await Promise.all([first, second]);
    expect(mocks.health).toHaveBeenCalledTimes(1);
  });
});
