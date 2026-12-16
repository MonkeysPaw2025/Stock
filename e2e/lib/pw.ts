/**
 * Playwright, loaded at run time, with a typed view of the part of its API the harness and the
 * flows use.
 *
 * Why this file exists. Playwright is not always a dependency of this package: on a developer's
 * machine it is a local dev dependency, in the cloud container it is a global install that Node
 * finds through `NODE_PATH` and TypeScript cannot see at all. So nothing in `e2e/` imports
 * `playwright` directly. `loadPlaywright()` resolves it with a CommonJS `require` (which honours
 * both `node_modules` and `NODE_PATH`), and the interfaces below are what the compiler checks
 * flows against, the same on every machine.
 *
 * The interfaces are a subset written against Playwright 1.63. A method that is missing here can
 * be added as it is in Playwright's own `types.d.ts`; nothing else needs to change.
 */
import { createRequire } from 'node:module';

// ---------------------------------------------------------------------------------------------
// Small shared shapes
// ---------------------------------------------------------------------------------------------

export interface ViewportSize {
  width: number;
  height: number;
}

export interface Geolocation {
  latitude: number;
  longitude: number;
  accuracy?: number;
}

export interface BoundingRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A file handed to a file input or a file chooser without touching the disk. */
export interface FilePayload {
  name: string;
  mimeType: string;
  buffer: Buffer;
}

export type ColorSchemeOption = 'light' | 'dark' | 'no-preference';
export type ReducedMotionOption = 'reduce' | 'no-preference';
export type WaitUntil = 'load' | 'domcontentloaded' | 'networkidle' | 'commit';
export type UrlMatcher = string | RegExp | ((url: URL) => boolean);

/** A function that runs in the page. Its argument and result must survive serialisation. */
export type PageFunction<Arg, R> = (arg: Arg) => R | Promise<R>;
/** A function that runs in the page with an element as its first argument. */
export type ElementFunction<Arg, R> = (element: HTMLElement | SVGElement, arg: Arg) => R | Promise<R>;

interface TimeoutOption {
  timeout?: number;
}

export type AriaRole =
  | 'alert'
  | 'alertdialog'
  | 'article'
  | 'banner'
  | 'button'
  | 'cell'
  | 'checkbox'
  | 'combobox'
  | 'dialog'
  | 'form'
  | 'grid'
  | 'group'
  | 'heading'
  | 'img'
  | 'link'
  | 'list'
  | 'listbox'
  | 'listitem'
  | 'main'
  | 'menu'
  | 'menuitem'
  | 'navigation'
  | 'option'
  | 'progressbar'
  | 'radio'
  | 'radiogroup'
  | 'region'
  | 'row'
  | 'search'
  | 'searchbox'
  | 'separator'
  | 'slider'
  | 'spinbutton'
  | 'status'
  | 'switch'
  | 'tab'
  | 'tablist'
  | 'tabpanel'
  | 'textbox'
  | 'timer'
  | 'toolbar'
  | 'tooltip';

export interface GetByRoleOptions {
  name?: string | RegExp;
  exact?: boolean;
  checked?: boolean;
  disabled?: boolean;
  expanded?: boolean;
  includeHidden?: boolean;
  level?: number;
  pressed?: boolean;
  selected?: boolean;
}

export interface GetByTextOptions {
  exact?: boolean;
}

export interface LocatorFilter {
  has?: Locator;
  hasNot?: Locator;
  hasText?: string | RegExp;
  hasNotText?: string | RegExp;
  visible?: boolean;
}

export interface ClickOptions extends TimeoutOption {
  button?: 'left' | 'right' | 'middle';
  clickCount?: number;
  delay?: number;
  force?: boolean;
  modifiers?: ('Alt' | 'Control' | 'ControlOrMeta' | 'Meta' | 'Shift')[];
  position?: { x: number; y: number };
  trial?: boolean;
}

export interface ScreenshotOptions extends TimeoutOption {
  path?: string;
  type?: 'png' | 'jpeg';
  quality?: number;
  fullPage?: boolean;
  clip?: BoundingRect;
  omitBackground?: boolean;
  animations?: 'disabled' | 'allow';
  caret?: 'hide' | 'initial';
  scale?: 'css' | 'device';
  mask?: Locator[];
}

// ---------------------------------------------------------------------------------------------
// Queries shared by pages and locators
// ---------------------------------------------------------------------------------------------

