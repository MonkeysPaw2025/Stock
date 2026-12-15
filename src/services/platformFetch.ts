/**
 * The fetch implementations the API client uses on native.
 *
 * `expo/fetch` is imported explicitly instead of relying on the global: it exposes the response
 * body as a `ReadableStream`, which React Native's own fetch polyfill does not, and the global
 * can be switched back to that polyfill with `EXPO_PUBLIC_USE_RN_FETCH`.
 */
import { fetch as expoFetch } from 'expo/fetch';

import type { ApiFetch } from './apiClient';

export const platformFetch: ApiFetch = (url, init) => expoFetch(url, init);

/** Always available on native: `expo/fetch` streams response bodies on iOS and Android. */
export const platformStreamingFetch: ApiFetch | null = platformFetch;
