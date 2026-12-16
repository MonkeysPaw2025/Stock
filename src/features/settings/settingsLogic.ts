/**
 * The words and small rules of the settings screen: the reminder's time and state, what is known
 * about the AI server, what a backup holds, and the confirmation that guards "erase everything".
 * Pure: no React, no React Native, no stores, no clock.
 */
import { formatDayLong, isDayKey } from '@/engine';
import { pluralize } from '@/features/common/format';
import type { Backup } from '@/shared/domain';

// ---------------------------------------------------------------------------------------------
// Daily reminder
// ---------------------------------------------------------------------------------------------

/** Minutes move in steps of this many; five is as fine as a morning reminder needs. */
export const REMINDER_MINUTE_STEP = 5;

const twoDigits = (value: number): string => String(Math.max(0, Math.trunc(value))).padStart(2, '0');

/** A reminder time on the 24-hour clock: `"07:30"`. */
export function formatReminderTime(hour: number, minute: number): string {
  return `${twoDigits(hour)}:${twoDigits(minute)}`;
}

/** Zero-padded hours and minutes for the steppers. */
export const padTime = twoDigits;

/** Why a daily reminder cannot be relied on right now, or `null` when it can. */
export type ReminderProblem = 'unsupported' | 'denied';

/** What the reminder section says under the switch. */
export interface ReminderNote {
  tone: 'info' | 'warning' | 'success';
  title: string | null;
  message: string;
  /** Whether the system settings can fix it (notifications were turned off there). */
  offerSystemSettings: boolean;
}

/**
 * The note under the reminder switch.
 *
 * @param enabled The stored setting.
 * @param problem What the platform reported the last time the reminder was synced.
 * @param isWeb A browser can never schedule one; say so before the user tries.
 */
