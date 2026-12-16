/**
 * Typed client for the AI server (`server/`). One method per route in `API_ROUTES`.
 *
 * This file is platform-neutral and has no side effects: the fetch implementations and the
 * configuration are passed in, which is also what makes it unit-testable. The app-wide instance
 * is built in `./api`.
 *
 * Every failure is thrown as an {@link ApiError} with a stable `code` and a short message that is
 * safe to show to the user. Nothing here retries: callers keep the user's input and offer retry.
 */
import type { z } from 'zod';

import {
  AnalyzeGarmentsRequestSchema,
  AnalyzeGarmentsResponseSchema,
  API_ROUTES,
  ApiErrorBodySchema,
  ColorAnalysisRequestSchema,
  ColorAnalysisResponseSchema,
  CutoutRequestSchema,
  CutoutResponseSchema,
  GenerateOutfitsRequestSchema,
  GenerateOutfitsResponseSchema,
  HealthResponseSchema,
  OutfitBattleRequestSchema,
  OutfitBattleResponseSchema,
  OutfitCheckRequestSchema,
  OutfitCheckResponseSchema,
  ShopAdviceRequestSchema,
  ShopAdviceResponseSchema,
  StylistChatEventSchema,
  StylistChatRequestSchema,
  StylistChatResponseSchema,
} from '@/shared/api';
import type {
  AnalyzeGarmentsRequest,
  AnalyzeGarmentsResponse,
  ApiErrorCode,
  ColorAnalysisRequest,
  ColorAnalysisResponse,
  CutoutRequest,
  CutoutResponse,
  GenerateOutfitsRequest,
  GenerateOutfitsResponse,
  HealthResponse,
  OutfitBattleRequest,
  OutfitBattleResponse,
  OutfitCheckRequest,
  OutfitCheckResponse,
  ShopAdviceRequest,
  ShopAdviceResponse,
  StylistChatEvent,
  StylistChatRequest,
  StylistChatResponse,
} from '@/shared/api';

import { createDeadline } from './http';
import type { Deadline } from './http';
import { createSseParser } from './sse';
import type { SseFrame } from './sse';

// ---------------------------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------------------------

/**
 * Every way a call can fail. The server's own codes (see `API_ERROR_CODES`; note `unusable_input`,
 * which means the photo was the problem and a retry needs a different one), plus the ones only the
 * client can observe:
 * - `unconfigured`: the build has no server URL. AI features should fall back or explain.
 * - `network`: the server could not be reached.
 * - `timeout`: no answer (or no stream progress) within the time limit.
 * - `aborted`: the caller's `AbortSignal` fired. Usually not worth showing.
 * - `bad_response`: the server answered with something that does not match the contract.
 */
export type ApiClientErrorCode =
  ApiErrorCode | 'network' | 'timeout' | 'unconfigured' | 'bad_response' | 'aborted';

const API_ERROR_MESSAGES: Record<ApiClientErrorCode, string> = {
  bad_request: 'The server could not use that request. Try again.',
  unauthorized: 'The server did not accept this app. Check the access token.',
  payload_too_large: 'That photo is too large to send. Try a smaller one.',
  unusable_input: 'That photo does not show what is needed here. Try a different one.',
  rate_limited: 'Too many requests right now. Wait a moment and try again.',
  ai_unavailable: 'AI is not available on the server right now.',
  ai_refused: 'The AI could not help with that one. Try a different photo or wording.',
  ai_bad_output: 'The AI gave an answer we could not use. Try again.',
  internal: 'Something went wrong on the server. Try again.',
  network: 'Could not reach the server. Check your connection and try again.',
  timeout: 'The server took too long to answer. Try again.',
  unconfigured: 'AI features are not set up in this build.',
  bad_response: 'The server sent an answer we could not read.',
  aborted: 'The request was cancelled.',
};

/** Typed failure from the API client. */
export class ApiError extends Error {
  /** Stable reason. `message` is the matching short, user-presentable explanation. */
  readonly code: ApiClientErrorCode;
  /** HTTP status when the server answered, otherwise `null`. */
  readonly status: number | null;
  /**
   * The server's own description, for logs and bug reports. Not written for end users, with one
   * exception: for `unusable_input` it is a fixed sentence saying what the photo should show
   * ("No outfit is visible in the photo. ..."), which may be shown as it is.
   */
  readonly detail: string | null;