interface Queryable {
  locator(selectorOrLocator: string | Locator, options?: LocatorFilter): Locator;
  getByTestId(testId: string | RegExp): Locator;
  getByRole(role: AriaRole, options?: GetByRoleOptions): Locator;
  getByText(text: string | RegExp, options?: GetByTextOptions): Locator;
  getByLabel(text: string | RegExp, options?: GetByTextOptions): Locator;
  getByPlaceholder(text: string | RegExp, options?: GetByTextOptions): Locator;
  getByAltText(text: string | RegExp, options?: GetByTextOptions): Locator;
  getByTitle(text: string | RegExp, options?: GetByTextOptions): Locator;
}

export interface Locator extends Queryable {
  // Narrowing
  first(): Locator;
  last(): Locator;
  nth(index: number): Locator;
  filter(options?: LocatorFilter): Locator;
  and(locator: Locator): Locator;
  or(locator: Locator): Locator;
  all(): Promise<Locator[]>;
  count(): Promise<number>;
  describe(description: string): Locator;
  page(): Page;

  // Actions
  click(options?: ClickOptions): Promise<void>;
  dblclick(options?: ClickOptions): Promise<void>;
  tap(options?: TimeoutOption & { force?: boolean; position?: { x: number; y: number } }): Promise<void>;
  hover(options?: TimeoutOption & { force?: boolean; position?: { x: number; y: number } }): Promise<void>;
  focus(options?: TimeoutOption): Promise<void>;
  blur(options?: TimeoutOption): Promise<void>;
  fill(value: string, options?: TimeoutOption & { force?: boolean }): Promise<void>;
  clear(options?: TimeoutOption & { force?: boolean }): Promise<void>;
  press(key: string, options?: TimeoutOption & { delay?: number }): Promise<void>;
  pressSequentially(text: string, options?: TimeoutOption & { delay?: number }): Promise<void>;
  check(options?: TimeoutOption & { force?: boolean }): Promise<void>;
  uncheck(options?: TimeoutOption & { force?: boolean }): Promise<void>;
  setChecked(checked: boolean, options?: TimeoutOption & { force?: boolean }): Promise<void>;
  selectOption(
    values: string | readonly string[] | { value?: string; label?: string; index?: number },
    options?: TimeoutOption,
  ): Promise<string[]>;
  setInputFiles(
    files: string | readonly string[] | FilePayload | readonly FilePayload[],
    options?: TimeoutOption,
  ): Promise<void>;
  dispatchEvent(type: string, eventInit?: Record<string, unknown>, options?: TimeoutOption): Promise<void>;
  dragTo(target: Locator, options?: TimeoutOption & { force?: boolean }): Promise<void>;
  scrollIntoViewIfNeeded(options?: TimeoutOption): Promise<void>;

  // State
  isVisible(options?: TimeoutOption): Promise<boolean>;
  isHidden(options?: TimeoutOption): Promise<boolean>;
  isEnabled(options?: TimeoutOption): Promise<boolean>;
  isDisabled(options?: TimeoutOption): Promise<boolean>;
  isChecked(options?: TimeoutOption): Promise<boolean>;
  isEditable(options?: TimeoutOption): Promise<boolean>;
  waitFor(
    options?: TimeoutOption & { state?: 'attached' | 'detached' | 'visible' | 'hidden' },
  ): Promise<void>;

  // Reading
  textContent(options?: TimeoutOption): Promise<string | null>;
  innerText(options?: TimeoutOption): Promise<string>;
  innerHTML(options?: TimeoutOption): Promise<string>;
  inputValue(options?: TimeoutOption): Promise<string>;
  getAttribute(name: string, options?: TimeoutOption): Promise<string | null>;
  allTextContents(): Promise<string[]>;
  allInnerTexts(): Promise<string[]>;
  boundingBox(options?: TimeoutOption): Promise<BoundingRect | null>;
  screenshot(options?: ScreenshotOptions): Promise<Buffer>;
  evaluate<R, Arg>(pageFunction: ElementFunction<Arg, R>, arg: Arg, options?: TimeoutOption): Promise<R>;
  evaluate<R>(pageFunction: ElementFunction<void, R>): Promise<R>;
  evaluateAll<R, Arg>(
    pageFunction: (elements: (HTMLElement | SVGElement)[], arg: Arg) => R | Promise<R>,
    arg: Arg,
  ): Promise<R>;
  evaluateAll<R>(pageFunction: (elements: (HTMLElement | SVGElement)[]) => R | Promise<R>): Promise<R>;
}

