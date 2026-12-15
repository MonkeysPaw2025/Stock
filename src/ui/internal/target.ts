/**
 * Touch target sizing. Internal to `src/ui`.
 */
import { HIT_TARGET } from '@/theme';

/**
 * How much invisible padding a control `visualSize` points tall (or wide) needs on each side to
 * be a full-size touch target.
 *
 * The kit applies it as padding on the pressable with an equal negative margin, so the control
 * keeps its visual footprint in the layout while the area that takes presses grows to
 * `HIT_TARGET`. Unlike `hitSlop` this also works on the web.
 */
export function targetPadding(visualSize: number): number {
  return Math.max(0, (HIT_TARGET - visualSize) / 2);
}
