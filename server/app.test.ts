import type { Hono } from 'hono';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';

import {
  API_ROUTES,
  AnalyzeGarmentsResponseSchema,
  ApiErrorBodySchema,
  ColorAnalysisResponseSchema,
  CutoutResponseSchema,
  GenerateOutfitsResponseSchema,
  HealthResponseSchema,
  OutfitBattleResponseSchema,
  OutfitCheckResponseSchema,
  ShopAdviceResponseSchema,
  StylistChatEventSchema,
  StylistChatResponseSchema,
  type ApiErrorCode,
  type ImagePayload,
} from '../src/shared/api';
import type { ChatCallOptions } from './ai/types';
import { createApp, describeIssue, type AppDeps } from './app';
import type { AppEnv, RequestLogEntry } from './context';
import {
  AiBadOutputError,
  AiRefusedError,
  AiRequestError,
  AiUnavailableError,
  AiUnusableInputError,
} from './errors';
import {
  SAMPLE,
  WARDROBE,
  createFakeAi,
  noiseBytes,
  noisePhoto,
  payload,
  productPhoto,
  solidImage,
  testConfig,
  type FakeStylistAi,
} from './testSupport';

type App = Hono<AppEnv>;

interface Harness {
  app: App;
  ai: FakeStylistAi;
  logs: RequestLogEntry[];
}

function harness(
  options: { ai?: FakeStylistAi | null; config?: Parameters<typeof testConfig>[0]; now?: () => number } = {},
): Harness {
  const ai = options.ai === undefined ? createFakeAi() : options.ai;
  const logs: RequestLogEntry[] = [];
  const deps: AppDeps = {
    ai,
    config: testConfig(options.config),
    log: (entry) => logs.push(entry),
    ...(options.now === undefined ? {} : { now: options.now }),
  };
  return { app: createApp(deps), ai: ai ?? createFakeAi(), logs };
}

/** POST JSON. `from` simulates the socket address the request arrived from. */
function post(
  app: App,
  path: string,
  body: unknown,
  options: { headers?: Record<string, string>; from?: string } = {},
): Promise<Response> {
  const init: RequestInit = {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...options.headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  };
  const env =
    options.from === undefined ? undefined : { incoming: { socket: { remoteAddress: options.from } } };
  return Promise.resolve(app.request(path, init, env));
}

async function errorOf(response: Response): Promise<{ status: number; code: ApiErrorCode; message: string }> {
  const body = ApiErrorBodySchema.parse(await response.json());
  return { status: response.status, code: body.error.code, message: body.error.message };
}

let cachedPhoto: ImagePayload | undefined;
/** A small valid JPEG upload. */
async function photo(): Promise<ImagePayload> {
  cachedPhoto ??= payload(await solidImage({ width: 64, height: 48 }), 'image/jpeg');
  return cachedPhoto;
}

const CONTEXT = { occasion: 'everyday', weather: null, date: '2026-12-15' } as const;

const generateBody = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  garments: WARDROBE,
  context: CONTEXT,
  profile: null,
  count: 3,
  mustIncludeIds: [],
  avoidItemSets: [],
  ...overrides,
});

const chatBody = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  messages: [{ role: 'user', text: 'What should I wear today?' }],
  garments: WARDROBE,
  profile: null,
  weather: null,
  date: '2026-12-15',
  ...overrides,
});

/** A request body for every AI route, for tests that sweep all of them. */
async function aiRequests(): Promise<[path: string, body: unknown][]> {
  const image = await photo();
  return [
    [API_ROUTES.analyzeGarments, { image }],
    [API_ROUTES.generateOutfits, generateBody()],
    [API_ROUTES.outfitCheck, { image, context: null, profile: null }],
    [API_ROUTES.outfitBattle, { imageA: image, imageB: image, context: null }],
    [API_ROUTES.colorAnalysis, { image }],
    [API_ROUTES.shopAdvice, { image, garments: WARDROBE, profile: null }],
    [API_ROUTES.stylistChat, chatBody()],
  ];
}

/** Parse a `text/event-stream` body into comments and frames. */
function parseSse(text: string): { comments: string[]; frames: { event: string; data: string }[] } {
  const comments: string[] = [];
  const frames: { event: string; data: string }[] = [];
  for (const block of text.split('\n\n')) {
    if (block === '') continue;
    const lines = block.split('\n');
    if (lines.every((line) => line.startsWith(':'))) {
      comments.push(...lines.map((line) => line.slice(1).trim()));
      continue;
    }
    const field = (name: string): string =>
      lines
        .filter((line) => line.startsWith(`${name}: `))
        .map((line) => line.slice(name.length + 2))
        .join('\n');
    frames.push({ event: field('event'), data: field('data') });
  }
  return { comments, frames };
}

describe('GET /health', () => {
  it('reports AI as configured when there is a StylistAi', async () => {
    const { app } = harness();
    const response = await app.request(API_ROUTES.health);
    expect(response.status).toBe(200);
    expect(HealthResponseSchema.parse(await response.json())).toEqual({
      ok: true,
      aiConfigured: true,
      version: 'test',
    });
  });

  it('reports AI as not configured without one', async () => {
    const { app } = harness({ ai: null });
    expect(HealthResponseSchema.parse(await (await app.request(API_ROUTES.health)).json()).aiConfigured).toBe(
      false,
    );
  });

  it('needs no token even when the API does, and is not rate limited', async () => {
    const { app } = harness({ config: { apiToken: 'shared-secret', rateLimitPerMinute: 1 }, now: () => 0 });
    for (let i = 0; i < 5; i += 1) expect((await app.request(API_ROUTES.health)).status).toBe(200);
  });
});

describe('authentication', () => {
  it('is off without APP_API_TOKEN', async () => {
    const { app } = harness();
    expect((await post(app, API_ROUTES.generateOutfits, generateBody())).status).toBe(200);
  });

  it('rejects a missing or wrong token on every /v1 route with 401', async () => {
    const { app, ai } = harness({ config: { apiToken: 'shared-secret' } });
    for (const [path, body] of [
      ...(await aiRequests()),
      [API_ROUTES.cutout, { image: await photo() }] as const,
    ]) {
      const missing = await post(app, path, body);
      expect(await errorOf(missing), path).toMatchObject({ status: 401, code: 'unauthorized' });
      expect(missing.headers.get('www-authenticate')).toBe('Bearer');
    }
    for (const authorization of [
      'Bearer wrong',
      'Bearer shared-secre',
      'Bearer shared-secret-and-more',
      'Basic shared-secret',
      'shared-secret',
    ]) {
      const wrong = await post(app, API_ROUTES.generateOutfits, generateBody(), {
        headers: { authorization },
      });
      expect((await errorOf(wrong)).code, authorization).toBe('unauthorized');
    }
    expect(ai.calls).toHaveLength(0);
  });

  it('accepts the right token', async () => {
    const { app } = harness({ config: { apiToken: 'shared-secret' } });
    const response = await post(app, API_ROUTES.generateOutfits, generateBody(), {
      headers: { authorization: 'Bearer shared-secret' },
    });
    expect(response.status).toBe(200);
    const lowerCaseScheme = await post(app, API_ROUTES.generateOutfits, generateBody(), {
      headers: { authorization: 'bearer shared-secret' },
    });
    expect(lowerCaseScheme.status).toBe(200);
  });

  it('checks the token before reading the body', async () => {
    const { app } = harness({ config: { apiToken: 'shared-secret' } });
    const response = await post(app, API_ROUTES.generateOutfits, '{not json');
    expect((await errorOf(response)).code).toBe('unauthorized');
  });
});

