/**
 * The flow runner: finds the flow files, builds what they need, runs every check and reports one
 * line per check.
 */
import { readdirSync } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, relative } from 'node:path';

import { REPO_ROOT, resolveVariant, type BuildVariant } from './build';
import { isFlow, type Check, type CheckContext, type Flow } from './flow';
import type { CommonOptions } from './options';
import { describePage, isShowingCrashScreen, openApp, type AppHandle } from './page';
import { startSession, type Session } from './session';

/** Folder the flow files live in. */
export const FLOWS_DIR = join(REPO_ROOT, 'e2e', 'flows');
const FLOW_FILE_SUFFIX = '.flow.ts';
const DEFAULT_CHECK_TIMEOUT_MS = 60_000;

export interface RunOptions extends CommonOptions {
  /** Run only these flows: by exact name, or failing that every flow whose name contains the word. Empty runs all. */
  flows: readonly string[];
  /** Run only checks whose name contains this. */
  grep: string | null;
  /** Stop at the first failed check. */
  bail: boolean;
  /** Print the flows and their checks, and run nothing. */
  list: boolean;
  /** Folder to load flow files from. Default `e2e/flows`. */
  flowsDir?: string;
  /** Aborting ends the run after the check in progress, without reporting that check. */
  signal?: AbortSignal;
  /** Where the lines of the report go. Default `console.log`. */
  print?: (line: string) => void;
}

export interface RunResult {
  passed: number;
  failed: number;
  skipped: number;
}

interface LoadedFlow {
  flow: Flow;
  variant: BuildVariant;
  file: string;
}

/**
 * Loads every `*.flow.ts` in `e2e/flows`, in file-name order.
 *
 * @throws Error when a file does not default-export a flow, or two flows share a name.
 */
export function discoverFlows(directory: string = FLOWS_DIR): LoadedFlow[] {
  const require = createRequire(import.meta.url);
  const files = readdirSync(directory)
    .filter((name) => name.endsWith(FLOW_FILE_SUFFIX))
    .sort();
  const loaded = files.map((name): LoadedFlow => {
    const file = join(directory, name);
    const exported = (require(file) as { default?: unknown }).default;
    if (!isFlow(exported)) {
      throw new Error(`${display(file)} must default-export defineFlow({ name, checks }).`);
    }
    return { flow: exported, variant: resolveVariant(exported.build), file };
  });
  const names = loaded.map((entry) => entry.flow.name);
  const repeated = names.find((name, index) => names.indexOf(name) !== index);
  if (repeated !== undefined) throw new Error(`Two flow files define a flow called "${repeated}".`);

  // A variant name stands for one configuration: two flows may not mean different things by it.
  const byVariant = new Map<string, BuildVariant>();
  for (const { flow, variant } of loaded) {
    const known = byVariant.get(variant.name);
    if (known && JSON.stringify(known.env) !== JSON.stringify(variant.env)) {
      throw new Error(`Flow "${flow.name}" defines build "${variant.name}" differently from another flow.`);
    }
    byVariant.set(variant.name, variant);
  }
  return loaded;
}

const slug = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'check';

const seconds = (ms: number): string => `${(ms / 1000).toFixed(1)}s`;

/** A path as it is best printed: relative when it is under the working directory, otherwise whole. */
function display(path: string): string {
  const fromHere = relative(process.cwd(), path);
  return fromHere === '' || fromHere.startsWith('..') ? path : fromHere;
}

const errorText = (error: unknown): string =>
  error instanceof Error ? (error.stack ?? error.message) : String(error);

/** The message of an error without the stack frames that follow it. */
function errorMessage(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return text
    .split('\n')
    .filter((line) => !/^\s+at /.test(line))
    .join('\n')
    .trim();
}

interface CheckOutcome {
  status: 'passed' | 'failed' | 'skipped';
  durationMs: number;
  /** Lines to print under the check's line. */
  detail: string[];
}

