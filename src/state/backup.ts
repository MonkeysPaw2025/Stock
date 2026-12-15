/**
 * Glue between the stores and the backup service: gather everything a backup holds, and put a
 * parsed backup back.
 */
import type { Backup } from '@/shared/domain';

import type { BackupData } from '@/services/backup';

import { useProfileStore } from './profileStore';
import type { ReplaceWardrobeResult } from './types';
import { useWardrobeStore } from './wardrobeStore';

/** Snapshot of everything that goes into a backup. Pass it to `buildBackup`. */
export function collectBackupData(): BackupData {
  const wardrobe = useWardrobeStore.getState();
  const account = useProfileStore.getState();
  return {
    garments: wardrobe.garments,
    outfits: wardrobe.outfits,
    wearLogs: wardrobe.wearLogs,
    plans: wardrobe.plans,
    profile: account.profile,
    settings: account.settings,
  };
}

/**
 * Replaces the wardrobe, profile and settings with the contents of a backup (as returned by
 * `parseBackup`). Onboarding and Pro status are left as they are.
 *
 * Two settings are deliberately not taken from the file:
 * - `aiConsent` keeps its current value. Consent to send photos off the device is given on the
 *   device, not inherited from a file.
 * - `dailyReminder.enabled` keeps its current value, because the reminder that is actually
 *   scheduled belongs to this device. The saved time is restored.
 *
 * @returns Records dropped while repairing links, and image refs that are no longer used and
 * should be deleted with `deleteImage`.
 */
export function applyBackup(backup: Backup): ReplaceWardrobeResult {
  const result = useWardrobeStore.getState().replaceAll({
    garments: backup.garments,
    outfits: backup.outfits,
    wearLogs: backup.wearLogs,
    plans: backup.plans,
  });
  const account = useProfileStore.getState();
  const current = account.settings;
  account.updateProfile(backup.profile);
  account.updateSettings({
    ...backup.settings,
    aiConsent: current.aiConsent,
    dailyReminder: { ...backup.settings.dailyReminder, enabled: current.dailyReminder.enabled },
  });
  return result;
}
