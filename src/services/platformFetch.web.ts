/**
 * The fetch implementations the API client uses on web: the browser's own.
 */
import type { ApiFetch } from './apiClient';

export const platformFetch: ApiFetch = (url, init) => fetch(url, init);

const canStreamResponses =
  typeof ReadableStream !== 'undefined' && typeof Response !== 'undefined' && 'body' in Response.prototype;

/** `null` on the rare browser without streaming response bodies; chat then uses the JSON route. */
export const platformStreamingFetch: ApiFetch | null = canStreamResponses ? platformFetch : null;
