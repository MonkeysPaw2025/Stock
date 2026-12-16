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
  /** Planner. Pass `date` to open that day. */
  planner: (date?: DayKey): Href => withQuery('/planner', { date }),
  profile: (): Href => '/profile' as Href,

  // Onboarding
  onboarding: (): Href => '/onboarding' as Href,

  // Garments
  /** Add flow. Pass `source` to skip the first step. */
  garmentNew: (source?: 'camera' | 'library' | 'manual'): Href => withQuery('/garment/new', { source }),
  garment: (id: string): Href => `/garment/${encodeURIComponent(id)}` as Href,

  // Outfits
  /** Generator. `mustInclude` is a garment id for "style this piece". */
  outfitGenerate: (params: { occasion?: Occasion; mustInclude?: string; date?: DayKey } = {}): Href =>
    withQuery('/outfit/generate', params),
  /**
   * Manual builder. Pass `id` to edit an existing outfit, `date` to plan the result on a day, or
   * `items` (garment ids) to start a new outfit from those pieces.
   */
  outfitBuilder: (params: { id?: string; date?: DayKey; items?: readonly string[] } = {}): Href =>
    withQuery('/outfit/builder', {
      id: params.id,
      date: params.date,
      items: params.items && params.items.length > 0 ? params.items.join(',') : undefined,
    }),
  outfit: (id: string): Href => `/outfit/${encodeURIComponent(id)}` as Href,

  // Tools
  outfitCheck: (params: { outfitId?: string } = {}): Href => withQuery('/check', params),
  /** Outfit battle. `a` and `b` are saved outfit ids to start with. */
  battle: (params: { a?: string; b?: string } = {}): Href => withQuery('/battle', params),
  colorAnalysis: (mode?: 'quiz' | 'photo'): Href => withQuery('/color-analysis', { mode }),
  shop: (): Href => '/shop' as Href,
  insights: (): Href => '/insights' as Href,

  // Account
  /** Settings. Pass `section` to scroll to it. */
  settings: (section?: 'weather' | 'ai' | 'reminder' | 'data'): Href => withQuery('/settings', { section }),
  paywall: (reason?: 'item_limit' | 'ai' | 'general'): Href => withQuery('/paywall', { reason }),
} as const;
