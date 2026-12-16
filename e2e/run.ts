/**
 * `npm run e2e`: builds the web app, serves it next to a stub AI server, and runs every flow in
 * `e2e/flows` in Chromium. Exits 0 when every check passed, 1 otherwise. See `e2e/README.md`.
 */
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { COMMON_ARGS, COMMON_USAGE, commonOptions } from './lib/options';
import { runFlows } from './lib/runner';
import type { Session } from './lib/session';

const USAGE = `Usage: npm run e2e -- [flow ...] [options]

  flow              run only this flow, or every flow whose name contains the word
                    (several may be given)
  --flow <name>     the same, as an option
  --grep <text>     run only checks whose name contains this
  --bail            stop at the first failed check
  --list            print the flows and their checks, and run nothing
  --flows-dir <dir> load flow files from this folder instead of e2e/flows
${COMMON_USAGE}
  -h, --help        this text

Examples:
  npm run e2e
  npm run e2e -- shell --port 4321 --api-port 8821 --out /tmp/my-e2e
  npm run e2e -- --flow wardrobe --grep "empty" --reuse`;

async function main(): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({
      args: process.argv.slice(2),
      allowPositionals: true,
      options: {
        ...COMMON_ARGS,
        flow: { type: 'string', multiple: true },
        grep: { type: 'string' },
        bail: { type: 'boolean' },
        list: { type: 'boolean' },
        'flows-dir': { type: 'string' },
      },
    });
  } catch (error) {
    console.error(`${error instanceof Error ? error.message : String(error)}\n\n${USAGE}`);
    return 2;
  }
  const { values, positionals } = parsed;
  if (values.help) {
    console.log(USAGE);
    return 0;
  }

  // Whatever happens, nothing this run started may stay behind.
  let session: Session | null = null;
  const interruption = new AbortController();
  const interrupt = (): void => {
    if (interruption.signal.aborted) process.exit(130);
    interruption.abort();
    console.error('\nInterrupted. Stopping.');
    void (session?.close() ?? Promise.resolve()).finally(() => process.exit(130));
  };
  process.on('SIGINT', interrupt);
  process.on('SIGTERM', interrupt);

  try {
    const result = await runFlows(
      {
        ...commonOptions(values),
        flows: [...(values.flow ?? []), ...positionals],
        grep: values.grep ?? null,
        bail: values.bail ?? false,
        list: values.list ?? false,
        signal: interruption.signal,
        ...(values['flows-dir'] ? { flowsDir: resolve(values['flows-dir']) } : {}),
      },
      (started) => {
        session = started;
      },
    );
    if (interruption.signal.aborted) return 130;
    if (values.list) return 0;
    return result.failed === 0 && result.passed > 0 ? 0 : 1;
  } catch (error) {
    if (interruption.signal.aborted) return 130;
    console.error(`\ne2e could not run: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(error);
    process.exit(1);
  },
);
