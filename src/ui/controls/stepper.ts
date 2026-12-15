/**
 * Arithmetic for the numeric stepper. Pure.
 */

/** The range a stepper moves in. */
export interface StepRange {
  min: number;
  max: number;
  /** Distance of one step. Defaults to 1. Zero, negative and non-finite values count as 1. */
  step?: number;
  /** Going past one end continues from the other, as minutes and hours do. Defaults to `false`. */
  wrap?: boolean;
}

const safeStep = (step: number | undefined): number =>
  step !== undefined && Number.isFinite(step) && step > 0 ? step : 1;

/** Decimal places of a step, so results do not pick up floating-point dust (0.1 + 0.2). */
function decimals(step: number): number {
  const text = String(step);
  const point = text.indexOf('.');
  return point === -1 ? 0 : text.length - point - 1;
}

/** `value` limited to the range. A range given backwards is read the right way round. */
export function clampToRange(value: number, range: StepRange): number {
  const low = Math.min(range.min, range.max);
  const high = Math.max(range.min, range.max);
  if (!Number.isFinite(value)) return low;
  return Math.min(high, Math.max(low, value));
}

/** Tolerance for telling "on the grid" from "between two grid points" in floating point. */
const GRID_EPSILON = 1e-9;

/**
 * The value one step up (`direction` 1) or down (`direction` -1) from `value`.
 *
 * Values live on a grid that starts at the low end of the range: `min`, `min + step`, and so on.
 * A value that is between two grid points (a stored minute of 07 in a stepper that moves by 5)
 * steps to the nearest grid point in that direction rather than carrying its offset along.
 *
 * Without `wrap` the result stops at the ends of the range. With `wrap`, stepping past one end
 * lands on the grid at the other: for minutes in steps of 5, 55 plus a step is 0 and 0 minus a
 * step is 55 (not 59, which would leave the grid for good).
 */
export function stepValue(value: number, direction: 1 | -1, range: StepRange): number {
  const step = safeStep(range.step);
  const low = Math.min(range.min, range.max);
  const high = Math.max(range.min, range.max);
  const current = clampToRange(value, range);
  const places = Math.max(decimals(step), decimals(low));
  const onGrid = (index: number): number => Number((low + index * step).toFixed(places));

  const offset = (current - low) / step;
  const nearest = Math.round(offset);
  const isOnGrid = Math.abs(offset - nearest) < GRID_EPSILON;
  const index = isOnGrid ? nearest + direction : direction === 1 ? Math.ceil(offset) : Math.floor(offset);
  const last = Math.floor((high - low) / step + GRID_EPSILON);

  if (index > last) {
    if (range.wrap) return low;
    // The top of the range is always reachable, even when it is not on the grid (0 to 59 by 5).
    return high;
  }
  if (index < 0) return range.wrap ? onGrid(last) : low;
  return onGrid(index);
}

/** Whether a step in `direction` would change the value. Always true for a wrapping range with room to move. */
export function canStep(value: number, direction: 1 | -1, range: StepRange): boolean {
  return stepValue(value, direction, range) !== clampToRange(value, range);
}
