/**
 * The single place where failures become HTTP responses.
 *
 * Every error path ends here: `describeError` turns whatever was thrown into a status, an
 * `ApiErrorBody` and optional headers. Messages are fixed strings written in this file (or by
 * `HttpError` callers in this server). Stack traces, prompts, credentials and provider error bodies
 * never reach a response; logs get a short machine-readable `detail` instead.
 */
import type { ErrorHandler, NotFoundHandler } from 'hono';
import { HTTPException } from 'hono/http-exception';

import type { ApiErrorBody, ApiErrorCode } from '../../src/shared/api';
import type { AppEnv } from '../context';
import {
  AiBadOutputError,
  AiRefusedError,
  AiRequestError,
  AiUnavailableError,
  AiUnusableInputError,
  HttpError,
  errorBody,
  type AiUnusableInputKind,
  type HttpErrorStatus,
} from '../errors';

/** An error, ready to send. */
export interface ErrorResponse {
  readonly status: HttpErrorStatus;
  readonly body: ApiErrorBody;
  readonly headers: Readonly<Record<string, string>>;
  /** Short reason for the log line. Never user data, never a provider message. */
  readonly detail: string | null;
}

const UNUSABLE_INPUT_MESSAGES: Record<AiUnusableInputKind, string> = {
  no_outfit: 'No outfit is visible in the photo. Use a photo that shows the whole outfit.',
  no_outfit_pair: 'Both photos need to show an outfit.',
  no_person: 'This photo cannot be used for colour analysis. Use a clear, well-lit photo of your face.',
  no_garment: 'No clothing item is visible in the photo.',
};

const respond = (
  status: HttpErrorStatus,
  code: ApiErrorCode,
  message: string,
  detail: string | null = null,
  headers: Readonly<Record<string, string>> = {},
): ErrorResponse => ({ status, body: errorBody(code, message), headers, detail });

/** Name and first stack frame of an unexpected error: enough to find the bug, no message text. */
function locate(error: unknown): string {
  if (!(error instanceof Error)) return 'non_error_thrown';
  const frame = error.stack
    ?.split('\n')
    .find((line) => line.trimStart().startsWith('at '))
    ?.trim();
  return (frame === undefined ? error.name : `${error.name} ${frame}`).slice(0, 200);
}

/** Map any thrown value to the response it should produce. Most specific classes first. */
export function describeError(error: unknown): ErrorResponse {
  if (error instanceof HttpError) {
    return respond(error.status, error.code, error.message, null, error.headers);
  }
  if (error instanceof AiRefusedError) {
    return respond(
      422,
      'ai_refused',
      'The AI declined this request. Try a different photo or wording.',
      error.category ?? 'uncategorised',
    );
  }
  if (error instanceof AiUnusableInputError) {
    // Its own code, not `bad_request`: the app must be able to tell "use a different photo" from a
    // request it built wrongly. The message is written for the user.
    return respond(422, 'unusable_input', UNUSABLE_INPUT_MESSAGES[error.kind], error.kind);
  }
  if (error instanceof AiBadOutputError) {
    return respond(
      502,
      'ai_bad_output',
      'The AI returned an answer that could not be used. Try again.',
      error.reason,
    );
  }
  if (error instanceof AiUnavailableError) {
    const headers: Record<string, string> = {};
    if (error.retryAfterSeconds !== null) headers['Retry-After'] = String(error.retryAfterSeconds);
    return respond(
      503,
      'ai_unavailable',
      'The AI service is not available right now. Try again shortly.',
      error.reason,
      headers,
    );
  }
  if (error instanceof AiRequestError) {
    return respond(500, 'internal', 'Something went wrong on the server.', error.detail);
  }
  if (error instanceof HTTPException) {
    // Raised by the framework itself, for example for a request it cannot decode.
    switch (error.status) {
      case 400:
        return respond(400, 'bad_request', 'The request could not be read.');
      case 401:
        return respond(401, 'unauthorized', 'Missing or invalid API token.');
      case 413:
        return respond(413, 'payload_too_large', 'Request body is too large.');
      case 429:
        return respond(429, 'rate_limited', 'Too many requests.');
      default:
        return respond(
          500,
          'internal',
          'Something went wrong on the server.',
          `http_exception_${error.status}`,
        );
    }
  }
  return respond(500, 'internal', 'Something went wrong on the server.', locate(error));
}

/** Hono `onError` handler: answer with the mapped error and note it on the request's log line. */
export const handleError: ErrorHandler<AppEnv> = (error, c) => {
  const described = describeError(error);
  c.var.requestLog?.annotate({
    status: described.status,
    error: described.body.error.code,
    ...(described.detail === null ? {} : { detail: described.detail }),
  });
  return c.json(described.body, described.status, { ...described.headers });
};

/** Hono `notFound` handler. The API has no "not found" code, so unknown routes are a bad request. */
export const handleNotFound: NotFoundHandler<AppEnv> = (c) => {
  c.var.requestLog?.annotate({ status: 404, error: 'bad_request', detail: 'unknown_route' });
  return c.json(errorBody('bad_request', 'Unknown route.'), 404);
};