async function runCheck(
  session: Session,
  entry: LoadedFlow,
  check: Check,
  options: RunOptions,
): Promise<CheckOutcome> {
  if (check.skip !== undefined)
    return { status: 'skipped', durationMs: 0, detail: [`skipped: ${check.skip}`] };

  const { flow, variant } = entry;
  const folder = join(options.outDir, flow.name, slug(check.name));
  const apps: AppHandle[] = [];
  const notes: string[] = [];
  const steps: string[] = [];
  const failedIn = new WeakMap<object, string>();
  let shots = 0;
  let serverErrorsAllowed = false;
  // Set when the check is over. A check that was timed out is still running and must not open more.
  let ended = false;

  session.stub.reset();
  const context: CheckContext = {
    flow: flow.name,
    name: check.name,
    origin: session.origin(variant.name),
    apiUrl: session.apiUrl(variant.name),
    env: session.env(variant.name),
    stub: session.stub,
    async open(openOptions) {
      if (ended) throw new Error('This check has ended.');
      const app = await openApp(
        {
          browser: session.browser,
          origin: session.origin(variant.name),
          apiUrl: session.apiUrl(variant.name),
          shotPath: (name, look) => {
            shots += 1;
            return join(folder, `${String(shots).padStart(2, '0')}-${slug(name)}.${look}.png`);
          },
        },
        openOptions,
      );
      apps.push(app);
      if (ended) {
        await app.close().catch(() => undefined);
        throw new Error('This check has ended.');
      }
      return app;
    },
    async step(title, run) {
      steps.push(title);
      try {
        return await run();
      } catch (error) {
        // Remember the innermost step an error came out of; the check may still catch it.
        if (typeof error === 'object' && error !== null && !failedIn.has(error)) {
          failedIn.set(error, steps.join(' > '));
        }
        throw error;
      } finally {
        steps.pop();
      }
    },
    note(text) {
      notes.push(text);
    },
    artifact: (fileName) => join(folder, fileName),
    allowServerErrors() {
      serverErrorsAllowed = true;
    },
  };

  const startedAt = Date.now();
  const problems: string[] = [];
  const timeoutMs = check.timeoutMs ?? DEFAULT_CHECK_TIMEOUT_MS;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const running = check.run(context);
    // If the timeout wins, the check is still running and will fail when its pages are closed.
    running.catch(() => undefined);
    await Promise.race([
      running,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(
          () => reject(new Error(`The check did not finish within ${seconds(timeoutMs)}.`)),
          timeoutMs,
        );
      }),
    ]);
  } catch (error) {
    const step = typeof error === 'object' && error !== null ? failedIn.get(error) : undefined;
    problems.push(step === undefined ? errorMessage(error) : `in step "${step}": ${errorMessage(error)}`);
    notes.push(errorText(error));
  } finally {
    clearTimeout(timer);
    ended = true;
  }

  // What went wrong behind the check's back.
  for (const app of apps) {
    problems.push(...app.diagnostics.problems());
    const crashed = `crash screen: the app is showing "Something went wrong" at ${app.page.url()}`;
    if ((await isShowingCrashScreen(app.page)) && !app.diagnostics.isIgnored(crashed)) problems.push(crashed);
  }
  if (!serverErrorsAllowed) {
    for (const call of session.stub.unexpectedErrors()) {
      const sent = JSON.stringify(call.body)?.slice(0, 300) ?? '';
      problems.push(
        `the server answered ${call.method} ${call.path} with ${call.status ?? 'an error'} ${call.errorCode ?? ''}, which the check did not plan. Sent: ${sent}`,
      );
    }
  }

  const detail: string[] = [];
  if (problems.length > 0) {
    await mkdir(folder, { recursive: true });
    const report: string[] = [`${flow.name} > ${check.name}`, '', ...problems, ''];
    for (const [index, app] of apps.entries()) {
      if (app.page.isClosed()) continue;
      const shot = join(folder, `FAILED-${index + 1}.${app.look}.png`);
      const saved = await app.page
        .screenshot({ path: shot, animations: 'disabled' })
        .then(() => true)
        .catch(() => false);
      const described = await describePage(app.page);
      report.push(
        `--- page ${index + 1} (${app.look})`,
        described,
        saved ? `screenshot: ${shot}` : 'no screenshot',
        '',
      );
      detail.push(...described.split('\n').slice(0, 2));
      if (saved) detail.push(`screenshot: ${display(shot)}`);
      const warnings = app.diagnostics.consoleWarnings;
      if (warnings.length > 0) report.push('console warnings:', ...warnings.slice(0, 20), '');
    }
    if (notes.length > 0) report.push('--- notes', ...notes, '');
    const calls = session.stub.calls;
    if (calls.length > 0) {
      report.push(
        '--- stub server calls',
        ...calls.map(
          (call) =>
            `${call.method} ${call.path} -> ${call.status ?? 'open'} ${call.errorCode ?? ''}${call.planned ? ' (planned)' : ''}`,
        ),
        '',
      );
    }
    const reportFile = join(folder, 'failure.txt');
    await writeFile(reportFile, report.join('\n'));
    detail.unshift(...problems.flatMap((problem) => problem.split('\n')).slice(0, 12));
    detail.push(`report: ${display(reportFile)}`);
  } else if (options.verbose) {
    detail.push(...notes);
  }

  await Promise.all(apps.map((app) => app.close().catch(() => undefined)));
  session.stub.reset();
  return { status: problems.length > 0 ? 'failed' : 'passed', durationMs: Date.now() - startedAt, detail };
}

