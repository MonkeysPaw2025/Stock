/** Numeric helpers shared across the engine. Internal: not part of the public barrel. */

/** Restricts a value to `[min, max]`. */
export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Piecewise-linear interpolation through `[x, y]` anchor points sorted by ascending x. Values
 * outside the range take the first or last y.
 */
export function interpolate(points: readonly (readonly [number, number])[], x: number): number {
  const first = points[0];
  const last = points[points.length - 1];
  if (!first || !last) return 0;
  if (x <= first[0]) return first[1];
  for (let index = 1; index < points.length; index += 1) {
    const left = points[index - 1];
    const right = points[index];
    if (!left || !right) continue;
    if (x <= right[0]) {
      const span = right[0] - left[0];
      return span === 0 ? right[1] : left[1] + ((x - left[0]) / span) * (right[1] - left[1]);
    }
  }
  return last[1];
}

/** Rounds to a fixed number of decimal places. */
export function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}
