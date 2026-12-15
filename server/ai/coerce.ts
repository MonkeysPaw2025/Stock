/**
 * Small, total coercion helpers for model output.
 *
 * Structured outputs guarantee JSON that matches the model-facing schema, but that schema cannot
 * express bounds, lengths or patterns (see `schemas.ts`), and a fallback model or a provider change
 * should degrade one field, not a whole reply. So every helper here takes `unknown`, never throws,
 * and returns either a clean value or `null` / an empty value for "not usable".
 */
import type { GarmentColor, Level } from '../../src/shared/domain';
import { NAMED_COLORS } from '../../src/shared/taxonomy';

/** `value` as a plain object, or `null`. */
export function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/** `value` as an array; anything else becomes an empty array. */
export function asArray(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? value : [];
}

/** A finite number from a number or a numeric string, else `null`. */
export function asNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

/** `true`/`false` from a boolean or the strings "true"/"false", else `null`. */
export function asBoolean(value: unknown): boolean | null {
  if (typeof value === 'boolean') return value;
  if (value === 'true') return true;
  if (value === 'false') return false;
  return null;
}

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

/** A whole score from 0 to 100, or `null` when the value is not a number. */
export function toScore(value: unknown): number | null {
  const number = asNumber(value);
  return number === null ? null : Math.round(clamp(number, 0, 100));
}

/** A fraction from 0 to 1 (two decimals), or `null` when the value is not a number. */
export function toUnit(value: unknown): number | null {
  const number = asNumber(value);
  return number === null ? null : Math.round(clamp(number, 0, 1) * 100) / 100;
}

/** An integer level 1 to 5: rounded and clamped, or `fallback` when the value is not a number. */
export function toLevel(value: unknown, fallback: Level): Level {
  const number = asNumber(value);
  if (number === null) return fallback;
  return clamp(Math.round(number), 1, 5) as Level;
}

// C0 controls and DEL, minus tab, line feed and carriage return.
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

/**
 * Cut `text` to at most `max` UTF-16 units (what zod's `.max()` counts), ending in an ellipsis when
 * something was cut. Never splits a surrogate pair.
 */
export function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  if (max <= 1) return text.slice(0, Math.max(0, max));
  let cut = text.slice(0, max - 1);
  const last = cut.charCodeAt(cut.length - 1);
  if (last >= 0xd800 && last <= 0xdbff) cut = cut.slice(0, -1);
  return `${cut.trimEnd()}…`;
}

/** Text for a one-line field: control characters dropped, whitespace collapsed, trimmed, cut to `max`. Empty when not a string. */
export function singleLine(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  return truncate(value.replace(CONTROL_CHARS, '').replace(/\s+/g, ' ').trim(), max);
}

/** Text for a multi-line field: control characters dropped, line breaks kept, trimmed, cut to `max`. Empty when not a string. */
export function multiLine(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  return truncate(value.replace(CONTROL_CHARS, '').replace(/\r\n?/g, '\n').trim(), max);
}

/** Up to `maxItems` non-empty one-line strings from an array, each cut to `maxLength`. */
export function lineList(value: unknown, maxItems: number, maxLength: number): string[] {
  const lines: string[] = [];
  for (const item of asArray(value)) {
    const line = singleLine(item, maxLength);
    if (line !== '') lines.push(line);
    if (lines.length === maxItems) break;
  }
  return lines;
}

/** Lower-case letters and digits only: the form enum values and aliases are compared in. */
const canonical = (value: string): string => value.toLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * Match free text to a closed vocabulary. Case, spaces, hyphens and underscores are ignored
 * ("Smart Casual" finds `smart_casual`, "t-shirt" finds `tshirt`), then `aliases` are tried
 * (canonical alias to value). `null` when nothing matches: callers decide whether a default is safe.
 */
export function matchEnum<T extends string>(
  values: readonly T[],
  value: unknown,
  aliases: Readonly<Record<string, T>> = {},
): T | null {
  if (typeof value !== 'string') return null;
  const key = canonical(value);
  if (key === '') return null;
  const exact = values.find((candidate) => canonical(candidate) === key);
  if (exact !== undefined) return exact;
  // Own keys only: "constructor" must not find `Object.prototype.constructor`.
  return Object.hasOwn(aliases, key) ? (aliases[key] ?? null) : null;
}

/**
 * Upper-case `#RRGGBB` from the forms models actually produce: with or without `#`, any case,
 * eight digits with alpha (alpha dropped), or `#RGB` shorthand. The shorthand needs its `#`: a bare
 * three-letter word such as "bad" or "add" is far more likely a word than a colour. `null` otherwise.
 */
export function normalizeHex(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  const digits = text.replace(/^#/, '');
  if (!/^[0-9a-fA-F]+$/.test(digits)) return null;
  if (digits.length === 3 && text.startsWith('#')) {
    return `#${[...digits].map((digit) => digit + digit).join('')}`.toUpperCase();
  }
  if (digits.length === 6 || digits.length === 8) return `#${digits.slice(0, 6)}`.toUpperCase();
  return null;
}

const channel = (hex: string, index: number): number =>
  Number.parseInt(hex.slice(1 + index * 2, 3 + index * 2), 16);

/** Name of the closest reference colour, for a colour that came without a usable name. */
export function nearestColorName(hex: string): string {
  let best = 'Colour';
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const named of NAMED_COLORS) {
    // Weighted RGB distance: cheap, and close enough to perception to pick a sensible name.
    const dr = channel(hex, 0) - channel(named.hex, 0);
    const dg = channel(hex, 1) - channel(named.hex, 1);
    const db = channel(hex, 2) - channel(named.hex, 2);
    const distance = 2 * dr * dr + 4 * dg * dg + 3 * db * db;
    if (distance < bestDistance) {
      bestDistance = distance;
      best = named.name;
    }
  }
  return best;
}

/**
 * A garment colour from `{ hex, name }`. A bad hex is recovered from the name when the name is one
 * of the reference colours; a missing name is filled with the closest reference name. `null` when
 * no valid hex can be had.
 */
export function normalizeColor(value: unknown): GarmentColor | null {
  const record = asRecord(value);
  if (record === null) return null;
  const name = singleLine(record.name, 32);
  const hex =
    normalizeHex(record.hex) ??
    NAMED_COLORS.find((named) => named.name.toLowerCase() === name.toLowerCase())?.hex.toUpperCase() ??
    null;
  if (hex === null) return null;
  return { hex, name: name === '' ? nearestColorName(hex) : name };
}

/** Up to `max` valid colours from an array, first occurrence of each hex kept. */
export function normalizeColors(value: unknown, max: number): GarmentColor[] {
  const colors: GarmentColor[] = [];
  for (const item of asArray(value)) {
    const color = normalizeColor(item);
    if (color !== null && !colors.some((existing) => existing.hex === color.hex)) colors.push(color);
    if (colors.length === max) break;
  }
  return colors;
}
