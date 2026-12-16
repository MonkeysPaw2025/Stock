import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { toGarmentSummaries } from '@/engine';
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
} from '@/shared/api';
import type { StylistChatEvent } from '@/shared/api';

import { STUB_OUTFIT_NAMES } from './fakeModel';
import { PHOTO_COLORS, blankPhoto, garmentPhoto, personPhoto, type PhotoFile } from './photos';
import { seed } from './seed';
import { startStubServer, type StubRoute, type StubServer } from './stubServer';

const TODAY = '2026-12-15';
const ORIGIN = 'http://default.localhost:4310';

let stub: StubServer;
let garments: ReturnType<typeof toGarmentSummaries>;

beforeAll(async () => {
  stub = await startStubServer({ port: 0, corsOrigins: [ORIGIN] });
  const built = await seed('sample', { today: TODAY });
  garments = toGarmentSummaries(built.wardrobe.garments, built.wardrobe.wearLogs, TODAY);
});
afterAll(() => stub.close());
beforeEach(() => stub.reset());

const post = (route: StubRoute, body: unknown, headers: Record<string, string> = {}): Promise<Response> =>
  fetch(`${stub.url}${API_ROUTES[route]}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });

const image = (photo: PhotoFile) => ({ base64: photo.buffer.toString('base64'), mediaType: photo.mimeType });

const outfitsBody = () => ({
  garments,
  context: { occasion: 'everyday', weather: null, date: TODAY },
  profile: null,
  count: 3,
  mustIncludeIds: [],
  avoidItemSets: [],
});

const chatBody = (stream: boolean) => ({
  messages: [{ role: 'user', text: 'What should I wear tomorrow?' }],
  garments,
  profile: null,
  weather: null,
  date: TODAY,
  stream,
});

const errorCode = async (response: Response): Promise<string> =>
  ApiErrorBodySchema.parse(await response.json()).error.code;

/** Reads an event stream to its end. `gaps` are the milliseconds between the chunks as they arrived. */
async function readEvents(response: Response): Promise<{ events: StylistChatEvent[]; chunks: number }> {
  const reader = response.body?.getReader();
  if (!reader) throw new Error('no body');
  const decoder = new TextDecoder();
  let text = '';
  let chunks = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks += 1;
    text += decoder.decode(value, { stream: true });
  }
  const events = text
    .split('\n\n')
    .map((frame) => frame.split('\n').find((line) => line.startsWith('data: ')))
    .filter((line): line is string => line !== undefined)
    .map((line) => StylistChatEventSchema.parse(JSON.parse(line.slice('data: '.length))));
  return { events, chunks };
}

describe('the stub server answers every route of the contract', () => {
  it('health', async () => {
    const response = await fetch(`${stub.url}${API_ROUTES.health}`);
    expect(HealthResponseSchema.parse(await response.json())).toEqual({
      ok: true,
      aiConfigured: true,
      version: 'stub',
    });
  });

  it('generate outfits, from the ids that were sent', async () => {
    const response = await post('generateOutfits', outfitsBody());
    expect(response.status).toBe(200);
    const { outfits } = GenerateOutfitsResponseSchema.parse(await response.json());
    expect(outfits.map((outfit) => outfit.name)).toEqual(STUB_OUTFIT_NAMES.slice(0, 3));
    const sent = new Set(garments.map((garment) => garment.id));
    expect(outfits.every((outfit) => outfit.itemIds.every((id) => sent.has(id)))).toBe(true);
  });

  it('analyse garments, cutout, check, battle, colour and shop, from photos', async () => {
    const tee = await garmentPhoto({ color: PHOTO_COLORS.olive });
    const person = await personPhoto();

    const analysis = AnalyzeGarmentsResponseSchema.parse(
      await (await post('analyzeGarments', { image: image(tee) })).json(),
    );
    expect(analysis.garments[0]?.attributes.name).toBe('Olive t-shirt');

    const cutout = CutoutResponseSchema.parse(await (await post('cutout', { image: image(tee) })).json());
    expect(cutout.applied).toBe(true);
    expect(cutout.image.mediaType).toBe('image/png');
    const kept = CutoutResponseSchema.parse(
      await (await post('cutout', { image: image(await garmentPhoto({ backdrop: 'busy' })) })).json(),
    );
    expect(kept.applied).toBe(false);

    const check = OutfitCheckResponseSchema.parse(
      await (await post('outfitCheck', { image: image(person), context: null, profile: null })).json(),
    );
    expect(check.categories).toHaveLength(5);

    const battle = OutfitBattleResponseSchema.parse(
      await (
        await post('outfitBattle', {
          imageA: image(person),
          imageB: image(await personPhoto({ top: PHOTO_COLORS.green, bottom: PHOTO_COLORS.black })),
          context: null,
        })
      ).json(),
    );
    expect(battle.scoreA).toBe(check.score);

    const color = ColorAnalysisResponseSchema.parse(
      await (await post('colorAnalysis', { image: image(person) })).json(),
    );
    expect(color.season).toBe('true_autumn');

    const shop = ShopAdviceResponseSchema.parse(
      await (
        await post('shopAdvice', {
          image: image(await garmentPhoto({ shape: 'dress', color: PHOTO_COLORS.red })),
          garments,
          profile: null,
        })
      ).json(),
    );
    expect(shop).toMatchObject({ verdict: 'buy', candidate: { name: 'Red dress' } });
  });

  it('a photo with nothing usable in it is the real unusable_input answer', async () => {
    const response = await post('outfitCheck', {
      image: image(await blankPhoto()),
      context: null,
      profile: null,
    });
    expect(response.status).toBe(422);
    const body = ApiErrorBodySchema.parse(await response.json());
    expect(body.error).toEqual({
      code: 'unusable_input',
      message: 'No outfit is visible in the photo. Use a photo that shows the whole outfit.',
    });
    // Asked for by the photo, not planned through the handle, but still nothing the app did wrong.
    expect(stub.callsTo('outfitCheck')[0]).toMatchObject({
      status: 422,
      errorCode: 'unusable_input',
      planned: false,
    });
    expect(stub.unexpectedErrors()).toEqual([]);
  });

  it('chat as JSON and as a stream of several pieces', async () => {
    const json = StylistChatResponseSchema.parse(await (await post('stylistChat', chatBody(false))).json());
    expect(json.outfits).toHaveLength(2);

    stub.setChatDeltaDelay(5);
    const response = await post('stylistChat', chatBody(true));
    expect(response.headers.get('content-type')).toContain('text/event-stream');
    const { events, chunks } = await readEvents(response);
    const deltas = events.filter((event) => event.type === 'delta');
    expect(deltas.length).toBeGreaterThan(5);
    expect(chunks).toBeGreaterThan(3);
    const last = events[events.length - 1];
    expect(last).toMatchObject({ type: 'done', response: json });
    expect(deltas.map((event) => (event.type === 'delta' ? event.text : '')).join('')).toBe(json.reply);
  });
});

describe('steering the stub', () => {
  it('fails the next call with the chosen code, once', async () => {
    stub.failNext('generateOutfits', 'ai_unavailable');
    const failed = await post('generateOutfits', outfitsBody());
    expect(failed.status).toBe(503);
    expect(await errorCode(failed)).toBe('ai_unavailable');
    expect((await post('generateOutfits', outfitsBody())).status).toBe(200);
    expect(
      stub.callsTo('generateOutfits').map((call) => [call.status, call.errorCode, call.planned]),
    ).toEqual([
      [503, 'ai_unavailable', true],
      [200, null, false],
    ]);
    expect(stub.unexpectedErrors()).toEqual([]);
  });

  it.each([
    ['ai_refused', 422],
    ['ai_bad_output', 502],
    ['unusable_input', 422],
    ['internal', 500],
    ['rate_limited', 429],
    ['unauthorized', 401],
    ['payload_too_large', 413],
    ['bad_request', 400],
  ] as const)('answers %s with status %i', async (code, status) => {
    stub.failNext('colorAnalysis', code);
    const response = await post('colorAnalysis', { image: image(await personPhoto()) }, { origin: ORIGIN });
    expect(response.status).toBe(status);
    expect(await errorCode(response)).toBe(code);
    // A browser can only read an error answer that carries the CORS header.
    expect(response.headers.get('access-control-allow-origin')).toBe(ORIGIN);
  });

  it('fails several calls in a row, and refuses', async () => {
    stub.failNext('generateOutfits', 'ai_bad_output', { times: 2 });
    stub.refuseNext('stylistChat');
    expect((await post('generateOutfits', outfitsBody())).status).toBe(502);
    expect((await post('generateOutfits', outfitsBody())).status).toBe(502);
    expect((await post('generateOutfits', outfitsBody())).status).toBe(200);
    const refused = await post('stylistChat', chatBody(false));
    expect(refused.status).toBe(422);
    expect(await errorCode(refused)).toBe('ai_refused');
  });

  it('fails a chat stream in band, before any text or part of the way through', async () => {
    stub.setChatDeltaDelay(0);
    stub.failNext('stylistChat', 'ai_unavailable');
    const early = await readEvents(await post('stylistChat', chatBody(true)));
    expect(early.events).toEqual([
      { type: 'error', error: { code: 'ai_unavailable', message: expect.any(String) as string } },
    ]);

    stub.failNext('stylistChat', 'ai_bad_output', { afterDeltas: 3 });
    const late = await readEvents(await post('stylistChat', chatBody(true)));
    expect(late.events.map((event) => event.type)).toEqual(['delta', 'delta', 'delta', 'error']);
    expect(stub.callsTo('stylistChat').map((call) => [call.status, call.errorCode])).toEqual([
      [200, 'ai_unavailable'],
      [200, 'ai_bad_output'],
    ]);
    expect(stub.unexpectedErrors()).toEqual([]);
  });

  it('holds a call until it is released', async () => {
    const hold = stub.stallNext('generateOutfits');
    let settled = false;
    const pending = post('generateOutfits', outfitsBody()).then((response) => {
      settled = true;
      return response;
    });
    await hold.reached;
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(settled).toBe(false);
    expect(stub.callsTo('generateOutfits')[0]?.status).toBeNull();
    hold.release();
    expect((await pending).status).toBe(200);
  });

  it('holds a call, then fails it; and lets go by itself after a while', async () => {
    const hold = stub.stallNext('generateOutfits', { thenFail: 'rate_limited' });
    const pending = post('generateOutfits', outfitsBody());
    await hold.reached;
    hold.release();
    const response = await pending;
    expect(response.status).toBe(429);
    expect(response.headers.get('retry-after')).toBe('1');

    stub.stallNext('health', { ms: 30 });
    const startedAt = Date.now();
    expect((await fetch(`${stub.url}/health`)).status).toBe(200);
    expect(Date.now() - startedAt).toBeGreaterThanOrEqual(25);
  });

  it('holds a call, then gives it a hand-written answer', async () => {
    const hold = stub.stallNext('generateOutfits', {
      thenReply: {
        outfits: [
          { name: 'Held', itemIds: garments.slice(0, 2).map((garment) => garment.id), rationale: 'Because.' },
        ],
      },
    });
    const pending = post('generateOutfits', outfitsBody());
    await hold.reached;
    expect(stub.callsTo('generateOutfits')[0]?.status).toBeNull();
    hold.release();
    const answered = GenerateOutfitsResponseSchema.parse(await (await pending).json());
    expect(answered.outfits.map((outfit) => outfit.name)).toEqual(['Held']);
  });

  it('gives the next call a hand-written answer, which still has to pass the guards', async () => {
    stub.replyNext('generateOutfits', {
      outfits: [
        { name: 'Mine', itemIds: garments.slice(0, 2).map((garment) => garment.id), rationale: 'Because.' },
      ],
    });
    const custom = GenerateOutfitsResponseSchema.parse(
      await (await post('generateOutfits', outfitsBody())).json(),
    );
    expect(custom.outfits.map((outfit) => outfit.name)).toEqual(['Mine']);

    stub.replyNext('generateOutfits', {
      outfits: [{ name: 'Ghost', itemIds: ['nope', 'never'], rationale: 'x' }],
    });
    const broken = await post('generateOutfits', outfitsBody());
    expect(broken.status).toBe(502);
    expect(await errorCode(broken)).toBe('ai_bad_output');
  });

  it('can be a server without a model', async () => {
    stub.setAiConfigured(false);
    const health = HealthResponseSchema.parse(await (await fetch(`${stub.url}/health`)).json());
    expect(health.aiConfigured).toBe(false);
    const response = await post('generateOutfits', outfitsBody());
    expect(response.status).toBe(503);
    expect(await errorCode(response)).toBe('ai_unavailable');
    // The cutout needs no model.
    expect((await post('cutout', { image: image(await garmentPhoto()) })).status).toBe(200);
    expect(stub.unexpectedErrors()).toEqual([]);
  });

  it('records what was sent, and flags errors nobody planned', async () => {
    await post('generateOutfits', { ...outfitsBody(), garments: garments.slice(0, 1) });
    const [call] = stub.callsTo('generateOutfits');
    expect(call).toMatchObject({
      method: 'POST',
      path: '/v1/outfits/generate',
      status: 400,
      errorCode: 'bad_request',
      planned: false,
    });
    expect((call?.body as { garments: unknown[] }).garments).toHaveLength(1);
    expect(stub.unexpectedErrors()).toEqual([call]);

    await fetch(`${stub.url}/v1/nothing`);
    expect(stub.calls[1]).toMatchObject({ route: 'unmatched', status: 404 });

    stub.reset();
    expect(stub.calls).toEqual([]);
  });

  it('answers the preflight a browser sends, for the allowed origin only', async () => {
    const preflight = (origin: string): Promise<Response> =>
      fetch(`${stub.url}${API_ROUTES.generateOutfits}`, {
        method: 'OPTIONS',
        headers: {
          origin,
          'access-control-request-method': 'POST',
          'access-control-request-headers': 'content-type',
        },
      });
    expect((await preflight(ORIGIN)).headers.get('access-control-allow-origin')).toBe(ORIGIN);
    expect(
      (await preflight('http://elsewhere.example')).headers.get('access-control-allow-origin'),
    ).toBeNull();
    expect(stub.calls).toEqual([]);
  });

  it('rejects a route or a code that is not in the contract', () => {
    expect(() => stub.failNext('nope' as StubRoute, 'internal')).toThrow(/Unknown route/);
    expect(() => stub.failNext('health', 'teapot' as never)).toThrow(/Unknown error code/);
  });

  it('refuses a port that is taken', async () => {
    await expect(startStubServer({ port: stub.port })).rejects.toThrow(/already in use/);
  });
});
