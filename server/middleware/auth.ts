/**
 * Client identification and the optional shared-token check.
 *
 * `identifyClient` runs on every request and records who is calling (by network address) for the
 * log line and the rate limiter. `requireToken` runs on `/v1/*` when `APP_API_TOKEN` is set: it
 * rejects requests without the right bearer token and, on success, re-keys the client by token.
 *
 * A token only becomes the client key after it has been verified. Keying on unverified tokens would
 * let a caller mint a fresh rate-limit bucket per request just by changing the header.
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

import type { Context, MiddlewareHandler } from 'hono';

import type { AppEnv, ClientIdentity } from '../context';
import { HttpError } from '../errors';

/** Turns a client key into a short string that is safe to log. */
export type KeyHasher = (key: string) => string;

/**
 * A hasher keyed with a random per-process secret. Hashes are stable within one server run (so log
 * lines can be correlated) and cannot be reversed into tokens or addresses by guessing inputs.
 */
export function createKeyHasher(secret: Buffer = randomBytes(32)): KeyHasher {
  return (key) => createHmac('sha256', secret).update(key).digest('hex').slice(0, 12);
}

/** The bearer token of an `Authorization` header, or `null` when the header is absent or not `Bearer`. */
export function parseBearerToken(header: string | undefined): string | null {
  if (header === undefined) return null;
  const match = /^Bearer[ ]+([^\s]+)[ ]*$/i.exec(header);
  return match?.[1] ?? null;
}

/**
 * Compare two secrets without leaking, through timing, where they differ or how long the expected
 * one is: both sides are hashed to the same length first.
 */
export function tokensMatch(presented: string, expected: string): boolean {
  const a = createHash('sha256').update(presented).digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b);
}

/**
 * The address of the calling client. With `trustProxy` it is the last `X-Forwarded-For` entry (the
 * one appended by the single trusted proxy; earlier entries are client-controlled). Otherwise it is
 * the socket's remote address. `unknown` when neither exists, as under `app.request()` in tests.
 */
export function clientAddress(c: Context<AppEnv>, trustProxy: boolean): string {
  if (trustProxy) {
    const forwarded = c.req.header('x-forwarded-for');
    const last = forwarded?.split(',').pop()?.trim();
    if (last !== undefined && last !== '') return last;
  }
  // `c.env` is whatever the runtime passed to `fetch`; it is not guaranteed to be an object.
  const env: AppEnv['Bindings'] | undefined = c.env;
  return env?.incoming?.socket?.remoteAddress ?? 'unknown';
}

/** Record the caller's address-based identity on the context. Never rejects. */
export function identifyClient(options: {
  trustProxy: boolean;
  hashKey: KeyHasher;
}): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const key = `addr:${clientAddress(c, options.trustProxy)}`;
    c.set('client', { key, hash: options.hashKey(key) });
    await next();
  };
}

/**
 * Require `Authorization: Bearer <apiToken>`. Answers `401 unauthorized` otherwise. With
 * `apiToken === null` the server is open and this middleware does nothing.
 */
export function requireToken(options: {
  apiToken: string | null;
  hashKey: KeyHasher;
}): MiddlewareHandler<AppEnv> {
  const { apiToken, hashKey } = options;
  return async (c, next) => {
    if (apiToken !== null) {
      const presented = parseBearerToken(c.req.header('authorization'));
      if (presented === null || !tokensMatch(presented, apiToken)) {
        throw new HttpError(401, 'unauthorized', 'Missing or invalid API token.', {
          'WWW-Authenticate': 'Bearer',
        });
      }
      const identity: ClientIdentity = { key: `token:${presented}`, hash: hashKey(`token:${presented}`) };
      c.set('client', identity);
    }
    await next();
  };
}
