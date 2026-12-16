import { describe, expect, it } from 'vitest';

import {
  createMockPurchaseProvider,
  createUnavailablePurchaseProvider,
  PLACEHOLDER_OFFERINGS,
  PurchaseError,
} from '@/services/purchases';
import type { PurchaseProvider } from '@/services/purchases';

import {
  createFlakyPurchaseProvider,
  initialOfferingId,
  loadOfferings,
  runPurchase,
  runRestore,
} from './purchaseFlow';

const mock = (): PurchaseProvider => createMockPurchaseProvider(0);
const yearly = PLACEHOLDER_OFFERINGS[0]?.id ?? '';

const provider = (overrides: Partial<PurchaseProvider>): PurchaseProvider => ({ ...mock(), ...overrides });

describe('loadOfferings', () => {
  it('returns the plans, marked as placeholders', async () => {
    const outcome = await loadOfferings(mock());
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(outcome.offerings.map((offering) => offering.id)).toEqual(
        PLACEHOLDER_OFFERINGS.map((offering) => offering.id),
      );
      expect(outcome.offerings.every((offering) => offering.isPlaceholder)).toBe(true);
    }
  });

  it('lists the plans in a build without billing too', async () => {
    expect((await loadOfferings(createUnavailablePurchaseProvider())).ok).toBe(true);
  });

  it('turns a rejection into a message instead of throwing', async () => {
    const outcome = await loadOfferings(
      provider({ getOfferings: async () => Promise.reject(new Error('offline')) }),
    );
    expect(outcome).toEqual({ ok: false, message: 'The plans could not be loaded.' });
  });

  it('treats an empty list as nothing to offer', async () => {
    const outcome = await loadOfferings(provider({ getOfferings: async () => [] }));
    expect(outcome).toEqual({ ok: false, message: 'No plans are available right now.' });
  });
});

describe('runPurchase', () => {
  it('reports a purchase', async () => {
    expect(await runPurchase(mock(), yearly)).toEqual({ kind: 'purchased' });
  });

  it('reports backing out as cancelled, not as a failure', async () => {
    const outcome = await runPurchase(provider({ purchase: async () => ({ purchased: false }) }), yearly);
    expect(outcome).toEqual({ kind: 'cancelled' });
  });

  it("uses the provider's words for a failure it explains", async () => {
    expect(await runPurchase(mock(), 'no-such-plan')).toEqual({
      kind: 'failed',
      message: 'That plan is not available.',
    });
    expect(await runPurchase(createUnavailablePurchaseProvider(), yearly)).toEqual({
      kind: 'failed',
      message: 'Purchases are not available in this build.',
    });
  });

  it('says nothing was charged when the failure is unexplained', async () => {
    const outcome = await runPurchase(
      provider({ purchase: async () => Promise.reject(new Error('socket hang up')) }),
      yearly,
    );
    expect(outcome).toEqual({ kind: 'failed', message: 'That did not go through, and nothing was charged.' });
  });

  it('falls back when a provider error carries no message', async () => {
    const silent = provider({
      purchase: async () => Promise.reject(new PurchaseError('unknown_offering', ' ')),
    });
    expect(await runPurchase(silent, yearly)).toMatchObject({
      kind: 'failed',
      message: expect.stringContaining('nothing was charged'),
    });
  });
});

describe('runRestore', () => {
  it('finds nothing before a purchase and restores after one', async () => {
    const shared = mock();
    expect(await runRestore(shared)).toEqual({ kind: 'nothing' });
    await runPurchase(shared, yearly);
    expect(await runRestore(shared)).toEqual({ kind: 'restored' });
  });

  it('reports a build without billing as a failure with its reason', async () => {
    expect(await runRestore(createUnavailablePurchaseProvider())).toEqual({
      kind: 'failed',
      message: 'Purchases are not available in this build.',
    });
  });

  it('turns an unexplained rejection into a message', async () => {
    const outcome = await runRestore(provider({ restore: async () => Promise.reject(new Error('timeout')) }));
    expect(outcome).toEqual({ kind: 'failed', message: 'An earlier purchase could not be looked up.' });
  });
});

describe('initialOfferingId', () => {
  it('selects the first plan', () => {
    expect(initialOfferingId(PLACEHOLDER_OFFERINGS, null)).toBe(yearly);
  });

  it('keeps the selection across a reload of the list', () => {
    expect(initialOfferingId(PLACEHOLDER_OFFERINGS, 'pro_monthly')).toBe('pro_monthly');
  });

  it('drops a selection that is no longer offered', () => {
    expect(initialOfferingId(PLACEHOLDER_OFFERINGS, 'gone')).toBe(yearly);
    expect(initialOfferingId([], 'gone')).toBeNull();
  });
});

describe('createFlakyPurchaseProvider', () => {
  it('fails each call once and then behaves like the provider it wraps', async () => {
    const flaky = createFlakyPurchaseProvider(mock());
    expect(flaky.mode).toBe('mock');
    expect(flaky.canPurchase).toBe(true);

    expect((await loadOfferings(flaky)).ok).toBe(false);
    expect((await loadOfferings(flaky)).ok).toBe(true);

    expect((await runPurchase(flaky, yearly)).kind).toBe('failed');
    expect(await runPurchase(flaky, yearly)).toEqual({ kind: 'purchased' });

    expect((await runRestore(flaky)).kind).toBe('failed');
    expect(await runRestore(flaky)).toEqual({ kind: 'restored' });
  });

  it('keeps the wrapped provider unable to sell when it cannot', async () => {
    const flaky = createFlakyPurchaseProvider(createUnavailablePurchaseProvider());
    expect(flaky.canPurchase).toBe(false);
    await loadOfferings(flaky);
    await runPurchase(flaky, yearly);
    expect((await runPurchase(flaky, yearly)).kind).toBe('failed');
  });
});