describe('rate limiting', () => {
  function limited(config: Parameters<typeof testConfig>[0] = {}) {
    let time = 5_000_000;
    const h = harness({ config: { rateLimitPerMinute: 2, ...config }, now: () => time });
    return {
      ...h,
      advance: (ms: number) => {
        time += ms;
      },
    };
  }

  it('trips after the allowance with 429 and Retry-After, then recovers as the bucket refills', async () => {
    const { app, advance } = limited();
    const send = () => post(app, API_ROUTES.generateOutfits, generateBody(), { from: '203.0.113.5' });

    expect((await send()).status).toBe(200);
    expect((await send()).status).toBe(200);

    const refused = await send();
    expect(await errorOf(refused)).toMatchObject({ status: 429, code: 'rate_limited' });
    // Two per minute is one token every 30 seconds.
    expect(refused.headers.get('retry-after')).toBe('30');

    advance(29_000);
    const stillRefused = await send();
    expect(stillRefused.status).toBe(429);
    expect(stillRefused.headers.get('retry-after')).toBe('1');

    advance(1_000);
    expect((await send()).status).toBe(200);
    expect((await send()).status).toBe(429);
  });

  it('counts each client address separately', async () => {
    const { app } = limited({ rateLimitPerMinute: 1 });
    expect(
      (await post(app, API_ROUTES.generateOutfits, generateBody(), { from: '203.0.113.5' })).status,
    ).toBe(200);
    expect(
      (await post(app, API_ROUTES.generateOutfits, generateBody(), { from: '203.0.113.5' })).status,
    ).toBe(429);
    expect(
      (await post(app, API_ROUTES.generateOutfits, generateBody(), { from: '203.0.113.6' })).status,
    ).toBe(200);
  });

  it('keys on the verified token when one is required, wherever the request comes from', async () => {
    const { app } = limited({ rateLimitPerMinute: 1, apiToken: 'shared-secret' });
    const headers = { authorization: 'Bearer shared-secret' };
    expect(
      (await post(app, API_ROUTES.generateOutfits, generateBody(), { headers, from: '203.0.113.5' })).status,
    ).toBe(200);
    expect(
      (await post(app, API_ROUTES.generateOutfits, generateBody(), { headers, from: '203.0.113.6' })).status,
    ).toBe(429);
  });

  it('does not let a caller mint new buckets by inventing tokens when none is required', async () => {
    const { app } = limited({ rateLimitPerMinute: 1 });
    const send = (token: string) =>
      post(app, API_ROUTES.generateOutfits, generateBody(), {
        headers: { authorization: `Bearer ${token}` },
        from: '203.0.113.5',
      });
    expect((await send('one')).status).toBe(200);
    expect((await send('two')).status).toBe(429);
  });

  it('applies to the cutout route too, and to requests that fail validation', async () => {
    const { app } = limited({ rateLimitPerMinute: 1 });
    expect((await post(app, API_ROUTES.cutout, {})).status).toBe(400);
    expect((await post(app, API_ROUTES.cutout, {})).status).toBe(429);
  });

  it('uses the proxy-supplied address only when told to trust the proxy', async () => {
    const forwarded = (app: App, client: string) =>
      post(app, API_ROUTES.generateOutfits, generateBody(), {
        headers: { 'x-forwarded-for': `10.9.9.9, ${client}` },
        from: '10.0.0.1',
      });

    const trusting = limited({ rateLimitPerMinute: 1, trustProxy: true });
    expect((await forwarded(trusting.app, '198.51.100.1')).status).toBe(200);
    expect((await forwarded(trusting.app, '198.51.100.2')).status).toBe(200);
    expect((await forwarded(trusting.app, '198.51.100.1')).status).toBe(429);

    // Without trust the header is ignored: both "clients" share the socket address.
    const direct = limited({ rateLimitPerMinute: 1 });
    expect((await forwarded(direct.app, '198.51.100.1')).status).toBe(200);
    expect((await forwarded(direct.app, '198.51.100.2')).status).toBe(429);
  });

  it('can be switched off', async () => {
    const { app } = harness({ config: { rateLimitPerMinute: 0 } });
    for (let i = 0; i < 10; i += 1)
      expect((await post(app, API_ROUTES.generateOutfits, generateBody())).status).toBe(200);
  });
});

describe('body size limit', () => {
  it('rejects a declared length over the limit without reading the body', async () => {
    const { app, ai } = harness({ config: { maxBodyBytes: 2048 } });
    let pulled = false;
    // highWaterMark 0: `pull` runs only when somebody actually reads.
    const body = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          pulled = true;
          controller.enqueue(new Uint8Array(1024));
        },
      },
      { highWaterMark: 0 },
    );
    const response = await app.request(API_ROUTES.generateOutfits, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'content-length': '5000000' },
      body,
      duplex: 'half',
    } as RequestInit);
    expect(await errorOf(response)).toMatchObject({ status: 413, code: 'payload_too_large' });
    expect(pulled).toBe(false);
    expect(ai.calls).toHaveLength(0);
  });

  it('stops reading a body with no declared length as soon as it crosses the limit', async () => {
    const { app, ai } = harness({ config: { maxBodyBytes: 2048 } });
    let chunksServed = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        chunksServed += 1;
        // An endless upload: only the limit can stop it.
        controller.enqueue(
          new TextEncoder().encode('"padding padding padding padding padding padding padding padding",'),
        );
      },
    });
    const response = await app.request(API_ROUTES.generateOutfits, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body,
      duplex: 'half',
    } as RequestInit);
    expect(await errorOf(response)).toMatchObject({ status: 413, code: 'payload_too_large' });
    // It did read (there was no declared length to reject up front), and it stopped early.
    expect(chunksServed).toBeGreaterThan(1);
    expect(chunksServed).toBeLessThan(100);
    expect(ai.calls).toHaveLength(0);
  });

  it('does not trust a Content-Length that understates the body', async () => {
    const { app } = harness({ config: { maxBodyBytes: 2048 } });
    const response = await post(
      app,
      API_ROUTES.generateOutfits,
      generateBody({ padding: 'x'.repeat(10_000) }),
      {
        headers: { 'content-length': '10' },
      },
    );
    expect((await errorOf(response)).code).toBe('payload_too_large');
  });

  it('accepts a body at the limit and rejects a malformed Content-Length', async () => {
    const body = JSON.stringify(generateBody());
    const { app } = harness({ config: { maxBodyBytes: new TextEncoder().encode(body).length } });
    expect((await post(app, API_ROUTES.generateOutfits, body)).status).toBe(200);
    const malformed = await post(app, API_ROUTES.generateOutfits, body, {
      headers: { 'content-length': 'lots' },
    });
    expect(await errorOf(malformed)).toMatchObject({ status: 400, code: 'bad_request' });
  });
});

