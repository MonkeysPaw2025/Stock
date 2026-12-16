/**
 * The one way into the add flow. Every "add a piece" control in the app goes through this, so
 * the free plan's limit is respected in one place.
 */
import { useRouter } from 'expo-router';

import { routes } from '@/routes';

import type { GarmentNewSource } from './routeParams';
import { useEntitlements } from './useEntitlements';

/**
 * Returns a function that opens the add flow, or the paywall when the free plan is full.
 *
 *   const addPiece = useAddPiece();
 *   <Button label="Add a piece" onPress={() => addPiece()} />
 *
 * Pass `'camera'`, `'library'` or `'manual'` to skip the first step of the flow.
 */
export function useAddPiece(): (source?: GarmentNewSource) => void {
  const router = useRouter();
  const entitlements = useEntitlements();
  return (source) => {
    // Often handed straight to `onPress`, which may pass its event along: only a source counts.
    const from = typeof source === 'string' ? source : undefined;
    if (entitlements.requireRoomFor(1)) router.push(routes.garmentNew(from));
  };
}
