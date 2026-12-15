/**
 * Schema migrations for persisted state and for backup files.
 *
 * `SCHEMA_VERSION` (in `@/shared/domain`) is the version of every persisted shape. When a shape
 * changes: bump it, and add a step to the table of each store whose blob changed. A step is keyed
 * by the version it upgrades FROM and returns the blob one version later:
 *
 *   export const WARDROBE_MIGRATIONS: MigrationTable = {
 *     1: (state) => ({ ...state, garments: asList(state.garments).map(addNewField) }),  // 1 -> 2
 *   };
 *
 * Steps work on untyped data (the old shape no longer exists in the code base) and should be
 * forgiving: whatever comes out is validated record by record afterwards, so a step only has to
 * move things into place, not prove them correct.
 */
import { SCHEMA_VERSION } from '@/shared/domain';

import { isRecord } from '@/services/salvage';

/** Upgrades a persisted blob by exactly one schema version. */
export type MigrationStep = (state: Record<string, unknown>) => Record<string, unknown>;

/** Steps keyed by the version they upgrade from. Versions without a step are a no-op. */
export type MigrationTable = Readonly<Record<number, MigrationStep>>;

/** Steps for the wardrobe store's blob (`garments`, `outfits`, `wearLogs`, `plans`). */
export const WARDROBE_MIGRATIONS: MigrationTable = {};

/** Steps for the profile store's blob (`profile`, `settings`, `onboardingCompleted`, `isPro`). */
export const PROFILE_MIGRATIONS: MigrationTable = {};

/** Steps for the chat store's blob (`messages`). */
export const CHAT_MIGRATIONS: MigrationTable = {};

/**
 * Runs every step from `fromVersion` up to `targetVersion`, in order.
 *
 * Never throws. A blob that is not an object, or that comes from a newer version than this build
 * knows, is returned as it is (validation afterwards keeps what it can). If a step throws, the
 * blob as it was before that step is returned.
 */
export function runMigrations(
  state: unknown,
  fromVersion: number,
  table: MigrationTable,
  targetVersion: number = SCHEMA_VERSION,
): unknown {
  if (!isRecord(state) || !Number.isInteger(fromVersion) || fromVersion >= targetVersion) return state;
  let current = state;
  for (let version = Math.max(fromVersion, 0); version < targetVersion; version += 1) {
    const step = table[version];
    if (!step) continue;
    try {
      const next = step(current);
      if (!isRecord(next)) return current;
      current = next;
    } catch {
      return current;
    }
  }
  return current;
}

/**
 * Upgrades the raw document of an older backup file. A backup is the wardrobe blob and the
 * profile blob side by side, so both tables are applied. Pass it to `parseBackup` as `migrate`.
 */
export function migrateBackupDocument(document: Record<string, unknown>, fromVersion: number): unknown {
  const wardrobe = runMigrations(document, fromVersion, WARDROBE_MIGRATIONS);
  return runMigrations(wardrobe, fromVersion, PROFILE_MIGRATIONS);
}
