/**
 * Opening the app in a browser in a known state, and looking at it.
 *
 * `openApp` gives each caller a fresh browser context (its own storage), puts the seed in place
 * before any app code runs, answers the weather hosts with a fixture, refuses every other outside
 * host, and records what goes wrong on the page while the flow drives it.
 */
import { mkdir, readFile } from 'node:fs/promises';
import { dirname } from 'node:path';

import { STORAGE_KEYS } from '@/state/persistence';
import type { ChatData, ProfileData, WardrobeData } from '@/state/types';

import type { Browser, BrowserContext, Geolocation, Locator, Page, ViewportSize } from './pw';
import { IMAGE_DATABASE, localDayKey, type Seed } from './seed';
import {
  FORECAST_HOST,
  GEOCODING_HOST,
  stubWeather,
  type WeatherScenario,
  type WeatherStub,
} from './weather';

// ---------------------------------------------------------------------------------------------
// Looks
// ---------------------------------------------------------------------------------------------

/** The two sizes every screen has to work at: a 390 pt phone, and wide web. */
export const VIEWPORTS = {
  phone: { width: 390, height: 844 },
  wide: { width: 1280, height: 800 },
} as const satisfies Record<string, ViewportSize>;

export type ViewportName = keyof typeof VIEWPORTS;
export type Scheme = 'light' | 'dark';

/** A viewport and a colour scheme. */
export interface Look {
  viewport: ViewportName;
  scheme: Scheme;
}

/** Every combination a screen is checked in: phone and wide, light and dark. */
export const LOOKS: readonly Look[] = [
  { viewport: 'phone', scheme: 'light' },
  { viewport: 'phone', scheme: 'dark' },
  { viewport: 'wide', scheme: 'light' },
  { viewport: 'wide', scheme: 'dark' },
];

// ---------------------------------------------------------------------------------------------
// Diagnostics
// ---------------------------------------------------------------------------------------------

/** What went wrong on the page so far. `problems()` is what a check fails on. */
export interface Diagnostics {
  /** `console.error` output, without the browser's own "Failed to load resource" lines. */
  readonly consoleErrors: string[];
  /** `console.warn` output. Recorded for reading, never a problem. */
  readonly consoleWarnings: string[];
  /** Uncaught exceptions and unhandled promise rejections. */
  readonly pageErrors: string[];
  /** Requests that failed at the network level, except ones the page cancelled or the flow cut off. */
  readonly failedRequests: string[];
  /** Files of the build itself that came back with an error status. */
  readonly badResponses: string[];
  /** Requests to any host other than the build, the AI server and the weather fixtures. They were refused. */
  readonly blockedRequests: string[];
  /** Entries matching this are left out of `problems()` from now on. */
  ignore(pattern: RegExp | string): void;
  /** Whether a line matches something that was passed to `ignore`. */
  isIgnored(line: string): boolean;
  /** Everything above that counts against the check, one line each. */
  problems(): string[];
  /** Forgets everything recorded so far. */
  clear(): void;
}

interface DiagnosticsControl extends Diagnostics {
  attach(page: Page): void;
}

