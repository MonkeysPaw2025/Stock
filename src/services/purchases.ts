/**
 * Purchases. There is NO real billing in this codebase: `BILLING_MODE` selects between a
 * development stub that "sells" Pro for free and a provider that refuses every purchase. A real
 * store integration would be a third `PurchaseProvider`.
 */
import { BILLING_MODE } from '@/config';

/**
 * Most garments the free tier holds; `0` means no limit. Build configuration, re-exported here
 * because it is what Pro lifts and the state layer, which applies it (`useItemLimit`), reads
 * services rather than `@/config`.
 */
export { FREE_ITEM_LIMIT } from '@/config';

/** Billing period of an offering. */
export type OfferingPeriod = 'year' | 'month';

/** Something the paywall can list. */
export interface Offering {
  id: string;
  period: OfferingPeriod;
  /** Plan name, for example "Yearly". */
  title: string;
  /**
   * Price text to display. A placeholder in this build (see `isPlaceholder`): it is not a real
   * price and must not be presented as one.
   */
  priceLabel: string;
  /** Secondary line under the price, or `null`. Also a placeholder in this build. */
  detail: string | null;
  /** True when `priceLabel` and `detail` are stand-ins rather than store data. */
  isPlaceholder: boolean;
}

/** The contract a billing integration implements. */
export interface PurchaseProvider {
  /** Which implementation this is. The UI must label `mock` as a development build. */
  readonly mode: 'mock' | 'none';
  /** True when `purchase` can succeed. */
  readonly canPurchase: boolean;
  getOfferings(): Promise<Offering[]>;
  /** Resolves with `purchased: false` when the user backs out. */
  purchase(offeringId: string): Promise<{ purchased: boolean }>;
  restore(): Promise<{ isPro: boolean }>;
}

/** Why a purchase call was rejected. */
export type PurchaseErrorCode = 'purchases_unavailable' | 'unknown_offering';

/** Typed failure from a purchase provider. `message` is short and safe to show to the user. */
export class PurchaseError extends Error {
  readonly code: PurchaseErrorCode;

  constructor(code: PurchaseErrorCode, message: string) {
    super(message);
    this.name = 'PurchaseError';
    this.code = code;
  }
}

/** Narrows an unknown thrown value to {@link PurchaseError}. */
export function isPurchaseError(value: unknown): value is PurchaseError {
  return value instanceof PurchaseError;
}

/** The two plans the paywall shows. Prices are placeholders until a real store is wired in. */
export const PLACEHOLDER_OFFERINGS: readonly Offering[] = [
  {
    id: 'pro_yearly',
    period: 'year',
    title: 'Yearly',
    priceLabel: 'Price not set',
    detail: 'Placeholder plan, billed once a year',
    isPlaceholder: true,
  },
  {
    id: 'pro_monthly',
    period: 'month',
    title: 'Monthly',
    priceLabel: 'Price not set',
    detail: 'Placeholder plan, billed every month',
    isPlaceholder: true,
  },
];

const listOfferings = (): Offering[] => PLACEHOLDER_OFFERINGS.map((offering) => ({ ...offering }));

/** How long the mock pretends to talk to a store, in milliseconds. */
export const MOCK_PURCHASE_DELAY_MS = 600;

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * DEVELOPMENT STUB. Completes every purchase after a short delay without charging anyone or
 * talking to any store, so the Pro flows can be exercised in development and demos. It remembers
 * a "purchase" only until the app restarts.
 */
export function createMockPurchaseProvider(delayMs: number = MOCK_PURCHASE_DELAY_MS): PurchaseProvider {
  let purchasedThisSession = false;
  return {
    mode: 'mock',
    canPurchase: true,
    getOfferings: async () => listOfferings(),
    purchase: async (offeringId) => {
      if (!PLACEHOLDER_OFFERINGS.some((offering) => offering.id === offeringId)) {
        throw new PurchaseError('unknown_offering', 'That plan is not available.');
      }
      await wait(delayMs);
      purchasedThisSession = true;
      return { purchased: true };
    },
    restore: async () => {
      await wait(delayMs);
      return { isPro: purchasedThisSession };
    },
  };
}

/** Provider for builds without billing: lists the plans, refuses to sell or restore them. */
export function createUnavailablePurchaseProvider(): PurchaseProvider {
  const unavailable = (): PurchaseError =>
    new PurchaseError('purchases_unavailable', 'Purchases are not available in this build.');
  return {
    mode: 'none',
    canPurchase: false,
    getOfferings: async () => listOfferings(),
    purchase: async () => {
      throw unavailable();
    },
    restore: async () => {
      throw unavailable();
    },
  };
}

let provider: PurchaseProvider | null = null;

/** The purchase provider for this build, chosen by `BILLING_MODE`. Always the same instance. */
export function getPurchaseProvider(): PurchaseProvider {
  if (provider) return provider;
  switch (BILLING_MODE) {
    case 'mock':
      provider = createMockPurchaseProvider();
      break;
    case 'none':
      provider = createUnavailablePurchaseProvider();
      break;
  }
  return provider;
}
