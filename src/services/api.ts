/**
 * The app-wide API client, bound to the build's configuration and the platform's fetch.
 * See `./apiClient` for the client itself.
 */
import { API_BASE_URL, API_TIMEOUT_MS, API_TOKEN } from '@/config';

import { createApiClient } from './apiClient';
import type { ApiClient } from './apiClient';
import { platformFetch, platformStreamingFetch } from './platformFetch';

export { ApiError, apiErrorCodeForStatus, createApiClient, isApiError } from './apiClient';
export type {
  ApiCallOptions,
  ApiClient,
  ApiClientConfig,
  ApiClientErrorCode,
  ApiFetch,
  ApiResponseLike,
  StylistChatOptions,
} from './apiClient';

/** Time limit for the health probe. It runs at launch, so it must not hang on a dead server. */
export const HEALTH_TIMEOUT_MS = 8_000;

/**
 * Typed client for every server route. When the build has no `EXPO_PUBLIC_API_URL`,
 * `api.configured` is false and every call rejects with `ApiError` code `unconfigured`.
 */
export const api: ApiClient = createApiClient({
  baseUrl: API_BASE_URL,
  token: API_TOKEN,
  timeoutMs: API_TIMEOUT_MS,
  fetch: platformFetch,
  streamingFetch: platformStreamingFetch,
});
