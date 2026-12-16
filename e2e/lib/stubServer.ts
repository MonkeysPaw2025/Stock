/**
 * A stub of the AI server: the real HTTP application (`server/app.ts`, with its validation, CORS,
 * guards and event streaming) on a local port, with the fake model of `fakeModel.ts` where the
 * provider would be. The app under test cannot tell it from a real server, and every answer is
 * the same on every run.
 *
 * A flow steers it through the returned handle:
 *
 *   stub.failNext('generateOutfits', 'ai_unavailable')   the next call to that route fails
 *   stub.refuseNext('outfitCheck')                        ... with a refusal (`ai_refused`)
 *   const hold = stub.stallNext('stylistChat')            the next call hangs until hold.release()
 *   stub.replyNext('colorAnalysis', { ... })              the next call gets this model answer
 *   stub.setAiConfigured(false)                           a server without a model
 *   stub.calls                                            every request that arrived, with its body
 *
 * Failures the model layer can produce (`ai_unavailable`, `ai_refused`, `ai_bad_output`,
 * `unusable_input`, `internal`) are raised inside the fake model, so they take the real path out:
 * a JSON error body, or an in-band `error` event once a chat stream is open. The others
 * (`rate_limited`, `unauthorized`, `payload_too_large`, `bad_request`), and anything asked of the
 * two routes that never reach the model (`health`, `cutout`), are answered in front of the
 * application, as its middleware would.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { createServer } from 'node:http';

import { getRequestListener } from '@hono/node-server';

import { API_ERROR_CODES, API_ROUTES } from '@/shared/api';
import type { ApiErrorBody, ApiErrorCode, StylistChatResponse } from '@/shared/api';

import type { StylistAi } from '../../server/ai/types';
import { createApp } from '../../server/app';
import type { AppEnv, RequestLogEntry } from '../../server/context';
import {
  AiBadOutputError,
  AiRefusedError,
  AiUnavailableError,
  AiUnusableInputError,
  errorBody,
  type AiUnusableInputKind,
} from '../../server/errors';
import type { PreparedImage } from '../../server/images';
import { testConfig } from '../../server/testSupport';
import {
  replyDeltas,
  stubAnalysis,
  stubChatReply,
  stubColorAnalysis,
  stubGenerateOutfits,
  stubOutfitBattle,
  stubOutfitCheck,
  stubShopAdvice,
} from './fakeModel';
import { readPhoto, type PhotoReading } from './photoReader';
import { closeServer, listen } from './serve';
import { backgroundTimeout } from './timers';

type AppBindings = AppEnv['Bindings'];

/** A route of the contract, by its key in `API_ROUTES`. */
export type StubRoute = keyof typeof API_ROUTES;

/** One request that reached the stub (CORS preflights are not listed). */
export interface StubCall {
  route: StubRoute | 'unmatched';
  method: string;
  path: string;
  /** The parsed JSON body of a POST, otherwise `null`. Photos are in it as base64. */
  body: unknown;
  /** The status answered, or `null` while the call is still open (held by a stall, or streaming). */
  status: number | null;
  /** The error code answered, also when it went out as an `error` event of a chat stream. */
  errorCode: ApiErrorCode | null;
  /** True when the flow asked for what happened: a planned failure, stall or reply, or AI switched off. */
  planned: boolean;
}

/** Handle on a call being held by `stallNext`. */
export interface Stall {
  /** Resolves once the request has arrived and is being held: the moment to look at a loading state. */
  readonly reached: Promise<void>;
  /** Lets the held request continue. Safe to call early, twice, or never (`reset` releases it). */
  release(): void;
}

export interface FailOptions {
  /** Fail this many calls in a row. Default 1. */
  times?: number;
  /**
   * Chat only: write this many pieces of the reply first, then fail, so the stream breaks off
   * mid-answer. Default 0 (fail before any text).
   */
  afterDeltas?: number;
}

export interface StallOptions {
  /** Release by itself after this long. Default: only when `release()` or `reset()` is called. */
  ms?: number;
  /** Once released, fail with this code instead of answering. */
  thenFail?: ApiErrorCode;
  /**
   * Once released, give this answer in place of the fake model's, as `replyNext` would. For a
   * check that looks at the loading state and then needs a particular answer from the same call.
   */
  thenReply?: unknown;
}

