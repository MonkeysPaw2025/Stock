import { afterEach, describe, expect, it, vi } from 'vitest';

import { API_ROUTES } from '@/shared/api';
import type { GenerateOutfitsRequest, StylistChatRequest } from '@/shared/api';

import { ApiError, apiErrorCodeForStatus, createApiClient, decodeStylistChatFrame } from './apiClient';
import type { ApiClientConfig, ApiFetch, ApiResponseLike } from './apiClient';

type FetchInit = Parameters<ApiFetch>[1];

const BASE_URL = 'https://stock.example';

function jsonResponse(body: unknown, status = 200): ApiResponseLike {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

function textResponse(body: string, status: number, contentType = 'text/html'): ApiResponseLike {
  return new Response(body, { status, headers: { 'content-type': contentType } });
}

/** An SSE response whose body arrives in exactly the given chunks. */
function streamResponse(chunks: string[], status = 200): ApiResponseLike {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
  return new Response(body, { status, headers: { 'content-type': 'text/event-stream; charset=utf-8' } });
}

/** Never answers; rejects like fetch does when its signal aborts. */
const hangingFetch: ApiFetch = (_url, init) =>
  new Promise((_resolve, reject) => {
    init.signal.addEventListener('abort', () =>
      reject(new DOMException('The operation was aborted.', 'AbortError')),
    );
  });

function makeClient(fetchImpl: ApiFetch, overrides: Partial<ApiClientConfig> = {}) {
  const fetchMock = vi.fn(fetchImpl);
  const client = createApiClient({
    baseUrl: BASE_URL,
    token: '',
    timeoutMs: 1000,
    fetch: fetchMock,
    streamingFetch: fetchMock,
    ...overrides,
  });
  return { client, fetchMock };
}

const GENERATE_REQUEST: GenerateOutfitsRequest = {
  garments: [],
  context: { occasion: 'everyday', weather: null, date: '2026-12-15' },
  profile: null,
  count: 3,
  mustIncludeIds: [],
  avoidItemSets: [],
};

const CHAT_REQUEST: Omit<StylistChatRequest, 'stream'> = {
  messages: [{ role: 'user', text: 'What should I wear to dinner?' }],
  garments: [],
  profile: null,
  weather: null,
  date: '2026-12-15',
};

const CHAT_RESPONSE = { reply: 'Try the navy blazer.', outfits: [] };

async function failure(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(ApiError);
    if (error instanceof ApiError) return error;
  }
  throw new Error('Expected the call to reject with an ApiError');
}

afterEach(() => {
  vi.useRealTimers();
});

