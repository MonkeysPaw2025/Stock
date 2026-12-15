/**
 * The HTTP application: exactly the routes in `API_ROUTES`, built from injected dependencies so it
 * can be driven with `app.request(...)` in tests. Nothing here listens on a port (see `index.ts`).
 *
 * Request pipeline
 *   requestLog -> identifyClient -> cors -> [/v1 only: requireToken -> rateLimit -> bodyLimit] -> handler
 *
 * Every handler follows the same steps: check that the route can be served at all, read the body
 * (size-capped, then shape-capped before it is parsed) and validate it against the shared request
 * schema, sanitise photos, call the `StylistAi`,
 * then pass the result through its guard (shared response schema plus request-bound rules) before
 * answering. Errors thrown anywhere are turned into responses by `middleware/errors.ts`.
 */
import { Hono, type Context } from 'hono';
import { cors } from 'hono/cors';
import type { z } from 'zod';

import {
  API_ROUTES,
  AnalyzeGarmentsRequestSchema,
  ColorAnalysisRequestSchema,
  CutoutRequestSchema,
  CutoutResponseSchema,
  GenerateOutfitsRequestSchema,
  HealthResponseSchema,
  OutfitBattleRequestSchema,
  OutfitCheckRequestSchema,
  ShopAdviceRequestSchema,
  StylistChatEventSchema,
  StylistChatRequestSchema,
  type CutoutResponse,
  type GarmentSummary,
  type GenerateOutfitsRequest,
  type HealthResponse,
  type StylistChatEvent,
  type StylistChatRequest,
} from '../src/shared/api';
import {
  guardAnalysis,
  guardChat,
  guardColorAnalysis,
  guardGeneratedOutfits,
  guardOutfitBattle,
  guardOutfitCheck,
  guardShopAdvice,
} from './ai/guard';
import { isWearableTogether } from './ai/outfits';
import type { StylistAi } from './ai/types';
import type { ServerConfig } from './config';
import type { AppEnv, LogSink } from './context';
import { removeBackground } from './cutout';
import { HttpError, badRequest } from './errors';
import { FIT_COORDINATES, decodeUpload, prepareImage } from './images';
import { jsonShapeProblem } from './jsonLimits';
import { createKeyHasher, identifyClient, requireToken } from './middleware/auth';
import { bodyLimit } from './middleware/bodyLimit';
import { describeError, handleError, handleNotFound } from './middleware/errors';
import { TokenBucketLimiter, rateLimit } from './middleware/rateLimit';
import { consoleLogSink, requestLog } from './middleware/requestLog';

/** Everything `createApp` needs from the outside world. */
export interface AppDeps {
  /** The AI implementation, or `null` when the server has no model credentials. */
  readonly ai: StylistAi | null;
  readonly config: ServerConfig;
  /** Millisecond clock for rate limiting and durations. Default `Date.now`. */
  readonly now?: () => number;
  /** Where request log lines go. Default: JSON lines on stdout. */
  readonly log?: LogSink;
}

/** Interval between keep-alive comments on an idle event stream, in milliseconds. */
const SSE_HEARTBEAT_MS = 15_000;

type Issue = z.core.$ZodIssue;

/** `garments[3].colors[0].hex` from a zod issue path. */
function formatPath(path: readonly PropertyKey[]): string {
  return path.reduce<string>((text, key) => {
    if (typeof key === 'number') return `${text}[${key}]`;
    return text === '' ? String(key) : `${text}.${String(key)}`;
  }, '');
}

/**
 * One short sentence that names the first invalid field. Built from the issue's path and kind only:
 * zod's own messages are not used, so no part of the request value can be echoed back.
 */
export function describeIssue(issue: Issue | undefined): string {
  if (issue === undefined) return 'Request body is not valid.';
  const where = formatPath(issue.path) || 'Request body';
  switch (issue.code) {
    case 'invalid_type':
      return `${where} is missing or has the wrong type.`;
    case 'too_big':
      return issue.origin === 'string'
        ? `${where} is too long.`
        : issue.origin === 'array'
          ? `${where} has too many items.`
          : `${where} is too large.`;
    case 'too_small':
      return issue.origin === 'string'
        ? `${where} is too short.`
        : issue.origin === 'array'
          ? `${where} has too few items.`
          : `${where} is too small.`;
    case 'invalid_format':
      return `${where} has an invalid format.`;
    case 'invalid_value':
      return `${where} is not an allowed value.`;
    case 'unrecognized_keys':
      return `${where} has unknown fields.`;
    case 'not_multiple_of':
    case 'invalid_union':
    case 'invalid_key':
    case 'invalid_element':
    case 'custom':
      return `${where} is not valid.`;
  }
}