export interface StubServerOptions {
  /** Port to listen on. `0` lets the system choose; read the handle's `port`. */
  port: number;
  /** Browser origins allowed by CORS. Empty (the default) allows any origin. */
  corsOrigins?: readonly string[];
  /** Require this bearer token on `/v1`, as `APP_API_TOKEN` does. Default: none. */
  apiToken?: string | null;
  /** Called with one line per finished request, for `--verbose`. */
  onRequest?: (line: string) => void;
}

export interface StubServer {
  readonly port: number;
  /** Base URL to build the app with: `http://127.0.0.1:<port>`. */
  readonly url: string;
  /** Every request so far, oldest first. Cleared by `reset`. */
  readonly calls: readonly StubCall[];
  /** The calls to one route. */
  callsTo(route: StubRoute): StubCall[];
  /**
   * Calls that failed without the flow having asked for it: most likely the app sent something
   * wrong. `unusable_input` is never listed: it is an answer about the photo, and the photo was the
   * flow's choice.
   */
  unexpectedErrors(): StubCall[];
  /** Makes the next call (or calls) to a route fail with an error code of the contract. */
  failNext(route: StubRoute, code: ApiErrorCode, options?: FailOptions): void;
  /** Makes the next call to a route come back as a refusal: `failNext(route, 'ai_refused')`. */
  refuseNext(route: StubRoute): void;
  /** Holds the next call to a route open. */
  stallNext(route: StubRoute, options?: StallOptions): Stall;
  /**
   * Gives the next call to a route this answer in place of the fake model's. It still passes the
   * server's guards, so an answer that breaks the contract comes out as `ai_bad_output`.
   */
  replyNext(route: StubRoute, body: unknown): void;
  /** `false` turns the stub into a server without a model: health says so, AI routes answer `ai_unavailable`. */
  setAiConfigured(value: boolean): void;
  /** Delay before every model answer, in milliseconds. Default 0. */
  setLatency(ms: number): void;
  /** Pause between the pieces of a streamed chat reply, in milliseconds. Default 30. */
  setChatDeltaDelay(ms: number): void;
  /** Back to the defaults: no plans, no recorded calls, AI configured, no latency. Releases held calls. */
  reset(): void;
  /** Stops listening and drops open connections. Safe to call twice. */
  close(): Promise<void>;
}

// ---------------------------------------------------------------------------------------------
// Plans
// ---------------------------------------------------------------------------------------------

interface Gate {
  readonly opened: Promise<void>;
  open(): void;
  readonly reached: Promise<void>;
  markReached(): void;
}

type Plan =
  | { kind: 'fail'; code: ApiErrorCode; afterDeltas: number }
  | { kind: 'stall'; gate: Gate; thenFail: ApiErrorCode | null; thenReply: { body: unknown } | null }
  | { kind: 'reply'; body: unknown };

interface Scope {
  call: StubCall;
  plan: Plan | null;
}

function createGate(): Gate {
  let open!: () => void;
  let markReached!: () => void;
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  const reached = new Promise<void>((resolve) => {
    markReached = resolve;
  });
  return { opened, open, reached, markReached };
}

/** Failures that come out of the model layer, and so are raised inside the fake model. */
const MODEL_CODES: ReadonlySet<ApiErrorCode> = new Set([
  'ai_unavailable',
  'ai_refused',
  'ai_bad_output',
  'unusable_input',
  'internal',
]);

const STATUS_FOR_CODE: Readonly<Record<ApiErrorCode, number>> = {
  bad_request: 400,
  unauthorized: 401,
  payload_too_large: 413,
  unusable_input: 422,
  rate_limited: 429,
  ai_unavailable: 503,
  ai_refused: 422,
  ai_bad_output: 502,
  internal: 500,
};

