/**
 * The real `StylistAi`: Claude through the Anthropic SDK.
 *
 * Every task makes one request with the same shape:
 * - `client.beta.messages.stream(...)` and `finalMessage()`. All calls stream: inputs can be long
 *   (a 400-garment wardrobe, two photos) and the output cap is high, and a streamed request cannot
 *   hit an idle HTTP timeout.
 * - Adaptive thinking, with effort set explicitly per task (`TASK_EFFORT`). No sampling parameters,
 *   no assistant prefill, no tools and no forced `tool_choice`: the current models reject those.
 * - Structured outputs through `output_config.format` (schemas in `schemas.ts`), so the reply is
 *   JSON that matches the model-facing schema.
 * - Server-side refusal fallbacks (`fallbacks: "default"` with its beta header): when a safety
 *   classifier declines, the API retries on its recommended model inside the same call. Turn off
 *   with `AI_REFUSAL_FALLBACK=0`.
 * - `stop_reason` is checked before any content is read: `refusal` becomes `AiRefusedError`,
 *   `max_tokens` becomes `AiBadOutputError`. Only then is the JSON parsed, normalised
 *   (`normalize.ts`) and validated against the shared schema and the request (`guard.ts`).
 * - SDK errors are mapped most-specific-first to the `Ai*Error` vocabulary. No SDK message or
 *   error body is ever copied into an error this module throws.
 *
 * Stylist chat: streamed prose and validated cards from one request
 * The chat must stream reply text and also return outfit cards that are schema-valid. Three ways
 * to get both were considered:
 * 1. Plain-text reply followed by a delimited JSON block: streams naturally, but the cards are
 *    unconstrained text and have to be fished out of the reply.
 * 2. A tool call for the cards: on the current models, prose written before a tool call can come
 *    back as a hidden progress-update thinking block instead of text, so the reply could vanish;
 *    waiting for a second turn after the tool result costs a round trip before any text.
 * 3. One structured-output request returning `{ reply, outfits }`, with the `reply` string decoded
 *    incrementally from the streaming JSON.
 * This module uses 3. Constrained decoding guarantees the whole reply parses and the cards match
 * the schema, there is a single request to abort and to fail, and the incremental decoding is a
 * small deterministic scanner (`replyStream.ts`) that does not depend on key order. The deltas are
 * a preview; the final, normalised response is what the caller returns as authoritative.
 */
import Anthropic from '@anthropic-ai/sdk';

import type { GarmentSummary } from '../../src/shared/api';
import {
  AiBadOutputError,
  AiRefusedError,
  AiRequestError,
  AiUnavailableError,
  AiUnusableInputError,
} from '../errors';
import type { PreparedImage } from '../images';
import {
  guardAnalysis,
  guardChat,
  guardColorAnalysis,
  guardGeneratedOutfits,
  guardOutfitBattle,
  guardOutfitCheck,
  guardShopAdvice,
} from './guard';
import {
  CHAT_REPLY_MAX,
  isFlaggedUnusable,
  normalizeAnalysis,
  normalizeChat,
  normalizeColorAnalysis,
  normalizeGeneratedOutfits,
  normalizeOutfitBattle,
  normalizeOutfitCheck,
  normalizeShopAdvice,
} from './normalize';
import {
  ANALYZE_COLOR_TEXT,
  SYSTEM_PROMPTS,
  adviseShopText,
  analyzeGarmentsText,
  battleOutfitsText,
  chatContextText,
  checkOutfitText,
  generateOutfitsText,
  wardrobeBlock,
} from './prompts';
import { createReplyExtractor } from './replyStream';
import { OUTPUT_FORMATS, type AiTask } from './schemas';
import type { AiCallOptions, StylistAi } from './types';

type StreamParams = Parameters<Anthropic['beta']['messages']['stream']>[0];
type BetaMessage = Anthropic.Beta.BetaMessage;
type ContentBlockParam = Anthropic.Beta.BetaContentBlockParam;
type MessageParam = Anthropic.Beta.BetaMessageParam;
type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';