/** Read the request body as JSON and validate it. Throws `400 bad_request` naming the first invalid field. */
async function readJson<Schema extends z.ZodType>(
  c: Context<AppEnv>,
  schema: Schema,
): Promise<z.output<Schema>> {
  const contentType = c.req.header('content-type') ?? '';
  if (!/^application\/json\s*(;|$)/i.test(contentType)) {
    // Also what keeps other websites from posting here through a visitor's browser without a CORS preflight.
    throw badRequest('Content-Type must be application/json.');
  }
  const bytes = await c.var.readBody();
  // Refuse pathological nesting and value counts before paying to parse them (see jsonLimits.ts).
  switch (jsonShapeProblem(bytes)) {
    case 'too_deep':
      throw badRequest('Request body is nested too deeply.');
    case 'too_many_values':
      throw badRequest('Request body has too many values.');
    case null:
      break;
  }
  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw badRequest('Request body is not valid JSON.');
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) throw badRequest(describeIssue(parsed.error.issues[0]));
  return parsed.data;
}

/** A wardrobe must not list an id twice: ids are how the model's answer is tied back to garments. */
function assertUniqueGarmentIds(garments: readonly GarmentSummary[]): void {
  const seen = new Set<string>();
  garments.forEach((garment, index) => {
    if (seen.has(garment.id)) throw badRequest(`garments[${index}].id is a duplicate.`);
    seen.add(garment.id);
  });
}

/**
 * Reject outfit requests no answer could satisfy, before spending a model call on them: fewer than
 * two garments, a required garment that is not in the wardrobe, or required garments that cannot
 * be worn together.
 */
function assertGeneratable(request: GenerateOutfitsRequest): void {
  assertUniqueGarmentIds(request.garments);
  if (request.garments.length < 2) throw badRequest('garments has too few items to build an outfit.');
  const required: GarmentSummary[] = [];
  request.mustIncludeIds.forEach((id, index) => {
    const garment = request.garments.find((candidate) => candidate.id === id);
    if (garment === undefined) throw badRequest(`mustIncludeIds[${index}] is not one of the garments.`);
    // A repeated id asks for nothing new.
    if (!required.includes(garment)) required.push(garment);
  });
  if (!isWearableTogether(required))
    throw badRequest('mustIncludeIds cannot be worn together in one outfit.');
}

function assertChatEndsWithUser(request: StylistChatRequest): void {
  const last = request.messages[request.messages.length - 1];
  if (last === undefined || last.role !== 'user') throw badRequest('messages must end with a user turn.');
  if (last.text.trim() === '') throw badRequest(`messages[${request.messages.length - 1}].text is empty.`);
}

const encoder = new TextEncoder();
const sseFrame = (event: StylistChatEvent): Uint8Array =>
  encoder.encode(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
const sseComment = (text: string): Uint8Array => encoder.encode(`: ${text}\n\n`);

/**
 * Answer a chat request as `text/event-stream`: `delta` frames while the reply is written, then
 * exactly one `done` or `error` frame. Once the stream is open, failures are reported in-band (the
 * HTTP status is already 200). A client that disconnects aborts the upstream request.
 */
function streamChat(c: Context<AppEnv>, stylist: StylistAi, request: StylistChatRequest): Response {
  const log = c.var.requestLog;
  log.defer();
  const abort = new AbortController();
  const signal = AbortSignal.any([c.req.raw.signal, abort.signal]);

  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      let open = true;
      const write = (bytes: Uint8Array): void => {
        if (!open) return;
        try {
          controller.enqueue(bytes);
        } catch {
          // The consumer went away between the check and the write.
          open = false;
        }
      };
      const send = (event: StylistChatEvent): void => write(sseFrame(StylistChatEventSchema.parse(event)));
      const close = (): void => {
        if (!open) return;
        open = false;
        try {
          controller.close();
        } catch {
          // Already closed by a cancel.
        }
      };

      write(sseComment('open'));
      const heartbeat = setInterval(() => write(sseComment('ping')), SSE_HEARTBEAT_MS);

      // Either signal means the same thing: the client is gone. Stop writing, stop the heartbeat
      // and log now, without waiting for the upstream call to notice.
      const onClientGone = (): void => {
        open = false;
        clearInterval(heartbeat);
        log.finish({ status: 200, detail: 'client_closed', aborted: true });
      };
      if (signal.aborted) onClientGone();
      else signal.addEventListener('abort', onClientGone, { once: true });

      const run = async (): Promise<void> => {
        try {
          const result = await stylist.chat(request, {
            signal,
            onDelta: (text) => {
              if (text !== '') send({ type: 'delta', text });
            },
          });
          send({ type: 'done', response: guardChat(result, request) });
          log.finish({ status: 200 });
        } catch (error) {
          const described = describeError(error);
          send({ type: 'error', error: described.body.error });
          log.finish({
            status: 200,
            error: described.body.error.code,
            ...(described.detail === null ? {} : { detail: described.detail }),
          });
        } finally {
          clearInterval(heartbeat);
          close();
        }
      };
      // `run` handles its own failures; the catch only guarantees there is never an unhandled rejection.
      run().catch(() => close());
    },
    cancel() {
      abort.abort();
    },
  });

  return c.body(body, 200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    // Ask buffering reverse proxies to pass frames through as they are written.
    'X-Accel-Buffering': 'no',
  });
}