describe('request validation', () => {
  it('rejects a body that is not JSON', async () => {
    const { app } = harness();
    for (const body of ['{not json', '', 'null and void', '�￾']) {
      expect(await errorOf(await post(app, API_ROUTES.generateOutfits, body))).toEqual({
        status: 400,
        code: 'bad_request',
        message: 'Request body is not valid JSON.',
      });
    }
  });

  it('rejects bytes that are not UTF-8', async () => {
    const { app } = harness();
    const response = await app.request(API_ROUTES.generateOutfits, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: Uint8Array.from([0x7b, 0x22, 0xff, 0xfe, 0x22, 0x7d]),
    });
    expect((await errorOf(response)).message).toBe('Request body is not valid JSON.');
  });

  it('refuses a body built to be expensive to parse, without parsing it', async () => {
    // Regression: 6 MB of "[" took about a second of event-loop time in JSON.parse (and 16 MB of
    // it several seconds and hundreds of megabytes) before the schema rejected the first field.
    const { app, ai } = harness();
    const nested = `{"image":${'['.repeat(3_000_000)}${']'.repeat(3_000_000)}}`;
    const crowded = `{"messages":[${'{},'.repeat(1_000_000)}{}]}`;
    const startedAt = performance.now();
    expect(await errorOf(await post(app, API_ROUTES.cutout, nested))).toEqual({
      status: 400,
      code: 'bad_request',
      message: 'Request body is nested too deeply.',
    });
    expect(await errorOf(await post(app, API_ROUTES.stylistChat, crowded))).toEqual({
      status: 400,
      code: 'bad_request',
      message: 'Request body has too many values.',
    });
    expect(performance.now() - startedAt).toBeLessThan(1000);
    expect(ai.calls).toHaveLength(0);
  });

  it('accepts the largest wardrobe the contract allows', async () => {
    const { app, ai } = harness();
    const garments = Array.from({ length: 400 }, (_, index) => ({
      ...WARDROBE[index % WARDROBE.length],
      id: `garment-${index}`,
    }));
    const response = await post(app, API_ROUTES.stylistChat, chatBody({ garments }));
    expect(response.status).toBe(200);
    expect(ai.calls).toHaveLength(1);
  });

  it('requires a JSON content type', async () => {
    const { app, ai } = harness();
    const response = await post(app, API_ROUTES.generateOutfits, generateBody(), {
      headers: { 'content-type': 'text/plain' },
    });
    expect(await errorOf(response)).toEqual({
      status: 400,
      code: 'bad_request',
      message: 'Content-Type must be application/json.',
    });
    const withCharset = await post(app, API_ROUTES.generateOutfits, generateBody(), {
      headers: { 'content-type': 'application/json; charset=utf-8' },
    });
    expect(withCharset.status).toBe(200);
    expect(ai.calls).toHaveLength(1);
  });

  it('names the first invalid field', async () => {
    const { app } = harness();
    const cases: [body: unknown, message: string][] = [
      [{}, 'garments is missing or has the wrong type.'],
      [[], 'Request body is missing or has the wrong type.'],
      [generateBody({ count: 0 }), 'count is too small.'],
      [generateBody({ count: 7 }), 'count is too large.'],
      [generateBody({ count: 2.5 }), 'count is missing or has the wrong type.'],
      [
        generateBody({ context: { ...CONTEXT, occasion: 'gala' } }),
        'context.occasion is not an allowed value.',
      ],
      [generateBody({ context: { ...CONTEXT, date: 'tomorrow' } }), 'context.date has an invalid format.'],
      [generateBody({ mustIncludeIds: ['a', 'b', 'c', 'd', 'e'] }), 'mustIncludeIds has too many items.'],
      [
        generateBody({
          garments: [WARDROBE[0], { ...WARDROBE[1], colors: [{ hex: 'navy', name: 'Navy' }] }],
        }),
        'garments[1].colors[0].hex has an invalid format.',
      ],
      [generateBody({ garments: [{ ...WARDROBE[0], name: '' }] }), 'garments[0].name is too short.'],
    ];
    for (const [body, message] of cases) {
      expect(await errorOf(await post(app, API_ROUTES.generateOutfits, body)), message).toEqual({
        status: 400,
        code: 'bad_request',
        message,
      });
    }
  });

  it('never echoes request content, image data least of all', async () => {
    const { app } = harness();
    const base64 = 'SECRETPIXELS'.repeat(200);
    const responses = await Promise.all([
      post(app, API_ROUTES.analyzeGarments, { image: { base64, mediaType: 'image/gif' } }),
      post(app, API_ROUTES.analyzeGarments, { image: { base64: 12345, mediaType: 'image/png' } }),
      post(app, API_ROUTES.analyzeGarments, { image: { base64, mediaType: 'image/png' } }),
      post(
        app,
        API_ROUTES.stylistChat,
        chatBody({ messages: [{ role: 'user', text: 'MY PRIVATE QUESTION', extra: 1 }], date: 'x' }),
      ),
    ]);
    const bodies = await Promise.all(responses.map((response) => response.text()));
    expect(responses.map((response) => response.status)).toEqual([400, 400, 400, 400]);
    expect(JSON.parse(bodies[0] ?? '')).toMatchObject({
      error: { message: 'image.mediaType is not an allowed value.' },
    });
    expect(JSON.parse(bodies[1] ?? '')).toMatchObject({
      error: { message: 'image.base64 is missing or has the wrong type.' },
    });
    for (const body of bodies) {
      expect(body).not.toContain('SECRETPIXELS');
      expect(body).not.toContain('PRIVATE');
      expect(body).not.toContain('12345');
    }
  });

  it('rejects cross-field problems the schemas cannot express', async () => {
    const { app, ai } = harness();
    const duplicateIds = generateBody({ garments: [WARDROBE[0], WARDROBE[1], WARDROBE[0]] });
    expect((await errorOf(await post(app, API_ROUTES.generateOutfits, duplicateIds))).message).toBe(
      'garments[2].id is a duplicate.',
    );

    const unknownRequired = generateBody({ mustIncludeIds: ['tee', 'cape'] });
    expect((await errorOf(await post(app, API_ROUTES.generateOutfits, unknownRequired))).message).toBe(
      'mustIncludeIds[1] is not one of the garments.',
    );

    // No outfit can contain two bottoms, so asking for both can never be answered.
    const impossible = generateBody({ mustIncludeIds: ['jeans', 'chinos'] });
    expect((await errorOf(await post(app, API_ROUTES.generateOutfits, impossible))).message).toBe(
      'mustIncludeIds cannot be worn together in one outfit.',
    );

    const tooFew = generateBody({ garments: [WARDROBE[0]] });
    expect((await errorOf(await post(app, API_ROUTES.generateOutfits, tooFew))).message).toBe(
      'garments has too few items to build an outfit.',
    );

    const endsWithAssistant = chatBody({
      messages: [
        { role: 'user', text: 'Hi' },
        { role: 'assistant', text: 'Hello' },
      ],
    });
    expect((await errorOf(await post(app, API_ROUTES.stylistChat, endsWithAssistant))).message).toBe(
      'messages must end with a user turn.',
    );

    const blank = chatBody({ messages: [{ role: 'user', text: '   ' }] });
    expect((await errorOf(await post(app, API_ROUTES.stylistChat, blank))).message).toBe(
      'messages[0].text is empty.',
    );
    expect(ai.calls).toHaveLength(0);

    // A required id listed twice asks for nothing new and is not an error.
    expect(
      (await post(app, API_ROUTES.generateOutfits, generateBody({ mustIncludeIds: ['tee', 'tee'] }))).status,
    ).toBe(200);
  });

  it('describes every kind of issue without using zod text', () => {
    expect(describeIssue(undefined)).toBe('Request body is not valid.');
    expect(
      describeIssue({
        code: 'unrecognized_keys',
        keys: ['SECRET'],
        path: ['profile'],
        message: 'Unrecognized key: "SECRET"',
      }),
    ).toBe('profile has unknown fields.');
    expect(describeIssue({ code: 'custom', path: ['a', 0, 'b'], message: 'contains SECRET' })).toBe(
      'a[0].b is not valid.',
    );
  });
});

