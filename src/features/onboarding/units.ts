/**
 * A sensible first guess for the temperature unit, from the device's region. Pure apart from
 * `deviceLocale`, which reads the platform's `Intl`.
 */
import { DEFAULT_SETTINGS, DEFAULT_STYLE_PROFILE } from '@/shared/domain';
import type { Settings, StyleProfile } from '@/shared/domain';

type Units = Settings['units'];

/** Regions that use Fahrenheit day to day. */
const FAHRENHEIT_REGIONS: ReadonlySet<string> = new Set(['US', 'BS', 'BZ', 'KY', 'LR', 'PW', 'FM', 'MH']);

/**
 * The region of a locale tag in upper case: `"US"` for `en-US`, `en_US` or `en-Latn-US`. `null`
 * when the tag names no region.
 */
export function regionOfLocale(locale: string | null | undefined): string | null {
  if (!locale) return null;
  const parts = locale.replace(/_/g, '-').split('-');
  // The region is the first two-letter (or three-digit) subtag after the language.
  const region = parts.slice(1).find((part) => /^([A-Za-z]{2}|\d{3})$/.test(part));
  return region ? region.toUpperCase() : null;
}

/** Fahrenheit where people use it, Celsius everywhere else and when the region is unknown. */
export function defaultUnitsForLocale(locale: string | null | undefined): Units {
  const region = regionOfLocale(locale);
  return region !== null && FAHRENHEIT_REGIONS.has(region) ? 'imperial' : 'metric';
}

/** The device's locale tag, or `null` where the platform cannot say. */
export function deviceLocale(): string | null {
  try {
    return Intl.DateTimeFormat().resolvedOptions().locale || null;
  } catch {
    return null;
  }
}

/**
 * Whether nothing has been answered yet: the profile and the settings are still exactly the
 * defaults. Only then may a guess (the unit for this region) be written, so a guess never
 * replaces something the user chose.
 */
export function isUntouchedProfile(profile: StyleProfile, settings: Settings): boolean {
  return (
    JSON.stringify(profile) === JSON.stringify(DEFAULT_STYLE_PROFILE) &&
    JSON.stringify(settings) === JSON.stringify(DEFAULT_SETTINGS)
  );
}
