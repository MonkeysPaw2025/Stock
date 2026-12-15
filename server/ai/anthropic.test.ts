import Anthropic from '@anthropic-ai/sdk';
import { describe, expect, it } from 'vitest';

import type { GenerateOutfitsRequest, StylistChatRequest } from '../../src/shared/api';
import { DEFAULT_MODEL } from '../config';
import {
  AiBadOutputError,
  AiRefusedError,
  AiRequestError,
  AiUnavailableError,
  AiUnusableInputError,
} from '../errors';
import { FIT_COORDINATES, prepareImage, type PreparedImage } from '../images';
import { describeError } from '../middleware/errors';
import { WARDROBE, payload, solidImage } from '../testSupport';
import {
  FALLBACK_BETA,
  MAX_OUTPUT_TOKENS,
  TASK_EFFORT,
  createAnthropicStylist,
  mapSdkError,
  readJsonReply,
  type AiUsageRecord,
  type StylistModelClient,
} from './anthropic';
import { SYSTEM_PROMPTS } from './prompts';
import { AI_TASKS, OUTPUT_FORMATS } from './schemas';

type BetaMessage = Anthropic.Beta.BetaMessage;
type StreamParams = Parameters<StylistModelClient['beta']['messages']['stream']>[0];

const USAGE: BetaMessage['usage'] = {
  cache_creation: null,
  cache_creation_input_tokens: 40,
  cache_read_input_tokens: 900,
  fallback_credit: null,
  inference_geo: null,
  input_tokens: 120,
  iterations: null,
  output_tokens: 60,
  output_tokens_details: null,
  server_tool_use: null,
  service_tier: 'standard',
  speed: null,
};

/** A finished message, as `finalMessage()` resolves it. */
function message(overrides: Partial<BetaMessage> = {}): BetaMessage {
  return {
    id: 'msg_test',
    container: null,
    content: [],
    context_management: null,
    diagnostics: null,
    model: DEFAULT_MODEL,
    role: 'assistant',
    stop_details: null,
    stop_reason: 'end_turn',
    stop_sequence: null,
    type: 'message',
    usage: USAGE,
    ...overrides,
  };
}

const text = (value: string): BetaMessage['content'][number] => ({
  type: 'text',
  text: value,
  citations: null,
});
const jsonReply = (value: unknown): BetaMessage => message({ content: [text(JSON.stringify(value))] });

interface StubCall {
  params: StreamParams;
  signal: AbortSignal | undefined;
}

/**
 * A stand-in for the SDK client. `respond` produces the final message (or throws); `chunks` are
 * delivered to `on('text')` listeners before the message resolves, the way a real stream does.
 */
function stubClient(
  respond: (call: StubCall) => BetaMessage | Promise<BetaMessage>,
  chunks: readonly string[] = [],
): { client: StylistModelClient; calls: StubCall[] } {
  const calls: StubCall[] = [];
  const client: StylistModelClient = {
    beta: {
      messages: {
        stream(params, options) {
          const call: StubCall = { params, signal: options?.signal };
          calls.push(call);
          const listeners: ((delta: string, snapshot: string) => void)[] = [];
          return {
            on(_event, listener) {
              listeners.push(listener);
              return this;
            },
            async finalMessage() {
              let snapshot = '';
              for (const chunk of chunks) {
                snapshot += chunk;
                for (const listener of listeners) listener(chunk, snapshot);
              }
              return respond(call);
            },
          };
        },
      },
    },
  };
  return { client, calls };
}

const stylist = (
  client: StylistModelClient,
  overrides: Partial<Parameters<typeof createAnthropicStylist>[0]> = {},
) => createAnthropicStylist({ client, model: DEFAULT_MODEL, refusalFallback: true, ...overrides });

async function photo(width = 400, height = 300): Promise<PreparedImage> {
  return prepareImage(payload(await solidImage({ width, height }), 'image/jpeg'), 'image', FIT_COORDINATES);
}

const GENERATE_REQUEST: GenerateOutfitsRequest = {
  garments: [...WARDROBE],
  context: { occasion: 'everyday', weather: null, date: '2026-12-15' },
  profile: null,
  count: 2,
  mustIncludeIds: [],
  avoidItemSets: [],
};

const CHAT_REQUEST: StylistChatRequest = {
  messages: [
    { role: 'assistant', text: 'Hi. What are you dressing for?' },
    { role: 'user', text: 'Dinner with friends tonight.' },
  ],
  garments: [...WARDROBE],
  profile: null,
  weather: null,
  date: '2026-12-15',
};

const CHECK_REPLY = {
  photoUsable: true,
  score: 80,
  verdict: 'yes',
  headline: 'Works as it is',
  categories: [{ key: 'color', score: 85, comment: 'A calm palette.' }],
  strengths: ['Clean lines'],
  suggestions: [],
};

/** Blocks of the first user message, which is where photos and data blocks go. */
function userBlocks(params: StreamParams): Record<string, unknown>[] {
  const content = params.messages[0]?.content;
  if (!Array.isArray(content)) throw new Error('expected content blocks');
  return content as unknown as Record<string, unknown>[];
}

