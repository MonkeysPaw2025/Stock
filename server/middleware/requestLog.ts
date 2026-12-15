/**
 * Request logging: one structured line per request with method, route, status, duration and a
 * keyed hash of the client. Bodies, headers, tokens, image bytes and wardrobe contents are never
 * read here, so they cannot end up in a log line.
 */
import type { MiddlewareHandler } from 'hono';

import { API_ROUTES } from '../../src/shared/api';
import type { AppEnv, LogSink, RequestLog, RequestLogEntry, RequestLogOutcome } from '../context';

const KNOWN_ROUTES: ReadonlySet<string> = new Set(Object.values(API_ROUTES));

/** Default sink: one JSON object per line on stdout. */
export const consoleLogSink: LogSink = (entry) => {
  console.log(JSON.stringify(entry));
};

/**
 * Outermost middleware. Installs `c.var.requestLog` and writes the line when the handler returns,
 * unless the handler deferred it (streamed responses finish their own line when the stream ends).
 */
export function requestLog(options: { sink: LogSink; now: () => number }): MiddlewareHandler<AppEnv> {
  const { sink, now } = options;
  return async (c, next) => {
    const startedAt = now();
    // Log the route table entry, never the raw path: unknown paths are attacker-controlled text.
    const route = KNOWN_ROUTES.has(c.req.path) ? c.req.path : 'unmatched';
    let outcome: RequestLogOutcome = {};
    let deferred = false;
    let written = false;

    const log: RequestLog = {
      annotate(next) {
        outcome = { ...outcome, ...next };
      },
      defer() {
        deferred = true;
      },
      finish(final) {
        if (written) return;
        written = true;
        if (final !== undefined) outcome = { ...outcome, ...final };
        const entry: RequestLogEntry = {
          event: 'request',
          time: new Date(startedAt).toISOString(),
          method: c.req.method,
          route,
          status: outcome.status ?? c.res.status,
          durationMs: Math.max(0, Math.round(now() - startedAt)),
          // Unset when the request failed before `identifyClient` ran.
          client: c.var.client?.hash ?? 'unknown',
          ...(outcome.error === undefined ? {} : { error: outcome.error }),
          ...(outcome.detail === undefined ? {} : { detail: outcome.detail }),
          ...(outcome.aborted === true || c.req.raw.signal.aborted ? { aborted: true } : {}),
        };
        try {
          sink(entry);
        } catch {
          // A broken log sink must never take a request down with it.
        }
      },
    };

    c.set('requestLog', log);
    try {
      await next();
    } finally {
      if (!deferred) log.finish();
    }
  };
}