describe('uploads', () => {
  it('rejects bytes that are not an image, before the AI is called', async () => {
    const { app, ai } = harness();
    const garbage = payload(noiseBytes(300, 11), 'image/jpeg');
    for (const [path, body] of [
      [API_ROUTES.analyzeGarments, { image: garbage }],
      [API_ROUTES.outfitCheck, { image: garbage, context: null, profile: null }],
      [API_ROUTES.colorAnalysis, { image: garbage }],
      [API_ROUTES.shopAdvice, { image: garbage, garments: [], profile: null }],
      [API_ROUTES.cutout, { image: garbage }],
    ] as const) {
      expect(await errorOf(await post(app, path, body)), path).toEqual({
        status: 400,
        code: 'bad_request',
        message: 'image is not a JPEG, PNG or WebP image.',
      });
    }
    expect(ai.calls).toHaveLength(0);
  });

  it('rejects an image whose bytes do not match the declared media type', async () => {
    const { app, ai } = harness();
    const pngDeclaredAsJpeg: ImagePayload = {
      base64: (await solidImage({ format: 'png' })).toString('base64'),
      mediaType: 'image/jpeg',
    };
    expect(await errorOf(await post(app, API_ROUTES.analyzeGarments, { image: pngDeclaredAsJpeg }))).toEqual({
      status: 400,
      code: 'bad_request',
      message: 'image.mediaType does not match the image data.',
    });
    // The battle names which of its two images is at fault.
    const battle = await post(app, API_ROUTES.outfitBattle, {
      imageA: await photo(),
      imageB: pngDeclaredAsJpeg,
      context: null,
    });
    expect((await errorOf(battle)).message).toBe('imageB.mediaType does not match the image data.');
    expect(ai.calls).toHaveLength(0);
  });

  it('rejects base64 that does not decode', async () => {
    const { app } = harness();
    const response = await post(app, API_ROUTES.analyzeGarments, {
      image: { base64: '!!!!this is not base64!!!!', mediaType: 'image/png' },
    });
    expect((await errorOf(response)).message).toBe('image.base64 is not valid base64.');
  });

  it('hands the AI a re-encoded JPEG with the metadata gone, never the upload itself', async () => {
    const { app, ai } = harness();
    const withExif = await sharp({ create: { width: 90, height: 60, channels: 3, background: '#335577' } })
      .jpeg()
      .withMetadata({ orientation: 6 })
      .withExifMerge({
        IFD0: { ImageDescription: 'Home address 12 Secret Street' },
        IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '51/1 30/1 0/1' },
      })
      .toBuffer();
    expect(withExif.includes('Secret Street')).toBe(true);

    const response = await post(app, API_ROUTES.outfitCheck, {
      image: payload(withExif, 'image/jpeg'),
      context: null,
      profile: null,
    });
    expect(response.status).toBe(200);

    const input = ai.calls[0]?.input as {
      image: { base64: string; mediaType: string; width: number; height: number };
    };
    expect(input.image.mediaType).toBe('image/jpeg');
    expect(input.image.base64).not.toBe(withExif.toString('base64'));
    const sent = Buffer.from(input.image.base64, 'base64');
    const metadata = await sharp(sent).metadata();
    expect(metadata.exif).toBeUndefined();
    expect(metadata.orientation).toBeUndefined();
    expect(sent.includes('Secret Street')).toBe(false);
    expect(sent.includes('Exif')).toBe(false);
    // Orientation was applied to the pixels: 90 x 60 stored, 60 x 90 as seen.
    expect({ width: input.image.width, height: input.image.height }).toEqual({ width: 60, height: 90 });
  });

  it('accepts PNG and WebP uploads', async () => {
    const { app } = harness();
    for (const format of ['png', 'webp'] as const) {
      const image = payload(await solidImage({ format }), `image/${format}`);
      expect((await post(app, API_ROUTES.colorAnalysis, { image })).status, format).toBe(200);
    }
  });
});

describe('AI routes, happy path through the fake', () => {
  it('POST /v1/garments/analyze', async () => {
    const { app, ai } = harness();
    const response = await post(app, API_ROUTES.analyzeGarments, { image: await photo() });
    expect(response.status).toBe(200);
    expect(AnalyzeGarmentsResponseSchema.parse(await response.json())).toEqual(SAMPLE.analysis);
    expect(ai.calls).toMatchObject([
      { method: 'analyzeGarments', input: { image: { mediaType: 'image/jpeg', width: 64, height: 48 } } },
    ]);
  });

  it('POST /v1/outfits/generate', async () => {
    const { app, ai } = harness();
    const body = generateBody({ mustIncludeIds: ['tee'], count: 1 });
    const response = await post(app, API_ROUTES.generateOutfits, body);
    expect(response.status).toBe(200);
    expect(GenerateOutfitsResponseSchema.parse(await response.json())).toEqual(SAMPLE.outfits);
    expect(ai.calls).toMatchObject([
      { method: 'generateOutfits', input: { count: 1, mustIncludeIds: ['tee'], context: CONTEXT } },
    ]);
  });

  it('POST /v1/outfits/check', async () => {
    const { app, ai } = harness();
    const profile = {
      presentation: 'both',
      vibes: ['minimal'],
      fitPreference: 'regular',
      likedColors: ['#1b2a49'],
      avoidedColors: [],
      paletteColors: [],
    };
    const response = await post(app, API_ROUTES.outfitCheck, {
      image: await photo(),
      context: CONTEXT,
      profile,
    });
    expect(response.status).toBe(200);
    expect(OutfitCheckResponseSchema.parse(await response.json())).toEqual(SAMPLE.check);
    // The request was parsed, not just passed through: hex values arrive normalised.
    expect(ai.calls).toMatchObject([
      { method: 'checkOutfit', input: { context: CONTEXT, profile: { likedColors: ['#1B2A49'] } } },
    ]);
  });

  it('POST /v1/outfits/battle', async () => {
    const { app, ai } = harness();
    const response = await post(app, API_ROUTES.outfitBattle, {
      imageA: await photo(),
      imageB: payload(await solidImage({ width: 30, height: 50, format: 'png' }), 'image/png'),
      context: null,
    });
    expect(response.status).toBe(200);
    expect(OutfitBattleResponseSchema.parse(await response.json())).toEqual(SAMPLE.battle);
    expect(ai.calls).toMatchObject([
      {
        method: 'battleOutfits',
        input: {
          imageA: { width: 64, height: 48 },
          imageB: { width: 30, height: 50, mediaType: 'image/jpeg' },
          context: null,
        },
      },
    ]);
  });

  it('POST /v1/color/analyze', async () => {
    const { app } = harness();
    const response = await post(app, API_ROUTES.colorAnalysis, { image: await photo() });
    expect(response.status).toBe(200);
    expect(ColorAnalysisResponseSchema.parse(await response.json())).toEqual(SAMPLE.color);
  });

  it('POST /v1/shop/advise', async () => {
    const { app, ai } = harness();
    const response = await post(app, API_ROUTES.shopAdvice, {
      image: await photo(),
      garments: WARDROBE,
      profile: null,
    });
    expect(response.status).toBe(200);
    expect(ShopAdviceResponseSchema.parse(await response.json())).toEqual(SAMPLE.shop);
    expect(ai.calls[0]).toMatchObject({ method: 'adviseShop', input: { profile: null } });
  });

  it('POST /v1/stylist/chat as JSON', async () => {
    const { app, ai } = harness();
    const response = await post(app, API_ROUTES.stylistChat, chatBody());
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('application/json');
    expect(StylistChatResponseSchema.parse(await response.json())).toEqual(SAMPLE.chat);
    expect(ai.calls).toMatchObject([{ method: 'chat', input: { date: '2026-12-15' } }]);

    const explicit = await post(app, API_ROUTES.stylistChat, chatBody({ stream: false }));
    expect(explicit.headers.get('content-type')).toContain('application/json');
  });

  it('passes the request abort signal to the AI', async () => {
    let received: AbortSignal | undefined;
    const ai = createFakeAi({
      generateOutfits: async (_request, options) => {
        received = options?.signal;
        return SAMPLE.outfits;
      },
    });
    const { app } = harness({ ai });
    const controller = new AbortController();
    await app.request(API_ROUTES.generateOutfits, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(generateBody()),
      signal: controller.signal,
    });
    expect(received).toBeInstanceOf(AbortSignal);
    controller.abort();
    expect(received?.aborted).toBe(true);
  });
});

