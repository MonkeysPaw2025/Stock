/**
 * The paywall's state: the plans (loading, loaded or failed), the selected plan, and the
 * purchase or restore in flight with its outcome.
 */
import { useEffect, useRef, useState } from 'react';

import { haptic } from '@/services';
import type { Offering, PurchaseProvider } from '@/services';
import { useProfileStore } from '@/state';

import { initialOfferingId, loadOfferings, runPurchase, runRestore } from './purchaseFlow';

/** Where the list of plans stands. */
export type OfferingsState =
  | { status: 'loading' }
  | { status: 'ready'; offerings: readonly Offering[] }
  | { status: 'failed'; message: string };

/** What the user is waiting for, or was last told. */
export type PaywallActivity =
  | { status: 'idle' }
  | { status: 'purchasing' }
  | { status: 'restoring' }
  /** The last purchase or restore failed. `action` says which, so "try again" repeats the right one. */
  | { status: 'failed'; action: 'purchase' | 'restore'; message: string }
  /** A restore went through and found no earlier purchase. */
  | { status: 'nothing_to_restore' };

/** What {@link usePaywall} returns. */
export interface Paywall {
  offerings: OfferingsState;
  reloadOfferings: () => void;
  selectedId: string | null;
  select: (offeringId: string) => void;
  activity: PaywallActivity;
  busy: boolean;
  /** Buys the selected plan. On success Pro is set and `onUnlocked` is called. */
  purchase: () => void;
  /** Looks for an earlier purchase. On success Pro is set and `onUnlocked` is called. */
  restore: () => void;
  /** Repeats whichever of the two failed last. */
  retry: () => void;
  /** Forgets the last failure or "nothing to restore" message. */
  dismiss: () => void;
}

/**
 * Drives the paywall against a purchase provider.
 *
 * @param onUnlocked Called once Pro has been switched on, with how: the screen confirms and
 * leaves. Pro is stored before it is called, and even when the user has left the screen while
 * the purchase was still in flight.
 */
export function usePaywall(
  provider: PurchaseProvider,
  onUnlocked: (how: 'purchased' | 'restored') => void,
): Paywall {
  const [offerings, setOfferings] = useState<OfferingsState>({ status: 'loading' });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activity, setActivity] = useState<PaywallActivity>({ status: 'idle' });
  const [loadAttempt, setLoadAttempt] = useState(0);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    let current = true;
    void loadOfferings(provider).then((outcome) => {
      if (!current) return;
      if (outcome.ok) {
        setOfferings({ status: 'ready', offerings: outcome.offerings });
        setSelectedId((previous) => initialOfferingId(outcome.offerings, previous));
      } else {
        setOfferings({ status: 'failed', message: outcome.message });
      }
    });
    return () => {
      current = false;
    };
  }, [provider, loadAttempt]);

  const busy = activity.status === 'purchasing' || activity.status === 'restoring';
  const feel = (kind: Parameters<typeof haptic>[0]): void =>
    haptic(kind, useProfileStore.getState().settings.haptics);

  const unlock = (how: 'purchased' | 'restored'): void => {
    // The entitlement is recorded whether or not the screen is still there to say so.
    useProfileStore.getState().setPro(true);
    feel('success');
    if (!mounted.current) return;
    setActivity({ status: 'idle' });
    onUnlocked(how);
  };

  const purchase = (): void => {
    if (busy || selectedId === null || !provider.canPurchase) return;
    setActivity({ status: 'purchasing' });
    void runPurchase(provider, selectedId).then((outcome) => {
      if (outcome.kind === 'purchased') {
        unlock('purchased');
        return;
      }
      if (!mounted.current) return;
      if (outcome.kind === 'failed') {
        feel('error');
        setActivity({ status: 'failed', action: 'purchase', message: outcome.message });
      } else {
        setActivity({ status: 'idle' });
      }
    });
  };

  const restore = (): void => {
    if (busy || !provider.canPurchase) return;
    setActivity({ status: 'restoring' });
    void runRestore(provider).then((outcome) => {
      if (outcome.kind === 'restored') {
        unlock('restored');
        return;
      }
      if (!mounted.current) return;
      if (outcome.kind === 'failed') {
        feel('error');
        setActivity({ status: 'failed', action: 'restore', message: outcome.message });
      } else {
        setActivity({ status: 'nothing_to_restore' });
      }
    });
  };

  return {
    offerings,
    reloadOfferings: () => {
      setOfferings({ status: 'loading' });
      setLoadAttempt((count) => count + 1);
    },
    selectedId,
    select: (offeringId) => {
      if (!busy) setSelectedId(offeringId);
    },
    activity,
    busy,
    purchase,
    restore,
    retry: () => {
      if (activity.status !== 'failed') return;
      if (activity.action === 'purchase') purchase();
      else restore();
    },
    dismiss: () => {
      if (!busy) setActivity({ status: 'idle' });
    },
  };
}