const MESSAGE_FOR_CODE: Readonly<Record<ApiErrorCode, string>> = {
  bad_request: 'Request body is not valid.',
  unauthorized: 'Missing or invalid API token.',
  payload_too_large: 'Request body is too large.',
  unusable_input: 'No clothing item is visible in the photo.',
  rate_limited: 'Too many requests.',
  ai_unavailable: 'The AI service is not available right now. Try again shortly.',
  ai_refused: 'The AI declined this request. Try a different photo or wording.',
  ai_bad_output: 'The AI returned an answer that could not be used. Try again.',
  internal: 'Something went wrong on the server.',
};

const UNUSABLE_KIND: Partial<Record<StubRoute, AiUnusableInputKind>> = {
  outfitCheck: 'no_outfit',
  outfitBattle: 'no_outfit_pair',
  colorAnalysis: 'no_person',
};

/** The error a `StylistAi` would throw for a contract error code. */
function modelError(route: StubRoute, code: ApiErrorCode): Error {
  switch (code) {
    case 'ai_refused':
      return new AiRefusedError('stub');
    case 'ai_bad_output':
      return new AiBadOutputError('invalid_json');
    case 'unusable_input':
      return new AiUnusableInputError(UNUSABLE_KIND[route] ?? 'no_garment');
    case 'ai_unavailable':
      return new AiUnavailableError('overloaded');
    default:
      return new Error(`Stub failure: ${code}`);
  }
}

const ROUTE_FOR_PATH = new Map<string, StubRoute>(
  (Object.entries(API_ROUTES) as [StubRoute, string][]).map(([route, path]) => [path, route]),
);

/** Routes whose handler never calls the model. */
const MODEL_FREE_ROUTES: ReadonlySet<StubRoute> = new Set(['health', 'cutout']);

function sleep(ms: number, signal: AbortSignal | undefined): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(done, ms);
    function done(): void {
      clearTimeout(timer);
      signal?.removeEventListener('abort', done);
      resolve();
    }
    signal?.addEventListener('abort', done, { once: true });
  });
}

/** Waits at a gate until it opens or the client goes away. */
async function hold(gate: Gate, signal: AbortSignal | undefined): Promise<void> {
  gate.markReached();
  if (signal?.aborted) return;
  await new Promise<void>((resolve) => {
    const onAbort = (): void => resolve();
    signal?.addEventListener('abort', onAbort, { once: true });
    void gate.opened.then(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    });
  });
}

// ---------------------------------------------------------------------------------------------
// The server
// ---------------------------------------------------------------------------------------------

/**
 * Starts the stub on `options.port` and resolves once it accepts requests.
 *
 * @throws Error when the port is taken.
 */