export function reminderNote(
  enabled: boolean,
  problem: ReminderProblem | null,
  isWeb: boolean,
): ReminderNote | null {
  if (isWeb) {
    return {
      tone: 'info',
      title: 'Reminders need the phone app',
      message:
        'A browser cannot schedule a daily notification, so there is no reminder here. On the phone it is set on this screen.',
      offerSystemSettings: false,
    };
  }
  if (problem === 'denied') {
    return {
      tone: 'warning',
      title: 'Notifications are off for Stock',
      message: enabled
        ? 'The reminder is on but cannot show until notifications are allowed in the system settings.'
        : 'Allow notifications in the system settings, then turn the reminder on.',
      offerSystemSettings: true,
    };
  }
  if (problem === 'unsupported') {
    return {
      tone: 'warning',
      title: 'This device cannot schedule it',
      message: 'A daily notification could not be set up here. The rest of the app is unaffected.',
      offerSystemSettings: false,
    };
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// The AI server
// ---------------------------------------------------------------------------------------------

/** What the session store knows about the server. Mirrors `ApiStatus` in `@/state`. */
export type ServerStatus = 'unconfigured' | 'unknown' | 'ok' | 'no_ai' | 'unreachable';

/** The server's state in words. */
export interface ServerDescription {
  /** Short state, shown as a badge: "Connected". */
  state: string;
  tone: 'neutral' | 'success' | 'warning' | 'danger';
  /** One or two sentences on what it means for the AI features. */
  message: string;
  /** Whether asking again can change the answer. */
  canCheck: boolean;
}

const SERVER_DESCRIPTIONS: Record<ServerStatus, ServerDescription> = {
  unconfigured: {
    state: 'Not part of this build',
    tone: 'neutral',
    message:
      'This copy of the app was built without an AI server, so the features that need one are off. Everything else works on this device: outfit picks, scores, the colour quiz, the planner.',
    canCheck: false,
  },
  unknown: {
    state: 'Checking',
    tone: 'neutral',
    message: 'Asking the server whether it is there.',
    canCheck: true,
  },
  ok: {
    state: 'Connected',
    tone: 'success',
    message: 'The server is answering and has a model. The AI features can be used.',
    canCheck: true,
  },
  no_ai: {
    state: 'No model',
    tone: 'warning',
    message:
      'The server is answering but has not been given a model, so the AI features cannot run. Background removal still works.',
    canCheck: true,
  },
  unreachable: {
    state: 'Not answering',
    tone: 'danger',
    message: 'The server did not answer the last check. Check your connection, then check again.',
    canCheck: true,
  },
};

/** The words for a server status. */
export function describeServer(status: ServerStatus): ServerDescription {
  return SERVER_DESCRIPTIONS[status];
}

/** The host of a server address, for display: `"stylist.example.com"`. Empty for no address. */
export function serverHost(baseUrl: string): string {
  const trimmed = baseUrl.trim();
  if (trimmed.length === 0) return '';
  const match = /^[a-z][a-z0-9+.-]*:\/\/([^/?#]+)/i.exec(trimmed);
  return match?.[1] ?? trimmed;
}

// ---------------------------------------------------------------------------------------------
// Backups
// ---------------------------------------------------------------------------------------------

/** How much of each kind of record there is. */
export interface DataCounts {
  pieces: number;
  outfits: number;
  wears: number;
  plans: number;
}

/** What a backup file holds, ready to show before it replaces anything. */
export interface BackupSummary {
  counts: DataCounts;
  /** The day it was exported, as "Tuesday 15 December 2026", or `null` when the file does not say. */
  exportedOn: string | null;
  /** The profile name in the file, if any. */
  name: string | null;
  /** One line per kind of record that the file has: "32 pieces". Empty for an empty backup. */
  lines: string[];
  /** Pieces in the file that refer to a photo. Photos themselves are not in a backup. */
  photoCount: number;
  isEmpty: boolean;
}

/** One line per kind of record that is present, largest unit first. */
export function countLines(counts: DataCounts): string[] {
  const lines: string[] = [];
  if (counts.pieces > 0) lines.push(pluralize(counts.pieces, 'piece'));
  if (counts.outfits > 0) lines.push(pluralize(counts.outfits, 'saved outfit'));
  if (counts.wears > 0) lines.push(pluralize(counts.wears, 'logged wear'));
  if (counts.plans > 0) lines.push(pluralize(counts.plans, 'planned day'));
  return lines;
}

/** Counts the records of anything shaped like a wardrobe. */
export function countData(data: {
  garments: readonly unknown[];
  outfits: readonly unknown[];
  wearLogs: readonly unknown[];
  plans: readonly unknown[];
}): DataCounts {
  return {
    pieces: data.garments.length,
    outfits: data.outfits.length,
    wears: data.wearLogs.length,
    plans: data.plans.length,
  };
}

/** Describes a parsed backup. */
export function summarizeBackup(backup: Backup): BackupSummary {
  const counts = countData(backup);
  const day = backup.exportedAt.slice(0, 10);
  const lines = countLines(counts);
  return {
    counts,
    exportedOn: isDayKey(day) ? formatDayLong(day, true) : null,
    name: backup.profile.displayName,
    lines,
    photoCount: backup.garments.filter((garment) => garment.imageRef !== null).length,
    isEmpty: lines.length === 0,
  };
}

/** A sentence from a list of count lines: `"32 pieces, 4 saved outfits and 3 planned days"`. */
export function joinCounts(lines: readonly string[]): string {
  if (lines.length <= 1) return lines[0] ?? '';
  return `${lines.slice(0, -1).join(', ')} and ${lines[lines.length - 1]}`;
}

/** What importing will overwrite, in one sentence. */
export function replaceWarning(current: DataCounts): string {
  const lines = countLines(current);
  if (lines.length === 0)
    return 'This device has no wardrobe yet, so nothing is lost. Your profile and settings are replaced by the ones in the file.';
  return `It replaces what is on this device now: ${joinCounts(lines)}, with your profile and settings. This cannot be undone.`;
}

/** The toast after a backup has been applied. */
export function restoredMessage(summary: BackupSummary, droppedRecords: number): string {
  const what = summary.isEmpty ? 'Backup restored' : `Backup restored: ${joinCounts(summary.lines)}`;
  if (droppedRecords <= 0) return what;
  return `${what}. ${pluralize(droppedRecords, 'record')} could not be read and ${droppedRecords === 1 ? 'was' : 'were'} left out`;
}

// ---------------------------------------------------------------------------------------------
// Erase everything
// ---------------------------------------------------------------------------------------------

/** The word the user types to confirm a full erase. */
export const ERASE_WORD = 'erase';

/** Whether what was typed confirms the erase. Case and surrounding spaces do not matter. */
export function isEraseConfirmed(typed: string): boolean {
  return typed.trim().toLowerCase() === ERASE_WORD;
}

/** What a full erase removes, given what is on the device. */
export function eraseSummary(current: DataCounts, chatMessages: number): string {
  const lines = countLines(current);
  if (chatMessages > 0) lines.push(pluralize(chatMessages, 'stylist message'));
  const data = lines.length > 0 ? `${joinCounts(lines)}, ` : '';
  return `This removes ${data}every photo, your profile, your colour season and all settings from this device. The app starts again from the welcome. There is no undo.`;
}