// ---------------------------------------------------------------------------------------------
// Network
// ---------------------------------------------------------------------------------------------

export interface Request {
  url(): string;
  method(): string;
  headers(): Record<string, string>;
  postData(): string | null;
  postDataJSON(): unknown;
  resourceType(): string;
  isNavigationRequest(): boolean;
  failure(): { errorText: string } | null;
  response(): Promise<Response | null>;
}

export interface Response {
  url(): string;
  status(): number;
  statusText(): string;
  ok(): boolean;
  headers(): Record<string, string>;
  text(): Promise<string>;
  json(): Promise<unknown>;
  body(): Promise<Buffer>;
  request(): Request;
  finished(): Promise<Error | null>;
}

export interface FulfillOptions {
  status?: number;
  headers?: Record<string, string>;
  contentType?: string;
  body?: string | Buffer;
  json?: unknown;
  path?: string;
}

export interface Route {
  request(): Request;
  fulfill(options?: FulfillOptions): Promise<void>;
  /** `errorCode` is one of Chromium's network error names, for example `failed` or `connectionrefused`. */
  abort(errorCode?: string): Promise<void>;
  continue(options?: {
    url?: string;
    method?: string;
    headers?: Record<string, string>;
    postData?: string | Buffer;
  }): Promise<void>;
  /** Hands the request to the next matching route handler. */
  fallback(options?: { url?: string; method?: string; headers?: Record<string, string> }): Promise<void>;
}

export type RouteHandler = (route: Route, request: Request) => Promise<unknown> | unknown;

// ---------------------------------------------------------------------------------------------
// Things a page emits
// ---------------------------------------------------------------------------------------------

export interface ConsoleMessage {
  type(): string;
  text(): string;
  location(): { url: string; lineNumber: number; columnNumber: number };
}

export interface Dialog {
  type(): string;
  message(): string;
  accept(promptText?: string): Promise<void>;
  dismiss(): Promise<void>;
}

export interface Download {
  url(): string;
  suggestedFilename(): string;
  path(): Promise<string>;
  saveAs(path: string): Promise<void>;
  failure(): Promise<string | null>;
}

export interface FileChooser {
  /** The `<input type="file">` behind the chooser. Only `dispatchEvent` and `evaluate` are declared. */
  element(): {
    dispatchEvent(type: string, eventInit?: Record<string, unknown>): Promise<void>;
    evaluate<R>(pageFunction: (element: HTMLInputElement) => R | Promise<R>): Promise<R>;
  };
  isMultiple(): boolean;
  page(): Page;
  setFiles(
    files: string | readonly string[] | FilePayload | readonly FilePayload[],
    options?: TimeoutOption,
  ): Promise<void>;
}

export interface Keyboard {
  press(key: string, options?: { delay?: number }): Promise<void>;
  type(text: string, options?: { delay?: number }): Promise<void>;
  insertText(text: string): Promise<void>;
  down(key: string): Promise<void>;
  up(key: string): Promise<void>;
}

export interface Mouse {
  move(x: number, y: number, options?: { steps?: number }): Promise<void>;
  down(options?: { button?: 'left' | 'right' | 'middle'; clickCount?: number }): Promise<void>;
  up(options?: { button?: 'left' | 'right' | 'middle'; clickCount?: number }): Promise<void>;
  click(
    x: number,
    y: number,
    options?: { button?: 'left' | 'right' | 'middle'; clickCount?: number; delay?: number },
  ): Promise<void>;
  dblclick(
    x: number,
    y: number,
    options?: { button?: 'left' | 'right' | 'middle'; delay?: number },
  ): Promise<void>;
  wheel(deltaX: number, deltaY: number): Promise<void>;
}

export interface Touchscreen {
  tap(x: number, y: number): Promise<void>;
}

export interface Clock {
  /** Replaces `Date` and the timers with controllable ones. Time then moves only when told to. */
  install(options?: { time?: number | string | Date }): Promise<void>;
  /** `Date.now()` and `new Date()` return this time from now on. Timers keep running normally. */
  setFixedTime(time: number | string | Date): Promise<void>;
  setSystemTime(time: number | string | Date): Promise<void>;
  fastForward(ticks: number | string): Promise<void>;
  runFor(ticks: number | string): Promise<void>;
  pauseAt(time: number | string | Date): Promise<void>;
  resume(): Promise<void>;
}

type EventPredicate<T> =
  | ((value: T) => boolean | Promise<boolean>)
  | { predicate?: (value: T) => boolean | Promise<boolean>; timeout?: number };

