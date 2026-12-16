/**
 * The pure parts of the plan logic: whether more pieces fit, and what to say about billing.
 * `./useEntitlements` binds them to the stores and the router.
 */

/** How purchases work in a build. Mirrors `BILLING_MODE` in `@/config`. */
export type BillingMode = 'mock' | 'none';

/**
 * The plain-words note to show next to any purchase button. Neither mode is real billing, and
 * the app must not look as if it were.
 */
export const BILLING_NOTE: Record<BillingMode, string> = {
  mock: 'This build does not charge. Pro is switched on for this device only.',
  none: 'Purchases are not available in this build.',
};

/**
 * Whether `count` more pieces fit under the free limit. `remaining` is `ItemLimit.remaining`:
 * `null` means there is no limit.
 */
export function hasRoomFor(items: { remaining: number | null }, count = 1): boolean {
  const wanted = Number.isFinite(count) ? Math.max(1, Math.floor(count)) : 1;
  return items.remaining === null || items.remaining >= wanted;
}

/**
 * How many of `count` new pieces can be added: all of them when there is no limit, otherwise as
 * many as are left. For "3 of the 5 pieces in this photo fit in the free plan".
 */
export function roomFor(items: { remaining: number | null }, count: number): number {
  const wanted = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
  return items.remaining === null ? wanted : Math.min(wanted, Math.max(0, items.remaining));
}
