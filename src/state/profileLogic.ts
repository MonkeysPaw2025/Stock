/**
 * The profile store's rules as pure functions.
 */
import { SettingsSchema, StyleProfileSchema } from '@/shared/domain';
import type { ColorProfile, Settings, StyleProfile } from '@/shared/domain';

import { validated } from './errors';
import type { ProfilePatch, SettingsPatch } from './types';

function definedOnly<T extends object>(patch: T): Partial<T> {
  const result: Partial<T> = {};
  for (const key of Object.keys(patch) as (keyof T)[]) {
    if (patch[key] !== undefined) result[key] = patch[key];
  }
  return result;
}

const sameContent = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);

/**
 * Validation returns a deep copy, which would give every nested object and array a new identity
 * on every update, changed or not. This puts the previous value back wherever the content is the
 * same, so a selector such as `state.settings.location` only changes when the location does, and
 * returns `previous` itself when nothing changed at all.
 */
function keepUnchanged<T extends object>(previous: T, next: T): T {
  const result = { ...next };
  let changed = false;
  for (const key of Object.keys(next) as (keyof T)[]) {
    if (sameContent(previous[key], next[key])) result[key] = previous[key];
    else changed = true;
  }
  return changed ? result : previous;
}

/**
 * Applies a patch to the style profile. Keys set to `undefined` are ignored. Returns the same
 * object when the patch changes nothing, and keeps the identity of every field it leaves alone.
 *
 * @throws StoreValidationError when the result is not a valid profile.
 */
export function applyProfilePatch(profile: StyleProfile, patch: ProfilePatch): StyleProfile {
  const changes = definedOnly(patch);
  if (typeof changes.displayName === 'string') changes.displayName = changes.displayName.trim() || null;
  return keepUnchanged(profile, validated(StyleProfileSchema, { ...profile, ...changes }, 'profile'));
}

/** Sets or clears the colour analysis on the profile. */
export function applyColorProfile(profile: StyleProfile, colorProfile: ColorProfile | null): StyleProfile {
  return keepUnchanged(
    profile,
    validated(StyleProfileSchema, { ...profile, colorProfile }, 'colour profile'),
  );
}

/**
 * Applies a patch to the settings. `location` and `dailyReminder` are merged key by key, so
 * `{ dailyReminder: { enabled: true } }` keeps the saved time; everything else is replaced.
 * Returns the same object when the patch changes nothing, and keeps the identity of `location`
 * and `dailyReminder` unless their content changes (effects that depend on them must not re-run
 * because an unrelated setting was toggled).
 *
 * @throws StoreValidationError when the result is not valid settings.
 */
export function applySettingsPatch(settings: Settings, patch: SettingsPatch): Settings {
  const { location, dailyReminder, ...rest } = patch;
  return keepUnchanged(
    settings,
    validated(
      SettingsSchema,
      {
        ...settings,
        ...definedOnly(rest),
        location: location ? { ...settings.location, ...definedOnly(location) } : settings.location,
        dailyReminder: dailyReminder
          ? { ...settings.dailyReminder, ...definedOnly(dailyReminder) }
          : settings.dailyReminder,
      },
      'setting',
    ),
  );
}
