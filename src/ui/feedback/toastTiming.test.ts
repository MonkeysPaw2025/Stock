import { describe, expect, it } from 'vitest';

import { TOAST_MAX_DURATION_MS, TOAST_MIN_DURATION_MS, toastDuration } from './toastTiming';

describe('toastDuration', () => {
  it('gives short messages the minimum and long ones more, up to the cap', () => {
    expect(toastDuration('Saved', false)).toBe(TOAST_MIN_DURATION_MS);
    const medium = toastDuration('Outfit saved to your wardrobe and planned for Friday.', false);
    expect(medium).toBeGreaterThan(TOAST_MIN_DURATION_MS);
    expect(toastDuration('x'.repeat(900), false)).toBe(TOAST_MAX_DURATION_MS);
  });

  it('leaves more time when there is an action to reach', () => {
    const message = 'Removed from your wardrobe. You can undo this.';
    expect(toastDuration(message, true)).toBeGreaterThan(toastDuration(message, false) ?? 0);
  });

  it('honours an explicit duration, and treats zero or less as sticky', () => {
    expect(toastDuration('Saved', false, 1200)).toBe(1200);
    expect(toastDuration('Saved', false, 0)).toBeNull();
    expect(toastDuration('Saved', false, -1)).toBeNull();
  });

  it('ignores a duration that is not a number', () => {
    expect(toastDuration('Saved', false, Number.NaN)).toBe(TOAST_MIN_DURATION_MS);
  });
});