function createDiagnostics(
  context: BrowserContext,
  origin: string,
  isCutOff: (url: string) => boolean,
): DiagnosticsControl {
  const ignored: (RegExp | string)[] = [];
  const state = {
    consoleErrors: [] as string[],
    consoleWarnings: [] as string[],
    pageErrors: [] as string[],
    failedRequests: [] as string[],
    badResponses: [] as string[],
    blockedRequests: [] as string[],
  };
  const isIgnored = (line: string): boolean =>
    ignored.some((pattern) => (typeof pattern === 'string' ? line.includes(pattern) : pattern.test(line)));

  context.on('console', (message) => {
    const text = message.text();
    if (message.type() === 'warning') state.consoleWarnings.push(text);
    // The browser logs every failed or error-status request itself; those are tracked as requests.
    if (message.type() === 'error' && !text.startsWith('Failed to load resource'))
      state.consoleErrors.push(text);
  });
  context.on('requestfailed', (request) => {
    const url = request.url();
    const reason = request.failure()?.errorText ?? 'failed';
    const host = (() => {
      try {
        return new URL(url).host;
      } catch {
        return '';
      }
    })();
    const expected =
      reason.includes('ERR_ABORTED') || // cancelled by the page: a navigation, or the app's own abort
      reason.includes('ERR_BLOCKED_BY_CLIENT') || // refused below and listed as blocked
      host === FORECAST_HOST || // only ever fails when the flow chose the failure scenario
      host === GEOCODING_HOST ||
      isCutOff(url);
    if (!expected) state.failedRequests.push(`${request.method()} ${url}: ${reason}`);
  });
  context.on('response', (response) => {
    if (response.status() >= 400 && response.url().startsWith(`${origin}/`)) {
      state.badResponses.push(`${response.status()} ${response.url()}`);
    }
  });

  return {
    ...state,
    attach(page) {
      page.on('pageerror', (error) => state.pageErrors.push(error.stack ?? error.message));
    },
    ignore(pattern) {
      ignored.push(pattern);
    },
    isIgnored,
    problems() {
      return [
        ...state.pageErrors.map((line) => `uncaught error: ${line}`),
        ...state.consoleErrors.map((line) => `console error: ${line}`),
        ...state.failedRequests.map((line) => `request failed: ${line}`),
        ...state.badResponses.map((line) => `missing file: ${line}`),
        ...state.blockedRequests.map((line) => `request to an outside host: ${line}`),
      ].filter((line) => !isIgnored(line));
    },
    clear() {
      for (const list of Object.values(state)) list.length = 0;
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Opening the app
// ---------------------------------------------------------------------------------------------

/** Where and how `openApp` opens the app. The runner fills this in for a flow. */
export interface AppTarget {
  browser: Browser;
  /** Origin the build is served on. */
  origin: string;
  /** Base URL of the AI server the build talks to, or `null` for a build without one. */
  apiUrl: string | null;
  /** File path for a screenshot called `name`, taken in the look called `look`. */
  shotPath(name: string, look: string): string;
}

export interface OpenAppOptions {
  /** State to boot with. Default: nothing stored, a first launch. */
  seed?: Seed;
  /** Path to open, with its query string if any. Default `/`. */
  path?: string;
  /** Default `phone`. */
  viewport?: ViewportName | ViewportSize;
  /** The browser's colour scheme, which the app follows unless the seed sets a theme. Default `light`. */
  scheme?: Scheme;
  /** Default `mild`. */
  weather?: WeatherScenario;
  /** Answer weather requests this late, to see the loading state. Default 0. */
  weatherDelayMs?: number;
  /** `unreachable` refuses connections to the AI server from the first request on. Default `reachable`. */
  server?: 'reachable' | 'unreachable';
  /** Grants location access and reports this position. Default: access is not granted. */
  geolocation?: Geolocation;
  /** Freezes the app's clock (`Date`) at this time. Timers keep running. Build the seed with the same day. */
  now?: Date | string | number;
  /** Ask for reduced motion, which makes the app's transitions instant. Default true. */
  reducedMotion?: boolean;
  /** Default 1. Use 2 for screenshots at phone-screen density. */
  deviceScaleFactor?: number;
  locale?: string;
  timezoneId?: string;
  /** Wait until the app has rendered its first screen. Default true. */
  waitUntilReady?: boolean;
}

/** One open copy of the app. */
export interface AppHandle {
  readonly page: Page;
  readonly context: BrowserContext;
  /** Origin the build is served on. */
  readonly origin: string;
  /** `phone-light`, `wide-dark` and so on: the look this was opened in. */
  readonly look: string;
  readonly weather: WeatherStub;
  readonly diagnostics: Diagnostics;
  /** Loads a path of the app from scratch, as typing the address would, and waits until it has rendered. */
  goto(path: string): Promise<void>;
  /** Reloads the page and waits until the app has rendered. Stored state survives, session state does not. */
  reload(): Promise<void>;
  /** What a store has persisted, read from the browser's storage. `null` when it has saved nothing yet. */
  stored(name: 'wardrobe'): Promise<WardrobeData | null>;
  stored(name: 'profile'): Promise<ProfileData | null>;
  stored(name: 'chat'): Promise<ChatData | null>;
  /** Waits until a store's persisted state satisfies `predicate`, and returns that state. */
  waitForStored(
    name: 'wardrobe',
    predicate: (state: WardrobeData) => boolean,
    timeoutMs?: number,
  ): Promise<WardrobeData>;
  waitForStored(
    name: 'profile',
    predicate: (state: ProfileData) => boolean,
    timeoutMs?: number,
  ): Promise<ProfileData>;
  waitForStored(name: 'chat', predicate: (state: ChatData) => boolean, timeoutMs?: number): Promise<ChatData>;
  /** Refuses (or allows again) connections to the AI server from now on. */
  setServerReachable(reachable: boolean): void;
  /**
   * Waits until the page has gone quiet: no request in flight (for at most two seconds, since a
   * held or streaming request never finishes), fonts loaded and two frames painted.
   */
  settle(): Promise<void>;
  /** Settles, then saves a screenshot. Returns the file's path. */
  shot(name: string, options?: { locator?: Locator }): Promise<string>;
  close(): Promise<void>;
}

const READY_TIMEOUT_MS = 20_000;

/** Waits until the app has rendered a screen (it draws nothing until its stores have loaded) and fonts are in. */
export async function waitForAppReady(page: Page, timeoutMs = READY_TIMEOUT_MS): Promise<void> {
  await page.waitForFunction(
    () => {
      const root = document.getElementById('root');
      if (root === null) return false;
      return root.querySelector('[data-testid]') !== null || (root.textContent ?? '').trim() !== '';
    },
    undefined,
    { timeout: timeoutMs },
  );
  await page.evaluate(() => document.fonts.ready.then(() => true));
}

/** Waits for web fonts and for two frames to be painted, so what is on screen is what was last rendered. */
export async function settle(page: Page): Promise<void> {
  await page.evaluate(() =>
    document.fonts.ready.then(
      () =>
        new Promise<boolean>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))),
        ),
    ),
  );
}