interface PageEvents {
  console: ConsoleMessage;
  pageerror: Error;
  request: Request;
  requestfailed: Request;
  requestfinished: Request;
  response: Response;
  filechooser: FileChooser;
  dialog: Dialog;
  download: Download;
  popup: Page;
  close: Page;
  crash: Page;
  load: Page;
  domcontentloaded: Page;
}

// ---------------------------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------------------------

export interface Page extends Queryable {
  // Navigation
  goto(
    url: string,
    options?: TimeoutOption & { waitUntil?: WaitUntil; referer?: string },
  ): Promise<Response | null>;
  reload(options?: TimeoutOption & { waitUntil?: WaitUntil }): Promise<Response | null>;
  goBack(options?: TimeoutOption & { waitUntil?: WaitUntil }): Promise<Response | null>;
  goForward(options?: TimeoutOption & { waitUntil?: WaitUntil }): Promise<Response | null>;
  url(): string;
  title(): Promise<string>;
  content(): Promise<string>;
  setContent(html: string, options?: TimeoutOption & { waitUntil?: WaitUntil }): Promise<void>;
  close(options?: { runBeforeUnload?: boolean; reason?: string }): Promise<void>;
  isClosed(): boolean;
  context(): BrowserContext;
  bringToFront(): Promise<void>;
  pause(): Promise<void>;

  // Environment
  viewportSize(): ViewportSize | null;
  setViewportSize(size: ViewportSize): Promise<void>;
  emulateMedia(options?: {
    colorScheme?: ColorSchemeOption | null;
    reducedMotion?: ReducedMotionOption | null;
    media?: 'screen' | 'print' | null;
  }): Promise<void>;
  setDefaultTimeout(timeout: number): void;
  setDefaultNavigationTimeout(timeout: number): void;
  addInitScript<Arg>(
    script: PageFunction<Arg, unknown> | string | { path?: string; content?: string },
    arg?: Arg,
  ): Promise<unknown>;
  addStyleTag(options: { content?: string; path?: string; url?: string }): Promise<unknown>;
  exposeFunction(name: string, callback: (...args: never[]) => unknown): Promise<unknown>;

  // Running code in the page
  evaluate<R, Arg>(pageFunction: PageFunction<Arg, R>, arg: Arg): Promise<R>;
  evaluate<R>(pageFunction: PageFunction<void, R> | string): Promise<R>;

  // Waiting
  waitForFunction<R, Arg>(
    pageFunction: PageFunction<Arg, R>,
    arg: Arg,
    options?: TimeoutOption & { polling?: number | 'raf' },
  ): Promise<unknown>;
  waitForFunction<R>(
    pageFunction: PageFunction<void, R> | string,
    arg?: undefined,
    options?: TimeoutOption & { polling?: number | 'raf' },
  ): Promise<unknown>;
  waitForURL(url: UrlMatcher, options?: TimeoutOption & { waitUntil?: WaitUntil }): Promise<void>;
  waitForLoadState(
    state?: 'load' | 'domcontentloaded' | 'networkidle',
    options?: TimeoutOption,
  ): Promise<void>;
  waitForRequest(
    urlOrPredicate: string | RegExp | ((request: Request) => boolean | Promise<boolean>),
    options?: TimeoutOption,
  ): Promise<Request>;
  waitForResponse(
    urlOrPredicate: string | RegExp | ((response: Response) => boolean | Promise<boolean>),
    options?: TimeoutOption,
  ): Promise<Response>;
  waitForEvent<E extends keyof PageEvents>(
    event: E,
    optionsOrPredicate?: EventPredicate<PageEvents[E]>,
  ): Promise<PageEvents[E]>;
  /** A plain sleep. Prefer a wait that is tied to what the app is doing. */
  waitForTimeout(timeout: number): Promise<void>;

  // Events
  on<E extends keyof PageEvents>(event: E, listener: (value: PageEvents[E]) => unknown): this;
  once<E extends keyof PageEvents>(event: E, listener: (value: PageEvents[E]) => unknown): this;
  off<E extends keyof PageEvents>(event: E, listener: (value: PageEvents[E]) => unknown): this;

  // Network
  route(url: UrlMatcher, handler: RouteHandler, options?: { times?: number }): Promise<unknown>;
  unroute(url: UrlMatcher, handler?: RouteHandler): Promise<void>;
  unrouteAll(options?: { behavior?: 'wait' | 'ignoreErrors' | 'default' }): Promise<void>;