describe('sanitising what the AI returns', () => {
  const outfit = (itemIds: string[], name = 'Look') => ({ name, itemIds, rationale: 'Because it works.' });

  it('filters outfit ids to the request and drops impossible outfits', async () => {
    const ai = createFakeAi({
      generateOutfits: async () => ({
        outfits: [
          outfit(['tee', 'jeans', 'sneakers'], 'Valid'),
          outfit(['tee', 'not-in-request', 'chinos'], 'Unknown id removed'),
          outfit(['not-in-request', 'tee'], 'One valid id left'),
          outfit(['tee', 'jeans', 'chinos'], 'Two bottoms'),
          outfit(['shirt', 'jeans', 'sneakers', 'loafers'], 'Two pairs of shoes'),
          outfit(['dress', 'tee', 'sneakers'], 'One-piece plus a top'),
        ],
      }),
    });
    const { app } = harness({ ai });
    const response = await post(app, API_ROUTES.generateOutfits, generateBody({ count: 6 }));
    expect(response.status).toBe(200);
    const { outfits } = GenerateOutfitsResponseSchema.parse(await response.json());
    expect(outfits.map((entry) => [entry.name, entry.itemIds])).toEqual([
      ['Valid', ['tee', 'jeans', 'sneakers']],
      ['Unknown id removed', ['tee', 'chinos']],
    ]);
  });

  it('drops outfits with a repeated id, without the required garment, or already seen', async () => {
    const ai = createFakeAi({
      generateOutfits: async () => ({
        outfits: [
          outfit(['blazer', 'tee', 'jeans', 'tee'], 'Repeated id'),
          outfit(['tee', 'jeans', 'sneakers'], 'No blazer'),
          outfit(['jeans', 'blazer', 'tee'], 'Seen before, different order'),
          outfit(['blazer', 'shirt', 'chinos', 'loafers'], 'Keeps'),
          outfit(['chinos', 'loafers', 'shirt', 'blazer'], 'Repeats the previous one'),
          outfit(['blazer', 'dress', 'loafers'], 'Also keeps'),
        ],
      }),
    });
    const { app } = harness({ ai });
    const body = generateBody({
      count: 6,
      mustIncludeIds: ['blazer'],
      avoidItemSets: [['tee', 'jeans', 'blazer']],
    });
    const { outfits } = GenerateOutfitsResponseSchema.parse(
      await (await post(app, API_ROUTES.generateOutfits, body)).json(),
    );
    expect(outfits.map((entry) => entry.name)).toEqual(['Keeps', 'Also keeps']);
  });

  it('returns no more outfits than were asked for', async () => {
    const ai = createFakeAi({
      generateOutfits: async () => ({
        outfits: [
          outfit(['tee', 'jeans'], 'First'),
          outfit(['tee', 'chinos'], 'Second'),
          outfit(['shirt', 'jeans'], 'Third'),
        ],
      }),
    });
    const { app } = harness({ ai });
    const { outfits } = GenerateOutfitsResponseSchema.parse(
      await (await post(app, API_ROUTES.generateOutfits, generateBody({ count: 2 }))).json(),
    );
    expect(outfits.map((entry) => entry.name)).toEqual(['First', 'Second']);
  });

  it('answers ai_bad_output when no outfit is left', async () => {
    const ai = createFakeAi({
      generateOutfits: async () => ({
        outfits: [outfit(['ghost-a', 'ghost-b']), outfit(['tee', 'jeans', 'chinos'])],
      }),
    });
    const { app, logs } = harness({ ai });
    expect(await errorOf(await post(app, API_ROUTES.generateOutfits, generateBody()))).toMatchObject({
      status: 502,
      code: 'ai_bad_output',
    });
    expect(logs[0]).toMatchObject({ status: 502, error: 'ai_bad_output', detail: 'empty' });

    const none = harness({ ai: createFakeAi({ generateOutfits: async () => ({ outfits: [] }) }) });
    expect((await errorOf(await post(none.app, API_ROUTES.generateOutfits, generateBody()))).code).toBe(
      'ai_bad_output',
    );
  });

  it('keeps a chat reply and drops only its invalid cards', async () => {
    const ai = createFakeAi({
      chat: async () => ({
        reply: 'Here are two ideas.',
        outfits: [
          outfit(['tee', 'jeans'], 'Real'),
          outfit(['cape', 'tee'], 'Half invented'),
          outfit(['jeans', 'chinos'], 'Two bottoms'),
        ],
      }),
    });
    const { app } = harness({ ai });
    const response = StylistChatResponseSchema.parse(
      await (await post(app, API_ROUTES.stylistChat, chatBody())).json(),
    );
    expect(response.reply).toBe('Here are two ideas.');
    expect(response.outfits.map((entry) => entry.name)).toEqual(['Real']);
  });

  it('filters purchase advice ids to the request wardrobe', async () => {
    const ai = createFakeAi({
      adviseShop: async () => ({
        ...SAMPLE.shop,
        pairsWithIds: ['tee', 'ghost', 'jeans', 'tee'],
        duplicateIds: ['phantom', 'blazer'],
      }),
    });
    const { app } = harness({ ai });
    const response = await post(app, API_ROUTES.shopAdvice, {
      image: await photo(),
      garments: WARDROBE,
      profile: null,
    });
    expect(ShopAdviceResponseSchema.parse(await response.json())).toMatchObject({
      pairsWithIds: ['tee', 'jeans'],
      duplicateIds: ['blazer'],
    });
  });

  it('answers ai_bad_output for a result that does not fit the response schema, on every AI route', async () => {
    const broken = async (): Promise<unknown> => ({ surprise: true });
    const ai = createFakeAi({
      analyzeGarments: broken,
      generateOutfits: broken,
      checkOutfit: broken,
      battleOutfits: broken,
      analyzeColor: broken,
      adviseShop: broken,
      chat: broken,
    });
    const { app } = harness({ ai });
    for (const [path, body] of await aiRequests()) {
      expect(await errorOf(await post(app, path, body)), path).toEqual({
        status: 502,
        code: 'ai_bad_output',
        message: 'The AI returned an answer that could not be used. Try again.',
      });
    }
  });

  it('validates values, not just shapes', async () => {
    const { app } = harness({
      ai: createFakeAi({ checkOutfit: async () => ({ ...SAMPLE.check, score: 250 }) }),
    });
    const response = await post(app, API_ROUTES.outfitCheck, {
      image: await photo(),
      context: null,
      profile: null,
    });
    expect((await errorOf(response)).code).toBe('ai_bad_output');
  });
});