  constructor(
    code: ApiClientErrorCode,
    options: { status?: number | null; detail?: string | null; cause?: unknown } = {},
  ) {
    super(API_ERROR_MESSAGES[code], options.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'ApiError';
    this.code = code;
    this.status = options.status ?? null;
    this.detail = options.detail ?? null;
  }
}

/** Narrows an unknown thrown value to {@link ApiError}. */
export function isApiError(value: unknown): value is ApiError {
  return value instanceof ApiError;
}

/** The code a bare HTTP status maps to when the body is not a contract error body. */
export function apiErrorCodeForStatus(status: number): ApiClientErrorCode {
  if (status === 400 || status === 422) return 'bad_request';
  if (status === 401 || status === 403) return 'unauthorized';
  if (status === 413) return 'payload_too_large';
  if (status === 429) return 'rate_limited';
  if (status >= 500) return 'internal';
  return 'bad_response';
}

// ---------------------------------------------------------------------------------------------
// Transport
// ---------------------------------------------------------------------------------------------

/** The part of a fetch `Response` the client reads. */
export interface ApiResponseLike {
  readonly ok: boolean;
  readonly status: number;
  readonly headers: { get(name: string): string | null };
  text(): Promise<string>;
  /** Present when the runtime can stream response bodies. */
  readonly body?: ReadableStream<Uint8Array> | null;
}

/** The part of `fetch` the client calls. The global `fetch` and `expo/fetch` both fit. */
export type ApiFetch = (
  url: string,
  init: { method: 'GET' | 'POST'; headers: Record<string, string>; body?: string; signal: AbortSignal },
) => Promise<ApiResponseLike>;

/** Everything the client needs from its environment. */
export interface ApiClientConfig {
  /** Server origin without a trailing slash. Empty means "no server". */
  baseUrl: string;
  /** Shared bearer token, or empty for none. */
  token: string;
  /** Default time limit per call (and per quiet period of a stream), in milliseconds. */
  timeoutMs: number;
  fetch: ApiFetch;
  /**
   * A fetch whose responses expose a readable `body`, or `null` when the runtime cannot stream.
   * Without it `stylistChat` uses the plain JSON route.
   */
  streamingFetch: ApiFetch | null;
}

/** Per-call options. */
export interface ApiCallOptions {
  /** Cancels the call. The promise then rejects with `ApiError` code `aborted`. */
  signal?: AbortSignal;
  /** Overrides the default time limit for this call. */
  timeoutMs?: number;
}

/** Options for {@link ApiClient.stylistChat}. */
export interface StylistChatOptions extends ApiCallOptions {
  /**
   * Called with each piece of reply text as it is written, when the runtime and the server
   * stream. Not called on the JSON fallback: always treat the resolved response as final.
   */
  onDelta?: (text: string) => void;
}

/** The typed API surface. */
export interface ApiClient {
  /** False when the build has no server URL; every call then rejects with `unconfigured`. */
  readonly configured: boolean;
  /** `GET /health`. Says whether the server is up and whether it has model credentials. */
  health(options?: ApiCallOptions): Promise<HealthResponse>;
  /** Detects and tags the garments in a photo. */
  analyzeGarments(
    request: AnalyzeGarmentsRequest,
    options?: ApiCallOptions,
  ): Promise<AnalyzeGarmentsResponse>;
  /** Removes a plain background from a garment photo. */
  cutout(request: CutoutRequest, options?: ApiCallOptions): Promise<CutoutResponse>;
  /** Asks the model for outfits from the given garments. */
  generateOutfits(
    request: GenerateOutfitsRequest,
    options?: ApiCallOptions,
  ): Promise<GenerateOutfitsResponse>;
  /** Rates a photo of an outfit being worn. */
  outfitCheck(request: OutfitCheckRequest, options?: ApiCallOptions): Promise<OutfitCheckResponse>;
  /** Compares two outfit photos. */
  outfitBattle(request: OutfitBattleRequest, options?: ApiCallOptions): Promise<OutfitBattleResponse>;
  /** Derives a colour season and palette from a selfie. */
  colorAnalysis(request: ColorAnalysisRequest, options?: ApiCallOptions): Promise<ColorAnalysisResponse>;
  /** Judges a candidate purchase against the wardrobe. */
  shopAdvice(request: ShopAdviceRequest, options?: ApiCallOptions): Promise<ShopAdviceResponse>;
  /**
   * One stylist chat turn. Streams reply text through `onDelta` when possible, and resolves with
   * the complete response either way.
   */
  stylistChat(
    request: Omit<StylistChatRequest, 'stream'>,
    options?: StylistChatOptions,
  ): Promise<StylistChatResponse>;
}

interface Exchange {
  response: ApiResponseLike;
  deadline: Deadline;
  externalSignal: AbortSignal | undefined;
}

function transportError(
  cause: unknown,
  deadline: Deadline,
  externalSignal: AbortSignal | undefined,
): ApiError {
  if (cause instanceof ApiError) return cause;
  if (deadline.didTimeOut()) return new ApiError('timeout', { cause });
  if (externalSignal?.aborted) return new ApiError('aborted', { cause });
  return new ApiError('network', { cause });
}

function parseJson(text: string): { ok: true; value: unknown } | { ok: false } {
  try {
    const value: unknown = JSON.parse(text);
    return { ok: true, value };
  } catch {
    return { ok: false };
  }
}

async function readText(exchange: Exchange): Promise<string> {
  try {
    return await exchange.response.text();
  } catch (cause) {
    throw transportError(cause, exchange.deadline, exchange.externalSignal);
  }
}

/** Builds the error for a non-2xx response, preferring the contract error body when present. */
async function errorFromResponse(exchange: Exchange): Promise<ApiError> {
  const { status } = exchange.response;
  let text: string;
  try {
    text = await readText(exchange);
  } catch {
    return new ApiError(apiErrorCodeForStatus(status), { status });
  }
  const json = parseJson(text);
  if (json.ok) {
    const body = ApiErrorBodySchema.safeParse(json.value);
    if (body.success) return new ApiError(body.data.error.code, { status, detail: body.data.error.message });
  }
  return new ApiError(apiErrorCodeForStatus(status), { status, detail: text.trim().slice(0, 300) || null });
}

type ChatFrameResult = { kind: 'event'; event: StylistChatEvent } | { kind: 'ignored' } | { kind: 'invalid' };

const CHAT_EVENT_TYPES: ReadonlySet<string> = new Set(['delta', 'done', 'error']);

/**
 * Decodes one SSE frame of the stylist stream. The event type is taken from the JSON `type` field
 * or, when the data omits it, from the frame's `event:` name. Frames of other event names (pings)
 * are ignored; a frame that claims a known type but does not match its schema is invalid.
 */
export function decodeStylistChatFrame(frame: SseFrame): ChatFrameResult {
  const json = parseJson(frame.data);
  const value: unknown = json.ok ? json.value : null;
  const isRecord = typeof value === 'object' && value !== null && !Array.isArray(value);
  const declared = isRecord && 'type' in value && typeof value.type === 'string' ? value.type : frame.event;
  if (!CHAT_EVENT_TYPES.has(declared)) return { kind: 'ignored' };
  if (!isRecord) return { kind: 'invalid' };
  const parsed = StylistChatEventSchema.safeParse({ ...value, type: declared });
  return parsed.success ? { kind: 'event', event: parsed.data } : { kind: 'invalid' };
}

// ---------------------------------------------------------------------------------------------
// What never leaves the device
// ---------------------------------------------------------------------------------------------

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const forecastOnly = (weather: unknown): unknown =>
  isRecord(weather) && 'locationName' in weather ? { ...weather, locationName: null } : weather;

/**
 * A request with the name of the weather's place removed, wherever a request carries weather
 * (`weather`, or `context.weather`). The server needs the forecast, never where the user is. Every
 * request passes through here, so the promise does not depend on each caller remembering it.
 */
export function withoutPlaceName<TRequest>(request: TRequest): TRequest {
  if (!isRecord(request)) return request;
  let next: Record<string, unknown> = request;
  if ('weather' in next) next = { ...next, weather: forecastOnly(next.weather) };
  const context = next.context;
  if (isRecord(context) && 'weather' in context) {
    next = { ...next, context: { ...context, weather: forecastOnly(context.weather) } };
  }
  return next as TRequest;
}

// ---------------------------------------------------------------------------------------------
// Client
// ---------------------------------------------------------------------------------------------

/** Builds an API client bound to a configuration. */
export function createApiClient(config: ApiClientConfig): ApiClient {
  const baseUrl = config.baseUrl.replace(/\/+$/, '');
  const configured = baseUrl.length > 0;

  const headersFor = (hasBody: boolean, accept: string): Record<string, string> => {
    const headers: Record<string, string> = { Accept: accept };
    if (hasBody) headers['Content-Type'] = 'application/json';
    if (config.token.length > 0) headers.Authorization = `Bearer ${config.token}`;
    return headers;
  };

  /** Sends a request and returns the response with its deadline still running. */
  const open = async (
    fetchImpl: ApiFetch,
    route: string,
    body: unknown,
    accept: string,
    options: ApiCallOptions,
  ): Promise<Exchange> => {
    if (!configured) throw new ApiError('unconfigured');
    if (options.signal?.aborted) throw new ApiError('aborted');
    const hasBody = body !== undefined;
    const deadline = createDeadline(options.timeoutMs ?? config.timeoutMs, options.signal);
    try {
      const response = await fetchImpl(`${baseUrl}${route}`, {
        method: hasBody ? 'POST' : 'GET',
        headers: headersFor(hasBody, accept),
        ...(hasBody ? { body: JSON.stringify(body) } : {}),
        signal: deadline.signal,
      });
      return { response, deadline, externalSignal: options.signal };
    } catch (cause) {
      deadline.clear();
      throw transportError(cause, deadline, options.signal);
    }
  };

  const validateRequest = <TRequest>(schema: z.ZodType<TRequest>, request: unknown): TRequest => {
    const parsed = schema.safeParse(request);
    if (!parsed.success)
      throw new ApiError('bad_request', { detail: parsed.error.message.slice(0, 300), cause: parsed.error });
    return withoutPlaceName(parsed.data);
  };

  const readJson = async <TResponse>(
    exchange: Exchange,
    schema: z.ZodType<TResponse>,
  ): Promise<TResponse> => {
    const { status } = exchange.response;
    const json = parseJson(await readText(exchange));
    if (!json.ok) throw new ApiError('bad_response', { status, detail: 'Response was not JSON' });
    const parsed = schema.safeParse(json.value);
    if (!parsed.success) {
      throw new ApiError('bad_response', {
        status,
        detail: parsed.error.message.slice(0, 300),
        cause: parsed.error,
      });
    }
    return parsed.data;
  };

  const call = async <TResponse>(
    route: string,
    body: unknown,
    responseSchema: z.ZodType<TResponse>,
    options: ApiCallOptions,
  ): Promise<TResponse> => {
    const exchange = await open(config.fetch, route, body, 'application/json', options);
    try {
      if (!exchange.response.ok) throw await errorFromResponse(exchange);
      return await readJson(exchange, responseSchema);
    } finally {
      exchange.deadline.clear();
    }
  };

  const post = <TRequest, TResponse>(
    route: string,
    requestSchema: z.ZodType<TRequest>,
    responseSchema: z.ZodType<TResponse>,
  ) => {
    return async (request: TRequest, options: ApiCallOptions = {}): Promise<TResponse> => {
      if (!configured) throw new ApiError('unconfigured');
      return call(route, validateRequest(requestSchema, request), responseSchema, options);
    };
  };

  /** Applies decoded frames. Returns the final response once the `done` frame has been seen. */
  const applyFrames = (
    frames: SseFrame[],
    status: number,
    onDelta: ((text: string) => void) | undefined,
  ): StylistChatResponse | null => {
    for (const frame of frames) {
      const decoded = decodeStylistChatFrame(frame);
      if (decoded.kind === 'ignored') continue;
      if (decoded.kind === 'invalid')
        throw new ApiError('bad_response', { status, detail: 'Malformed stream event' });
      const { event } = decoded;
      switch (event.type) {
        case 'delta':
          if (event.text.length > 0) onDelta?.(event.text);
          break;
        case 'done':
          return event.response;
        case 'error':
          throw new ApiError(event.error.code, { status, detail: event.error.message });
      }
    }
    return null;
  };

  const readStream = async (
    exchange: Exchange,
    onDelta: ((text: string) => void) | undefined,
  ): Promise<StylistChatResponse> => {
    const { response, deadline } = exchange;
    const { status } = response;
    const parser = createSseParser();
    const cutOff = (): ApiError =>
      new ApiError('bad_response', { status, detail: 'Stream ended before it was done' });

    const body = response.body;
    if (!body || typeof body.getReader !== 'function') {
      // The runtime buffered the stream: parse it in one go. No incremental text, same result.
      const text = await readText(exchange);
      const result = applyFrames([...parser.push(text), ...parser.flush()], status, onDelta);
      if (!result) throw cutOff();
      return result;
    }

    const reader = body.getReader();
    const decoder = new TextDecoder();
    try {
      for (;;) {
        let chunk: ReadableStreamReadResult<Uint8Array>;
        try {
          chunk = await reader.read();
        } catch (cause) {
          throw transportError(cause, deadline, exchange.externalSignal);
        }
        if (chunk.done) break;
        deadline.extend();
        const result = applyFrames(
          parser.push(decoder.decode(chunk.value, { stream: true })),
          status,
          onDelta,
        );
        if (result) return result;
      }
      const result = applyFrames([...parser.push(decoder.decode()), ...parser.flush()], status, onDelta);
      if (!result) throw cutOff();
      return result;
    } finally {
      // Stops the download if we returned or threw before the stream ended.
      reader.cancel().catch(() => undefined);
    }
  };

  const stylistChat: ApiClient['stylistChat'] = async (request, options = {}) => {
    if (!configured) throw new ApiError('unconfigured');
    const { onDelta, ...callOptions } = options;
    const streamingFetch = config.streamingFetch;
    if (!streamingFetch || !onDelta) {
      const body = validateRequest(StylistChatRequestSchema, { ...request, stream: false });
      return call(API_ROUTES.stylistChat, body, StylistChatResponseSchema, callOptions);
    }

    const body = validateRequest(StylistChatRequestSchema, { ...request, stream: true });
    const exchange = await open(
      streamingFetch,
      API_ROUTES.stylistChat,
      body,
      'text/event-stream, application/json',
      callOptions,
    );
    try {
      if (!exchange.response.ok) throw await errorFromResponse(exchange);
      const contentType = exchange.response.headers.get('content-type') ?? '';
      // A server (or proxy) that ignores `stream` answers with the plain JSON body.
      if (!contentType.toLowerCase().includes('text/event-stream')) {
        return await readJson(exchange, StylistChatResponseSchema);
      }
      return await readStream(exchange, onDelta);
    } finally {
      exchange.deadline.clear();
    }
  };

  return {
    configured,
    health: (options = {}) => call(API_ROUTES.health, undefined, HealthResponseSchema, options),
    analyzeGarments: post(
      API_ROUTES.analyzeGarments,
      AnalyzeGarmentsRequestSchema,
      AnalyzeGarmentsResponseSchema,
    ),
    cutout: post(API_ROUTES.cutout, CutoutRequestSchema, CutoutResponseSchema),
    generateOutfits: post(
      API_ROUTES.generateOutfits,
      GenerateOutfitsRequestSchema,
      GenerateOutfitsResponseSchema,
    ),
    outfitCheck: post(API_ROUTES.outfitCheck, OutfitCheckRequestSchema, OutfitCheckResponseSchema),
    outfitBattle: post(API_ROUTES.outfitBattle, OutfitBattleRequestSchema, OutfitBattleResponseSchema),
    colorAnalysis: post(API_ROUTES.colorAnalysis, ColorAnalysisRequestSchema, ColorAnalysisResponseSchema),
    shopAdvice: post(API_ROUTES.shopAdvice, ShopAdviceRequestSchema, ShopAdviceResponseSchema),
    stylistChat,
  };
}