/** Beta header that enables the `fallbacks` request parameter. */
export const FALLBACK_BETA = 'server-side-fallback-2026-07-01';

/**
 * Output cap for every call. Thinking counts toward it, and all calls stream, so it is set
 * generously: it is a ceiling, not a target, and a reply cut off at the cap is a failed request.
 */
export const MAX_OUTPUT_TOKENS = 64_000;

/** Wall-clock limit for one AI call, retries included. The app gives up after 90 seconds. */
export const DEFAULT_DEADLINE_MS = 120_000;

/**
 * Effort per task, set explicitly because the default differs between models. Vision and
 * wardrobe reasoning run at `medium`; the playful battle and the latency-sensitive chat at `low`.
 */
export const TASK_EFFORT: Readonly<Record<AiTask, Effort>> = {
  analyzeGarments: 'medium',
  generateOutfits: 'medium',
  checkOutfit: 'medium',
  battleOutfits: 'low',
  analyzeColor: 'medium',
  adviseShop: 'medium',
  chat: 'low',
};

/** The streaming handle this module needs from the SDK. */
export interface StylistModelStream {
  on(event: 'text', listener: (delta: string, snapshot: string) => void): unknown;
  finalMessage(): Promise<BetaMessage>;
}

/** The one SDK call this module makes, narrowed so tests can pass a stub instead of a client. */
export interface StylistModelClient {
  readonly beta: {
    readonly messages: {
      stream(body: StreamParams, options?: { signal?: AbortSignal }): StylistModelStream;
    };
  };
}

/** Accounting for one completed upstream call. Contains no prompt or reply content. */
export interface AiUsageRecord {
  readonly event: 'ai_call';
  readonly task: AiTask;
  /** The model that produced the reply (a fallback model when one served it). */
  readonly model: string;
  readonly stopReason: string | null;
  readonly durationMs: number;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cacheReadTokens: number;
  readonly cacheWriteTokens: number;
  /** True when a fallback model served the reply. */
  readonly fallback: boolean;
}

/** Options for {@link createAnthropicStylist}. */
export interface AnthropicStylistOptions {
  readonly client: StylistModelClient;
  /** Model id for every task. */
  readonly model: string;
  /** Send `fallbacks: "default"` so policy declines are retried on the provider's recommended model. */
  readonly refusalFallback: boolean;
  /** Wall-clock limit per call, in milliseconds. Default `DEFAULT_DEADLINE_MS`. */
  readonly deadlineMs?: number;
  /** Millisecond clock, for durations. Default `Date.now`. */
  readonly now?: () => number;
  /** Receives one record per completed upstream call. */
  readonly onUsage?: (record: AiUsageRecord) => void;
}

/**
 * A client with the SDK's own credential resolution: `ANTHROPIC_API_KEY`, then
 * `ANTHROPIC_AUTH_TOKEN`, then an `ant auth login` profile. Nothing is read or passed here.
 */
export function createAnthropicClient(): Anthropic {
  return new Anthropic();
}

const textBlock = (text: string): ContentBlockParam => ({ type: 'text', text });

/**
 * A text block that ends the stable part of a prompt. With the system prompt it forms a prefix that
 * is identical across requests for the same wardrobe, so follow-up requests read it from cache.
 */
const cachedTextBlock = (text: string): ContentBlockParam => ({
  type: 'text',
  text,
  cache_control: { type: 'ephemeral' },
});

const imageBlock = (image: PreparedImage): ContentBlockParam => ({
  type: 'image',
  source: { type: 'base64', media_type: image.mediaType, data: image.base64 },
});

const userMessage = (content: ContentBlockParam[]): MessageParam => ({ role: 'user', content });

/** One turn of a conversation as content blocks. */
interface Turn {
  readonly role: 'user' | 'assistant';
  readonly content: readonly ContentBlockParam[];
}