describe('request shape', () => {
  it('sends the configured model, adaptive thinking, explicit effort and a JSON schema format', async () => {
    const { client, calls } = stubClient(() =>
      jsonReply({ outfits: [{ name: 'Easy', itemIds: ['tee', 'jeans'], rationale: 'Simple.' }] }),
    );
    await stylist(client).generateOutfits(GENERATE_REQUEST);

    expect(calls).toHaveLength(1);
    const params = calls[0]?.params;
    expect(params).toMatchObject({
      model: 'claude-opus-5-5',
      max_tokens: MAX_OUTPUT_TOKENS,
      thinking: { type: 'adaptive' },
      output_config: { effort: TASK_EFFORT.generateOutfits, format: OUTPUT_FORMATS.generateOutfits },
      system: [{ type: 'text', text: SYSTEM_PROMPTS.generateOutfits }],
    });
    expect(params?.output_config?.format?.type).toBe('json_schema');
    expect(MAX_OUTPUT_TOKENS).toBeGreaterThanOrEqual(16_000);
  });

  it('uses the model it was given', async () => {
    const { client, calls } = stubClient(() => jsonReply(CHECK_REPLY));
    await stylist(client, { model: 'claude-sonnet-5-5' }).checkOutfit({
      image: await photo(),
      context: null,
      profile: null,
    });
    expect(calls[0]?.params.model).toBe('claude-sonnet-5-5');
  });

  it.each(AI_TASKS)('%s sends none of the parameters the current models reject', async (task) => {
    const { client, calls } = stubClient(() => message({ stop_reason: 'refusal' }));
    const ai = stylist(client);
    const image = await photo();
    const run: Record<(typeof AI_TASKS)[number], () => Promise<unknown>> = {
      analyzeGarments: () => ai.analyzeGarments({ image }),
      generateOutfits: () => ai.generateOutfits(GENERATE_REQUEST),
      checkOutfit: () => ai.checkOutfit({ image, context: null, profile: null }),
      battleOutfits: () => ai.battleOutfits({ imageA: image, imageB: image, context: null }),
      analyzeColor: () => ai.analyzeColor({ image }),
      adviseShop: () => ai.adviseShop({ image, garments: [...WARDROBE], profile: null }),
      chat: () => ai.chat(CHAT_REQUEST),
    };
    await expect(run[task]()).rejects.toBeInstanceOf(AiRefusedError);

    const params = calls[0]?.params;
    expect(params).toBeDefined();
    if (params === undefined) return;
    for (const forbidden of [
      'temperature',
      'top_p',
      'top_k',
      'tool_choice',
      'tools',
      'output_format',
      'stop_sequences',
    ]) {
      expect(params, `${task} sends ${forbidden}`).not.toHaveProperty(forbidden);
    }
    // Adaptive thinking only: no budget, no "disabled".
    expect(params.thinking).toEqual({ type: 'adaptive' });
    // No assistant prefill: the conversation ends on a user turn.
    expect(params.messages[params.messages.length - 1]?.role).toBe('user');
    expect(params.output_config?.effort).toBe(TASK_EFFORT[task]);
    expect(params.output_config?.format).toBe(OUTPUT_FORMATS[task]);
    expect(params.system).toEqual([{ type: 'text', text: SYSTEM_PROMPTS[task] }]);
    // The body must survive JSON serialisation as is.
    expect(() => JSON.stringify(params)).not.toThrow();
  });

  it('opts in to server-side refusal fallbacks by default, and leaves them out when disabled', async () => {
    const enabled = stubClient(() => jsonReply(CHECK_REPLY));
    await stylist(enabled.client).checkOutfit({ image: await photo(), context: null, profile: null });
    expect(enabled.calls[0]?.params).toMatchObject({ betas: [FALLBACK_BETA], fallbacks: 'default' });
    expect(FALLBACK_BETA).toBe('server-side-fallback-2026-07-01');

    const disabled = stubClient(() => jsonReply(CHECK_REPLY));
    await stylist(disabled.client, { refusalFallback: false }).checkOutfit({
      image: await photo(),
      context: null,
      profile: null,
    });
    expect(disabled.calls[0]?.params).not.toHaveProperty('betas');
    expect(disabled.calls[0]?.params).not.toHaveProperty('fallbacks');
  });

  it('sends photos as base64 JPEG image blocks', async () => {
    const { client, calls } = stubClient(() => jsonReply(CHECK_REPLY));
    const image = await photo();
    await stylist(client).checkOutfit({ image, context: null, profile: null });

    const blocks = userBlocks(calls[0]?.params as StreamParams);
    expect(blocks[0]).toEqual({
      type: 'image',
      source: { type: 'base64', media_type: 'image/jpeg', data: image.base64 },
    });
    expect(blocks.filter((block) => block.type === 'image')).toHaveLength(1);
  });

  it('labels the two battle photos in order', async () => {
    const { client, calls } = stubClient(() =>
      jsonReply({
        photosUsable: true,
        winner: 'a',
        scoreA: 80,
        scoreB: 70,
        headline: 'A',
        commentA: 'Good.',
        commentB: 'Fine.',
        deciding: 'Fit.',
      }),
    );
    const [imageA, imageB] = [await photo(200, 100), await photo(100, 200)];
    await stylist(client).battleOutfits({ imageA, imageB, context: null });

    const blocks = userBlocks(calls[0]?.params as StreamParams);
    expect(blocks.map((block) => block.type)).toEqual(['text', 'image', 'text', 'image', 'text']);
    expect(blocks[0]?.text).toBe('Outfit A:');
    expect(blocks[1]?.source).toMatchObject({ data: imageA.base64 });
    expect(blocks[2]?.text).toBe('Outfit B:');
    expect(blocks[3]?.source).toMatchObject({ data: imageB.base64 });
  });

  it('tells the model the pixel size of the photo it asks coordinates for', async () => {
    const { client, calls } = stubClient(() => jsonReply({ garments: [], note: 'Nothing here.' }));
    const image = await photo(400, 300);
    await stylist(client).analyzeGarments({ image });
    const blocks = userBlocks(calls[0]?.params as StreamParams);
    expect(blocks[1]?.text).toContain('400 x 300 pixels');
  });

  it('puts the wardrobe first and marks it as the cacheable prefix', async () => {
    const { client, calls } = stubClient(() =>
      jsonReply({ outfits: [{ name: 'Easy', itemIds: ['tee', 'jeans'], rationale: 'Simple.' }] }),
    );
    await stylist(client).generateOutfits({
      ...GENERATE_REQUEST,
      context: { ...GENERATE_REQUEST.context, date: '2026-12-16' },
    });

    const blocks = userBlocks(calls[0]?.params as StreamParams);
    expect(blocks[0]).toMatchObject({ type: 'text', cache_control: { type: 'ephemeral' } });
    expect(String(blocks[0]?.text)).toContain('<wardrobe>');
    // Volatile request details come after the cache breakpoint, never before it.
    expect(String(blocks[0]?.text)).not.toContain('2026-12-16');
    expect(String(blocks[1]?.text)).toContain('2026-12-16');
    expect(blocks[1]).not.toHaveProperty('cache_control');
  });

  it('sends the chat transcript after a context turn, whoever spoke first', async () => {
    const { client, calls } = stubClient(() => jsonReply({ reply: 'Wear the shirt.', outfits: [] }));
    await stylist(client).chat({
      ...CHAT_REQUEST,
      messages: [
        ...CHAT_REQUEST.messages,
        { role: 'assistant', text: 'Smart or relaxed?' },
        { role: 'user', text: '   ' },
        { role: 'user', text: 'Relaxed.' },
      ],
    });

    const messages = calls[0]?.params.messages ?? [];
    expect(messages.map((entry) => entry.role)).toEqual(['user', 'assistant', 'user', 'assistant', 'user']);
    expect(messages[1]).toEqual({
      role: 'assistant',
      content: [{ type: 'text', text: 'Hi. What are you dressing for?' }],
    });
    expect(messages[4]).toEqual({ role: 'user', content: [{ type: 'text', text: 'Relaxed.' }] });
    const context = userBlocks(calls[0]?.params as StreamParams);
    expect(String(context[0]?.text)).toContain('<wardrobe>');
    expect(context[0]).toHaveProperty('cache_control');
    expect(String(context[1]?.text)).toContain('2026-12-15');
  });

  it('never sends two messages of the same role in a row', async () => {
    // Regression: an ordinary chat opens with a user turn, which used to follow the context turn
    // (also `user`) as a second user message. The API error reference lists that as a 400.
    const rolesOf = async (turns: StylistChatRequest['messages']): Promise<StreamParams['messages']> => {
      const { client, calls } = stubClient(() => jsonReply({ reply: 'Wear the shirt.', outfits: [] }));
      await stylist(client).chat({ ...CHAT_REQUEST, messages: turns });
      return calls[0]?.params.messages ?? [];
    };
    const alternates = (messages: StreamParams['messages']): boolean =>
      messages.every((entry, index) => entry.role === (index % 2 === 0 ? 'user' : 'assistant'));

    // The usual first request: one user turn. It joins the context turn, after the cache breakpoint.
    const first = await rolesOf([{ role: 'user', text: 'What should I wear today?' }]);
    expect(first).toHaveLength(1);
    const blocks = userBlocks({ messages: first } as StreamParams);
    expect(blocks.map((block) => block.type)).toEqual(['text', 'text', 'text']);
    expect(blocks[0]).toHaveProperty('cache_control');
    expect(String(blocks[0]?.text)).toContain('<wardrobe>');
    expect(blocks[2]).toEqual({ type: 'text', text: 'What should I wear today?' });

    // Runs of one role anywhere in the transcript, including ones left by a dropped blank turn.
    const messy = await rolesOf([
      { role: 'user', text: 'Hi.' },
      { role: 'user', text: 'Dinner tonight.' },
      { role: 'assistant', text: 'Smart or relaxed?' },
      { role: 'assistant', text: 'And is it cold out?' },
      { role: 'user', text: 'Relaxed.' },
      { role: 'assistant', text: '   ' },
      { role: 'user', text: 'Not cold.' },
    ]);
    expect(messy.map((entry) => entry.role)).toEqual(['user', 'assistant', 'user']);
    expect(alternates(messy)).toBe(true);
    expect(messy[1]?.content).toEqual([
      { type: 'text', text: 'Smart or relaxed?' },
      { type: 'text', text: 'And is it cold out?' },
    ]);
    expect(messy[2]?.content).toEqual([
      { type: 'text', text: 'Relaxed.' },
      { type: 'text', text: 'Not cold.' },
    ]);
    // Nothing of the transcript is lost or reordered by the joining.
    const flat = messy.flatMap((entry) => (Array.isArray(entry.content) ? entry.content : []));
    expect(flat.slice(2).map((block) => ('text' in block ? block.text : null))).toEqual([
      'Hi.',
      'Dinner tonight.',
      'Smart or relaxed?',
      'And is it cold out?',
      'Relaxed.',
      'Not cold.',
    ]);
  });

  it('passes an abort signal that follows the caller', async () => {
    const controller = new AbortController();
    const { client, calls } = stubClient(() => jsonReply(CHECK_REPLY));
    await stylist(client).checkOutfit(
      { image: await photo(), context: null, profile: null },
      { signal: controller.signal },
    );
    const signal = calls[0]?.signal;
    expect(signal).toBeInstanceOf(AbortSignal);
    expect(signal?.aborted).toBe(false);
    controller.abort();
    expect(signal?.aborted).toBe(true);
  });
});

