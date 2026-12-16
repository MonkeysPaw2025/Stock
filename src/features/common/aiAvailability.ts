/**
 * Whether the server-backed features can be used right now, as one state the whole app shares,
 * and the words for it. Pure: `./useAi` binds it to the stores.
 *
 * Everything the on-device engine does is always available. This is only about the features that
 * call the server (photo tagging, outfit checks, the AI stylist and so on).
 */
import { isApiError } from '@/services/apiClient';
import type { ApiClientErrorCode } from '@/services/apiClient';

/** What the session store knows about the server. Mirrors `ApiStatus` in `@/state`. */
export type AiServerStatus = 'unconfigured' | 'unknown' | 'ok' | 'no_ai' | 'unreachable';

/**
 * Why the server-backed features cannot be used:
 * - `no_server`: this build has no server address. Nothing the user can change in the app.
 * - `unreachable`: the server did not answer the last health check.
 * - `no_model`: the server answers but has no model credentials.
 * - `not_pro`: the server features are part of Pro and the user is on the free tier.
 * - `no_consent`: the user has not agreed to send photos and wardrobe details.
 */
export type AiUnavailableReason = 'no_server' | 'unreachable' | 'no_model' | 'not_pro' | 'no_consent';

/** Every reason, in the order they are checked: the first one that applies is the one reported. */
export const AI_UNAVAILABLE_REASONS = [
  'no_server',
  'unreachable',
  'no_model',
  'not_pro',
  'no_consent',
] as const;

/** The one availability state. Narrow on `status`. */
export type AiAvailability =
  { readonly status: 'ready' } | { readonly status: 'unavailable'; readonly reason: AiUnavailableReason };

/** What fixes a reason. Each maps to one thing the app can do. */
export type AiFixKind = 'settings' | 'paywall' | 'consent' | 'retry';

/** The words for a reason: a short title, one sentence, and the action that fixes it. */
export interface AiNoticeContent {
  reason: AiUnavailableReason;
  /** A few words, sentence case. */
  title: string;
  /** One or two short sentences: what is missing and what still works. */
  message: string;
  /** What the action does. */
  fix: AiFixKind;
  /** The action's button label. */
  fixLabel: string;
}

/** What {@link resolveAiAvailability} decides from. */
export interface AiAvailabilityInput {
  serverStatus: AiServerStatus;
  isPro: boolean;
  /** `settings.aiConsent`. */
  consent: boolean;
  /** `PRO_GATES_AI` from `@/config`. */
  proGatesAi: boolean;
  /**
   * Whether the feature needs the model. Everything does except background removal (`cutout`),
   * which the server can do without credentials. Defaults to `true`.
   */
  needsModel?: boolean;
}

const READY: AiAvailability = Object.freeze({ status: 'ready' });
const UNAVAILABLE: Record<AiUnavailableReason, AiAvailability> = {
  no_server: Object.freeze({ status: 'unavailable', reason: 'no_server' }),
  unreachable: Object.freeze({ status: 'unavailable', reason: 'unreachable' }),
  no_model: Object.freeze({ status: 'unavailable', reason: 'no_model' }),
  not_pro: Object.freeze({ status: 'unavailable', reason: 'not_pro' }),
  no_consent: Object.freeze({ status: 'unavailable', reason: 'no_consent' }),
};

/**
 * Decides the availability. Always returns one of six frozen objects, so the result is stable
 * across renders and safe as an effect dependency.
 *
 * Order: what cannot work at all comes first (no server, server down, no model), then what the
 * user can unlock (Pro, then consent), so nobody is asked to pay or agree for something that
 * would fail anyway. A server that has not been checked yet (`unknown`) counts as reachable: the
 * call itself will report a failure, which every caller handles.
 */
export function resolveAiAvailability(input: AiAvailabilityInput): AiAvailability {
  const needsModel = input.needsModel ?? true;
  if (input.serverStatus === 'unconfigured') return UNAVAILABLE.no_server;
  if (input.serverStatus === 'unreachable') return UNAVAILABLE.unreachable;
  if (input.serverStatus === 'no_ai' && needsModel) return UNAVAILABLE.no_model;
  if (input.proGatesAi && !input.isPro) return UNAVAILABLE.not_pro;
  if (!input.consent) return UNAVAILABLE.no_consent;
  return READY;
}