/**
 * Messages in which `user` and `assistant` strictly alternate: neighbouring turns of the same role
 * are joined into one message, their blocks in order. The API reads such a run as a single turn
 * anyway, and its error reference lists consecutive same-role messages among the requests it
 * rejects, so the request never depends on which of the two applies. A chat needs this on every
 * call: the context turn is a `user` message and so, normally, is the first turn of the transcript.
 */
function alternating(turns: readonly Turn[]): MessageParam[] {
  const messages: { role: Turn['role']; content: ContentBlockParam[] }[] = [];
  for (const turn of turns) {
    const previous = messages[messages.length - 1];
    if (previous !== undefined && previous.role === turn.role) previous.content.push(...turn.content);
    else messages.push({ role: turn.role, content: [...turn.content] });
  }
  return messages;
}

const wardrobe = (garments: readonly GarmentSummary[]): ContentBlockParam =>
  cachedTextBlock(wardrobeBlock(garments));

/** Seconds from a `retry-after` header, when it is a sane number. */
function retryAfterSeconds(headers: Headers | undefined): number | null {
  const raw = headers?.get('retry-after');
  if (raw === null || raw === undefined) return null;
  const seconds = Number(raw);
  if (!Number.isFinite(seconds) || seconds < 0) return null;
  return Math.min(3600, Math.max(1, Math.ceil(seconds)));
}

/** Status, error type and request id of an SDK error: enough to look it up, nothing from its message. */
function describeApiError(error: InstanceType<typeof Anthropic.APIError>): string {
  return `upstream_${error.status ?? 'stream'}_${error.type ?? 'unknown'}${error.requestID ? `_${error.requestID}` : ''}`;
}

/**
 * Translate whatever the SDK threw into this server's error vocabulary. Subclasses are tested
 * before their bases. Values that are not SDK errors are returned unchanged and end up as
 * `500 internal`.
 */
export function mapSdkError(
  error: unknown,
  signals: { caller?: AbortSignal; deadline?: AbortSignal } = {},
): unknown {
  if (error instanceof Anthropic.APIUserAbortError) {
    return new AiUnavailableError(
      signals.deadline?.aborted && !signals.caller?.aborted ? 'timeout' : 'aborted',
    );
  }
  if (error instanceof Anthropic.RateLimitError) {
    return new AiUnavailableError('rate_limited', retryAfterSeconds(error.headers));
  }
  if (error instanceof Anthropic.OverloadedError) {
    return new AiUnavailableError('overloaded', retryAfterSeconds(error.headers));
  }
  if (
    error instanceof Anthropic.AuthenticationError ||
    error instanceof Anthropic.PermissionDeniedError ||
    error instanceof Anthropic.PaymentRequiredError
  ) {
    return new AiUnavailableError('credentials');
  }
  if (error instanceof Anthropic.NotFoundError) {
    // On the Messages API a 404 means the model id is unknown or not available to this account.
    return new AiUnavailableError('configuration');
  }
  if (error instanceof Anthropic.InternalServerError) {
    return new AiUnavailableError('upstream_error', retryAfterSeconds(error.headers));
  }
  if (error instanceof Anthropic.APIConnectionTimeoutError) {
    return new AiUnavailableError('timeout');
  }
  if (error instanceof Anthropic.APIConnectionError) {
    return new AiUnavailableError('connection');
  }
  if (error instanceof Anthropic.APIError) {
    // Errors delivered inside a stream carry no HTTP status, so classify those by type.
    switch (error.type) {
      case 'rate_limit_error':
        return new AiUnavailableError('rate_limited');
      case 'overloaded_error':
        return new AiUnavailableError('overloaded');
      case 'api_error':
      case 'timeout_error':
        return new AiUnavailableError('upstream_error');
      case 'authentication_error':
      case 'permission_error':
      case 'billing_error':
        return new AiUnavailableError('credentials');
      case 'not_found_error':
        return new AiUnavailableError('configuration');
      default:
        // A 4xx about the request itself: this server built something the API will not take.
        return new AiRequestError(describeApiError(error));
    }
  }
  if (error instanceof Anthropic.CredentialsError) {
    return new AiUnavailableError('credentials');
  }
  if (error instanceof Anthropic.AnthropicError) {
    // Neither an API error nor a connection error: the SDK gave up on a response it could not
    // follow. In practice the stream was cut off before `message_stop`, the body was empty, or
    // something that is not the Messages API answered. The provider's side failed, not ours.
    return new AiUnavailableError('stream_interrupted');
  }
  return error;
}

