/**
 * Command-line options shared by the runner (`run.ts`) and the screenshot tool (`shot.ts`).
 * Each has an environment variable behind it, so a shell can set its ports and folders once.
 */
import { join, resolve } from 'node:path';

import { REPO_ROOT } from './build';

export interface CommonOptions {
  /** Static server port. `--port`, `E2E_PORT`. Default 4310. */
  port: number;
  /** Stub AI server port. `--api-port`, `E2E_API_PORT`. Default 8810. */
  apiPort: number;
  /** Where screenshots and reports go. `--out`, `E2E_OUT`. Default `e2e/artifacts`. */
  outDir: string;
  /** Where builds go. `--dist`, `E2E_DIST`. Default `<out>/dist`. */
  distDir: string;
  /** Keep builds made with the same configuration from the same sources. `--reuse`, `E2E_REUSE=1`. */
  reuse: boolean;
  /** Show the browser. `--headed`. */
  headed: boolean;
  /** Milliseconds to slow each browser action by. `--slow-mo`. */
  slowMo: number;
  /** Print more: stub server requests, notes of passing checks. `--verbose`. */
  verbose: boolean;
}

/** The `parseArgs` option table for the common options. */
export const COMMON_ARGS = {
  port: { type: 'string' },
  'api-port': { type: 'string' },
  out: { type: 'string' },
  dist: { type: 'string' },
  reuse: { type: 'boolean' },
  headed: { type: 'boolean' },
  'slow-mo': { type: 'string' },
  verbose: { type: 'boolean' },
  help: { type: 'boolean', short: 'h' },
} as const;

export const COMMON_USAGE = `  --port <n>        static server port (default 4310, or E2E_PORT)
  --api-port <n>    stub AI server port (default 8810, or E2E_API_PORT)
  --out <dir>       where screenshots and reports go (default e2e/artifacts, or E2E_OUT)
  --dist <dir>      where builds go (default <out>/dist, or E2E_DIST)
  --reuse           keep a build that was made with the same configuration from the
                    same sources (or E2E_REUSE=1)
  --headed          show the browser
  --slow-mo <ms>    slow each browser action down
  --verbose         also print stub server requests and notes of passing checks`;

function port(value: string | undefined, fallback: number, name: string): number {
  if (value === undefined || value === '') return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65_535) {
    throw new Error(`${name} must be a port number from 1 to 65535, got "${value}".`);
  }
  return parsed;
}

type CommonValues = {
  [Key in keyof typeof COMMON_ARGS]?: (typeof COMMON_ARGS)[Key]['type'] extends 'boolean' ? boolean : string;
};

/** Turns parsed arguments and the environment into options. Relative paths are taken from the working directory. */
export function commonOptions(values: CommonValues, env: NodeJS.ProcessEnv = process.env): CommonOptions {
  const out = values.out ?? env.E2E_OUT;
  const outDir = out ? resolve(out) : join(REPO_ROOT, 'e2e', 'artifacts');
  const dist = values.dist ?? env.E2E_DIST;
  const slowMo = Number(values['slow-mo'] ?? 0);
  if (!Number.isFinite(slowMo) || slowMo < 0) throw new Error('--slow-mo must be a number of milliseconds.');
  const options: CommonOptions = {
    port: port(values.port ?? env.E2E_PORT, 4310, '--port'),
    apiPort: port(values['api-port'] ?? env.E2E_API_PORT, 8810, '--api-port'),
    outDir,
    distDir: dist ? resolve(dist) : join(outDir, 'dist'),
    reuse: values.reuse ?? ['1', 'true'].includes(env.E2E_REUSE ?? ''),
    headed: values.headed ?? false,
    slowMo,
    verbose: values.verbose ?? false,
  };
  if (options.port === options.apiPort) throw new Error('--port and --api-port must differ.');
  return options;
}