describe('error mapping', () => {
  const failing = (error: unknown) =>
    harness({
      ai: createFakeAi({
        generateOutfits: async () => {
          throw error;
        },
      }),
    });

  it('answers 503 ai_unavailable on every AI route when no StylistAi is configured', async () => {
    const { app } = harness({ ai: null });
    for (const [path, body] of await aiRequests()) {
      expect(await errorOf(await post(app, path, body)), path).toEqual({
        status: 503,
        code: 'ai_unavailable',
        message: 'AI features are not configured on this server.',
      });
    }
  });

  it('answers ai_unavailable without reading the upload when AI is off', async () => {
    const { app } = harness({ ai: null });
    let pulled = false;
    const body = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          pulled = true;
          controller.close();
        },
      },
      { highWaterMark: 0 },
    );
    const response = await app.request(API_ROUTES.analyzeGarments, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body,
      duplex: 'half',
    } as RequestInit);
    expect(response.status).toBe(503);
    expect(pulled).toBe(false);
  });

  it('maps a provider rate limit or overload to 503 ai_unavailable, with Retry-After when known', async () => {
    const limited = await post(
      failing(new AiUnavailableError('rate_limited', 17)).app,
      API_ROUTES.generateOutfits,
      generateBody(),
    );
    expect(await errorOf(limited)).toMatchObject({ status: 503, code: 'ai_unavailable' });
    expect(limited.headers.get('retry-after')).toBe('17');

    const overloaded = await post(
      failing(new AiUnavailableError('overloaded')).app,
      API_ROUTES.generateOutfits,
      generateBody(),
    );
    expect(await errorOf(overloaded)).toMatchObject({ status: 503, code: 'ai_unavailable' });
    expect(overloaded.headers.get('retry-after')).toBeNull();
  });

  it('maps a refusal to 422 ai_refused with a neutral message', async () => {
    const response = await post(
      failing(new AiRefusedError('cyber')).app,
      API_ROUTES.generateOutfits,
      generateBody(),
    );
    expect(await errorOf(response)).toEqual({
      status: 422,
      code: 'ai_refused',
      message: 'The AI declined this request. Try a different photo or wording.',
    });
  });

  it('maps unusable model output to 502 ai_bad_output', async () => {
    const response = await post(
      failing(new AiBadOutputError('truncated')).app,
      API_ROUTES.generateOutfits,
      generateBody(),
    );
    expect(await errorOf(response)).toMatchObject({ status: 502, code: 'ai_bad_output' });
  });

  it('maps a photo that shows nothing to assess to 422 unusable_input with a fixed message', async () => {
    const response = await post(
      failing(new AiUnusableInputError('no_outfit')).app,
      API_ROUTES.generateOutfits,
      generateBody(),
    );
    expect(await errorOf(response)).toMatchObject({
      status: 422,
      code: 'unusable_input',
      message: expect.stringMatching(/^No outfit is visible/) as unknown,
    });
  });

  it('maps everything unexpected to a generic 500 that reveals nothing', async () => {
    const secrets = [
      new Error('connect ECONNREFUSED with key sk-ant-api03-SECRET'),
      new AiRequestError('upstream_400_invalid_request_error_req_SECRET'),
      new TypeError("Cannot read properties of undefined (reading 'SECRET')"),
      'a thrown string with SECRET',
      { thrown: 'object', SECRET: true },
    ];
    for (const secret of secrets) {
      const { app, logs } = failing(secret);
      const response = await post(app, API_ROUTES.generateOutfits, generateBody());
      const text = await response.clone().text();
      expect(await errorOf(response)).toEqual({
        status: 500,
        code: 'internal',
        message: 'Something went wrong on the server.',
      });
      expect(text).not.toContain('SECRET');
      expect(text).not.toMatch(/at .*\.ts/);
      expect(logs[0]).toMatchObject({ status: 500, error: 'internal' });
    }
  });

  it('answers unknown routes and wrong methods with 404', async () => {
    const { app } = harness();
    expect(await errorOf(await app.request('/v1/nope'))).toEqual({
      status: 404,
      code: 'bad_request',
      message: 'Unknown route.',
    });
    expect((await app.request(API_ROUTES.generateOutfits)).status).toBe(404);
    expect((await post(app, API_ROUTES.health, {})).status).toBe(404);
  });
});