/**
 * The JSON document of a finished message. Text blocks are joined: after a mid-stream fallback the
 * document can continue across the fallback marker. If that does not parse, the text after the
 * last fallback marker is tried on its own.
 */
export function readJsonReply(message: BetaMessage): unknown {
  const textOf = (blocks: BetaMessage['content']): string =>
    blocks.map((block) => (block.type === 'text' ? block.text : '')).join('');

  const candidates = [textOf(message.content)];
  const lastFallback = message.content.findLastIndex((block) => block.type === 'fallback');
  if (lastFallback >= 0) candidates.push(textOf(message.content.slice(lastFallback + 1)));

  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate) as unknown;
    } catch {
      // Try the next candidate.
    }
  }
  throw new AiBadOutputError('invalid_json');
}

/** Refuse to read content from a message that did not end normally. */
function assertCompleted(message: BetaMessage): void {
  const reason = message.stop_reason;
  switch (reason) {
    case 'end_turn':
    case 'stop_sequence':
      return;
    case 'refusal':
      throw new AiRefusedError(message.stop_details?.category ?? null);
    case 'max_tokens':
    case 'model_context_window_exceeded':
      throw new AiBadOutputError('truncated');
    case 'tool_use':
    case 'pause_turn':
    case 'compaction':
    case null:
      throw new AiBadOutputError('unexpected_stop');
    default: {
      const unknownReason: never = reason;
      void unknownReason;
      // A stop reason newer than this SDK: treat like any other abnormal end.
      throw new AiBadOutputError('unexpected_stop');
    }
  }
}