describe('stop reasons', () => {
  const check = async (reply: BetaMessage): Promise<unknown> => {
    const { client } = stubClient(() => reply);
    return stylist(client).checkOutfit({ image: await photo(), context: null, profile: null });
  };

  it('treats a refusal as ai_refused without reading the content', async () => {
    await expect(check(message({ stop_reason: 'refusal', content: [] }))).rejects.toBeInstanceOf(
      AiRefusedError,
    );
    // A mid-stream refusal leaves partial content behind; it could even be complete JSON.
    const partial = message({
      stop_reason: 'refusal',
      content: [text(JSON.stringify(CHECK_REPLY))],
      stop_details: {
        type: 'refusal',
        category: 'cyber',
        explanation: 'Provider text that must not leak.',
      } as BetaMessage['stop_details'],
    });
    const error: unknown = await check(partial).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(AiRefusedError);
    expect((error as AiRefusedError).category).toBe('cyber');
    expect((error as AiRefusedError).message).not.toContain('Provider text');
  });

  it('treats a reply cut off at max_tokens as ai_bad_output, even if what arrived parses', async () => {
    const error: unknown = await check(
      message({ stop_reason: 'max_tokens', content: [text(JSON.stringify(CHECK_REPLY))] }),
    ).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(AiBadOutputError);
    expect((error as AiBadOutputError).reason).toBe('truncated');
    await expect(check(message({ stop_reason: 'model_context_window_exceeded' }))).rejects.toMatchObject({
      reason: 'truncated',
    });
  });

  it('treats any other abnormal stop as ai_bad_output', async () => {
    for (const stop_reason of ['tool_use', 'pause_turn', 'compaction', null] as const) {
      await expect(
        check(message({ stop_reason, content: [text(JSON.stringify(CHECK_REPLY))] })),
      ).rejects.toMatchObject({
        name: 'AiBadOutputError',
        reason: 'unexpected_stop',
      });
    }
  });

  it('accepts a normal end of turn', async () => {
    await expect(check(jsonReply(CHECK_REPLY))).resolves.toMatchObject({ score: 80, verdict: 'yes' });
  });
});

