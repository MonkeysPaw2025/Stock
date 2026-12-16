import { useLocalSearchParams } from 'expo-router';

import { DEV_ROUTES_ENABLED } from '@/config';
import { createFlakyPurchaseProvider, PaywallScreen } from '@/features/paywall';
import { getPurchaseProvider } from '@/services';
import type { PurchaseProvider } from '@/services';

let flaky: PurchaseProvider | null = null;

/**
 * Developer builds only: `/paywall?simulate=failure` wraps the provider so that loading the
 * plans, buying and restoring each fail once before working. The stub provider never fails on
 * its own, and the failure states still have to be seen and tested.
 */
function providerFor(simulate: string | string[] | undefined): PurchaseProvider {
  if (!DEV_ROUTES_ENABLED || simulate !== 'failure') return getPurchaseProvider();
  flaky ??= createFlakyPurchaseProvider(getPurchaseProvider());
  return flaky;
}

export default function PaywallRoute() {
  const { simulate } = useLocalSearchParams<{ simulate?: string }>();
  return <PaywallScreen provider={providerFor(simulate)} />;
}
