/**
 * Per-request context shared by the middleware and the route handlers: the Hono environment type
 * and the small value objects stored on it.
 */
import type { IncomingMessage } from 'node:http';

import type { ApiErrorCode } from '../src/shared/api';

/** Who is calling, as far as rate limiting and logging are concerned. */
export interface ClientIdentity {
  /** Rate-limit bucket key: `token:<token>` for a verified bearer token, else `addr:<address>`. Never logged. */
  readonly key: string;
  /** Keyed hash of `key` (12 hex characters), safe to log. */
  readonly hash: string;
}

/** One structured log line per request. Contains no request or response content. */
export interface RequestLogEntry {
  readonly event: 'request';
  /** ISO 8601 time the request arrived. */
  readonly time: string;
  readonly method: string;
  /** A path from `API_ROUTES`, or `unmatched`. Never the raw URL. */
  readonly route: string;
  readonly status: number;
  readonly durationMs: number;
  /** `ClientIdentity.hash`, or `unknown` when the request failed before identification. */
  readonly client: string;
  /** API error code, when the request failed. */
  readonly error?: ApiErrorCode;
  /** Short machine-readable reason for the failure (an enum-like word, never user data). */
  readonly detail?: string;
  /** True when the client disconnected before the response was complete. */
  readonly aborted?: boolean;
}

/** Where request log lines go. The default sink prints one JSON object per line to stdout. */
export type LogSink = (entry: RequestLogEntry) => void;

/** What a handler can add to its request's log line. */
export interface RequestLogOutcome {
  status?: number;
  error?: ApiErrorCode;
  detail?: string;
  /** The client went away before the response was complete. */
  aborted?: boolean;
}

/** Handle on the current request's log line. */
export interface RequestLog {
  /** Record why the request failed. Later calls overwrite earlier ones. */
  annotate(outcome: RequestLogOutcome): void;
  /**
   * Keep the line open past the handler's return, for streamed responses. The handler must call
   * `finish` when the stream ends.
   */
  defer(): void;
  /** Write the line once. Further calls do nothing. */
  finish(outcome?: RequestLogOutcome): void;
}

/** Hono environment for this app. */
export type AppEnv = {
  /** Present under `@hono/node-server`; absent when the app is driven with `app.request()` in tests. */
  Bindings: { incoming?: IncomingMessage };
  Variables: {
    client: ClientIdentity;
    requestLog: RequestLog;
    /** Reads the request body, enforcing the size limit while it streams in. Set by `bodyLimit`. */
    readBody: () => Promise<Uint8Array>;
  };
};