describe('reading the reply', () => {
  it('ignores thinking blocks and reads the text block', () => {
    const thinking = { type: 'thinking', thinking: '', signature: 'sig' } as BetaMessage['content'][number];
    expect(readJsonReply(message({ content: [thinking, text('{"a":1}')] }))).toEqual({ a: 1 });
  });

  it('joins a document that continues across a fallback marker', () => {
    const fallback = {
      type: 'fallback',
      from: { model: 'claude-opus-5-5' },
      to: { model: 'claude-opus-5' },
      trigger: { type: 'refusal', category: null },
    } as BetaMessage['content'][number];
    expect(
      readJsonReply(
        message({ content: [text('{"reply":"Wear '), fallback, text('the tee.","outfits":[]}')] }),
      ),
    ).toEqual({
      reply: 'Wear the tee.',
      outfits: [],
    });
    // If the fallback model started over instead, its own text is the document.
    expect(
      readJsonReply(
        message({
          content: [text('{"reply":"Wear '), fallback, text('{"reply":"Start again.","outfits":[]}')],
        }),
      ),
    ).toEqual({
      reply: 'Start again.',
      outfits: [],
    });
  });

  it('is ai_bad_output for text that is not JSON, and for no text at all', () => {
    for (const content of [[text('Sorry, here is your answer: {')], [text('')], []]) {
      expect(() => readJsonReply(message({ content }))).toThrow(
        expect.objectContaining({ name: 'AiBadOutputError', reason: 'invalid_json' }) as unknown as Error,
      );
    }
  });
});