  // Capture and input
  screenshot(options?: ScreenshotOptions): Promise<Buffer>;
  readonly keyboard: Keyboard;
  readonly mouse: Mouse;
  readonly touchscreen: Touchscreen;
  readonly clock: Clock;
}

// ---------------------------------------------------------------------------------------------
// Context and browser
// ---------------------------------------------------------------------------------------------

export interface BrowserContextOptions {
  viewport?: ViewportSize | null;
  colorScheme?: ColorSchemeOption | null;
  reducedMotion?: ReducedMotionOption | null;
  deviceScaleFactor?: number;
  isMobile?: boolean;
  hasTouch?: boolean;
  locale?: string;
  timezoneId?: string;
  geolocation?: Geolocation;
  permissions?: string[];
  userAgent?: string;
  baseURL?: string;
  offline?: boolean;
  acceptDownloads?: boolean;
  serviceWorkers?: 'allow' | 'block';
  extraHTTPHeaders?: Record<string, string>;
}

interface ContextEvents {
  page: Page;
  close: BrowserContext;
  console: ConsoleMessage;
  request: Request;
  requestfailed: Request;
  requestfinished: Request;
  response: Response;
  dialog: Dialog;
}

export interface BrowserContext {
  newPage(): Promise<Page>;
  pages(): Page[];
  close(options?: { reason?: string }): Promise<void>;
  browser(): Browser | null;
  setDefaultTimeout(timeout: number): void;
  setDefaultNavigationTimeout(timeout: number): void;
  addInitScript<Arg>(
    script: PageFunction<Arg, unknown> | string | { path?: string; content?: string },
    arg?: Arg,
  ): Promise<unknown>;
  route(url: UrlMatcher, handler: RouteHandler, options?: { times?: number }): Promise<unknown>;
  unroute(url: UrlMatcher, handler?: RouteHandler): Promise<void>;
  unrouteAll(options?: { behavior?: 'wait' | 'ignoreErrors' | 'default' }): Promise<void>;
  grantPermissions(permissions: string[], options?: { origin?: string }): Promise<void>;
  clearPermissions(): Promise<void>;
  setGeolocation(geolocation: Geolocation | null): Promise<void>;
  setOffline(offline: boolean): Promise<void>;
  on<E extends keyof ContextEvents>(event: E, listener: (value: ContextEvents[E]) => unknown): this;
  once<E extends keyof ContextEvents>(event: E, listener: (value: ContextEvents[E]) => unknown): this;
  off<E extends keyof ContextEvents>(event: E, listener: (value: ContextEvents[E]) => unknown): this;
  waitForEvent<E extends keyof ContextEvents>(
    event: E,
    optionsOrPredicate?: EventPredicate<ContextEvents[E]>,
  ): Promise<ContextEvents[E]>;
  readonly clock: Clock;
}

export interface LaunchOptions {
  headless?: boolean;
  slowMo?: number;
  args?: string[];
  executablePath?: string;
  channel?: string;
  timeout?: number;
}

export interface Browser {
  newContext(options?: BrowserContextOptions): Promise<BrowserContext>;
  contexts(): BrowserContext[];
  close(options?: { reason?: string }): Promise<void>;
  isConnected(): boolean;
  version(): string;
}

export interface BrowserType {
  launch(options?: LaunchOptions): Promise<Browser>;
  name(): string;
  executablePath(): string;
}

export interface PlaywrightModule {
  chromium: BrowserType;
}

// ---------------------------------------------------------------------------------------------
// Loading
// ---------------------------------------------------------------------------------------------

let cached: PlaywrightModule | null = null;

/**
 * Loads Playwright from wherever this machine has it: the package's own `node_modules`, or a
 * global install on `NODE_PATH`.
 *
 * @throws Error with setup instructions when it is not installed.
 */
export function loadPlaywright(): PlaywrightModule {
  if (cached) return cached;
  const require = createRequire(import.meta.url);
  let loaded: unknown;
  try {
    loaded = require('playwright');
  } catch (cause) {
    throw new Error(
      'Playwright is not installed. Add it as a dev dependency (npm install --save-dev playwright, then ' +
        'npx playwright install chromium), or point NODE_PATH at a global install.',
      { cause },
    );
  }
  const candidate = loaded as Partial<PlaywrightModule> | null;
  if (typeof candidate?.chromium?.launch !== 'function') {
    throw new Error('The installed "playwright" package does not export chromium.launch().');
  }
  cached = candidate as PlaywrightModule;
  return cached;
}
