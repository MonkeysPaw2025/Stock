/**
 * Selection arithmetic shared by the chip group and the colour picker. Pure.
 */

/**
 * Adds `value` to a multi-selection, or removes it when it is already there.
 *
 * @param max Most entries allowed. Adding to a full selection changes nothing, so the caller
 * can tell "full" from "added" by comparing the result with the input: a no-op returns the very
 * same array.
 * @param isSame How two values are compared. Defaults to `Object.is`.
 */
export function toggleInSelection<T>(
  selected: readonly T[],
  value: T,
  max: number = Number.POSITIVE_INFINITY,
  isSame: (a: T, b: T) => boolean = Object.is,
): readonly T[] {
  const position = selected.findIndex((entry) => isSame(entry, value));
  if (position !== -1) return selected.filter((_, index) => index !== position);
  if (selected.length >= max) return selected;
  return [...selected, value];
}

/**
 * The next single selection after `value` is pressed: pressing the selected value again clears
 * it when `allowDeselect` is on, and otherwise keeps it.
 */
export function nextSingleSelection<T>(current: T | null, value: T, allowDeselect: boolean): T | null {
  if (current !== null && Object.is(current, value)) return allowDeselect ? null : current;
  return value;
}
