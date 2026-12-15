/**
 * Backup files: a single JSON document with the wardrobe, history, plans, profile and settings.
 * Photos are not included, only their references. This file is pure; opening the share sheet and
 * the file picker lives in `./backupFiles`.
 */
import {
  DEFAULT_SETTINGS,
  DEFAULT_STYLE_PROFILE,
  GarmentSchema,
  IsoDateTimeSchema,
  OutfitSchema,
  PlanEntrySchema,
  SCHEMA_VERSION,
  SettingsSchema,
  StyleProfileSchema,
  WearLogSchema,
} from '@/shared/domain';
import type { Backup, Garment, Outfit, PlanEntry, Settings, StyleProfile, WearLog } from '@/shared/domain';

import { isRecord, salvageList, salvageValue } from './salvage';

/** Largest backup text accepted, in characters. A real one is a few hundred kilobytes. */
export const MAX_BACKUP_LENGTH = 20_000_000;

/** Everything a backup carries. */
export interface BackupData {
  garments: readonly Garment[];
  outfits: readonly Outfit[];
  wearLogs: readonly WearLog[];
  plans: readonly PlanEntry[];
  profile: StyleProfile;
  settings: Settings;
}

/** Why a backup could not be read, written or shared. */
export type BackupErrorCode =
  /** The text is not JSON at all (wrong file, truncated download). */
  | 'not_json'
  /** Valid JSON, but not a Stock backup. */
  | 'not_a_backup'
  /** Written by a newer version of the app than this one understands. */
  | 'newer_version'
  /** A Stock backup whose contents are unusable. */
  | 'invalid'
  | 'too_large'
  /** The file could not be read from the device. */
  | 'read_failed'
  /** The file could not be written or handed to the share sheet. */
  | 'write_failed';

const BACKUP_ERROR_MESSAGES: Record<BackupErrorCode, string> = {
  not_json: 'That file is not a Stock backup.',
  not_a_backup: 'That file is not a Stock backup.',
  newer_version: 'That backup was made with a newer version of Stock. Update the app to restore it.',
  invalid: 'That backup is damaged and could not be read.',
  too_large: 'That file is too large to be a Stock backup.',
  read_failed: 'The file could not be opened.',
  write_failed: 'The backup could not be saved.',
};

/** Typed failure for backup operations. `message` is short and safe to show to the user. */
export class BackupError extends Error {
  readonly code: BackupErrorCode;

  constructor(code: BackupErrorCode, options: { cause?: unknown } = {}) {
    super(BACKUP_ERROR_MESSAGES[code], options.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'BackupError';
    this.code = code;
  }
}

/** Narrows an unknown thrown value to {@link BackupError}. */
export function isBackupError(value: unknown): value is BackupError {
  return value instanceof BackupError;
}

/**
 * Assembles a backup document from the current data.
 *
 * @param exportedAt ISO timestamp to stamp the file with. Defaults to now.
 */
export function buildBackup(data: BackupData, exportedAt: string = new Date().toISOString()): Backup {
  return {
    app: 'stock',
    schemaVersion: SCHEMA_VERSION,
    exportedAt,
    garments: [...data.garments],
    outfits: [...data.outfits],
    wearLogs: [...data.wearLogs],
    plans: [...data.plans],
    profile: data.profile,
    settings: data.settings,
  };
}

/** The text written to a backup file. */
export function serializeBackup(backup: Backup): string {
  return JSON.stringify(backup, null, 2);
}

/** `stock-backup-2026-12-15.json`, from the backup's export date. */
export function backupFileName(backup: Pick<Backup, 'exportedAt'>): string {
  const day = /^\d{4}-\d{2}-\d{2}/.exec(backup.exportedAt)?.[0] ?? 'export';
  return `stock-backup-${day}.json`;
}

/** Outcome of {@link parseBackup}. */
export type ParseBackupResult =
  | {
      ok: true;
      backup: Backup;
      /**
       * Records that were in the file but did not validate and were left out. Zero for a file the
       * app wrote itself; show a note when it is not.
       */
      droppedRecords: number;
    }
  | { ok: false; error: BackupError };

/** Options for {@link parseBackup}. */
export interface ParseBackupOptions {
  /**
   * Upgrades the raw document of an older `schemaVersion` to the current shape before it is
   * validated. Supplied by the state layer, which owns the migrations.
   */
  migrate?: (document: Record<string, unknown>, fromVersion: number) => unknown;
}

const failure = (code: BackupErrorCode, cause?: unknown): ParseBackupResult => ({
  ok: false,
  error: new BackupError(code, { cause }),
});

/**
 * Reads the text of a backup file.
 *
 * The envelope is checked strictly (it must be a Stock backup of a version this build
 * understands). The contents are salvaged: every record that validates is kept, the rest are
 * dropped and counted, and a broken profile or settings block falls back to the defaults. Links
 * between records (an outfit naming a garment that was dropped) are not repaired here; the
 * wardrobe store does that when the data is applied.
 *
 * Never throws: a file that cannot be used comes back as `{ ok: false, error }`.
 */
export function parseBackup(text: string, options: ParseBackupOptions = {}): ParseBackupResult {
  if (text.length > MAX_BACKUP_LENGTH) return failure('too_large');

  let document: unknown;
  try {
    document = JSON.parse(text);
  } catch (cause) {
    return failure('not_json', cause);
  }
  if (!isRecord(document) || document.app !== 'stock') return failure('not_a_backup');

  const version = document.schemaVersion;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1)
    return failure('not_a_backup');
  if (version > SCHEMA_VERSION) return failure('newer_version');

  let current: unknown = document;
  if (version < SCHEMA_VERSION && options.migrate) {
    try {
      current = options.migrate(document, version);
    } catch (cause) {
      return failure('invalid', cause);
    }
  }
  if (!isRecord(current)) return failure('invalid');

  const lists = [current.garments, current.outfits, current.wearLogs, current.plans];
  if (lists.some((list) => list !== undefined && !Array.isArray(list))) return failure('invalid');

  const garments = salvageList(GarmentSchema, current.garments);
  const outfits = salvageList(OutfitSchema, current.outfits);
  const wearLogs = salvageList(WearLogSchema, current.wearLogs);
  const plans = salvageList(PlanEntrySchema, current.plans);
  const profile = salvageValue(StyleProfileSchema, current.profile, DEFAULT_STYLE_PROFILE);
  const settings = salvageValue(SettingsSchema, current.settings, DEFAULT_SETTINGS);
  const exportedAt = IsoDateTimeSchema.safeParse(current.exportedAt);

  return {
    ok: true,
    backup: {
      app: 'stock',
      schemaVersion: SCHEMA_VERSION,
      exportedAt: exportedAt.success ? exportedAt.data : new Date().toISOString(),
      garments: garments.items,
      outfits: outfits.items,
      wearLogs: wearLogs.items,
      plans: plans.items,
      profile: profile.value,
      settings: settings.value,
    },
    droppedRecords:
      garments.dropped +
      outfits.dropped +
      wearLogs.dropped +
      plans.dropped +
      profile.dropped +
      settings.dropped,
  };
}