describe('POST /v1/stylist/chat with stream: true', () => {
  const streamingAi = (script: (options: ChatCallOptions | undefined) => Promise<unknown>) =>
    createFakeAi({ chat: async (_request, options) => script(options) });

  it('frames deltas and exactly one done event as server-sent events', async () => {
    const ai = streamingAi(async (options) => {
      options?.onDelta?.('Try the ');
      options?.onDelta?.('navy tee\nwith the jeans.');
      return {
        reply: 'Try the navy tee\nwith the jeans.',
        outfits: [{ name: 'Easy', itemIds: ['tee', 'jeans', 'ghost'], rationale: 'Simple.' }],
      };
    });
    const { app } = harness({ ai });
    const response = await post(app, API_ROUTES.stylistChat, chatBody({ stream: true }));

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/event-stream; charset=utf-8');
    expect(response.headers.get('cache-control')).toContain('no-cache');

    const text = await response.text();
    // Byte-exact framing: `event:` line, one `data:` line of JSON, blank line.
    expect(text).toContain('event: delta\ndata: {"type":"delta","text":"Try the "}\n\n');
    expect(text).toContain('event: delta\ndata: {"type":"delta","text":"navy tee\\nwith the jeans."}\n\n');
    expect(text.endsWith('\n\n')).toBe(true);

    const { comments, frames } = parseSse(text);
    expect(comments).toEqual(['open']);
    expect(frames.map((frame) => frame.event)).toEqual(['delta', 'delta', 'done']);

    const events = frames.map((frame) => StylistChatEventSchema.parse(JSON.parse(frame.data)));
    // Each frame's event name is the type of its payload.
    expect(events.map((event) => event.type)).toEqual(frames.map((frame) => frame.event));
    expect(events[2]).toEqual({
      type: 'done',
      response: {
        reply: 'Try the navy tee\nwith the jeans.',
        outfits: [{ name: 'Easy', itemIds: ['tee', 'jeans'], rationale: 'Simple.' }],
      },
    });
  });

  it('ends with exactly one terminal frame whatever the AI implementation does', async () => {
    const lateDeltas: (() => void)[] = [];
    const good = { reply: 'Wear the navy tee.', outfits: [] };
    const misbehaving: Record<string, FakeStylistAi['chat']> = {
      'throws before returning a promise': () => {
        throw new Error('sync failure');
      },
      'rejects with a string': () => Promise.reject('just a string' as unknown as Error),
      'rejects with undefined': () => Promise.reject(undefined as unknown as Error),
      'resolves with nothing': () => Promise.resolve(undefined as never),
      'resolves with text instead of a response': () => Promise.resolve('Wear the tee.' as never),
      'keeps sending deltas after it has answered': (_request, options) => {
        options?.onDelta?.('Wear ');
        lateDeltas.push(() => options?.onDelta?.('too late'));
        return Promise.resolve(good);
      },
      'sends text that looks like frames': (_request, options) => {
        options?.onDelta?.('line one\n\nevent: done\ndata: {"type":"done"}\n\n: comment\r\n\r\nevent: error');
        options?.onDelta?.('');
        return Promise.resolve(good);
      },
      'throws from inside a delta': (_request, options) => {
        options?.onDelta?.('Wear ');
        options?.onDelta?.(42 as unknown as string);
        return Promise.resolve(good);
      },
    };

    for (const [name, chat] of Object.entries(misbehaving)) {
      const { app } = harness({ ai: { ...createFakeAi(), chat } as FakeStylistAi });
      const response = await post(app, API_ROUTES.stylistChat, chatBody({ stream: true }));
      expect(response.status, name).toBe(200);
      const text = await response.text();
      for (const late of lateDeltas.splice(0)) late();

      const { frames } = parseSse(text);
      const events = frames.map((frame) => StylistChatEventSchema.parse(JSON.parse(frame.data)));
      // Every frame is a valid event named after its type, on one `data:` line.
      expect(
        events.map((event) => event.type),
        name,
      ).toEqual(frames.map((frame) => frame.event));
      const terminal = events.filter((event) => event.type !== 'delta');
      expect(terminal, name).toHaveLength(1);
      expect(events[events.length - 1], name).toBe(terminal[0]);
    }
  });

  it('ends with exactly one error frame when the AI fails after some text', async () => {
    const ai = streamingAi(async (options) => {
      options?.onDelta?.('Let me think');
      throw new AiRefusedError();
    });
    const { app, logs } = harness({ ai });
    const response = await post(app, API_ROUTES.stylistChat, chatBody({ stream: true }));
    expect(response.status).toBe(200);

    const { frames } = parseSse(await response.text());
    expect(frames.map((frame) => frame.event)).toEqual(['delta', 'error']);
    const last = StylistChatEventSchema.parse(JSON.parse(frames[1]?.data ?? ''));
    expect(last).toEqual({
      type: 'error',
      error: {
        code: 'ai_refused',
        message: 'The AI declined this request. Try a different photo or wording.',
      },
    });
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ route: API_ROUTES.stylistChat, status: 200, error: 'ai_refused' });
  });

  it.each([
    ['a provider outage', new AiUnavailableError('overloaded'), 'ai_unavailable'],
    ['unusable output', new AiBadOutputError('invalid_json'), 'ai_bad_output'],
    ['a bug', new Error('boom SECRET'), 'internal'],
  ] as const)('reports %s in-band', async (_label, error, code) => {
    const ai = streamingAi(async () => {
      throw error;
    });
    const { app } = harness({ ai });
    const text = await (await post(app, API_ROUTES.stylistChat, chatBody({ stream: true }))).text();
    const { frames } = parseSse(text);
    expect(frames).toHaveLength(1);
    expect(StylistChatEventSchema.parse(JSON.parse(frames[0]?.data ?? ''))).toMatchObject({
      type: 'error',
      error: { code },
    });
    expect(text).not.toContain('SECRET');
  });

  it('reports a schema-invalid final result as an error frame, not a done frame', async () => {
    const ai = streamingAi(async (options) => {
      options?.onDelta?.('Partial');
      return { reply: '', outfits: 'none' };
    });
    const { app } = harness({ ai });
    const { frames } = parseSse(
      await (await post(app, API_ROUTES.stylistChat, chatBody({ stream: true }))).text(),
    );
    expect(frames.map((frame) => frame.event)).toEqual(['delta', 'error']);
    expect(JSON.parse(frames[1]?.data ?? '')).toMatchObject({ error: { code: 'ai_bad_output' } });
  });

  it('answers problems found before the stream opens as ordinary JSON errors', async () => {
    const { app } = harness();
    const invalid = await post(app, API_ROUTES.stylistChat, chatBody({ stream: true, messages: [] }));
    expect(invalid.headers.get('content-type')).toContain('application/json');
    expect(await errorOf(invalid)).toMatchObject({
      status: 400,
      code: 'bad_request',
      message: 'messages has too few items.',
    });

    const noAi = harness({ ai: null });
    const unavailable = await post(noAi.app, API_ROUTES.stylistChat, chatBody({ stream: true }));
    expect(await errorOf(unavailable)).toMatchObject({ status: 503, code: 'ai_unavailable' });
  });

  it('aborts the upstream call when the client disconnects mid-stream', async () => {
    let upstream: AbortSignal | undefined;
    let settle: (() => void) | undefined;
    const finished = new Promise<void>((resolve) => {
      settle = resolve;
    });
    const ai = streamingAi(
      (options) =>
        new Promise((_, reject) => {
          upstream = options?.signal;
          options?.onDelta?.('First words');
          upstream?.addEventListener('abort', () => {
            reject(new AiUnavailableError('aborted'));
            settle?.();
          });
        }),
    );
    const { app, logs } = harness({ ai });
    const response = await post(app, API_ROUTES.stylistChat, chatBody({ stream: true }));
    const reader = response.body?.getReader();
    expect(reader).toBeDefined();
    if (reader === undefined) return;

    // Read until the first delta has arrived, then hang up.
    let received = '';
    while (!received.includes('First words')) {
      const { value, done } = await reader.read();
      if (done) break;
      received += new TextDecoder().decode(value);
    }
    expect(upstream?.aborted).toBe(false);
    await reader.cancel();
    await finished;
    expect(upstream?.aborted).toBe(true);

    // The request is still logged exactly once, as a client disconnect rather than an API error.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({
      route: API_ROUTES.stylistChat,
      status: 200,
      detail: 'client_closed',
      aborted: true,
    });
    expect(logs[0]).not.toHaveProperty('error');
  });

  it('counts a stream against the rate limit like any other request', async () => {
    const { app } = harness({ config: { rateLimitPerMinute: 1 }, now: () => 0 });
    await (await post(app, API_ROUTES.stylistChat, chatBody({ stream: true }))).text();
    expect((await post(app, API_ROUTES.stylistChat, chatBody({ stream: true }))).status).toBe(429);
  });
});

