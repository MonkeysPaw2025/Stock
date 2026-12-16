/**
 * Reading route params and going back, as hooks over expo-router.
 */
import { useLocalSearchParams, useRouter } from 'expo-router';
import type { Href } from 'expo-router';
import { useMemo } from 'react';

import { backFallbackFor, isRouteName, parseRouteParams } from './routeParams';
import type { RawRouteParams, RouteName, RouteParamsMap } from './routeParams';

/**
 * The params of the current route, validated and typed.
 *
 *   const { occasion, mustInclude, date } = useRouteParams('outfitGenerate');
 *
 * Pass the name of the route the screen is (a key of `routes`). Every value is `null` when it is
 * missing or not valid, so an unknown occasion or a malformed date reads as absent. The object
 * is stable while the params are.
 */
export function useRouteParams<K extends RouteName>(route: K): RouteParamsMap[K] {
  const raw = useLocalSearchParams();
  // expo-router hands over a new object on every render; key the result by its content.
  const signature = JSON.stringify(raw);
  return useMemo(() => parseRouteParams(route, JSON.parse(signature) as RawRouteParams), [route, signature]);
}

/**
 * A back action that always leads somewhere. With history it goes back. Without (a deep link,
 * a reloaded browser tab) it replaces the screen with a fallback.
 *
 *   const goBack = useGoBack('garment');           // falls back to the wardrobe
 *   <ScreenHeader title="..." onBack={goBack} />
 *
 * @param fallback The route this screen is (its fallback tab is looked up in `BACK_FALLBACKS`),
 * or an explicit href. Defaults to the Today tab.
 */
export function useGoBack(fallback: RouteName | Href = 'today'): () => void {
  const router = useRouter();
  return () => {
    if (router.canGoBack()) {
      router.back();
      return;
    }
    router.replace(isRouteName(fallback) ? backFallbackFor(fallback) : fallback);
  };
}