/**
 * Opens the app. See `OpenAppOptions` for what can be chosen; everything has a default.
 *
 * @throws Error when the app does not come up, or when it set seeded data aside as damaged.
 */
export async function openApp(target: AppTarget, options: OpenAppOptions = {}): Promise<AppHandle> {
  const viewportName =
    typeof options.viewport === 'object'
      ? `${options.viewport.width}x${options.viewport.height}`
      : (options.viewport ?? 'phone');
  const viewport =
    typeof options.viewport === 'object' ? options.viewport : VIEWPORTS[options.viewport ?? 'phone'];
  const scheme = options.scheme ?? 'light';
  const look = `${viewportName}-${scheme}`;

  const context = await target.browser.newContext({
    viewport,
    colorScheme: scheme,
    reducedMotion: options.reducedMotion === false ? 'no-preference' : 'reduce',
    deviceScaleFactor: options.deviceScaleFactor ?? 1,
    locale: options.locale ?? 'en-US',
    ...(options.timezoneId === undefined ? {} : { timezoneId: options.timezoneId }),
    ...(options.geolocation === undefined
      ? {}
      : { geolocation: options.geolocation, permissions: ['geolocation'] }),
  });

  try {
    context.setDefaultTimeout(10_000);
    context.setDefaultNavigationTimeout(30_000);
    // Functions passed to `page.evaluate` are compiled by the TypeScript runner first, which wraps
    // named inner functions in a helper called `__name`. It does not exist in the page; this is it.
    await context.addInitScript(
      'globalThis.__name = globalThis.__name || function (value) { return value; };',
    );
    if (options.now !== undefined) await context.clock.setFixedTime(options.now);

    const apiOrigin = target.apiUrl === null ? null : new URL(target.apiUrl).origin;
    let serverReachable = options.server !== 'unreachable';
    const isApi = (url: string): boolean => apiOrigin !== null && url.startsWith(`${apiOrigin}/`);
    const diagnostics = createDiagnostics(context, target.origin, (url) => !serverReachable && isApi(url));

    // Nothing leaves this machine: any host that is not the build or the AI server is refused.
    await context.route(
      (url) => url.origin !== target.origin && url.origin !== apiOrigin,
      async (route, request) => {
        diagnostics.blockedRequests.push(`${request.method()} ${request.url()}`);
        await route.abort('blockedbyclient');
      },
    );
    // The predicate is asked for every request, so flipping the flag is all it takes to cut the
    // server off or let it back.
    if (apiOrigin !== null) {
      await context.route(
        (url) => !serverReachable && url.origin === apiOrigin,
        (route) => route.abort('connectionrefused'),
      );
    }

    const weather = await stubWeather(context, options.weather ?? 'mild', {
      ...(options.weatherDelayMs === undefined ? {} : { delayMs: options.weatherDelayMs }),
      ...(options.now === undefined ? {} : { today: localDayKey(new Date(options.now)) }),
    });

    // Requests in flight, so a screenshot can wait for the page to go quiet.
    const inFlight = new Set<unknown>();
    context.on('request', (request) => inFlight.add(request));
    context.on('requestfinished', (request) => inFlight.delete(request));
    context.on('requestfailed', (request) => inFlight.delete(request));

    const page = await context.newPage();
    diagnostics.attach(page);
    const quiet = async (): Promise<void> => {
      // A held or streaming request never finishes, so the wait for the network is bounded.
      const deadline = Date.now() + 2000;
      while (inFlight.size > 0 && Date.now() < deadline)
        await new Promise((resolve) => setTimeout(resolve, 25));
      await settle(page);
    };

    const seed = options.seed;
    if (seed && (Object.keys(seed.storage).length > 0 || seed.images.length > 0)) {
      await applySeed(context, page, target.origin, seed);
    }

    const load = async (path: string): Promise<void> => {
      await page.goto(`${target.origin}${path.startsWith('/') ? path : `/${path}`}`);
      if (options.waitUntilReady !== false) await waitForAppReady(page);
    };
    await load(options.path ?? '/');
    if (seed && options.waitUntilReady !== false) await assertSeedAccepted(page);

    const stored = async (name: keyof typeof STORAGE_KEYS): Promise<unknown> => {
      const raw = await page.evaluate((key) => localStorage.getItem(key), STORAGE_KEYS[name]);
      if (raw === null) return null;
      const parsed = JSON.parse(raw) as { state?: unknown };
      return parsed.state ?? null;
    };
    const waitForStored = async (
      name: keyof typeof STORAGE_KEYS,
      predicate: (state: never) => boolean,
      timeoutMs = 10_000,
    ): Promise<unknown> => {
      const deadline = Date.now() + timeoutMs;
      let last: unknown = null;
      for (;;) {
        last = await stored(name);
        if (last !== null && predicate(last as never)) return last;
        if (Date.now() > deadline) {
          throw new Error(
            `The ${name} store did not reach the expected state within ${timeoutMs} ms. It holds: ${JSON.stringify(last)?.slice(0, 600)}`,
          );
        }
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
    };

    return {
      page,
      context,
      origin: target.origin,
      look,
      weather,
      diagnostics,
      goto: load,
      async reload() {
        await page.reload();
        if (options.waitUntilReady !== false) await waitForAppReady(page);
      },
      stored: stored as AppHandle['stored'],
      waitForStored: waitForStored as AppHandle['waitForStored'],
      setServerReachable(reachable) {
        serverReachable = reachable;
      },
      settle: quiet,
      async shot(name, shotOptions = {}) {
        const path = target.shotPath(name, look);
        await mkdir(dirname(path), { recursive: true });
        await quiet();
        const how = { path, animations: 'disabled', caret: 'hide' } as const;
        await (shotOptions.locator ? shotOptions.locator.screenshot(how) : page.screenshot(how));
        return path;
      },
      close: () => context.close(),
    };
  } catch (error) {
    await context.close().catch(() => undefined);
    throw error;
  }
}

/** Puts a seed into the browser's storage for `origin`, from a blank page of that origin. */
async function applySeed(context: BrowserContext, page: Page, origin: string, seed: Seed): Promise<void> {
  // A page of the right origin that is not the app: storage can be written before any app code runs.
  const blank = `${origin}/__e2e__/blank.html`;
  await context.route(blank, (route) =>
    route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>seed</title>' }),
  );
  await page.goto(blank);
  await page.evaluate(
    async ({ entries, images, database }) => {
      localStorage.clear();
      for (const [key, value] of entries) localStorage.setItem(key, value);
      if (images.length === 0) return;
      const opened = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(database.name, database.version);
        request.onupgradeneeded = () => {
          if (!request.result.objectStoreNames.contains(database.store))
            request.result.createObjectStore(database.store);
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error ?? new Error('IndexedDB could not be opened'));
      });
      await new Promise<void>((resolve, reject) => {
        const transaction = opened.transaction(database.store, 'readwrite');
        for (const image of images) {
          const binary = atob(image.base64);
          const bytes = new Uint8Array(binary.length);
          for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
          transaction
            .objectStore(database.store)
            .put(new Blob([bytes], { type: image.mediaType }), image.key);
        }
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error ?? new Error('IndexedDB write failed'));
      });
      opened.close();
    },
    { entries: Object.entries(seed.storage), images: [...seed.images], database: IMAGE_DATABASE },
  );
  await context.unroute(blank);
}

