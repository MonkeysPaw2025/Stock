/**
 * Error vocabulary of the server.
 *
 * Two families:
 * - `HttpError`: a failure the HTTP layer already knows how to answer (bad input, auth, limits).
 * - `Ai*Error`: the failure modes of a `StylistAi` implementation. The HTTP layer maps each one to
 *   a status and a fixed, neutral message (see `middleware/errors.ts`).
 *
 * Nothing here ever carries a prompt, a model reply, a credential or an SDK error body. The only
 * free text is `HttpError.message`, which is written by this server and safe to return to clients.
 */
import type { ApiErrorBody, ApiErrorCode } from '../src/shared/api';

/** HTTP statuses this server answers with for errors. */
export type HttpErrorStatus = 400 | 401 | 404 | 413 | 422 | 429 | 500 | 502 | 503;

/** A failure with a ready-made HTTP answer. `message` is returned to the client verbatim. */
export class HttpError extends Error {
  readonly status: HttpErrorStatus;
  readonly code: ApiErrorCode;
  /** Extra response headers, for example `Retry-After`. */
  readonly headers: Readonly<Record<string, string>>;

  constructor(
    status: HttpErrorStatus,
    code: ApiErrorCode,
    message: string,
    headers: Readonly<Record<string, string>> = {},
  ) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
    this.headers = headers;
  }
}

/** `400 bad_request` with a short message that names the offending field. */
export function badRequest(message: string): HttpError {
  return new HttpError(400, 'bad_request', message);
}

/** The JSON body every error response uses. */
export function errorBody(code: ApiErrorCode, message: string): ApiErrorBody {
  return { error: { code, message } };
}

/** The model (or a safety classifier in front of it) declined the request. Maps to `422 ai_refused`. */
export class AiRefusedError extends Error {
  /** Provider category of the refusal, for logs only. `null` when none was given. */
  readonly category: string | null;

  constructor(category: string | null = null) {
    super('The model declined the request');
    this.name = 'AiRefusedError';
    this.category = category;
  }
}

/** Why model output could not be turned into a valid response. For logs only. */
export type AiBadOutputReason =
  /** The reply was cut off (`max_tokens`, context window). */
  | 'truncated'
  /** The reply ended for a reason a one-shot JSON call never expects. */
  | 'unexpected_stop'
  /** The reply was not parseable JSON. */
  | 'invalid_json'
  /** The reply did not fit the response schema, even after normalising. */
  | 'invalid_shape'
  /** Nothing valid was left after sanitising (for example every outfit was dropped). */
  | 'empty';

/** Model output that cannot be coerced into the response schema. Maps to `502 ai_bad_output`. */
export class AiBadOutputError extends Error {
  readonly reason: AiBadOutputReason;

  constructor(reason: AiBadOutputReason) {
    super(`Unusable model output: ${reason}`);
    this.name = 'AiBadOutputError';
    this.reason = reason;
  }
}

/** Why the model provider could not be used right now. For logs only. */
export type AiUnavailableReason =
  | 'rate_limited'
  | 'overloaded'
  | 'upstream_error'
  /** The response stream broke off or was not a Messages API stream at all. */
  | 'stream_interrupted'
  | 'timeout'
  | 'connection'
  /** Missing, invalid or unauthorised provider credentials. */
  | 'credentials'
  /** The configured model id is unknown or not available to this account. */
  | 'configuration'
  /** The caller's `AbortSignal` fired (the client went away). */
  | 'aborted';

/** The provider is unreachable, throttling, or misconfigured. Maps to `503 ai_unavailable`. */
export class AiUnavailableError extends Error {
  readonly reason: AiUnavailableReason;
  /** Seconds the provider asked us to wait, when it said so. */
  readonly retryAfterSeconds: number | null;

  constructor(reason: AiUnavailableReason, retryAfterSeconds: number | null = null) {
    super(`Model provider unavailable: ${reason}`);
    this.name = 'AiUnavailableError';
    this.reason = reason;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

/** What a photo was expected to show and did not. */
export type AiUnusableInputKind = 'no_outfit' | 'no_outfit_pair' | 'no_person' | 'no_garment';

/**
 * The photo does not show what the route needs (no outfit in an outfit check, no face in a colour
 * analysis). Maps to `422 unusable_input` with a fixed message per kind, so a result is never made
 * up for a photo that cannot support one.
 */
export class AiUnusableInputError extends Error {
  readonly kind: AiUnusableInputKind;

  constructor(kind: AiUnusableInputKind) {
    super(`Photo not usable: ${kind}`);
    this.name = 'AiUnusableInputError';
    this.kind = kind;
  }
}

/**
 * The provider rejected a request this server built (an upstream 4xx that is our bug, not the
 * client's). Maps to `500 internal`. `detail` is a short machine string for logs: HTTP status,
 * provider error type and request id. Never the provider's message.
 */
export class AiRequestError extends Error {
  readonly detail: string;

  constructor(detail: string) {
    super('The model provider rejected the request');
    this.name = 'AiRequestError';
    this.detail = detail;
  }
}
