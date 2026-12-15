/**
 * App-wide configuration. Values come from `EXPO_PUBLIC_*` env vars (inlined at build time) with
 * safe defaults, so the app runs with no configuration at all.
 */

export const APP_NAME = 'Stock';
export const APP_TAGLINE = 'Take stock. Get dressed.';

/**
 * Base URL of the AI server (see `server/`), without a trailing slash. Empty string means
 * "no server": every AI feature then falls back to the on-device engine or explains what is missing.
 */
export const API_BASE_URL = (process.env.EXPO_PUBLIC_API_URL ?? '').replace(/\/+$/, '');

/** Optional shared token sent as `Authorization: Bearer <token>`. Must match the server's `APP_API_TOKEN`. */
export const API_TOKEN = process.env.EXPO_PUBLIC_API_TOKEN ?? '';

export const isApiConfigured = (): boolean => API_BASE_URL.length > 0;

/** Wardrobe size limit on the free tier. `0` disables the limit entirely. */
export const FREE_ITEM_LIMIT = Number(process.env.EXPO_PUBLIC_FREE_ITEM_LIMIT ?? 10) || 0;

/**
 * Which purchase provider to use. `mock` unlocks Pro locally with no payment and is meant for
 * development and demos only. `none` shows the paywall with purchasing disabled.
 */
export const BILLING_MODE: 'mock' | 'none' =
  process.env.EXPO_PUBLIC_BILLING === 'none' ? 'none' : 'mock';

/** Number of outfits offered on the Today screen. */
export const DAILY_OUTFIT_COUNT = 3;

/** Garments needed before outfit generation is worth offering. */
export const MIN_GARMENTS_FOR_OUTFITS = 4;

/** Request timeout for AI calls, in milliseconds. Vision calls can be slow. */
export const API_TIMEOUT_MS = 90_000;

/** How long a fetched forecast is considered fresh, in milliseconds. */
export const WEATHER_TTL_MS = 45 * 60 * 1000;

/**
 * Pro is needed for the AI features that call the server. The on-device engine is always free.
 * Set `EXPO_PUBLIC_PRO_GATES_AI=0` to let free users call the server too.
 */
export const PRO_GATES_AI = process.env.EXPO_PUBLIC_PRO_GATES_AI !== '0';

/**
 * Developer-only routes (`/dev-gallery`) are available in development, and in a production build
 * only when it was built with `EXPO_PUBLIC_DEV_ROUTES=1` (the end-to-end build does this).
 */
export const DEV_ROUTES_ENABLED =
  (typeof __DEV__ !== 'undefined' && __DEV__) || process.env.EXPO_PUBLIC_DEV_ROUTES === '1';