describe('normalisation of model output', () => {
  it('turns a loose garment analysis into a contract-valid response', async () => {
    const { client } = stubClient(() =>
      jsonReply({
        garments: [
          {
            name: 'Navy tee',
            subcategory: 'tshirt',
            colors: [{ hex: '#1b2a49', name: 'Navy' }],
            pattern: 'solid',
            material: 'cotton',
            formality: 2.2,
            warmth: 9,
            seasons: ['summer', 'summer'],
            waterproof: false,
            fit: 'regular',
            box: { left: 40, top: 30, right: 240, bottom: 180 },
            confidence: 1.3,
          },
        ],
        note: null,
      }),
    );
    const response = await stylist(client).analyzeGarments({ image: await photo(400, 300) });
    expect(response.garments).toEqual([
      {
        attributes: {
          name: 'Navy tee',
          category: 'top',
          subcategory: 'tshirt',
          colors: [{ hex: '#1B2A49', name: 'Navy' }],
          pattern: 'solid',
          material: 'cotton',
          formality: 2,
          warmth: 5,
          seasons: ['summer'],
          waterproof: false,
          fit: 'regular',
        },
        box: { x: 0.1, y: 0.1, width: 0.5, height: 0.5 },
        confidence: 1,
      },
    ]);
  });

  it('filters model outfits to request ids and wearable combinations', async () => {
    const { client } = stubClient(() =>
      jsonReply({
        outfits: [
          { name: 'Ghost', itemIds: ['tee', 'not-a-garment'], rationale: 'One real id.' },
          { name: 'Two bottoms', itemIds: ['tee', 'jeans', 'chinos'], rationale: 'Impossible.' },
          { name: 'Good', itemIds: ['shirt', 'chinos', 'made-up', 'loafers'], rationale: 'Smart and easy.' },
        ],
      }),
    );
    const response = await stylist(client).generateOutfits(GENERATE_REQUEST);
    expect(response.outfits).toEqual([
      { name: 'Good', itemIds: ['shirt', 'chinos', 'loafers'], rationale: 'Smart and easy.' },
    ]);
  });

  it('is ai_bad_output when no outfit survives', async () => {
    const { client } = stubClient(() =>
      jsonReply({ outfits: [{ name: 'Ghost', itemIds: ['x', 'y'], rationale: 'Invented.' }] }),
    );
    await expect(stylist(client).generateOutfits(GENERATE_REQUEST)).rejects.toMatchObject({
      name: 'AiBadOutputError',
      reason: 'empty',
    });
  });

  it('raises a typed error when the model says the photo shows nothing to assess', async () => {
    const image = await photo();
    const unusable = (reply: Record<string, unknown>) => stylist(stubClient(() => jsonReply(reply)).client);

    await expect(
      unusable({ ...CHECK_REPLY, photoUsable: false }).checkOutfit({ image, context: null, profile: null }),
    ).rejects.toMatchObject({
      name: 'AiUnusableInputError',
      kind: 'no_outfit',
    });
    await expect(
      unusable({ photosUsable: false }).battleOutfits({ imageA: image, imageB: image, context: null }),
    ).rejects.toMatchObject({ kind: 'no_outfit_pair' });
    await expect(unusable({ photoUsable: false }).analyzeColor({ image })).rejects.toMatchObject({
      kind: 'no_person',
    });
    await expect(
      unusable({ photoUsable: false }).adviseShop({ image, garments: [], profile: null }),
    ).rejects.toBeInstanceOf(AiUnusableInputError);
  });
});

