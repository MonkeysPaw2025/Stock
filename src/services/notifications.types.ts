/**
 * Types shared by the native (`notifications.ts`) and web (`notifications.web.ts`) implementations.
 */
import type { Settings } from '@/shared/domain';

/** The reminder part of the settings. */
export type DailyReminderSetting = Settings['dailyReminder'];

/** Outcome of syncing the daily reminder with the system. */
export interface ReminderSyncResult {
  /** True when a repeating notification is now scheduled. */
  scheduled: boolean;
  /**
   * Why nothing is scheduled although the reminder is enabled:
   * - `denied`: the user has not allowed notifications.
   * - `unsupported`: this platform or build cannot schedule local notifications.
   * Absent when the reminder is simply turned off, or when it was scheduled.
   */
  reason?: 'denied' | 'unsupported';
}

/** Signature of `syncDailyReminder` on every platform. */
export type SyncDailyReminder = (reminder: DailyReminderSetting) => Promise<ReminderSyncResult>;
