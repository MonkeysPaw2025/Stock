/**
 * The current day, the weather for a day, the default occasion for a day, and the
 * `OutfitContext` built from them, as hooks over the stores and the clock.
 */
import { useMemo, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { dayKey } from '@/engine';
import type { DayKey, OutfitContext, Weather } from '@/shared/domain';
import type { Occasion } from '@/shared/taxonomy';
import { usePlanFor, useProfileStore, useSessionStore } from '@/state';

import { buildOutfitContext, defaultOccasionFor, msUntilNextDay, weatherForDay } from './context';

// ---------------------------------------------------------------------------------------------
// Today
// ---------------------------------------------------------------------------------------------

/** The current local day. Use in event handlers; components use {@link useToday}. */
export function getToday(): DayKey {
  return dayKey(new Date());
}

const listeners = new Set<() => void>();
let lastSeen: DayKey = getToday();
let midnightTimer: ReturnType<typeof setTimeout> | null = null;
let appStateSubscription: { remove: () => void } | null = null;

/** Tells subscribers when the day has changed since the last look, and re-arms the midnight timer. */
function checkDay(): void {
  const now = getToday();
  if (now !== lastSeen) {
    lastSeen = now;
    for (const listener of [...listeners]) listener();
  }
  armMidnightTimer();
}

function armMidnightTimer(): void {
  if (midnightTimer !== null) clearTimeout(midnightTimer);
  midnightTimer = listeners.size > 0 ? setTimeout(checkDay, msUntilNextDay(new Date())) : null;
}

function subscribeToDay(listener: () => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1) {
    lastSeen = getToday();
    armMidnightTimer();
    // A timer does not fire while the app is suspended (or a browser tab is asleep), so the day
    // is checked again whenever the app comes back to the front.
    appStateSubscription = AppState.addEventListener('change', (status) => {
      if (status === 'active') checkDay();
    });
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      if (midnightTimer !== null) clearTimeout(midnightTimer);
      midnightTimer = null;
      appStateSubscription?.remove();
      appStateSubscription = null;
    }
  };
}

/**
 * The current local day as a `DayKey`. Re-renders the component when the day changes: at
 * midnight while the app is open, and when the app returns to the foreground on a later day.
 * Every component shares one timer.
 */
export function useToday(): DayKey {
  // A day key is a string, so a fresh read on every render compares equal until the day changes.
  return useSyncExternalStore(subscribeToDay, getToday, getToday);
}

// ---------------------------------------------------------------------------------------------
// Weather, occasion, context
// ---------------------------------------------------------------------------------------------

/**
 * The weather to dress for on a day: that day's forecast, the current conditions when the day is
 * today and has no forecast entry, or `null` when nothing is known (weather off, still loading,
 * failed, or a day beyond the forecast). The engine treats `null` as a mild, dry day.
 *
 * @param date Defaults to today.
 */
export function useDayWeather(date?: DayKey): Weather | null {
  const today = useToday();
  const day = date ?? today;
  const weather = useSessionStore((state) => state.weather);
  const forecast = useSessionStore((state) => state.forecast);
  return weatherForDay(day, today, { weather, forecast });
}

/**
 * The occasion a day starts with: its plan's occasion when it has one, otherwise the profile's
 * default for that weekday.
 *
 * @param date Defaults to today.
 */
export function useDefaultOccasion(date?: DayKey): Occasion {
  const today = useToday();
  const day = date ?? today;
  const plan = usePlanFor(day);
  const weekdayOccasions = useProfileStore((state) => state.profile.weekdayOccasions);
  return defaultOccasionFor(day, plan, { weekdayOccasions });
}

/**
 * A ready `OutfitContext` for a day and an occasion: what `generateOutfits`, `scoreOutfit` and
 * the suggestion hook take. The object is stable until the day, the occasion or that day's
 * weather changes.
 *
 * @param date Defaults to today.
 * @param occasion Defaults to the day's default occasion (see {@link useDefaultOccasion}). Pass
 * the user's choice once they have made one.
 */
export function useOutfitContext(date?: DayKey | null, occasion?: Occasion | null): OutfitContext {
  const today = useToday();
  const day = date ?? today;
  const weather = useDayWeather(day);
  const fallback = useDefaultOccasion(day);
  const chosen = occasion ?? fallback;
  return useMemo(() => buildOutfitContext(day, chosen, weather), [day, chosen, weather]);
}