/**
 * The stores set a blob aside (under `<key>.corrupt`, `.damaged` or `.v<N>`) when they cannot load
 * all of it. After a seeded boot that means the seed and the app disagree, which must not pass quietly.
 */
async function assertSeedAccepted(page: Page): Promise<void> {
  const setAside = await page.evaluate(
    (prefixes) =>
      Object.keys(localStorage).filter((key) => prefixes.some((prefix) => key.startsWith(prefix))),
    Object.values(STORAGE_KEYS).map((key) => `${key}.`),
  );
  if (setAside.length > 0) {
    throw new Error(
      `The app did not accept the seed as it was: it set data aside under ${setAside.join(', ')}. ` +
        'The seed builder and the stores disagree about what is valid.',
    );
  }
}

// ---------------------------------------------------------------------------------------------
// Small helpers for flows
// ---------------------------------------------------------------------------------------------

/**
 * Closes the sheet or dialog on top with the Escape key.
 *
 * Escape does nothing for about 200 ms after a sheet or dialog opens: it is handled only once
 * the overlay is active, which is also when keyboard focus moves into it. So this waits for
 * focus to arrive there, presses Escape, and waits for the overlay to go.
 *
 * @param overlay The sheet or dialog. Default: the last element with `aria-modal`.
 */
export async function dismissWithEscape(page: Page, overlay?: Locator): Promise<void> {
  const target = overlay ?? page.locator('[aria-modal="true"]').last();
  await target.waitFor({ state: 'visible' });
  await page
    .waitForFunction(
      () => {
        const active = document.activeElement;
        if (active === null || active === document.body) return false;
        const overlays = document.querySelectorAll('[aria-modal="true"]');
        const top = overlays[overlays.length - 1];
        return top !== undefined && (top.contains(active) || active.contains(top));
      },
      undefined,
      { timeout: 3000 },
    )
    // An overlay with nothing focusable in it never takes focus; Escape is still worth pressing.
    .catch(() => undefined);
  await page.keyboard.press('Escape');
  await target.waitFor({ state: 'hidden' });
}

