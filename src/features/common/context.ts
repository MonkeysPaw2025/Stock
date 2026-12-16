/**
 * The day an outfit is for: its weather, its default occasion and the `OutfitContext` built from
 * them. Pure: the hooks in `./useDayContext` bind these to the stores and the clock.
 */
import { isDayKey, weekdayOf } from '@/engine';
import type { DayKey, OutfitContext, PlanEntry, StyleProfile, Weather } from '@/shared/domain';
import { OCCASIONS } from '@/shared/taxonomy';
import type { Occasion } from '@/shared/taxonomy';

/** The occasion used when nothing says otherwise. */
export const FALLBACK_OCCASION: Occasion = 'everyday';

/** The part of the session store the weather helpers read. */
export interface WeatherSource {
  /** Current conditions at the weather location, or `null`. */
  weather: Weather | null;
  /** Daily forecast by local date, today included when known. */
  forecast: Readonly<Record<DayKey, Weather>>;
}

/**
 * The weather to dress for on a day: that day's forecast when there is one, the current
 * conditions when the day is today and the forecast has no entry for it, otherwise `null`
 * (weather off, not loaded yet, or a day past the forecast's reach).
 */
export function weatherForDay(date: DayKey, today: DayKey, source: WeatherSource): Weather | null {
  const forecast = Object.prototype.hasOwnProperty.call(source.forecast, date)
    ? source.forecast[date]
    : undefined;
  if (forecast) return forecast;
  return date === today ? source.weather : null;
}

/**
 * The occasion a day starts with: the occasion of that day's plan when it has one, otherwise the
 * profile's default for that weekday, otherwise "everyday".
 */
export function defaultOccasionFor(
  date: DayKey,
  plan: Pick<PlanEntry, 'date' | 'occasion'> | null | undefined,
  profile: Pick<StyleProfile, 'weekdayOccasions'>,
): Occasion {
  if (plan && plan.date === date && plan.occasion) return plan.occasion;
  if (!isDayKey(date)) return FALLBACK_OCCASION;
  const weekly = profile.weekdayOccasions[weekdayOf(date)];
  return weekly && OCCASIONS.includes(weekly) ? weekly : FALLBACK_OCCASION;
}

/** The context the engine scores and generates with. `weather: null` means a mild, dry day. */
export function buildOutfitContext(date: DayKey, occasion: Occasion, weather: Weather | null): OutfitContext {
  return { date, occasion, weather };
}

/**
 * The context as it is sent to the server: the same day, occasion and forecast, without the
 * name of the place. The place name is the only location detail in a context, and the consent
 * text promises that the user's location stays on the device.
 */
export function contextForRequest(context: OutfitContext): OutfitContext {
  return { ...context, weather: weatherForRequest(context.weather) };
}

/** A forecast without the name of the place, for requests. See {@link contextForRequest}. */
export function weatherForRequest(weather: Weather | null): Weather | null {
  return weather ? { ...weather, locationName: null } : null;
}

/**
 * The seed for a day's suggestions. Round 0 is the engine's own default (date and occasion), so
 * every screen that asks for the same day and occasion sees the same outfits; each later round
 * ("show me different ones") shuffles close calls differently.
 */
export function suggestionSeed(context: Pick<OutfitContext, 'date' | 'occasion'>, round = 0): string {
  const base = `${context.date}|${context.occasion}`;
  const step = Number.isFinite(round) ? Math.max(0, Math.floor(round)) : 0;
  return step === 0 ? base : `${base}|${step}`;
}

/** Milliseconds from `now` until just after the next local midnight. Always at least one second. */
export function msUntilNextDay(now: Date): number {
  const next = new Date(now.getTime());
  next.setHours(24, 0, 0, 0);
  return Math.max(1000, next.getTime() - now.getTime() + 250);
}