describe('request building', () => {
  it('sends JSON with the bearer token and validates the answer', async () => {
    const { client, fetchMock } = makeClient(async () => jsonResponse({ outfits: [] }), {
      baseUrl: `${BASE_URL}//`,
      token: 'secret-token',
    });
    await expect(client.generateOutfits(GENERATE_REQUEST)).resolves.toEqual({ outfits: [] });

    const [url, init] = fetchMock.mock.calls[0] as [string, FetchInit];
    expect(url).toBe(`${BASE_URL}${API_ROUTES.generateOutfits}`);
    expect(init.method).toBe('POST');
    expect(init.headers).toMatchObject({
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: 'Bearer secret-token',
    });
    expect(JSON.parse(init.body ?? '')).toEqual(GENERATE_REQUEST);
  });

  it('never sends the name of the place the forecast is for', async () => {
    const weather = {
      temperatureC: 8,
      feelsLikeC: 5,
      highC: 10,
      lowC: 3,
      precipitationProbability: 70,
      precipitationMm: 4,
      windKph: 20,
      condition: 'rain' as const,
      isDay: true,
      locationName: 'Springfield, Oregon',
      fetchedAt: '2026-12-15T07:00:00.000Z',
    };
    const { client, fetchMock } = makeClient(async (url) =>
      url.endsWith(API_ROUTES.stylistChat) ? jsonResponse(CHAT_RESPONSE) : jsonResponse({ outfits: [] }),
    );
    await client.generateOutfits({ ...GENERATE_REQUEST, context: { ...GENERATE_REQUEST.context, weather } });
    await client.stylistChat({ ...CHAT_REQUEST, weather });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    for (const [, init] of fetchMock.mock.calls as [string, FetchInit][]) {
      expect(init.body).not.toContain('Springfield');
      expect(init.body).toContain('"condition":"rain"');
    }
    const [, generate] = fetchMock.mock.calls[0] as [string, FetchInit];
    expect(JSON.parse(generate.body ?? '').context.weather).toEqual({ ...weather, locationName: null });
    // The caller's own object is left as it was.
    expect(weather.locationName).toBe('Springfield, Oregon');
  });

  it('uses GET with no body or content type for health, and no Authorization without a token', async () => {
    const { client, fetchMock } = makeClient(async () =>
      jsonResponse({ ok: true, aiConfigured: false, version: '1.0.0' }),
    );
    await expect(client.health()).resolves.toEqual({ ok: true, aiConfigured: false, version: '1.0.0' });
    const [url, init] = fetchMock.mock.calls[0] as [string, FetchInit];
    expect(url).toBe(`${BASE_URL}/health`);
    expect(init.method).toBe('GET');
    expect(init.body).toBeUndefined();
    expect(init.headers).toEqual({ Accept: 'application/json' });
  });

  it('refuses a request that breaks the contract before it reaches the network', async () => {
    const { client, fetchMock } = makeClient(async () => jsonResponse({ outfits: [] }));
    const error = await failure(client.generateOutfits({ ...GENERATE_REQUEST, count: 99 }));
    expect(error).toMatchObject({ code: 'bad_request', status: null });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('error mapping', () => {
  it('rejects every call with unconfigured when there is no server URL', async () => {
    const { client, fetchMock } = makeClient(async () => jsonResponse({}), { baseUrl: '' });
    expect(client.configured).toBe(false);
    for (const call of [
      () => client.health(),
      () => client.generateOutfits(GENERATE_REQUEST),
      () => client.stylistChat(CHAT_REQUEST, { onDelta: () => undefined }),
      () => client.stylistChat(CHAT_REQUEST),
    ]) {
      expect(await failure(call())).toMatchObject({ code: 'unconfigured', status: null });
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('uses the code from a contract error body', async () => {
    const { client } = makeClient(async () =>
      jsonResponse({ error: { code: 'ai_unavailable', message: 'ANTHROPIC_API_KEY is not set' } }, 503),
    );
    const error = await failure(client.generateOutfits(GENERATE_REQUEST));
    expect(error).toMatchObject({
      code: 'ai_unavailable',
      status: 503,
      detail: 'ANTHROPIC_API_KEY is not set',
    });
    // The user-facing message is ours, not the server's internal one.
    expect(error.message).toBe('AI is not available on the server right now.');
  });

  it('tells a photo that cannot be used apart from a bad request', async () => {
    const said = 'No outfit is visible in the photo. Use a photo that shows the whole outfit.';
    const { client } = makeClient(async () =>
      jsonResponse({ error: { code: 'unusable_input', message: said } }, 422),
    );
    const error = await failure(client.generateOutfits(GENERATE_REQUEST));
    expect(error).toMatchObject({ code: 'unusable_input', status: 422, detail: said });
    expect(error.message).toBe('That photo does not show what is needed here. Try a different one.');
  });

  it('falls back to the status for bodies that are not a contract error', async () => {
    const cases: [ApiResponseLike, string][] = [
      [textResponse('<html><body>502 Bad Gateway</body></html>', 502), 'internal'],
      [textResponse('', 429, 'text/plain'), 'rate_limited'],
      [jsonResponse({ message: 'nope' }, 401), 'unauthorized'],
      [jsonResponse({ error: { code: 'made_up', message: 'x' } }, 413), 'payload_too_large'],
      [textResponse('Not Found', 404, 'text/plain'), 'bad_response'],
    ];
    for (const [response, code] of cases) {
      const { client } = makeClient(async () => response);
      const error = await failure(client.generateOutfits(GENERATE_REQUEST));
      expect(error.code).toBe(code);
      expect(error.status).toBe(response.status);
      expect(error.message.length).toBeGreaterThan(0);
    }
  });

  it('maps statuses to codes', () => {
    expect(apiErrorCodeForStatus(400)).toBe('bad_request');
    expect(apiErrorCodeForStatus(422)).toBe('bad_request');
    expect(apiErrorCodeForStatus(403)).toBe('unauthorized');
    expect(apiErrorCodeForStatus(500)).toBe('internal');
    expect(apiErrorCodeForStatus(503)).toBe('internal');
    expect(apiErrorCodeForStatus(302)).toBe('bad_response');
  });

  it('reports a 200 that is not JSON, or not the expected shape, as bad_response', async () => {
    const notJson = makeClient(async () => textResponse('<html>captive portal</html>', 200));
    expect(await failure(notJson.client.generateOutfits(GENERATE_REQUEST))).toMatchObject({
      code: 'bad_response',
      status: 200,
    });

    const wrongShape = makeClient(async () =>
      jsonResponse({ outfits: [{ name: '', itemIds: [], rationale: '' }] }),
    );
    expect(await failure(wrongShape.client.generateOutfits(GENERATE_REQUEST))).toMatchObject({
      code: 'bad_response',
      status: 200,
    });
  });

  it('reports a failed connection as network', async () => {
    const { client } = makeClient(async () => {
      throw new TypeError('Network request failed');
    });
    expect(await failure(client.generateOutfits(GENERATE_REQUEST))).toMatchObject({
      code: 'network',
      status: null,
    });
  });

  it('reports no answer within the time limit as timeout', async () => {
    vi.useFakeTimers();
    const { client } = makeClient(hangingFetch, { timeoutMs: 5000 });
    const pending = failure(client.generateOutfits(GENERATE_REQUEST));
    await vi.advanceTimersByTimeAsync(4999);
    await vi.advanceTimersByTimeAsync(1);
    expect(await pending).toMatchObject({ code: 'timeout', status: null });
  });

  it('honours a per-call time limit', async () => {
    vi.useFakeTimers();
    const { client } = makeClient(hangingFetch, { timeoutMs: 60_000 });
    const pending = failure(client.health({ timeoutMs: 100 }));
    await vi.advanceTimersByTimeAsync(100);
    expect(await pending).toMatchObject({ code: 'timeout' });
  });

  it('reports a caller abort as aborted, before and during the request', async () => {
    const { client, fetchMock } = makeClient(hangingFetch);
    const controller = new AbortController();
    const pending = failure(client.generateOutfits(GENERATE_REQUEST, { signal: controller.signal }));
    controller.abort();
    expect(await pending).toMatchObject({ code: 'aborted' });

    const already = new AbortController();
    already.abort();
    expect(await failure(client.generateOutfits(GENERATE_REQUEST, { signal: already.signal }))).toMatchObject(
      { code: 'aborted' },
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('stylistChat', () => {
  const frames = [
    'event: delta\ndata: {"type":"delta","text":"Try the "}\n\n',
    'event: delta\ndata: {"type":"delta","text":"navy blazer."}\n\n',
    `event: done\ndata: ${JSON.stringify({ type: 'done', response: CHAT_RESPONSE })}\n\n`,
  ];

  it('streams deltas in order and resolves with the final response', async () => {
    const { client, fetchMock } = makeClient(async () => streamResponse(frames));
    const deltas: string[] = [];
    await expect(client.stylistChat(CHAT_REQUEST, { onDelta: (text) => deltas.push(text) })).resolves.toEqual(
      CHAT_RESPONSE,
    );
    expect(deltas).toEqual(['Try the ', 'navy blazer.']);

    const [url, init] = fetchMock.mock.calls[0] as [string, FetchInit];
    expect(url).toBe(`${BASE_URL}${API_ROUTES.stylistChat}`);
    expect(init.headers.Accept).toContain('text/event-stream');
    expect(JSON.parse(init.body ?? '')).toMatchObject({ stream: true });
  });

  it('copes with frames split at arbitrary byte boundaries, including inside a character', async () => {
    const whole = [
      'event: delta\ndata: {"type":"delta","text":"Très élégant — "}\n\n',
      'event: delta\ndata: {"type":"delta","text":"essayez le blazer 🧥"}\n\n',
      `event: done\ndata: ${JSON.stringify({ type: 'done', response: CHAT_RESPONSE })}\n\n`,
    ].join('');
    const bytes = new TextEncoder().encode(whole);
    for (const size of [1, 3, 7, 50]) {
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          for (let offset = 0; offset < bytes.length; offset += size)
            controller.enqueue(bytes.slice(offset, offset + size));
          controller.close();
        },
      });
      const response = new Response(body, { headers: { 'content-type': 'text/event-stream' } });
      const { client } = makeClient(async () => response);
      const deltas: string[] = [];
      await expect(
        client.stylistChat(CHAT_REQUEST, { onDelta: (text) => deltas.push(text) }),
      ).resolves.toEqual(CHAT_RESPONSE);
      expect(deltas.join(''), `chunk size ${size}`).toBe('Très élégant — essayez le blazer 🧥');
    }
  });

  it('accepts frames whose data omits the type and relies on the event name', async () => {
    const { client } = makeClient(async () =>
      streamResponse([
        'event: delta\ndata: {"text":"Hi"}\n\n',
        ': ping\n\nevent: ping\ndata: {}\n\n',
        `event: done\ndata: ${JSON.stringify({ response: CHAT_RESPONSE })}\n\n`,
      ]),
    );
    const deltas: string[] = [];
    await expect(client.stylistChat(CHAT_REQUEST, { onDelta: (text) => deltas.push(text) })).resolves.toEqual(
      CHAT_RESPONSE,
    );
    expect(deltas).toEqual(['Hi']);
  });

  it('turns an error frame into an ApiError with the server code', async () => {
    const { client } = makeClient(async () =>
      streamResponse([
        frames[0] ?? '',
        'event: error\ndata: {"type":"error","error":{"code":"ai_refused","message":"refused upstream"}}\n\n',
      ]),
    );
    const deltas: string[] = [];
    const error = await failure(client.stylistChat(CHAT_REQUEST, { onDelta: (text) => deltas.push(text) }));
    expect(error).toMatchObject({ code: 'ai_refused', detail: 'refused upstream', status: 200 });
    expect(deltas).toEqual(['Try the ']);
  });

  it('reports a stream that ends without a done frame, or with a malformed one, as bad_response', async () => {
    const cutOff = makeClient(async () => streamResponse(frames.slice(0, 2)));
    expect(
      await failure(cutOff.client.stylistChat(CHAT_REQUEST, { onDelta: () => undefined })),
    ).toMatchObject({ code: 'bad_response' });

    const malformed = makeClient(async () =>
      streamResponse(['event: done\ndata: {"type":"done","response":{"reply":""}}\n\n']),
    );
    expect(
      await failure(malformed.client.stylistChat(CHAT_REQUEST, { onDelta: () => undefined })),
    ).toMatchObject({ code: 'bad_response' });

    const truncated = makeClient(async () => streamResponse(['event: done\ndata: {"type":"done","respon']));
    expect(
      await failure(truncated.client.stylistChat(CHAT_REQUEST, { onDelta: () => undefined })),
    ).toMatchObject({ code: 'bad_response' });
  });

  it('maps an HTTP error on the streaming route like any other call', async () => {
    const { client } = makeClient(async () =>
      jsonResponse({ error: { code: 'rate_limited', message: 'slow down' } }, 429),
    );
    expect(await failure(client.stylistChat(CHAT_REQUEST, { onDelta: () => undefined }))).toMatchObject({
      code: 'rate_limited',
      status: 429,
    });
  });

  it('accepts a plain JSON answer from a server that ignored the stream flag', async () => {
    const { client } = makeClient(async () => jsonResponse(CHAT_RESPONSE));
    const onDelta = vi.fn();
    await expect(client.stylistChat(CHAT_REQUEST, { onDelta })).resolves.toEqual(CHAT_RESPONSE);
    expect(onDelta).not.toHaveBeenCalled();
  });

  it('parses a buffered event stream when the runtime exposes no readable body', async () => {
    const buffered: ApiResponseLike = {
      ok: true,
      status: 200,
      headers: { get: (name) => (name.toLowerCase() === 'content-type' ? 'text/event-stream' : null) },
      text: async () => frames.join(''),
      body: null,
    };
    const { client } = makeClient(async () => buffered);
    const deltas: string[] = [];
    await expect(client.stylistChat(CHAT_REQUEST, { onDelta: (text) => deltas.push(text) })).resolves.toEqual(
      CHAT_RESPONSE,
    );
    expect(deltas).toEqual(['Try the ', 'navy blazer.']);
  });

  it('falls back to the JSON route when the runtime cannot stream or nobody listens for deltas', async () => {
    const noStreaming = makeClient(async () => jsonResponse(CHAT_RESPONSE), { streamingFetch: null });
    await expect(noStreaming.client.stylistChat(CHAT_REQUEST, { onDelta: () => undefined })).resolves.toEqual(
      CHAT_RESPONSE,
    );
    const [, init] = noStreaming.fetchMock.mock.calls[0] as [string, FetchInit];
    expect(JSON.parse(init.body ?? '')).toMatchObject({ stream: false });
    expect(init.headers.Accept).toBe('application/json');

    const noListener = makeClient(async () => jsonResponse(CHAT_RESPONSE));
    await expect(noListener.client.stylistChat(CHAT_REQUEST)).resolves.toEqual(CHAT_RESPONSE);
    expect(
      JSON.parse((noListener.fetchMock.mock.calls[0] as [string, FetchInit])[1].body ?? ''),
    ).toMatchObject({ stream: false });
  });

  it('times out a stream that goes quiet, but not one that keeps making progress', async () => {
    vi.useFakeTimers();
    const encoder = new TextEncoder();
    let push: (text: string) => void = () => undefined;
    const makeBody = (signal: AbortSignal) =>
      new ReadableStream<Uint8Array>({
        start(controller) {
          push = (text) => controller.enqueue(encoder.encode(text));
          signal.addEventListener('abort', () => controller.error(new DOMException('Aborted', 'AbortError')));
        },
      });
    const { client } = makeClient(
      async (_url, init) =>
        new Response(makeBody(init.signal), { headers: { 'content-type': 'text/event-stream' } }),
      { timeoutMs: 1000 },
    );
    const deltas: string[] = [];
    const pending = failure(client.stylistChat(CHAT_REQUEST, { onDelta: (text) => deltas.push(text) }));

    await vi.advanceTimersByTimeAsync(800);
    push(frames[0] ?? '');
    await vi.advanceTimersByTimeAsync(800);
    push(frames[1] ?? '');
    await vi.advanceTimersByTimeAsync(800);
    // 2.4 s in, well past the 1 s limit, and still alive because every chunk reset the clock.
    expect(deltas).toEqual(['Try the ', 'navy blazer.']);

    await vi.advanceTimersByTimeAsync(1000);
    expect(await pending).toMatchObject({ code: 'timeout' });
  });

  it('lets an exception from the delta handler surface unchanged', async () => {
    const { client } = makeClient(async () => streamResponse(frames));
    const boom = new Error('render failed');
    await expect(
      client.stylistChat(CHAT_REQUEST, {
        onDelta: () => {
          throw boom;
        },
      }),
    ).rejects.toBe(boom);
  });
});

describe('decodeStylistChatFrame', () => {
  it('ignores unknown events and flags broken known ones', () => {
    expect(decodeStylistChatFrame({ event: 'ping', data: '' })).toEqual({ kind: 'ignored' });
    expect(decodeStylistChatFrame({ event: 'message', data: '{"hello":1}' })).toEqual({ kind: 'ignored' });
    expect(decodeStylistChatFrame({ event: 'delta', data: 'not json' })).toEqual({ kind: 'invalid' });
    expect(decodeStylistChatFrame({ event: 'delta', data: '{"type":"delta"}' })).toEqual({ kind: 'invalid' });
    expect(decodeStylistChatFrame({ event: 'message', data: '{"type":"delta","text":"a"}' })).toEqual({
      kind: 'event',
      event: { type: 'delta', text: 'a' },
    });
  });
});