/** Build the `StylistAi` backed by Claude. */
export function createAnthropicStylist(options: AnthropicStylistOptions): StylistAi {
  const { client, model, refusalFallback } = options;
  const deadlineMs = options.deadlineMs ?? DEFAULT_DEADLINE_MS;
  const now = options.now ?? Date.now;

  /** Run one task and return the parsed JSON document of the reply. */
  async function ask(
    task: AiTask,
    messages: MessageParam[],
    callOptions: AiCallOptions | undefined,
    onText?: (delta: string) => void,
  ): Promise<unknown> {
    const params: StreamParams = {
      model,
      max_tokens: MAX_OUTPUT_TOKENS,
      thinking: { type: 'adaptive' },
      output_config: { effort: TASK_EFFORT[task], format: OUTPUT_FORMATS[task] },
      system: [{ type: 'text', text: SYSTEM_PROMPTS[task] }],
      messages,
      ...(refusalFallback ? { betas: [FALLBACK_BETA], fallbacks: 'default' as const } : {}),
    };

    const caller = callOptions?.signal;
    const deadline = AbortSignal.timeout(deadlineMs);
    const signal = caller === undefined ? deadline : AbortSignal.any([caller, deadline]);
    const startedAt = now();

    let message: BetaMessage;
    try {
      const stream = client.beta.messages.stream(params, { signal });
      if (onText !== undefined) stream.on('text', (delta) => onText(delta));
      message = await stream.finalMessage();
    } catch (error) {
      throw mapSdkError(error, { caller, deadline });
    }

    try {
      options.onUsage?.({
        event: 'ai_call',
        task,
        model: message.model,
        stopReason: message.stop_reason,
        durationMs: Math.max(0, Math.round(now() - startedAt)),
        inputTokens: message.usage.input_tokens,
        outputTokens: message.usage.output_tokens,
        cacheReadTokens: message.usage.cache_read_input_tokens ?? 0,
        cacheWriteTokens: message.usage.cache_creation_input_tokens ?? 0,
        fallback: (message.usage.iterations ?? []).some((entry) => entry.type === 'fallback_message'),
      });
    } catch {
      // Accounting must never fail a request that the model answered.
    }

    assertCompleted(message);
    return readJsonReply(message);
  }

  return {
    async analyzeGarments(input, callOptions) {
      const { image } = input;
      const reply = await ask(
        'analyzeGarments',
        [userMessage([imageBlock(image), textBlock(analyzeGarmentsText(image))])],
        callOptions,
      );
      return guardAnalysis(normalizeAnalysis(reply, image));
    },

    async generateOutfits(request, callOptions) {
      const reply = await ask(
        'generateOutfits',
        [userMessage([wardrobe(request.garments), textBlock(generateOutfitsText(request))])],
        callOptions,
      );
      return guardGeneratedOutfits(normalizeGeneratedOutfits(reply, request), request);
    },

    async checkOutfit(input, callOptions) {
      const reply = await ask(
        'checkOutfit',
        [userMessage([imageBlock(input.image), textBlock(checkOutfitText(input.context, input.profile))])],
        callOptions,
      );
      if (isFlaggedUnusable(reply, 'photoUsable')) throw new AiUnusableInputError('no_outfit');
      return guardOutfitCheck(normalizeOutfitCheck(reply));
    },

    async battleOutfits(input, callOptions) {
      const reply = await ask(
        'battleOutfits',
        [
          userMessage([
            textBlock('Outfit A:'),
            imageBlock(input.imageA),
            textBlock('Outfit B:'),
            imageBlock(input.imageB),
            textBlock(battleOutfitsText(input.context)),
          ]),
        ],
        callOptions,
      );
      if (isFlaggedUnusable(reply, 'photosUsable')) throw new AiUnusableInputError('no_outfit_pair');
      return guardOutfitBattle(normalizeOutfitBattle(reply));
    },

    async analyzeColor(input, callOptions) {
      const reply = await ask(
        'analyzeColor',
        [userMessage([imageBlock(input.image), textBlock(ANALYZE_COLOR_TEXT)])],
        callOptions,
      );
      if (isFlaggedUnusable(reply, 'photoUsable')) throw new AiUnusableInputError('no_person');
      return guardColorAnalysis(normalizeColorAnalysis(reply));
    },

    async adviseShop(input, callOptions) {
      const reply = await ask(
        'adviseShop',
        [
          userMessage([
            wardrobe(input.garments),
            imageBlock(input.image),
            textBlock(adviseShopText(input.profile)),
          ]),
        ],
        callOptions,
      );
      if (isFlaggedUnusable(reply, 'photoUsable')) throw new AiUnusableInputError('no_garment');
      return guardShopAdvice(normalizeShopAdvice(reply, input), input);
    },

    async chat(request, callOptions) {
      // The wardrobe and context open the conversation as a user turn, and the transcript follows,
      // whichever role speaks first.
      const messages = alternating([
        { role: 'user', content: [wardrobe(request.garments), textBlock(chatContextText(request))] },
        ...request.messages
          .filter((turn) => turn.text.trim() !== '')
          .map((turn): Turn => ({ role: turn.role, content: [textBlock(turn.text)] })),
      ]);
      const onDelta = callOptions?.onDelta;
      const extractor =
        onDelta === undefined ? null : createReplyExtractor(onDelta, { maxLength: CHAT_REPLY_MAX });
      const reply = await ask(
        'chat',
        messages,
        callOptions,
        extractor === null ? undefined : (delta) => extractor.push(delta),
      );
      return guardChat(normalizeChat(reply, request), request);
    },
  };
}
