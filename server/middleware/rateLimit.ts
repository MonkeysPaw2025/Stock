/**
 * Per-client rate limiting with an in-memory token bucket.
 *
 * Each client key owns a bucket of `capacity` tokens that refills continuously at `capacity` per
 * minute. A request takes one token; an empty bucket answers `429 rate_limited` with `Retry-After`.
 * State lives in this process only: it resets on restart and is not shared between instances.
 */
import type { MiddlewareHandler } from 'hono';

import type { AppEnv } from '../context';
import { HttpError } from '../errors';

const MINUTE_MS = 60_000;
const EPSILON = 1e-9;

/** Result of asking a bucket for one token. */
export type RateLimitDecision =
  { readonly allowed: true } | { readonly allowed: false; readonly retryAfterMs: number };

interface Bucket {
  tokens: number;
  /** Clock reading at which `tokens` was last brought up to date. */
  updatedAt: number;
}

/** Options for {@link TokenBucketLimiter}. */
export interface TokenBucketOptions {
  /** Bucket size, and the number of tokens added per minute. Must be at least 1. */
  readonly capacity: number;
  /** Millisecond clock. Injected so tests can move time. */
  readonly now: () => number;
  /** Most client keys kept in memory. Oldest idle keys are evicted beyond this. Default 10 000. */
  readonly maxKeys?: number;
}

/** Token buckets keyed by client. Memory is bounded by `maxKeys`. */
export class TokenBucketLimiter {
  readonly #capacity: number;
  readonly #refillPerMs: number;
  readonly #now: () => number;
  readonly #maxKeys: number;
  /** Insertion order doubles as least-recently-used order: a touched key is re-inserted at the end. */
  readonly #buckets = new Map<string, Bucket>();

  constructor(options: TokenBucketOptions) {
    if (!Number.isFinite(options.capacity) || options.capacity < 1) {
      throw new RangeError('TokenBucketLimiter capacity must be at least 1');
    }
    this.#capacity = options.capacity;
    this.#refillPerMs = options.capacity / MINUTE_MS;
    this.#now = options.now;
    this.#maxKeys = Math.max(1, options.maxKeys ?? 10_000);
  }

  /** Number of client keys currently tracked. */
  get size(): number {
    return this.#buckets.size;
  }

  /** Take one token for `key`, or report how long until one is available. */
  take(key: string): RateLimitDecision {
    const now = this.#now();
    let bucket = this.#buckets.get(key);
    if (bucket === undefined) {
      this.#makeRoom(now);
      bucket = { tokens: this.#capacity, updatedAt: now };
    } else {
      // A clock that steps backwards must not drain or over-fill the bucket.
      const elapsed = Math.max(0, now - bucket.updatedAt);
      bucket.tokens = Math.min(this.#capacity, bucket.tokens + elapsed * this.#refillPerMs);
      bucket.updatedAt = now;
      this.#buckets.delete(key);
    }
    this.#buckets.set(key, bucket);

    // Refill arithmetic is floating point: a client that waits exactly as long as it was told to
    // must not be refused over a rounding error, hence the tolerance on both comparisons.
    if (bucket.tokens >= 1 - EPSILON) {
      bucket.tokens = Math.max(0, bucket.tokens - 1);
      return { allowed: true };
    }
    return { allowed: false, retryAfterMs: Math.ceil((1 - bucket.tokens) / this.#refillPerMs - EPSILON) };
  }

  /**
   * Make room for one new key: drop buckets that have refilled completely (forgetting them changes
   * nothing), then the least recently used ones.
   */
  #makeRoom(now: number): void {
    if (this.#buckets.size < this.#maxKeys) return;
    for (const [key, bucket] of this.#buckets) {
      const refilled = bucket.tokens + Math.max(0, now - bucket.updatedAt) * this.#refillPerMs;
      if (refilled >= this.#capacity) this.#buckets.delete(key);
    }
    for (const key of this.#buckets.keys()) {
      if (this.#buckets.size < this.#maxKeys) break;
      this.#buckets.delete(key);
    }
  }
}

/**
 * Middleware that takes one token per request from the caller's bucket. `limiter === null` disables
 * rate limiting. Must run after the client has been identified.
 */
export function rateLimit(limiter: TokenBucketLimiter | null): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    if (limiter !== null) {
      const decision = limiter.take(c.var.client.key);
      if (!decision.allowed) {
        const seconds = Math.max(1, Math.ceil(decision.retryAfterMs / 1000));
        throw new HttpError(429, 'rate_limited', `Too many requests. Try again in ${seconds} seconds.`, {
          'Retry-After': String(seconds),
        });
      }
    }
    await next();
  };
}
