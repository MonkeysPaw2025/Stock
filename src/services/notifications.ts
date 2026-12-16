/**
 * Daily reminder, native implementation: one repeating local notification. Nothing is sent to or
 * from a server.
 */
import {
  AndroidImportance,
  cancelScheduledNotificationAsync,
  getPermissionsAsync,
  requestPermissionsAsync,
  SchedulableTriggerInputTypes,
  scheduleNotificationAsync,
  setNotificationChannelAsync,
} from 'expo-notifications';
import { Platform } from 'react-native';

import type { DailyReminderSetting, ReminderSyncResult, SyncDailyReminder } from './notifications.types';

export type { DailyReminderSetting, ReminderSyncOptions, ReminderSyncResult } from './notifications.types';

/** Fixed identifier, so rescheduling replaces the previous reminder instead of adding another. */
const REMINDER_ID = 'stock-daily-outfits';
const ANDROID_CHANNEL_ID = 'daily-outfits';
const REMINDER_BODY = 'Your outfits for today are ready';

async function ensurePermission(ask: boolean): Promise<boolean> {
  const current = await getPermissionsAsync();
  if (current.granted) return true;
  if (!ask || !current.canAskAgain) return false;
  const requested = await requestPermissionsAsync({
    ios: { allowAlert: true, allowSound: true, allowBadge: false },
  });
  return requested.granted;
}

const isValidTime = (reminder: DailyReminderSetting): boolean =>
  Number.isInteger(reminder.hour) &&
  reminder.hour >= 0 &&
  reminder.hour <= 23 &&
  Number.isInteger(reminder.minute) &&
  reminder.minute >= 0 &&
  reminder.minute <= 59;

/**
 * Makes the scheduled reminder match the setting: cancels any previous one and, when the reminder
 * is enabled, asks for notification permission if needed and schedules it daily at the given
 * local time.
 *
 * Call it whenever the reminder setting changes, and once at launch with `{ ask: false }` so a
 * reminder that is on is scheduled again after a restore or an update. Never throws.
 */
export const syncDailyReminder: SyncDailyReminder = async (reminder, options = {}): Promise<ReminderSyncResult> => {
  try {
    await cancelScheduledNotificationAsync(REMINDER_ID);
  } catch {
    // Nothing was scheduled, or the module is missing; the scheduling step below reports that.
  }
  if (!reminder.enabled) return { scheduled: false };
  if (!isValidTime(reminder)) return { scheduled: false, reason: 'unsupported' };

  try {
    if (!(await ensurePermission(options.ask ?? true))) return { scheduled: false, reason: 'denied' };
    if (Platform.OS === 'android') {
      await setNotificationChannelAsync(ANDROID_CHANNEL_ID, {
        name: 'Daily outfits',
        importance: AndroidImportance.DEFAULT,
      });
    }
    await scheduleNotificationAsync({
      identifier: REMINDER_ID,
      content: { title: 'Stock', body: REMINDER_BODY },
      trigger: {
        type: SchedulableTriggerInputTypes.DAILY,
        hour: reminder.hour,
        minute: reminder.minute,
        channelId: ANDROID_CHANNEL_ID,
      },
    });
    return { scheduled: true };
  } catch {
    return { scheduled: false, reason: 'unsupported' };
  }
};
