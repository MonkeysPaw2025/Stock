/**
 * Request body size limit.
 *
 * Two checks, both before anything large is held in memory:
 * 1. A declared `Content-Length` above the limit is rejected immediately, without reading the body.
 * 2. The body is then read through a counting reader that stops as soon as the limit is crossed,
 *    so a missing or dishonest `Content-Length` (chunked uploads) cannot get past the cap either.
 *
 * The read itself is lazy: the middleware installs `c.var.readBody`, and a handler calls it only
 * when it is ready to parse. A route that answers early (for example `ai_unavailable`) never pulls
 * the upload off the socket.
 */
import type { MiddlewareHandler } from 'hono';

import type { AppEnv } from '../context';
import { HttpError, badRequest } from '../errors';

const tooLarge = (): HttpError => new HttpError(413, 'payload_too_large', 'Request body is too large.');

/**
 * Read a body stream into one buffer, failing with `413 payload_too_large` the moment more than
 * `maxBytes` have arrived. The rest of the stream is cancelled, not drained.
 */
export async function readBodyCapped(
  body: ReadableStream<Uint8Array> | null,
  maxBytes: number,
): Promise<Uint8Array> {
  if (body === null) return new Uint8Array(0);
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw tooLarge();
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

/** Enforce `maxBytes` on request bodies and expose the capped reader as `c.var.readBody`. */
export function bodyLimit(maxBytes: number): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const declared = c.req.header('content-length');
    if (declared !== undefined) {
      if (!/^\d+$/.test(declared.trim())) throw badRequest('Content-Length is not valid.');
      if (Number(declared) > maxBytes) throw tooLarge();
    }

    let pending: Promise<Uint8Array> | null = null;
    c.set('readBody', () => {
      pending ??= readBodyCapped(c.req.raw.body, maxBytes);
      return pending;
    });
    await next();
  };
}