/** Build the application. See the file header for the pipeline. */
export function createApp(deps: AppDeps): Hono<AppEnv> {
  const { ai, config } = deps;
  const now = deps.now ?? Date.now;
  const hashKey = createKeyHasher();
  const limiter =
    config.rateLimitPerMinute > 0
      ? new TokenBucketLimiter({ capacity: config.rateLimitPerMinute, now })
      : null;

  const requireAi = (): StylistAi => {
    if (ai === null)
      throw new HttpError(503, 'ai_unavailable', 'AI features are not configured on this server.');
    return ai;
  };

  const app = new Hono<AppEnv>();
  app.onError(handleError);
  app.notFound(handleNotFound);

  app.use('*', requestLog({ sink: deps.log ?? consoleLogSink, now }));
  app.use('*', identifyClient({ trustProxy: config.trustProxy, hashKey }));
  app.use(
    '*',
    cors({
      origin: config.corsOrigins.length === 0 ? '*' : [...config.corsOrigins],
      allowMethods: ['GET', 'POST', 'OPTIONS'],
      allowHeaders: ['Authorization', 'Content-Type'],
      exposeHeaders: ['Retry-After'],
      maxAge: 600,
    }),
  );
  app.use(
    '/v1/*',
    requireToken({ apiToken: config.apiToken, hashKey }),
    rateLimit(limiter),
    bodyLimit(config.maxBodyBytes),
  );

  app.get(API_ROUTES.health, (c) => {
    const health: HealthResponse = { ok: true, aiConfigured: ai !== null, version: config.version };
    return c.json(HealthResponseSchema.parse(health));
  });

  app.post(API_ROUTES.analyzeGarments, async (c) => {
    const stylist = requireAi();
    const request = await readJson(c, AnalyzeGarmentsRequestSchema);
    const image = await prepareImage(request.image, 'image', FIT_COORDINATES);
    const result = await stylist.analyzeGarments({ image }, { signal: c.req.raw.signal });
    return c.json(guardAnalysis(result));
  });

  app.post(API_ROUTES.cutout, async (c) => {
    const request = await readJson(c, CutoutRequestSchema);
    const upload = await decodeUpload(request.image, 'image');
    const result = await removeBackground(upload.bytes).catch(() => {
      // The header was readable (decodeUpload passed) but the pixel data is not.
      throw badRequest('image could not be read as an image.');
    });
    if (!result.applied) c.var.requestLog.annotate({ detail: result.reason });
    const response: CutoutResponse = result.applied
      ? { image: { base64: result.png.toString('base64'), mediaType: 'image/png' }, applied: true }
      : { image: request.image, applied: false };
    return c.json(CutoutResponseSchema.parse(response));
  });

  app.post(API_ROUTES.generateOutfits, async (c) => {
    const stylist = requireAi();
    const request = await readJson(c, GenerateOutfitsRequestSchema);
    assertGeneratable(request);
    const result = await stylist.generateOutfits(request, { signal: c.req.raw.signal });
    return c.json(guardGeneratedOutfits(result, request));
  });

  app.post(API_ROUTES.outfitCheck, async (c) => {
    const stylist = requireAi();
    const request = await readJson(c, OutfitCheckRequestSchema);
    const image = await prepareImage(request.image, 'image');
    const result = await stylist.checkOutfit(
      { image, context: request.context, profile: request.profile },
      { signal: c.req.raw.signal },
    );
    return c.json(guardOutfitCheck(result));
  });

  app.post(API_ROUTES.outfitBattle, async (c) => {
    const stylist = requireAi();
    const request = await readJson(c, OutfitBattleRequestSchema);
    const [imageA, imageB] = await Promise.all([
      prepareImage(request.imageA, 'imageA'),
      prepareImage(request.imageB, 'imageB'),
    ]);
    const result = await stylist.battleOutfits(
      { imageA, imageB, context: request.context },
      { signal: c.req.raw.signal },
    );
    return c.json(guardOutfitBattle(result));
  });

  app.post(API_ROUTES.colorAnalysis, async (c) => {
    const stylist = requireAi();
    const request = await readJson(c, ColorAnalysisRequestSchema);
    const image = await prepareImage(request.image, 'image');
    const result = await stylist.analyzeColor({ image }, { signal: c.req.raw.signal });
    return c.json(guardColorAnalysis(result));
  });

  app.post(API_ROUTES.shopAdvice, async (c) => {
    const stylist = requireAi();
    const request = await readJson(c, ShopAdviceRequestSchema);
    assertUniqueGarmentIds(request.garments);
    const image = await prepareImage(request.image, 'image');
    const input = { image, garments: request.garments, profile: request.profile };
    const result = await stylist.adviseShop(input, { signal: c.req.raw.signal });
    return c.json(guardShopAdvice(result, input));
  });

  app.post(API_ROUTES.stylistChat, async (c) => {
    const stylist = requireAi();
    const request = await readJson(c, StylistChatRequestSchema);
    assertUniqueGarmentIds(request.garments);
    assertChatEndsWithUser(request);
    if (request.stream === true) return streamChat(c, stylist, request);
    const result = await stylist.chat(request, { signal: c.req.raw.signal });
    return c.json(guardChat(result, request));
  });

  return app;
}