/**
 * Runs the flows. Starts what is needed, always stops it again, and reports through `print`.
 *
 * @returns The counts. The run failed when `failed` is not zero or nothing was run at all.
 * @throws Error for anything that keeps the run from starting: a bad flow file, a taken port, a failed build.
 */
export async function runFlows(
  options: RunOptions,
  onSession?: (session: Session) => void,
): Promise<RunResult> {
  const print = options.print ?? ((line: string) => console.log(line));
  const all = discoverFlows(options.flowsDir ?? FLOWS_DIR);
  // A word that is exactly a flow's name selects that flow; otherwise every flow containing it.
  const wantedFlow = (name: string): boolean =>
    options.flows.length === 0 ||
    options.flows.some((wanted) =>
      all.some((entry) => entry.flow.name === wanted) ? name === wanted : name.includes(wanted),
    );
  const selected = all
    .filter((entry) => wantedFlow(entry.flow.name))
    .map((entry) => ({
      ...entry,
      checks: entry.flow.checks.filter((check) => options.grep === null || check.name.includes(options.grep)),
    }))
    .filter((entry) => entry.checks.length > 0);

  if (options.list) {
    for (const entry of all) {
      print(`${entry.flow.name}  (build: ${entry.variant.name})  ${display(entry.file)}`);
      for (const check of entry.flow.checks)
        print(`  ${check.name}${check.skip === undefined ? '' : `  [skipped: ${check.skip}]`}`);
    }
    return { passed: 0, failed: 0, skipped: 0 };
  }
  if (selected.length === 0) {
    throw new Error(
      all.length === 0
        ? `No flow files (*${FLOW_FILE_SUFFIX}) in ${display(options.flowsDir ?? FLOWS_DIR)}.`
        : `No flow or check matches. Flows: ${all.map((entry) => entry.flow.name).join(', ')}.`,
    );
  }

  const variants = [...new Map(selected.map((entry) => [entry.variant.name, entry.variant])).values()];
  const result: RunResult = { passed: 0, failed: 0, skipped: 0 };
  const startedAt = Date.now();
  print(`output  ${display(options.outDir)}`);

  const session = await startSession({
    port: options.port,
    apiPort: options.apiPort,
    distDir: options.distDir,
    reuse: options.reuse,
    variants,
    headed: options.headed,
    slowMo: options.slowMo,
    log: print,
    ...(options.verbose ? { onStubRequest: (line: string) => print(`        stub: ${line}`) } : {}),
  });
  onSession?.(session);

  try {
    run: for (const entry of selected) {
      // Screenshots of an earlier run would be mistaken for this one's. When only some checks of
      // the flow run, the others keep theirs.
      const flowFolder = join(options.outDir, entry.flow.name);
      const stale =
        entry.checks.length === entry.flow.checks.length
          ? [flowFolder]
          : entry.checks.map((check) => join(flowFolder, slug(check.name)));
      for (const folder of stale) await rm(folder, { recursive: true, force: true });
      print('');
      print(`${entry.flow.name}  (build: ${entry.variant.name})`);
      for (const check of entry.checks) {
        if (options.signal?.aborted) break run;
        const outcome = await runCheck(session, entry, check, options);
        // An interrupted check fails only because its browser was taken away.
        if (options.signal?.aborted) break run;
        result[outcome.status] += 1;
        const label = outcome.status === 'passed' ? 'ok  ' : outcome.status === 'failed' ? 'FAIL' : 'skip';
        print(
          `  ${label}  ${check.name}  ${outcome.status === 'skipped' ? '' : seconds(outcome.durationMs)}`.trimEnd(),
        );
        for (const line of outcome.detail) print(`        ${line}`);
        if (outcome.status === 'failed' && options.bail) break run;
      }
    }
  } finally {
    await session.close();
  }

  print('');
  const total = result.passed + result.failed + result.skipped;
  print(
    `${total} ${total === 1 ? 'check' : 'checks'}: ${result.passed} passed, ${result.failed} failed, ${result.skipped} skipped in ${seconds(Date.now() - startedAt)}`,
  );
  return result;
}
