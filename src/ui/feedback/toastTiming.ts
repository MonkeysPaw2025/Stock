/**
 * How long a toast stays up. Pure.
 */

/** Shortest and longest automatic display time, in milliseconds. */
export const TOAST_MIN_DURATION_MS = 3000;
export const TOAST_MAX_DURATION_MS = 9000;
const PER_CHARACTER_MS = 55;
/** Extra time when the toast carries an action the user may want to reach. */
const ACTION_BONUS_MS = 2000;

/**
 * Display time for a toast.
 *
 * - An explicit `duration` of 0 (or less) means "stay until dismissed" and returns `null`.
 * - Any other explicit duration is used as given.
 * - Otherwise the time grows with the length of the message, so a long sentence can be read,
 *   within {@link TOAST_MIN_DURATION_MS} and {@link TOAST_MAX_DURATION_MS}.
 */
export function toastDuration(message: string, hasAction: boolean, duration?: number): number | null {
  if (duration !== undefined && Number.isFinite(duration)) return duration <= 0 ? null : duration;
  const reading = 1500 + message.trim().length * PER_CHARACTER_MS + (hasAction ? ACTION_BONUS_MS : 0);
  return Math.min(TOAST_MAX_DURATION_MS, Math.max(TOAST_MIN_DURATION_MS, reading));
}