describe('chat streaming', () => {
  const document = JSON.stringify({
    reply: 'Go with the shirt and chinos.\nLoafers finish it.',
    outfits: [
      { name: 'Dinner', itemIds: ['shirt', 'chinos', 'loafers'], rationale: 'Smart without trying.' },
      { name: 'Invented', itemIds: ['cape', 'shirt'], rationale: 'Not in the wardrobe.' },
    ],
  });
  const chunks = Array.from({ length: Math.ceil(document.length / 7) }, (_, index) =>
    document.slice(index * 7, index * 7 + 7),
  );

  it('emits the reply text as it streams and returns the validated response', async () => {
    const { client } = stubClient(() => message({ content: [text(document)] }), chunks);
    const deltas: string[] = [];
    const response = await stylist(client).chat(CHAT_REQUEST, { onDelta: (delta) => deltas.push(delta) });

    expect(deltas.length).toBeGreaterThan(1);
    expect(deltas.join('')).toBe('Go with the shirt and chinos.\nLoafers finish it.');
    // No JSON syntax leaks into what the user sees.
    expect(deltas.join('')).not.toMatch(/[{}"]|outfits/);
    expect(response).toEqual({
      reply: 'Go with the shirt and chinos.\nLoafers finish it.',
      outfits: [
        { name: 'Dinner', itemIds: ['shirt', 'chinos', 'loafers'], rationale: 'Smart without trying.' },
      ],
    });
  });

  it('works without a delta listener', async () => {
    const { client } = stubClient(() => message({ content: [text(document)] }), chunks);
    await expect(stylist(client).chat(CHAT_REQUEST)).resolves.toMatchObject({
      reply: expect.stringContaining('Loafers') as unknown,
    });
  });

  it('still fails as a refusal when the stream is declined after some text went out', async () => {
    const { client } = stubClient(
      () => message({ stop_reason: 'refusal', content: [text(document.slice(0, 30))] }),
      chunks.slice(0, 4),
    );
    const deltas: string[] = [];
    await expect(
      stylist(client).chat(CHAT_REQUEST, { onDelta: (delta) => deltas.push(delta) }),
    ).rejects.toBeInstanceOf(AiRefusedError);
    // Four chunks of seven characters: `{"reply":"Go with the shirt `.
    expect(deltas.join('')).toBe('Go with the shirt ');
  });
});

describe('SDK errors', () => {
  const failing = (error: unknown) =>
    stylist(
      stubClient(() => {
        throw error;
      }).client,
    ).generateOutfits(GENERATE_REQUEST);

  const body = (type: string) => ({
    type: 'error',
    error: { type, message: 'PROVIDER MESSAGE with prompt fragments' },
  });
  const headers = (entries: Record<string, string> = {}) =>
    new Headers({ 'request-id': 'req_123', ...entries });

  it('maps a rate limit to ai_unavailable with the provider Retry-After', async () => {
    const error = Anthropic.APIError.generate(
      429,
      body('rate_limit_error'),
      'rate limited',
      headers({ 'retry-after': '12' }),
    );
    expect(error).toBeInstanceOf(Anthropic.RateLimitError);
    await expect(failing(error)).rejects.toMatchObject({
      name: 'AiUnavailableError',
      reason: 'rate_limited',
      retryAfterSeconds: 12,
    });
  });

  it('maps an overload to ai_unavailable', async () => {
    const error = Anthropic.APIError.generate(529, body('overloaded_error'), 'overloaded', headers());
    expect(error).toBeInstanceOf(Anthropic.OverloadedError);
    await expect(failing(error)).rejects.toMatchObject({ reason: 'overloaded', retryAfterSeconds: null });
  });

  it('checks subclasses before their bases', () => {
    const cases: [status: number, type: string, reason: string][] = [
      [401, 'authentication_error', 'credentials'],
      [403, 'permission_error', 'credentials'],
      [402, 'billing_error', 'credentials'],
      [404, 'not_found_error', 'configuration'],
      [500, 'api_error', 'upstream_error'],
      [503, 'api_error', 'upstream_error'],
      [504, 'timeout_error', 'upstream_error'],
    ];
    for (const [status, type, reason] of cases) {
      expect(mapSdkError(Anthropic.APIError.generate(status, body(type), 'x', headers()))).toMatchObject({
        name: 'AiUnavailableError',
        reason,
      });
    }
    expect(mapSdkError(new Anthropic.APIConnectionTimeoutError())).toMatchObject({ reason: 'timeout' });
    expect(mapSdkError(new Anthropic.APIConnectionError({ message: 'socket hang up' }))).toMatchObject({
      reason: 'connection',
    });
    expect(mapSdkError(new Anthropic.CredentialsError('no credentials found'))).toMatchObject({
      reason: 'credentials',
    });
  });

  it('classifies errors delivered inside a stream by their type, since they carry no status', () => {
    const inStream = (type: string) =>
      new Anthropic.APIError(undefined, body(type), 'stream error', undefined, type as never);
    expect(mapSdkError(inStream('overloaded_error'))).toMatchObject({ reason: 'overloaded' });
    expect(mapSdkError(inStream('rate_limit_error'))).toMatchObject({ reason: 'rate_limited' });
    expect(mapSdkError(inStream('api_error'))).toMatchObject({ reason: 'upstream_error' });
    expect(mapSdkError(inStream('invalid_request_error'))).toBeInstanceOf(AiRequestError);
  });

  it('reports a request the API rejects as an internal error, without the provider message', async () => {
    const error = Anthropic.APIError.generate(400, body('invalid_request_error'), 'bad request', headers());
    const mapped: unknown = await failing(error).catch((caught: unknown) => caught);
    expect(mapped).toBeInstanceOf(AiRequestError);
    expect((mapped as AiRequestError).detail).toBe('upstream_400_invalid_request_error_req_123');
    expect(
      JSON.stringify({ ...(mapped as AiRequestError), message: (mapped as AiRequestError).message }),
    ).not.toContain('PROVIDER MESSAGE');
  });

  it('tells a client disconnect from the server deadline', () => {
    const aborted = AbortSignal.abort();
    const live = new AbortController().signal;
    expect(mapSdkError(new Anthropic.APIUserAbortError(), { caller: aborted, deadline: live })).toMatchObject(
      { reason: 'aborted' },
    );
    expect(mapSdkError(new Anthropic.APIUserAbortError(), { caller: live, deadline: aborted })).toMatchObject(
      { reason: 'timeout' },
    );
    expect(mapSdkError(new Anthropic.APIUserAbortError(), { deadline: aborted })).toMatchObject({
      reason: 'timeout',
    });
  });

  it('gives up at the deadline and reports a timeout', async () => {
    const { client } = stubClient(
      (call) =>
        new Promise<BetaMessage>((_, reject) => {
          call.signal?.addEventListener('abort', () => reject(new Anthropic.APIUserAbortError()));
        }),
    );
    await expect(stylist(client, { deadlineMs: 20 }).generateOutfits(GENERATE_REQUEST)).rejects.toMatchObject(
      {
        name: 'AiUnavailableError',
        reason: 'timeout',
      },
    );
  });

  it('leaves errors it does not know alone', () => {
    const unknown = new TypeError('a bug');
    expect(mapSdkError(unknown)).toBe(unknown);
    expect(mapSdkError('a string')).toBe('a string');
  });

  it('treats an SDK error that is neither an API nor a connection error as a broken stream', () => {
    const mapped = mapSdkError(new Anthropic.AnthropicError('stream ended without producing a Message'));
    expect(mapped).toMatchObject({ name: 'AiUnavailableError', reason: 'stream_interrupted' });
    // Missing credentials are an SDK error of the same family and keep their own reason.
    expect(mapSdkError(new Anthropic.CredentialsError('no key'))).toMatchObject({ reason: 'credentials' });
  });

  it('never copies an SDK message into what it throws', () => {
    const samples = [
      Anthropic.APIError.generate(429, body('rate_limit_error'), 'x', headers()),
      Anthropic.APIError.generate(401, body('authentication_error'), 'x', headers()),
      Anthropic.APIError.generate(400, body('invalid_request_error'), 'x', headers()),
      Anthropic.APIError.generate(500, body('api_error'), 'x', headers()),
    ];
    for (const sample of samples) {
      const mapped = mapSdkError(sample);
      expect(mapped).toBeInstanceOf(Error);
      const visible = mapped instanceof Error ? `${mapped.message} ${JSON.stringify(mapped)}` : '';
      expect(visible).not.toContain('PROVIDER MESSAGE');
    }
    expect(mapSdkError(samples[0])).toBeInstanceOf(AiUnavailableError);
  });
});

describe('usage records', () => {
  it('reports one record per completed call, with counts and no content', async () => {
    const records: AiUsageRecord[] = [];
    let time = 1000;
    const { client } = stubClient(() => {
      time += 250;
      return message({
        model: 'claude-opus-5',
        content: [text(JSON.stringify(CHECK_REPLY))],
        usage: {
          ...USAGE,
          iterations: [{ type: 'fallback_message' }] as unknown as BetaMessage['usage']['iterations'],
        },
      });
    });
    await stylist(client, { now: () => time, onUsage: (record) => records.push(record) }).checkOutfit({
      image: await photo(),
      context: null,
      profile: null,
    });
    expect(records).toEqual([
      {
        event: 'ai_call',
        task: 'checkOutfit',
        model: 'claude-opus-5',
        stopReason: 'end_turn',
        durationMs: 250,
        inputTokens: 120,
        outputTokens: 60,
        cacheReadTokens: 900,
        cacheWriteTokens: 40,
        fallback: true,
      },
    ]);
  });

  it('does not fail a call because the usage sink throws', async () => {
    const { client } = stubClient(() => jsonReply(CHECK_REPLY));
    const ai = stylist(client, {
      onUsage: () => {
        throw new Error('log pipe closed');
      },
    });
    await expect(
      ai.checkOutfit({ image: await photo(), context: null, profile: null }),
    ).resolves.toMatchObject({
      verdict: 'yes',
    });
  });

  it('still reports usage for a refused call', async () => {
    const records: AiUsageRecord[] = [];
    const { client } = stubClient(() => message({ stop_reason: 'refusal' }));
    await expect(
      stylist(client, { onUsage: (record) => records.push(record) }).checkOutfit({
        image: await photo(),
        context: null,
        profile: null,
      }),
    ).rejects.toBeInstanceOf(AiRefusedError);
    expect(records).toMatchObject([{ stopReason: 'refusal', fallback: false }]);
  });
});

describe('through the real SDK client, with a local fetch instead of the network', () => {
  interface Captured {
    url: string;
    headers: Headers;
    body: Record<string, unknown>;
  }

  const sse = (events: Record<string, unknown>[]): string =>
    events.map((event) => `event: ${String(event.type)}\ndata: ${JSON.stringify(event)}\n\n`).join('');

  /** The event stream the Messages API sends for a text reply delivered in `pieces`. */
  function replyStream(pieces: readonly string[], stopReason = 'end_turn'): string {
    return sse([
      {
        type: 'message_start',
        message: {
          id: 'msg_wire',
          type: 'message',
          role: 'assistant',
          model: DEFAULT_MODEL,
          content: [],
          stop_reason: null,
          stop_sequence: null,
          usage: { input_tokens: 10, output_tokens: 0 },
        },
      },
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
      ...pieces.map((piece) => ({
        type: 'content_block_delta',
        index: 0,
        delta: { type: 'text_delta', text: piece },
      })),
      { type: 'content_block_stop', index: 0 },
      {
        type: 'message_delta',
        delta: { stop_reason: stopReason, stop_sequence: null },
        usage: { output_tokens: 20 },
      },
      { type: 'message_stop' },
    ]);
  }

  function sdkClient(respond: () => Response): { client: Anthropic; captured: Captured[] } {
    const captured: Captured[] = [];
    const client = new Anthropic({
      apiKey: 'test-key-not-real',
      maxRetries: 0,
      fetch: async (input, init) => {
        captured.push({
          url: String(input instanceof Request ? input.url : input),
          headers: new Headers(init?.headers),
          body: JSON.parse(String(init?.body)) as Record<string, unknown>,
        });
        return respond();
      },
    });
    return { client, captured };
  }

  const eventStream = (body: string): Response =>
    new Response(body, { headers: { 'content-type': 'text/event-stream' } });

  it('puts the request on the wire in the shape the API expects', async () => {
    const reply = JSON.stringify({ reply: 'Wear the shirt.', outfits: [] });
    const { client, captured } = sdkClient(() =>
      eventStream(replyStream([reply.slice(0, 12), reply.slice(12)])),
    );
    const deltas: string[] = [];
    const response = await stylist(client).chat(CHAT_REQUEST, { onDelta: (delta) => deltas.push(delta) });

    expect(response).toEqual({ reply: 'Wear the shirt.', outfits: [] });
    expect(deltas.join('')).toBe('Wear the shirt.');

    expect(captured).toHaveLength(1);
    const { url, headers, body } = captured[0] as Captured;
    expect(new URL(url).pathname).toBe('/v1/messages');
    // The beta list travels as a header; the body carries the `fallbacks` parameter it unlocks.
    expect(headers.get('anthropic-beta')).toContain(FALLBACK_BETA);
    expect(body).not.toHaveProperty('betas');
    expect(body).toMatchObject({
      model: DEFAULT_MODEL,
      stream: true,
      max_tokens: MAX_OUTPUT_TOKENS,
      thinking: { type: 'adaptive' },
      fallbacks: 'default',
      output_config: { effort: TASK_EFFORT.chat, format: { type: 'json_schema' } },
    });
    for (const forbidden of ['temperature', 'top_p', 'top_k', 'tool_choice', 'tools'])
      expect(body).not.toHaveProperty(forbidden);
    // Nothing but data reaches the wire: no function or class instance was serialised into the format.
    expect(body.output_config).toEqual({ effort: TASK_EFFORT.chat, format: OUTPUT_FORMATS.chat });
  });

  it('surfaces a refusal that the stream ends with', async () => {
    const { client } = sdkClient(() => eventStream(replyStream(['{"reply":"I'], 'refusal')));
    await expect(stylist(client).chat(CHAT_REQUEST)).rejects.toBeInstanceOf(AiRefusedError);
  });

  it('maps real HTTP errors from the SDK', async () => {
    const errorResponse = (status: number, type: string, headers: Record<string, string> = {}): Response =>
      new Response(JSON.stringify({ type: 'error', error: { type, message: 'provider says no' } }), {
        status,
        headers: { 'content-type': 'application/json', ...headers },
      });

    const limited = sdkClient(() => errorResponse(429, 'rate_limit_error', { 'retry-after': '7' }));
    await expect(stylist(limited.client).generateOutfits(GENERATE_REQUEST)).rejects.toMatchObject({
      name: 'AiUnavailableError',
      reason: 'rate_limited',
      retryAfterSeconds: 7,
    });

    const overloaded = sdkClient(() => errorResponse(529, 'overloaded_error'));
    await expect(stylist(overloaded.client).generateOutfits(GENERATE_REQUEST)).rejects.toMatchObject({
      reason: 'overloaded',
    });

    const unauthorised = sdkClient(() => errorResponse(401, 'authentication_error'));
    await expect(stylist(unauthorised.client).generateOutfits(GENERATE_REQUEST)).rejects.toMatchObject({
      reason: 'credentials',
    });

    const rejected = sdkClient(() => errorResponse(400, 'invalid_request_error'));
    await expect(stylist(rejected.client).generateOutfits(GENERATE_REQUEST)).rejects.toBeInstanceOf(
      AiRequestError,
    );
  });

  it('reports a response stream that breaks off as ai_unavailable, not as an internal error', async () => {
    // Regression: these used to surface as 500 internal. The SDK raises a plain AnthropicError
    // when a stream stops before `message_stop` or the body is not an event stream at all.
    const full = replyStream(['{"reply":"Wear the shirt.","outfits":[]}']);
    const cutOffCleanly = full.slice(0, full.indexOf('event: content_block_stop'));
    const responses: Record<string, () => Response> = {
      'cut off before message_stop': () => eventStream(cutOffCleanly),
      'empty body': () => eventStream(''),
      'not an event stream': () =>
        new Response('<html>hello</html>', { headers: { 'content-type': 'text/html' } }),
      'connection lost mid-stream': () =>
        new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(new TextEncoder().encode(cutOffCleanly));
              controller.error(new TypeError('terminated'));
            },
          }),
          { headers: { 'content-type': 'text/event-stream' } },
        ),
    };
    for (const [name, respond] of Object.entries(responses)) {
      const { client } = sdkClient(respond);
      const deltas: string[] = [];
      const error: unknown = await stylist(client)
        .chat(CHAT_REQUEST, { onDelta: (delta) => deltas.push(delta) })
        .catch((caught: unknown) => caught);
      expect(error, name).toBeInstanceOf(AiUnavailableError);
      expect(describeError(error), name).toMatchObject({
        status: 503,
        body: { error: { code: 'ai_unavailable' } },
      });
    }
  });

  it('aborts the upstream request when the caller goes away', async () => {
    const controller = new AbortController();
    let upstreamSignal: AbortSignal | undefined;
    const client = new Anthropic({
      apiKey: 'test-key-not-real',
      maxRetries: 0,
      fetch: (_input, init) =>
        new Promise<Response>((_, reject) => {
          upstreamSignal = init?.signal ?? undefined;
          upstreamSignal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
        }),
    });
    const pending = stylist(client).generateOutfits(GENERATE_REQUEST, { signal: controller.signal });
    await new Promise((resolve) => setTimeout(resolve, 10));
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AiUnavailableError', reason: 'aborted' });
    expect(upstreamSignal?.aborted).toBe(true);
  });
});
