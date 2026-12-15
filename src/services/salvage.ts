/**
 * Lenient parsing for data that was valid once but may not be any more: a persisted blob from an
 * older build, a hand-edited backup, a half-written file. The rule everywhere is the same: keep
 * every record that still validates, drop only the ones that do not, and say how many were lost.
 */
import type { z } from 'zod';

/** Result of salvaging a list. */
export interface Salvaged<T> {
  /** The records that validated, in their original order. */
  items: T[];
  /** How many entries were discarded. A value that is not a list at all counts as one. */
  dropped: number;
}

/**
 * Validates each entry of `raw` on its own. `undefined` and `null` mean "nothing stored" and
 * yield an empty list with nothing dropped; any other non-array is counted as one dropped record.
 */
export function salvageList<T>(schema: z.ZodType<T>, raw: unknown): Salvaged<T> {
  if (raw === undefined || raw === null) return { items: [], dropped: 0 };
  if (!Array.isArray(raw)) return { items: [], dropped: 1 };
  const items: T[] = [];
  let dropped = 0;
  for (const entry of raw) {
    const parsed = schema.safeParse(entry);
    if (parsed.success) items.push(parsed.data);
    else dropped += 1;
  }
  return { items, dropped };
}

/**
 * Validates a single value, falling back to `fallback` when it is missing or invalid.
 * `dropped` is 1 only when something was stored and had to be discarded.
 */
export function salvageValue<T>(
  schema: z.ZodType<T>,
  raw: unknown,
  fallback: T,
): { value: T; dropped: number } {
  if (raw === undefined) return { value: fallback, dropped: 0 };
  const parsed = schema.safeParse(raw);
  return parsed.success ? { value: parsed.data, dropped: 0 } : { value: fallback, dropped: 1 };
}

/** True for a non-null, non-array object: the only shape a stored state or a backup can have. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
