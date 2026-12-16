/**
 * Dev features: the connected components of the shared feature layer (`@/features/common`) on
 * one screen, driven by the real stores. A hidden route: nothing links here, open
 * `/dev-features` by hand. Only served when `DEV_ROUTES_ENABLED` is true (development, or a
 * build made with `EXPO_PUBLIC_DEV_ROUTES=1`).
 */
import { Redirect } from 'expo-router';

import { DEV_ROUTES_ENABLED } from '@/config';
import { DevFeaturesScreen } from '@/features/common/dev/DevFeaturesScreen';
import { routes } from '@/routes';

export default function DevFeaturesRoute() {
  // Not part of the product: release builds send visitors to the app instead.
  if (!DEV_ROUTES_ENABLED) return <Redirect href={routes.today()} />;
  return <DevFeaturesScreen />;
}