/** A file the page saved through the browser's download mechanism. */
export interface CapturedDownload {
  /** The file name the page suggested. */
  name: string;
  /** The file's content, read as UTF-8 text. */
  text: string;
}

/**
 * Does whatever makes the page save a file (on the web, exporting a backup is a download) and
 * returns what was saved.
 *
 * @param start Triggers the download, typically a click.
 */
export async function captureDownload(page: Page, start: () => Promise<unknown>): Promise<CapturedDownload> {
  const [download] = await Promise.all([page.waitForEvent('download'), start()]);
  const failure = await download.failure();
  if (failure !== null) throw new Error(`The download failed: ${failure}`);
  return { name: download.suggestedFilename(), text: await readFile(await download.path(), 'utf8') };
}

/** Test id of the app's own crash screen (the error boundary in `src/app/_layout.tsx`). */
export const CRASH_SCREEN_TEST_ID = 'error-screen';

/** Whether the page is showing the app's crash screen ("Something went wrong"). */
export async function isShowingCrashScreen(page: Page): Promise<boolean> {
  if (page.isClosed()) return false;
  return page
    .getByTestId(CRASH_SCREEN_TEST_ID)
    .count()
    .then((count) => count > 0)
    .catch(() => false);
}

/** A short description of what is on a page, for a failure report: address, test ids, visible text. */
export async function describePage(page: Page): Promise<string> {
  if (page.isClosed()) return 'page: closed';
  try {
    const summary = await page.evaluate(() => ({
      testIds: [...document.querySelectorAll('[data-testid]')]
        .map((element) => element.getAttribute('data-testid') ?? '')
        .filter((id, index, all) => id !== '' && all.indexOf(id) === index)
        .slice(0, 60),
      text: (document.getElementById('root')?.innerText ?? '').replace(/\s+/g, ' ').trim().slice(0, 500),
    }));
    return [
      `page: ${page.url()}`,
      `test ids: ${summary.testIds.join(', ') || '(none)'}`,
      `text: ${summary.text || '(none)'}`,
    ].join('\n');
  } catch (error) {
    return `page: ${page.url()} (could not be read: ${error instanceof Error ? error.message.split('\n')[0] : String(error)})`;
  }
}
