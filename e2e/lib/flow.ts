/**
 * The contract between the runner and a flow file.
 *
 * A flow file lives in `e2e/flows/`, is named `<name>.flow.ts`, and default-exports
 * `defineFlow({ name, checks })`. A flow is a list of checks; the runner prints one line per
 * check. Each check is independent: it opens the app itself, in the state it needs, and is handed
 * a clean stub server. Nothing is shared between checks, so they can be run alone and in any
 * order.
 *
 *   import { check, defineFlow, expectVisible, seed } from '../lib';
 *
 *   export default defineFlow({
 *     name: 'wardrobe',
 *     checks: [
 *       check('the sample wardrobe is listed', async (t) => {
 *         const app = await t.open({ seed: await seed('sample'), path: '/wardrobe' });
 *         await expectVisible(app.page.getByTestId('wardrobe-grid'));
 *         await app.shot('wardrobe');
 *       }),
 *     ],
 *   });
 *
 * A check passes when its function returns and nothing went wrong behind its back: no uncaught
 * error or `console.error` on any page it opened, no failed request, no request to an outside
 * host, no crash screen, and no error answer from the stub server that the check did not ask
 * for. A check that expects one of those says so (`app.diagnostics.ignore(...)`, with
 * `'crash screen'` for that one, or `t.allowServerErrors()`).
 */
import type { BuildEnv, BuildVariant, BuildVariantName } from './build';
import type { AppHandle, OpenAppOptions } from './page';
import type { StubServer } from './stubServer';

/** What a check is given. */
export interface CheckContext {
  /** Name of the flow and of this check. */
  readonly flow: string;
  readonly name: string;
  /** Origin this flow's build is served on. */
  readonly origin: string;
  /** Base URL of the stub AI server, or `null` when the flow's build has no server configured. */
  readonly apiUrl: string | null;
  /** The `EXPO_PUBLIC_*` values the flow's build was made with. */
  readonly env: BuildEnv;
  /**
   * The stub AI server. It is shared by the whole run and reset before every check. It is running
   * even when the flow's build does not talk to it.
   */
  readonly stub: StubServer;
  /** Opens the app. Everything opened here is checked for problems and closed when the check ends. */
  open(options?: OpenAppOptions): Promise<AppHandle>;
  /** Runs part of a check under a title. When it fails, the title is part of the report. */
  step<T>(title: string, run: () => Promise<T>): Promise<T>;
  /** Adds a line to the report that is printed if the check fails, and always with `--verbose`. */
  note(text: string): void;
  /** Absolute path for a file in this check's folder of the output directory. */
  artifact(fileName: string): string;
  /** Do not fail this check for error answers of the stub server that it did not plan. */
  allowServerErrors(): void;
}

export interface CheckOptions {
  /** Fail the check when it takes longer than this. Default 60 seconds. */
  timeoutMs?: number;
  /** Skip the check, with the reason why. */
  skip?: string;
}

export interface Check extends CheckOptions {
  name: string;
  run(t: CheckContext): Promise<void>;
}

export interface Flow {
  /** Lower-case letters, digits and hyphens. Selects the flow on the command line and names its output folder. */
  name: string;
  description?: string;
  /** The build this flow runs against: one of `BUILD_VARIANTS` by name, or its own. Default `default`. */
  build?: BuildVariantName | BuildVariant;
  checks: readonly Check[];
}

const FLOW_NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** One check of a flow. */
export function check(
  name: string,
  run: (t: CheckContext) => Promise<void>,
  options: CheckOptions = {},
): Check {
  return { name, run, ...options };
}

/**
 * Declares a flow. Default-export the result from a `*.flow.ts` file.
 *
 * @throws Error when the name is not kebab-case, there are no checks, or two checks share a name.
 */
export function defineFlow(flow: Flow): Flow {
  if (!FLOW_NAME_PATTERN.test(flow.name)) {
    throw new Error(`Flow name "${flow.name}" must be lower-case letters, digits and hyphens.`);
  }
  if (flow.checks.length === 0) throw new Error(`Flow "${flow.name}" has no checks.`);
  const names = flow.checks.map((candidate) => candidate.name);
  const repeated = names.find((name, index) => names.indexOf(name) !== index);
  if (repeated !== undefined) throw new Error(`Flow "${flow.name}" has two checks called "${repeated}".`);
  return flow;
}

/** True for whatever `defineFlow` returns. */
export function isFlow(value: unknown): value is Flow {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Partial<Flow>;
  return typeof candidate.name === 'string' && Array.isArray(candidate.checks);
}
