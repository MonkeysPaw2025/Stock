/**
 * Single source of truth for navigation targets. Screens call `router.push(routes.x())` and never
 * type a path string by hand, so a renamed route is a one-line change that the compiler checks.
 *
 * Route files live in `src/app/`. Keep this table in sync with that folder.
 */
import type { Href } from 'expo-router';

import type { DayKey } from '@/shared/domain';
import type { Occasion } from '@/shared/taxonomy';

const withQuery = (path: string, params: Record<string, string | undefined>): Href => {
  const query = Object.entries(params)
    .filter((entry): entry is [string, string] => entry[1] !== undefined && entry[1] !== '')
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
    .join('&');
  return (query ? `${path}?${query}` : path) as Href;
};

export const routes = {
  // Tabs
  today: (): Href => '/' as Href,
  wardrobe: (tab?: 'pieces' | 'outfits'): Href => withQuery('/wardrobe', { tab }),
  stylist: (prompt?: string): Href => withQuery('/stylist', { prompt }),
  planner: (): Href => '/planner' as Href,
  profile: (): Href => '/profile' as Href,

  // Onboarding
  onboarding: (): Href => '/onboarding' as Href,

  // Garments
  garmentNew: (): Href => '/garment/new' as Href,
  garment: (id: string): Href => `/garment/${encodeURIComponent(id)}` as Href,

  // Outfits
  /** Generator. `mustInclude` is a garment id for "style this piece". */
  outfitGenerate: (params: { occasion?: Occasion; mustInclude?: string; date?: DayKey } = {}): Href =>
    withQuery('/outfit/generate', params),
  /** Manual builder. Pass `id` to edit an existing outfit, `date` to plan the result on a day. */
  outfitBuilder: (params: { id?: string; date?: DayKey } = {}): Href => withQuery('/outfit/builder', params),
  outfit: (id: string): Href => `/outfit/${encodeURIComponent(id)}` as Href,

  // Tools
  outfitCheck: (params: { outfitId?: string } = {}): Href => withQuery('/check', params),
  battle: (): Href => '/battle' as Href,
  colorAnalysis: (): Href => '/color-analysis' as Href,
  shop: (): Href => '/shop' as Href,
  insights: (): Href => '/insights' as Href,

  // Account
  settings: (): Href => '/settings' as Href,
  paywall: (reason?: 'item_limit' | 'ai' | 'general'): Href => withQuery('/paywall', { reason }),
} as const;
