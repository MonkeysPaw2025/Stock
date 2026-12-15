import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  createMockPurchaseProvider,
  createUnavailablePurchaseProvider,
  getPurchaseProvider,
  PLACEHOLDER_OFFERINGS,
  PurchaseError,
} from './purchases';

afterEach(() => {
  vi.useRealTimers();
});

describe('offerings', () => {
  it('lists a yearly and a monthly plan, both flagged as placeholders', async () => {
    for (const provider of [createMockPurchaseProvider(0), createUnavailablePurchaseProvider()]) {
      const offerings = await provider.getOfferings();
      expect(offerings.map((offering) => offering.period)).toEqual(['year', 'month']);
      expect(offerings.every((offering) => offering.isPlaceholder)).toBe(true);
      // Placeholder text must never look like a real price.
      expect(offerings.every((offering) => !/\d/.test(offering.priceLabel))).toBe(true);
    }
  });

  it('hands out copies, so a caller cannot edit the shared list', async () => {
    const [first] = await createMockPurchaseProvider(0).getOfferings();
    if (first) first.title = 'Edited';
    expect(PLACEHOLDER_OFFERINGS[0]?.title).toBe('Yearly');
  });
});

describe('mock provider', () => {
  it('completes a purchase only after its delay and remembers it for restore', async () => {
    vi.useFakeTimers();
    const provider = createMockPurchaseProvider(600);
    expect(provider.mode).toBe('mock');

    const restoreBefore = provider.restore();
    await vi.advanceTimersByTimeAsync(600);
    expect(await restoreBefore).toEqual({ isPro: false });

    let settled = false;
    const purchase = provider.purchase('pro_yearly').then((result) => {
      settled = true;
      return result;
    });
    await vi.advanceTimersByTimeAsync(599);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await purchase).toEqual({ purchased: true });

    const restoreAfter = provider.restore();
    await vi.advanceTimersByTimeAsync(600);
    expect(await restoreAfter).toEqual({ isPro: true });
  });

  it('rejects an offering it does not list', async () => {
    await expect(createMockPurchaseProvider(0).purchase('lifetime')).rejects.toMatchObject({
      code: 'unknown_offering',
    });
  });
});

describe('unavailable provider', () => {
  it('refuses to purchase or restore with a typed error', async () => {
    const provider = createUnavailablePurchaseProvider();
    expect(provider.canPurchase).toBe(false);
    await expect(provider.purchase('pro_yearly')).rejects.toBeInstanceOf(PurchaseError);
    await expect(provider.purchase('pro_yearly')).rejects.toMatchObject({ code: 'purchases_unavailable' });
    await expect(provider.restore()).rejects.toMatchObject({ code: 'purchases_unavailable' });
  });
});

describe('getPurchaseProvider', () => {
  it('returns one shared provider for the build', () => {
    expect(getPurchaseProvider()).toBe(getPurchaseProvider());
    expect(['mock', 'none']).toContain(getPurchaseProvider().mode);
  });
});
