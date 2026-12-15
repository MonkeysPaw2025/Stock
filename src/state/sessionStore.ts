/**
 * The session store: things that are true for this run of the app and are fetched again on the
 * next one. Weather for the chosen location, and whether the AI server is reachable. Not persisted.
 */
import { create } from 'zustand';

import type { DayKey, LocationSetting, Weather } from '@/shared/domain';

import { api, HEALTH_TIMEOUT_MS } from '@/services/api';
import { getDeviceCoordinates } from '@/services/location';
import {
  DEFAULT_FORECAST_DAYS,
  fetchWeatherBundle,
  isWeatherError,
  WEATHER_TTL_MS,
} from '@/services/weather';

import { useProfileStore } from './profileStore';

/**
 * Where the weather stands:
 * - `off`: the user has turned weather off.
 * - `idle`: nothing has been fetched yet.
 * - `loading`: a fetch is running (earlier weather, if any, stays available meanwhile).
 * - `ready`: `weather` and `forecast` are current.
 * - `error`: the last fetch failed; see `weatherError`. Earlier weather for the same place is kept.
 */
export type WeatherStatus = 'off' | 'idle' | 'loading' | 'ready' | 'error';

/**
 * What is known about the AI server:
 * - `unconfigured`: this build has no server URL. AI features use their fallbacks.
 * - `unknown`: not checked yet.
 * - `ok`: reachable and able to run AI requests.
 * - `no_ai`: reachable, but it has no model credentials.
 * - `unreachable`: the health check failed.
 */
export type ApiStatus = 'unconfigured' | 'unknown' | 'ok' | 'no_ai' | 'unreachable';

/** Options for `refreshWeather`. */
export interface RefreshWeatherOptions {
  /** Fetch even if the current weather is still fresh. For pull-to-refresh. */
  force?: boolean;
}

/** State and actions of the session store. */
export interface SessionState {
  /** Today's weather at the chosen location, or `null` when unknown or turned off. */
  weather: Weather | null;
  /** Daily forecast by local date at that location, today included. Empty when unknown. */
  forecast: Record<DayKey, Weather>;
  weatherStatus: WeatherStatus;
  /** Short, user-presentable reason for `error`, otherwise `null`. */
  weatherError: string | null;
  /**
   * Brings the weather up to date for `settings.location`: device mode asks the device for its
   * position (which may show the permission prompt), manual mode uses the saved coordinates, and
   * off clears the weather. Does nothing while the last result is younger than `WEATHER_TTL_MS`
   * unless `force` is set. Calls made while a fetch is running share that fetch.
   *
   * Never throws: failures end up in `weatherStatus` and `weatherError`.
   */
  refreshWeather: (options?: RefreshWeatherOptions) => Promise<void>;

  apiStatus: ApiStatus;
  /** Probes the server's health route and updates `apiStatus`. Never throws. */
  checkApi: () => Promise<void>;
}

const NO_FORECAST: Record<DayKey, Weather> = {};

type ResolvedLocation =
  { ok: true; latitude: number; longitude: number; name: string | null } | { ok: false; message: string };

async function resolveLocation(location: LocationSetting): Promise<ResolvedLocation> {
  if (location.mode === 'manual') {
    if (location.latitude === null || location.longitude === null) {
      return { ok: false, message: 'Choose a place in Settings to see the weather.' };
    }
    return { ok: true, latitude: location.latitude, longitude: location.longitude, name: location.name };
  }
  const device = await getDeviceCoordinates();
  switch (device.status) {
    case 'granted':
      return { ok: true, latitude: device.latitude, longitude: device.longitude, name: location.name };
    case 'denied':
      return {
        ok: false,
        message: device.canAskAgain
          ? 'Allow location access to see the local weather.'
          : 'Location access is off. Turn it on in the system settings, or choose a place by hand.',
      };
    case 'unavailable':
      return {
        ok: false,
        message: 'Your location could not be found. Try again, or choose a place by hand.',
      };
  }
}

/** Identifies what a fetch was for, so a result for an old setting is never shown for a new one. */
const requestKey = (location: LocationSetting): string =>
  location.mode === 'manual' ? `manual:${location.latitude},${location.longitude}` : location.mode;

/** `useSessionStore(selector)` in components, `useSessionStore.getState()` elsewhere. */
export const useSessionStore = create<SessionState>()((set, get) => {
  let inFlight: { key: string; promise: Promise<void> } | null = null;
  /** The setting the current `weather` belongs to. */
  let loadedKey: string | null = null;
  let apiCheck: Promise<void> | null = null;

  const run = async (location: LocationSetting, key: string): Promise<void> => {
    // Weather for a different place is worse than none: drop it as soon as the setting changes.
    const keepPrevious = loadedKey === key;
    if (!keepPrevious) loadedKey = null;
    set({
      weatherStatus: 'loading',
      weatherError: null,
      ...(keepPrevious ? {} : { weather: null, forecast: NO_FORECAST }),
    });

    let outcome: Partial<SessionState>;
    try {
      const resolved = await resolveLocation(location);
      if (resolved.ok) {
        const bundle = await fetchWeatherBundle(
          resolved.latitude,
          resolved.longitude,
          DEFAULT_FORECAST_DAYS,
          {
            locationName: resolved.name,
          },
        );
        outcome = {
          weather: bundle.current,
          forecast: bundle.forecast,
          weatherStatus: 'ready',
          weatherError: null,
        };
      } else {
        outcome = { weatherStatus: 'error', weatherError: resolved.message };
      }
    } catch (error) {
      outcome = {
        weatherStatus: 'error',
        weatherError: isWeatherError(error) ? error.message : 'The weather could not be loaded.',
      };
    }

    // The setting changed while this was running: a newer run owns the state now.
    if (inFlight?.key !== key) return;
    if (outcome.weatherStatus === 'ready') loadedKey = key;
    set(outcome);
  };

  return {
    weather: null,
    forecast: NO_FORECAST,
    weatherStatus: 'idle',
    weatherError: null,

    refreshWeather: async (options = {}) => {
      const { location } = useProfileStore.getState().settings;
      if (location.mode === 'off') {
        inFlight = null;
        loadedKey = null;
        const state = get();
        if (state.weatherStatus !== 'off' || state.weather !== null) {
          set({ weather: null, forecast: NO_FORECAST, weatherStatus: 'off', weatherError: null });
        }
        return;
      }

      const key = requestKey(location);
      if (inFlight?.key === key) return inFlight.promise;

      const { weather, weatherStatus } = get();
      const fresh =
        loadedKey === key &&
        weatherStatus === 'ready' &&
        weather !== null &&
        Date.now() - Date.parse(weather.fetchedAt) < WEATHER_TTL_MS;
      if (fresh && !options.force) return;

      const promise = run(location, key).finally(() => {
        if (inFlight?.promise === promise) inFlight = null;
      });
      inFlight = { key, promise };
      return promise;
    },

    apiStatus: api.configured ? 'unknown' : 'unconfigured',

    checkApi: async () => {
      if (!api.configured) {
        if (get().apiStatus !== 'unconfigured') set({ apiStatus: 'unconfigured' });
        return;
      }
      if (apiCheck) return apiCheck;
      const check = (async () => {
        let status: ApiStatus;
        try {
          const health = await api.health({ timeoutMs: HEALTH_TIMEOUT_MS });
          status = health.aiConfigured ? 'ok' : 'no_ai';
        } catch {
          status = 'unreachable';
        }
        if (get().apiStatus !== status) set({ apiStatus: status });
      })().finally(() => {
        apiCheck = null;
      });
      apiCheck = check;
      return check;
    },
  };
});