describe('POST /v1/images/cutout', () => {
  it('removes a plain background: transparent corners, opaque centre, PNG of the same size', async () => {
    const { app } = harness({ ai: null });
    const response = await post(app, API_ROUTES.cutout, {
      image: payload(await productPhoto({ width: 200, height: 160 }), 'image/png'),
    });
    expect(response.status).toBe(200);
    const body = CutoutResponseSchema.parse(await response.json());
    expect(body.applied).toBe(true);
    expect(body.image.mediaType).toBe('image/png');

    const { data, info } = await sharp(Buffer.from(body.image.base64, 'base64'))
      .raw()
      .toBuffer({ resolveWithObject: true });
    expect(info).toMatchObject({ width: 200, height: 160, channels: 4 });
    const alpha = (x: number, y: number): number | undefined => data[(y * info.width + x) * 4 + 3];
    expect([alpha(0, 0), alpha(199, 0), alpha(0, 159), alpha(199, 159)]).toEqual([0, 0, 0, 0]);
    expect(alpha(100, 80)).toBe(255);
  });

  it('returns the upload untouched with applied false for a busy background', async () => {
    const { app, logs } = harness({ ai: null });
    const image = payload(await noisePhoto(), 'image/png');
    const response = await post(app, API_ROUTES.cutout, { image });
    expect(response.status).toBe(200);
    expect(CutoutResponseSchema.parse(await response.json())).toEqual({ image, applied: false });
    expect(logs[0]).toMatchObject({ status: 200, detail: 'border_not_uniform' });
  });

  it('needs neither AI nor credentials, but does need the token when one is set', async () => {
    const { app } = harness({ ai: null, config: { apiToken: 'shared-secret' } });
    const body = { image: payload(await productPhoto(), 'image/png') };
    expect((await post(app, API_ROUTES.cutout, body)).status).toBe(401);
    expect(
      (await post(app, API_ROUTES.cutout, body, { headers: { authorization: 'Bearer shared-secret' } }))
        .status,
    ).toBe(200);
  });
});

describe('CORS', () => {
  const preflight = (app: App, origin: string) =>
    app.request(API_ROUTES.stylistChat, {
      method: 'OPTIONS',
      headers: {
        origin,
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'authorization,content-type',
      },
    });

  it('allows any origin when no allowlist is configured', async () => {
    const { app } = harness({ config: { apiToken: 'shared-secret' } });
    const response = await preflight(app, 'https://anywhere.example');
    expect(response.status).toBe(204);
    expect(response.headers.get('access-control-allow-origin')).toBe('*');
    // The preflight carries no token and must still succeed.
    expect(response.headers.get('access-control-allow-headers')).toBe('Authorization,Content-Type');
    expect(response.headers.get('access-control-allow-methods')).toContain('POST');
  });

  it('echoes only allowlisted origins', async () => {
    const { app } = harness({
      config: { corsOrigins: ['https://app.example.com', 'http://localhost:8081'] },
    });
    const allowed = await preflight(app, 'http://localhost:8081');
    expect(allowed.headers.get('access-control-allow-origin')).toBe('http://localhost:8081');
    expect(allowed.headers.get('vary')).toContain('Origin');

    const denied = await preflight(app, 'https://evil.example');
    expect(denied.headers.get('access-control-allow-origin')).toBeNull();

    const actual = await post(app, API_ROUTES.generateOutfits, generateBody(), {
      headers: { origin: 'https://app.example.com' },
    });
    expect(actual.headers.get('access-control-allow-origin')).toBe('https://app.example.com');
  });

  it('sends CORS headers on errors and exposes Retry-After, so a browser client can read both', async () => {
    const { app } = harness({
      config: { rateLimitPerMinute: 1, corsOrigins: ['https://app.example.com'] },
      now: () => 0,
    });
    const headers = { origin: 'https://app.example.com' };
    await post(app, API_ROUTES.generateOutfits, generateBody(), { headers });
    const refused = await post(app, API_ROUTES.generateOutfits, generateBody(), { headers });
    expect(refused.status).toBe(429);
    expect(refused.headers.get('access-control-allow-origin')).toBe('https://app.example.com');
    expect(refused.headers.get('access-control-expose-headers')).toContain('Retry-After');
  });
});

describe('request log', () => {
  it('writes one structured line per request', async () => {
    let time = Date.UTC(2026, 11, 15, 8, 0, 0);
    const ai = createFakeAi({
      generateOutfits: async () => {
        time += 1234;
        return SAMPLE.outfits;
      },
    });
    const { app, logs } = harness({ ai, now: () => time });
    await post(app, API_ROUTES.generateOutfits, generateBody(), { from: '203.0.113.5' });
    await app.request(API_ROUTES.health);
    await app.request('/admin/../../etc/passwd?token=SECRET');

    expect(logs).toHaveLength(3);
    expect(logs[0]).toEqual({
      event: 'request',
      time: '2026-12-15T08:00:00.000Z',
      method: 'POST',
      route: API_ROUTES.generateOutfits,
      status: 200,
      durationMs: 1234,
      client: expect.stringMatching(/^[0-9a-f]{12}$/) as unknown,
    });
    expect(logs[1]).toMatchObject({ method: 'GET', route: API_ROUTES.health, status: 200 });
    // Unknown paths are attacker-controlled text and are not logged.
    expect(logs[2]).toMatchObject({ route: 'unmatched', status: 404, error: 'bad_request' });
  });

  it('gives the same client the same hash and different clients different ones', async () => {
    const { app, logs } = harness();
    await post(app, API_ROUTES.generateOutfits, generateBody(), { from: '203.0.113.5' });
    await post(app, API_ROUTES.generateOutfits, generateBody(), { from: '203.0.113.5' });
    await post(app, API_ROUTES.generateOutfits, generateBody(), { from: '203.0.113.6' });
    expect(logs[0]?.client).toBe(logs[1]?.client);
    expect(logs[0]?.client).not.toBe(logs[2]?.client);
  });

  it('never contains tokens, addresses, image bytes, wardrobe contents or chat text', async () => {
    const token = 'shared-secret-TOKENVALUE';
    const { app, logs } = harness({ config: { apiToken: token } });
    const headers = { authorization: `Bearer ${token}` };
    const garments = WARDROBE.map((item) => ({ ...item, name: `WARDROBENAME ${item.id}` }));
    const image = await photo();

    await post(app, API_ROUTES.generateOutfits, generateBody({ garments }), {
      headers,
      from: '203.0.113.77',
    });
    await post(
      app,
      API_ROUTES.outfitCheck,
      { image, context: null, profile: null },
      { headers, from: '203.0.113.77' },
    );
    await post(
      app,
      API_ROUTES.stylistChat,
      chatBody({ garments, messages: [{ role: 'user', text: 'CHATTEXT please' }] }),
      { headers },
    );
    await (await post(app, API_ROUTES.stylistChat, chatBody({ garments, stream: true }), { headers })).text();
    await post(app, API_ROUTES.generateOutfits, generateBody({ garments }), {
      headers: { authorization: 'Bearer WRONGTOKEN' },
      from: '203.0.113.77',
    });
    await post(
      app,
      API_ROUTES.analyzeGarments,
      { image: { base64: 'BADBASE64!!!'.repeat(4), mediaType: 'image/png' } },
      { headers },
    );

    expect(logs).toHaveLength(6);
    const text = JSON.stringify(logs);
    for (const sensitive of [
      'TOKENVALUE',
      'WRONGTOKEN',
      '203.0.113.77',
      'WARDROBENAME',
      'CHATTEXT',
      'BADBASE64',
      image.base64.slice(0, 24),
    ]) {
      expect(text, sensitive).not.toContain(sensitive);
    }
    expect(logs.map((entry) => entry.status)).toEqual([200, 200, 200, 200, 401, 400]);
  });

  it('survives a log sink that throws', async () => {
    const app = createApp({
      ai: createFakeAi(),
      config: testConfig(),
      log: () => {
        throw new Error('disk full');
      },
    });
    expect((await post(app, API_ROUTES.generateOutfits, generateBody())).status).toBe(200);
  });
});
