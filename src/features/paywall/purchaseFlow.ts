/**
 * Talking to the purchase provider: loading the plans, buying, restoring. Pure async functions
 * that never reject, so the screen only has outcomes to show.
 *
 * There is no real billing in this app. The provider is either a stub that unlocks Pro without
 * charging (`mock`) or one that refuses (`none`); the wording here must hold for both, and for a
 * real store later.
 */
import { isPurchaseError } from '@/services/purchases';
import type { Offering, PurchaseProvider } from '@/services/purchases';

/** What became of loading the plans. */
export type OfferingsOutcome = { ok: true; offerings: Offering[] } | { ok: false; message: string };

/** What became of a purchase. */
export type PurchaseOutcome =
  | { kind: 'purchased' }
  /** The user backed out. Nothing to report. */
  | { kind: 'cancelled' }
  | { kind: 'failed'; message: string };

/** What became of a restore. */
export type RestoreOutcome =
  | { kind: 'restored' }
  /** The provider answered, and there is no earlier purchase. */
  | { kind: 'nothing' }
  | { kind: 'failed'; message: string };

/** The provider's own words when it has any, otherwise the fallback. */
function messageOf(error: unknown, fallback: string): string {
  return isPurchaseError(error) && error.message.trim().length > 0 ? error.message : fallback;
}

/** Loads the plans. An empty list counts as a failure: there would be nothing to choose. */
export async function loadOfferings(provider: PurchaseProvider): Promise<OfferingsOutcome> {
  try {
    const offerings = await provider.getOfferings();
    if (offerings.length === 0) return { ok: false, message: 'No plans are available right now.' };
    return { ok: true, offerings };
  } catch (error) {
    return { ok: false, message: messageOf(error, 'The plans could not be loaded.') };
  }
}

/** Buys a plan. */
export async function runPurchase(provider: PurchaseProvider, offeringId: string): Promise<PurchaseOutcome> {
  try {
    const result = await provider.purchase(offeringId);
    return result.purchased ? { kind: 'purchased' } : { kind: 'cancelled' };
  } catch (error) {
    return { kind: 'failed', message: messageOf(error, 'That did not go through, and nothing was charged.') };
  }
}

/** Looks for an earlier purchase. */
export async function runRestore(provider: PurchaseProvider): Promise<RestoreOutcome> {
  try {
    const result = await provider.restore();
    return result.isPro ? { kind: 'restored' } : { kind: 'nothing' };
  } catch (error) {
    return { kind: 'failed', message: messageOf(error, 'An earlier purchase could not be looked up.') };
  }
}

/**
 * The plan selected when the list arrives: the one the user had selected if it is still
 * offered, otherwise the first.
 */
export function initialOfferingId(offerings: readonly Offering[], previous: string | null): string | null {
  if (previous !== null && offerings.some((offering) => offering.id === previous)) return previous;
  return offerings[0]?.id ?? null;
}

/**
 * A provider that fails the first time each of its calls is made and works from then on. For
 * exercising the paywall's failure and retry states by hand and in the browser tests, where the
 * stub provider would otherwise never fail. Only ever wired up behind `DEV_ROUTES_ENABLED`.
 */
export function createFlakyPurchaseProvider(base: PurchaseProvider): PurchaseProvider {
  const failed = { offerings: false, purchase: false, restore: false };
  const failOnce = (call: keyof typeof failed): void => {
    if (failed[call]) return;
    failed[call] = true;
    throw new Error(`Simulated ${call} failure`);
  };
  return {
    mode: base.mode,
    canPurchase: base.canPurchase,
    getOfferings: async () => {
      failOnce('offerings');
      return base.getOfferings();
    },
    purchase: async (offeringId) => {
      failOnce('purchase');
      return base.purchase(offeringId);
    },
    restore: async () => {
      failOnce('restore');
      return base.restore();
    },
  };
}