const NOTICES: Record<AiUnavailableReason, AiNoticeContent> = {
  no_server: {
    reason: 'no_server',
    title: 'AI is not part of this build',
    message: 'This copy of the app has no AI server. Everything on this device works as usual.',
    // Nothing in the app can change this: the action only leads to where the build is explained.
    fix: 'settings',
    fixLabel: 'See details',
  },
  unreachable: {
    reason: 'unreachable',
    title: 'The AI server is not answering',
    message: 'Check your connection. Everything on this device keeps working in the meantime.',
    fix: 'retry',
    fixLabel: 'Try again',
  },
  no_model: {
    reason: 'no_model',
    title: 'The AI server has no model',
    message:
      'The server is running but has not been given a model yet. Everything on this device works as usual.',
    fix: 'retry',
    fixLabel: 'Check again',
  },
  not_pro: {
    reason: 'not_pro',
    title: 'AI is part of Pro',
    message: 'Pro adds the features that use the AI server. Everything picked on this device stays free.',
    fix: 'paywall',
    fixLabel: 'See Pro',
  },
  no_consent: {
    reason: 'no_consent',
    title: 'AI needs your go-ahead',
    message:
      'It works by sending wardrobe details, and the photos you choose, to the AI server. Nothing is sent until you agree.',
    fix: 'consent',
    fixLabel: 'Review and allow',
  },
};

/** The words and the fix for an availability, or `null` when it is ready. */
export function describeAiAvailability(availability: AiAvailability): AiNoticeContent | null {
  return availability.status === 'ready' ? null : NOTICES[availability.reason];
}

/** The words and the fix for one reason. */
export function aiNoticeFor(reason: AiUnavailableReason): AiNoticeContent {
  return NOTICES[reason];
}

// ---------------------------------------------------------------------------------------------
// Failures of a call
// ---------------------------------------------------------------------------------------------

/** Why a call failed, beyond the client's own codes. */
export type ApiFailureCode =
  | ApiClientErrorCode
  /** The call was not made because the user has not agreed to send data yet. */
  | 'consent_required'
  /** The server answered, but nothing in the answer could be used (for example outfits that do not match the wardrobe). */
  | 'unusable_answer'
  /** Something that is not an `ApiError`. */
  | 'unknown';

/** A failed call in words fit for the user. */
export interface ApiFailure {
  code: ApiFailureCode;
  /** One or two short sentences. Safe to show as it is. */
  message: string;
  /**
   * Whether sending the same request again can help. False when the input was the problem (a
   * photo that shows the wrong thing, a photo that is too large) or the build cannot call at all.
   */
  retryable: boolean;
  /** The photo was the problem: offer "choose another photo" rather than "try again". */
  needsNewInput: boolean;
}

const NOT_RETRYABLE: ReadonlySet<ApiFailureCode> = new Set<ApiFailureCode>([
  'unusable_input',
  'payload_too_large',
  'unconfigured',
  'unauthorized',
  'bad_request',
  'ai_refused',
]);

const NEEDS_NEW_INPUT: ReadonlySet<ApiFailureCode> = new Set<ApiFailureCode>([
  'unusable_input',
  'payload_too_large',
  'ai_refused',
]);

/** Failure codes after which the server's health is worth checking again. */
const CONNECTION_CODES: ReadonlySet<ApiFailureCode> = new Set<ApiFailureCode>([
  'network',
  'timeout',
  'ai_unavailable',
]);

/** Builds a failure from a code and a message, deriving the two flags. */
export function apiFailure(code: ApiFailureCode, message: string): ApiFailure {
  return { code, message, retryable: !NOT_RETRYABLE.has(code), needsNewInput: NEEDS_NEW_INPUT.has(code) };
}

/** The failure reported when a call is attempted before the user has agreed to send data. */
export const CONSENT_REQUIRED_FAILURE: ApiFailure = apiFailure(
  'consent_required',
  'Nothing was sent. Allow sending to the AI server first.',
);

/**
 * Turns whatever a call threw into words for the user, or `null` when there is nothing to show:
 * an aborted call (the user left, or started another one) is silent.
 *
 * `ApiError` messages are already written for users and are used as they are. The one exception
 * is `unusable_input`, where the server's detail says what the photo should show and is shown
 * instead.
 */
export function describeApiError(error: unknown): ApiFailure | null {
  if (isApiError(error)) {
    if (error.code === 'aborted') return null;
    const detail = error.detail?.trim();
    const message = error.code === 'unusable_input' && detail ? detail : error.message;
    return apiFailure(error.code, message);
  }
  // A fetch that was aborted outside the client surfaces as a DOMException named AbortError.
  if (typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError')
    return null;
  return apiFailure('unknown', 'Something went wrong. Try again.');
}

/** Whether a failure suggests the server may be down, so the shared server status should be re-checked. */
export function isConnectionFailure(failure: Pick<ApiFailure, 'code'>): boolean {
  return CONNECTION_CODES.has(failure.code);
}
