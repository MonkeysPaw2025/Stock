/**
 * Assertions for flows. Each waits for its condition (the app renders asynchronously) and fails
 * with a message that says what was expected and what was there instead.
 */
import assert from 'node:assert/strict';

import sharp from 'sharp';

import type { Locator, Page } from './pw';

export { assert };

const DEFAULT_TIMEOUT_MS = 10_000;

export interface WaitOptions {
  /** How long to keep trying. Default ten seconds. */
  timeoutMs?: number;
  /** Text put in front of the failure message, to say what was being checked. */
  message?: string;
}

const prefix = (options: WaitOptions): string => (options.message ? `${options.message}: ` : '');

const firstLine = (error: unknown): string =>
  (error instanceof Error ? error.message : String(error)).split('\n')[0] ?? '';

/**
 * Calls `read` until `accept` likes what it returns, and returns that value. The plain way to wait
 * for anything the other assertions do not cover.
 *
 * @throws Error with `describe(last value)` when time runs out.
 */
export async function eventually<T>(
  read: () => Promise<T> | T,
  accept: (value: T) => boolean,
  describe: (last: T | undefined) => string,
  options: WaitOptions = {},
): Promise<T> {
  const deadline = Date.now() + (options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  let last: T | undefined;
  let lastError: unknown;
  for (;;) {
    try {
      last = await read();
      lastError = undefined;
      if (accept(last)) return last;
    } catch (error) {
      lastError = error;
    }
    if (Date.now() > deadline) {
      const detail = lastError === undefined ? describe(last) : `${describe(last)} (${firstLine(lastError)})`;
      throw new Error(`${prefix(options)}${detail}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

/** The element is on screen. */
export async function expectVisible(locator: Locator, options: WaitOptions = {}): Promise<void> {
  try {
    await locator.first().waitFor({ state: 'visible', timeout: options.timeoutMs ?? DEFAULT_TIMEOUT_MS });
  } catch {
    throw new Error(`${prefix(options)}expected ${String(locator)} to be visible, and it was not`);
  }
}

/** The element is not on screen (not rendered, or hidden). */
export async function expectHidden(locator: Locator, options: WaitOptions = {}): Promise<void> {
  try {
    await locator.first().waitFor({ state: 'hidden', timeout: options.timeoutMs ?? DEFAULT_TIMEOUT_MS });
  } catch {
    throw new Error(`${prefix(options)}expected ${String(locator)} to be hidden, and it was visible`);
  }
}

/** The element's text contains `expected` (a string) or matches it (a pattern). */
export async function expectText(
  locator: Locator,
  expected: string | RegExp,
  options: WaitOptions = {},
): Promise<void> {
  const matches = (text: string): boolean =>
    typeof expected === 'string' ? text.includes(expected) : expected.test(text);
  await eventually(
    async () => (await locator.first().innerText({ timeout: 1000 })).replace(/\s+/g, ' ').trim(),
    matches,
    (last) =>
      `expected ${String(locator)} to ${typeof expected === 'string' ? `contain "${expected}"` : `match ${String(expected)}`}, ` +
      (last === undefined ? 'and it was not there' : `and its text was "${last.slice(0, 200)}"`),
    options,
  );
}

/** The text field holds exactly this value (a string), or a value matching the pattern. */
export async function expectValue(
  locator: Locator,
  expected: string | RegExp,
  options: WaitOptions = {},
): Promise<void> {
  await eventually(
    () => locator.first().inputValue({ timeout: 1000 }),
    (value) => (typeof expected === 'string' ? value === expected : expected.test(value)),
    (last) =>
      `expected ${String(locator)} to hold ${typeof expected === 'string' ? `"${expected}"` : String(expected)}, ` +
      (last === undefined ? 'and it was not there' : `and it held "${last.slice(0, 200)}"`),
    options,
  );
}

/** The control can be used: it is there and not disabled (`disabled` or `aria-disabled`). */
export async function expectEnabled(locator: Locator, options: WaitOptions = {}): Promise<void> {
  await eventually(
    () => locator.first().isEnabled({ timeout: 1000 }),
    (enabled) => enabled,
    (last) =>
      `expected ${String(locator)} to be enabled, and it was ${last === undefined ? 'not there' : 'disabled'}`,
    options,
  );
}

/** The control is there and disabled (`disabled` or `aria-disabled`). */
export async function expectDisabled(locator: Locator, options: WaitOptions = {}): Promise<void> {
  await eventually(
    () => locator.first().isDisabled({ timeout: 1000 }),
    (disabled) => disabled,
    (last) =>
      `expected ${String(locator)} to be disabled, and it was ${last === undefined ? 'not there' : 'enabled'}`,
    options,
  );
}

/** Exactly `count` elements match. */
export async function expectCount(locator: Locator, count: number, options: WaitOptions = {}): Promise<void> {
  await eventually(
    () => locator.count(),
    (found) => found === count,
    (last) => `expected ${count} of ${String(locator)}, and there were ${last ?? 'none'}`,
    options,
  );
}

/**
 * The page is at this path. A string must equal the path (the query string is ignored unless the
 * string has one); a pattern is tested against path plus query.
 */
export async function expectPath(
  page: Page,
  expected: string | RegExp,
  options: WaitOptions = {},
): Promise<void> {
  const current = (): string => {
    const url = new URL(page.url());
    return `${url.pathname}${url.search}`;
  };
  await eventually(
    current,
    (path) =>
      typeof expected === 'string'
        ? (expected.includes('?') ? path : (path.split('?')[0] ?? path)) === expected
        : expected.test(path),
    (last) => `expected the page to be at ${String(expected)}, and it was at ${last ?? 'nowhere'}`,
    options,
  );
}

/** Mean lightness of a PNG or JPEG, 0 (black) to 1 (white). */
export async function meanLightness(image: Buffer): Promise<number> {
  const { channels } = await sharp(image).removeAlpha().stats();
  const [red, green, blue] = channels;
  return (0.2126 * (red?.mean ?? 0) + 0.7152 * (green?.mean ?? 0) + 0.0722 * (blue?.mean ?? 0)) / 255;
}

/**
 * What is on screen is, on the whole, dark (or light): judged from a screenshot, so it holds
 * whatever the screen is built from. A dark theme reads under 0.3, a light one over 0.7.
 */
export async function expectScheme(
  page: Page,
  scheme: 'light' | 'dark',
  options: WaitOptions = {},
): Promise<void> {
  await eventually(
    async () => meanLightness(await page.screenshot({ animations: 'disabled' })),
    (lightness) => (scheme === 'dark' ? lightness < 0.3 : lightness > 0.7),
    (last) =>
      `expected the screen to be ${scheme}, and its mean lightness was ${last === undefined ? 'unknown' : last.toFixed(2)} (0 is black, 1 is white)`,
    { timeoutMs: 5000, ...options },
  );
}
