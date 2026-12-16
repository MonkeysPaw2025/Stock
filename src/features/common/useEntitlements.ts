/**
 * What the user's plan allows, and the one way to the paywall.
 *
 * Free: `FREE_ITEM_LIMIT` pieces of their own (sample pieces never count) and everything the
 * on-device engine does. Pro: unlimited pieces and, while `PRO_GATES_AI` is on, the features that
 * call the AI server. Purchases are a stub in this build: say so wherever a purchase is offered.
 */
import { useRouter } from 'expo-router';

import { BILLING_MODE, PRO_GATES_AI } from '@/config';
import { routes } from '@/routes';
import { useItemLimit, useProfileStore } from '@/state';
import type { ItemLimit } from '@/state';

import { hasRoomFor } from './entitlements';
import type { PaywallReason } from './routeParams';

/** What {@link useEntitlements} returns. */
export interface Entitlements {
  isPro: boolean;
  /**
   * Where the wardrobe stands against the free limit: `{ limit, used, remaining, canAdd }`.
   * `limit` and `remaining` are `null` when there is no limit. Sample pieces are not counted.
   */
  items: ItemLimit;
  /** Pieces that can still be added, or `null` when there is no limit. Same as `items.remaining`. */
  piecesLeft: number | null;
  /** Whether the user's plan includes the AI server features (always true when Pro does not gate them). */
  aiIncluded: boolean;
  /**
   * How purchases work in this build: `mock` unlocks Pro on the device without charging,
   * `none` cannot purchase at all. Neither is real billing.
   */
  billing: 'mock' | 'none';
  /** Opens the paywall, saying why: `item_limit`, `ai` or `general`. */
  openPaywall: (reason?: PaywallReason) => void;
  /**
   * Call before adding pieces. Returns `true` when there is room for `count` more. Otherwise
   * opens the paywall (reason `item_limit`) and returns `false`.
   */
  requireRoomFor: (count?: number) => boolean;
}

/** The user's plan, the room left in the wardrobe, and the way to the paywall. */
export function useEntitlements(): Entitlements {
  const router = useRouter();
  const isPro = useProfileStore((state) => state.isPro);
  const items = useItemLimit();

  const openPaywall = (reason: PaywallReason = 'general'): void => router.push(routes.paywall(reason));

  return {
    isPro,
    items,
    piecesLeft: items.remaining,
    aiIncluded: isPro || !PRO_GATES_AI,
    billing: BILLING_MODE,
    openPaywall,
    requireRoomFor: (count = 1) => {
      if (hasRoomFor(items, count)) return true;
      openPaywall('item_limit');
      return false;
    },
  };
}
