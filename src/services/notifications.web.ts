/**
 * Daily reminder, web implementation: browsers cannot schedule a repeating local notification
 * without a push server, so this is a no-op that says so. `expo-notifications` is deliberately
 * not imported here; it has module-level side effects that have no place in the web bundle.
 */
import type { ReminderSyncResult, SyncDailyReminder } from './notifications.types';

export type { DailyReminderSetting, ReminderSyncOptions, ReminderSyncResult } from './notifications.types';

/**
 * Web stand-in for the native reminder sync. Resolves with `scheduled: false`, and with reason
 * `unsupported` when the reminder is enabled. Never throws.
 */
export const syncDailyReminder: SyncDailyReminder = async (reminder): Promise<ReminderSyncResult> =>
  reminder.enabled ? { scheduled: false, reason: 'unsupported' } : { scheduled: false };