export async function startStubServer(options: StubServerOptions): Promise<StubServer> {
  const scopes = new AsyncLocalStorage<Scope>();
  const plans = new Map<StubRoute, Plan[]>();
  const gates = new Set<Gate>();
  let calls: StubCall[] = [];
  let aiConfigured = true;
  let latencyMs = 0;
  let chatDeltaDelayMs = 30;

  const takePlan = (route: StubRoute): Plan | null => plans.get(route)?.shift() ?? null;
  const queue = (route: StubRoute, plan: Plan): void => {
    if (!(route in API_ROUTES)) {
      throw new Error(`Unknown route "${String(route)}". Routes: ${Object.keys(API_ROUTES).join(', ')}.`);
    }
    plans.set(route, [...(plans.get(route) ?? []), plan]);
  };

  // --- The fake model -------------------------------------------------------------------------

  const read = (image: PreparedImage): Promise<PhotoReading> =>
    readPhoto(Buffer.from(image.base64, 'base64'));

  /** Acts out the plan for the current request, if any, then produces the answer. */
  const answer = async (
    route: StubRoute,
    signal: AbortSignal | undefined,
    produce: () => Promise<unknown> | unknown,
  ): Promise<unknown> => {
    const plan = scopes.getStore()?.plan ?? null;
    if (plan?.kind === 'stall') {
      await hold(plan.gate, signal);
      if (plan.thenFail !== null) throw modelError(route, plan.thenFail);
    }
    await sleep(latencyMs, signal);
    if (signal?.aborted) throw new AiUnavailableError('aborted');
    if (plan?.kind === 'fail') throw modelError(route, plan.code);
    if (plan?.kind === 'reply') return plan.body;
    if (plan?.kind === 'stall' && plan.thenReply !== null) return plan.thenReply.body;
    return produce();
  };

  const model = {
    analyzeGarments: (input, callOptions) =>
      answer('analyzeGarments', callOptions?.signal, async () => stubAnalysis(await read(input.image))),
    generateOutfits: (request, callOptions) =>
      answer('generateOutfits', callOptions?.signal, () => stubGenerateOutfits(request)),
    checkOutfit: (input, callOptions) =>
      answer('outfitCheck', callOptions?.signal, async () => stubOutfitCheck(await read(input.image))),
    battleOutfits: (input, callOptions) =>
      answer('outfitBattle', callOptions?.signal, async () =>
        stubOutfitBattle(await read(input.imageA), await read(input.imageB)),
      ),
    analyzeColor: (input, callOptions) =>
      answer('colorAnalysis', callOptions?.signal, async () => stubColorAnalysis(await read(input.image))),
    adviseShop: (input, callOptions) =>
      answer('shopAdvice', callOptions?.signal, async () =>
        stubShopAdvice(await read(input.image), input.garments),
      ),
    chat: async (request, callOptions) => {
      const plan = scopes.getStore()?.plan ?? null;
      const signal = callOptions?.signal;
      // A failure "after some text" is acted out between the pieces of the reply, not before it.
      const midStream = plan?.kind === 'fail' && plan.afterDeltas > 0 ? plan : null;
      const response = (
        midStream ? stubChatReply(request) : await answer('stylistChat', signal, () => stubChatReply(request))
      ) as StylistChatResponse;
      const onDelta = callOptions?.onDelta;
      if (onDelta && typeof response?.reply === 'string') {
        for (const [index, delta] of replyDeltas(response.reply).entries()) {
          if (midStream && index >= midStream.afterDeltas) break;
          if (signal?.aborted) throw new AiUnavailableError('aborted');
          onDelta(delta);
          await sleep(chatDeltaDelayMs, signal);
        }
      }
      if (midStream) throw modelError('stylistChat', midStream.code);
      return response;
    },
  } as StylistAi;

  // --- The real application, with and without a model ------------------------------------------

  const log = (entry: RequestLogEntry): void => {
    const scope = scopes.getStore();
    // Requests the stub makes of the application itself (see `corsHeaders`) have no scope.
    if (!scope) return;
    scope.call.status = entry.status;
    scope.call.errorCode = entry.error ?? null;
    options.onRequest?.(
      `${entry.method} ${entry.route} ${entry.status}${entry.error ? ` ${entry.error}` : ''}${entry.aborted ? ' (client went away)' : ''}`,
    );
  };
  const config = testConfig({
    port: options.port,
    corsOrigins: [...(options.corsOrigins ?? [])],
    apiToken: options.apiToken ?? null,
    version: 'stub',
  });
  const withModel = createApp({ ai: model, config, log });
  const withoutModel = createApp({
    ai: null,
    config: { ...config, ai: { ...config.ai, enabled: false, credentialSource: 'none' } },
    log,
  });
  const application = (): typeof withModel => (aiConfigured ? withModel : withoutModel);

  /** The CORS headers the real application gives this caller, for answers made in front of it. */
  const corsHeaders = async (request: Request): Promise<Headers> => {
    const headers = new Headers();
    const origin = request.headers.get('origin');
    if (origin === null) return headers;
    const probe = await withModel.fetch(
      new Request(new URL(API_ROUTES.health, request.url), { headers: { origin } }),
    );
    probe.headers.forEach((value, name) => {
      if (name.startsWith('access-control-') || name === 'vary') headers.set(name, value);
    });
    return headers;
  };

  const direct = async (
    request: Request,
    call: StubCall,
    status: number,
    body: unknown,
  ): Promise<Response> => {
    const headers = await corsHeaders(request);
    headers.set('content-type', 'application/json; charset=UTF-8');
    if (status === 429) headers.set('retry-after', '1');
    call.status = status;
    const code = (body as Partial<ApiErrorBody> | null)?.error?.code;
    call.errorCode = status >= 400 && code !== undefined ? code : null;
    options.onRequest?.(
      `${call.method} ${call.path} ${status}${call.errorCode ? ` ${call.errorCode}` : ''} (planned)`,
    );
    return new Response(JSON.stringify(body), { status, headers });
  };

  const handle = async (request: Request, env: AppBindings): Promise<Response> => {
    if (request.method === 'OPTIONS') return application().fetch(request, env);

    const path = new URL(request.url).pathname;
    const route = ROUTE_FOR_PATH.get(path) ?? 'unmatched';
    const modelRuns = route !== 'unmatched' && !MODEL_FREE_ROUTES.has(route) && aiConfigured;
    const call: StubCall = {
      route,
      method: request.method,
      path,
      body: null,
      status: null,
      errorCode: null,
      planned: route !== 'unmatched' && !MODEL_FREE_ROUTES.has(route) && !aiConfigured,
    };
    if (request.method === 'POST')
      call.body = await request
        .clone()
        .json()
        .catch(() => null);
    calls.push(call);

    let plan = route === 'unmatched' ? null : takePlan(route);
    if (plan !== null) call.planned = true;

    // Act the plan out here when the fake model will not get to (see the file header).
    const failure = plan?.kind === 'fail' ? plan.code : plan?.kind === 'stall' ? plan.thenFail : null;
    const inModel = modelRuns && (failure === null || MODEL_CODES.has(failure));
    if (plan !== null && !inModel) {
      if (plan.kind === 'stall') await hold(plan.gate, request.signal);
      if (failure !== null) {
        return direct(request, call, STATUS_FOR_CODE[failure], errorBody(failure, MESSAGE_FOR_CODE[failure]));
      }
      if (plan.kind === 'reply') return direct(request, call, 200, plan.body);
      plan = null;
    }

    return scopes.run({ call, plan }, () => application().fetch(request, env));
  };

  const server = createServer(
    // The global Request and Response stay as they are: this process is also the test runner.
    getRequestListener((request, env) => handle(request, env as AppBindings), {
      overrideGlobalObjects: false,
    }),
  );
  const port = await listen(server, options.port);

  const releaseAll = (): void => {
    for (const gate of gates) gate.open();
    gates.clear();
  };

  return {
    port,
    url: `http://127.0.0.1:${port}`,
    get calls() {
      return calls;
    },
    callsTo: (route) => calls.filter((call) => call.route === route),
    unexpectedErrors: () =>
      calls.filter(
        (call) =>
          !call.planned &&
          call.errorCode !== 'unusable_input' &&
          (call.errorCode !== null || (call.status !== null && call.status >= 400)),
      ),
    failNext(route, code, failOptions = {}) {
      if (!API_ERROR_CODES.includes(code)) {
        throw new Error(`Unknown error code "${String(code)}". Codes: ${API_ERROR_CODES.join(', ')}.`);
      }
      const times = failOptions.times ?? 1;
      for (let count = 0; count < times; count += 1) {
        queue(route, { kind: 'fail', code, afterDeltas: failOptions.afterDeltas ?? 0 });
      }
    },
    refuseNext(route) {
      queue(route, { kind: 'fail', code: 'ai_refused', afterDeltas: 0 });
    },
    stallNext(route, stallOptions = {}) {
      const gate = createGate();
      gates.add(gate);
      queue(route, {
        kind: 'stall',
        gate,
        thenFail: stallOptions.thenFail ?? null,
        thenReply: 'thenReply' in stallOptions ? { body: stallOptions.thenReply } : null,
      });
      if (stallOptions.ms !== undefined) {
        const { ms } = stallOptions;
        void gate.reached.then(() => backgroundTimeout(() => gate.open(), ms));
      }
      return { reached: gate.reached, release: () => gate.open() };
    },
    replyNext(route, body) {
      queue(route, { kind: 'reply', body });
    },
    setAiConfigured(value) {
      aiConfigured = value;
    },
    setLatency(ms) {
      latencyMs = Math.max(0, ms);
    },
    setChatDeltaDelay(ms) {
      chatDeltaDelayMs = Math.max(0, ms);
    },
    reset() {
      releaseAll();
      plans.clear();
      calls = [];
      aiConfigured = true;
      latencyMs = 0;
      chatDeltaDelayMs = 30;
    },
    async close() {
      releaseAll();
      await closeServer(server);
    },
  };
}
