/**
 * Exporting the web build the flows run against.
 *
 * Configuration reaches the app as `EXPO_PUBLIC_*` variables that are inlined when it is bundled
 * (see `src/config.ts`), so each configuration under test is its own build: a "variant". Every
 * variable the app reads is given an explicit value here, which keeps a developer's own `.env`
 * from leaking into the build under test.
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { backgroundTimeout } from './timers';

/** Absolute path of the repository root. */
export const REPO_ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));

/**
 * Path of the file that records what an export folder was built from. It sits next to the folder,
 * not in it: `expo export` empties its output folder before it writes.
 */
export const buildStampPath = (outDir: string): string => `${resolve(outDir)}.e2e-build.json`;

/** The `EXPO_PUBLIC_*` variables the app reads. */
export type BuildEnvKey =
  | 'EXPO_PUBLIC_API_URL'
  | 'EXPO_PUBLIC_API_TOKEN'
  | 'EXPO_PUBLIC_FREE_ITEM_LIMIT'
  | 'EXPO_PUBLIC_BILLING'
  | 'EXPO_PUBLIC_PRO_GATES_AI'
  | 'EXPO_PUBLIC_DEV_ROUTES';

export type BuildEnv = Record<BuildEnvKey, string>;

/**
 * The environment of the default variant: an AI server at `apiUrl`, developer routes on, and the
 * product defaults for everything else (free limit of 10, mock billing, Pro gates AI).
 */
export function baseBuildEnv(apiUrl: string): BuildEnv {
  return {
    EXPO_PUBLIC_API_URL: apiUrl,
    EXPO_PUBLIC_API_TOKEN: '',
    EXPO_PUBLIC_FREE_ITEM_LIMIT: '10',
    EXPO_PUBLIC_BILLING: 'mock',
    EXPO_PUBLIC_PRO_GATES_AI: '1',
    EXPO_PUBLIC_DEV_ROUTES: '1',
  };
}

/** A named build configuration: the base environment with these values changed. */
export interface BuildVariant {
  /** Lower-case letters, digits and hyphens. Becomes a folder name and a host name. */
  name: string;
  env: Partial<BuildEnv>;
}

/**
 * The variants every flow can ask for by name.
 * - `default`: server configured. What most flows want.
 * - `no-server`: no `EXPO_PUBLIC_API_URL`. The app as it is with no server at all.
 * - `open-ai`: free users may call the server too (`EXPO_PUBLIC_PRO_GATES_AI=0`).
 * - `no-billing`: purchasing disabled (`EXPO_PUBLIC_BILLING=none`).
 */
export const BUILD_VARIANTS = {
  default: { name: 'default', env: {} },
  'no-server': { name: 'no-server', env: { EXPO_PUBLIC_API_URL: '' } },
  'open-ai': { name: 'open-ai', env: { EXPO_PUBLIC_PRO_GATES_AI: '0' } },
  'no-billing': { name: 'no-billing', env: { EXPO_PUBLIC_BILLING: 'none' } },
} as const satisfies Record<string, BuildVariant>;

export type BuildVariantName = keyof typeof BUILD_VARIANTS;

const VARIANT_NAME_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$/;

/** Turns what a flow declares into a variant. A name must be one of `BUILD_VARIANTS`. */
export function resolveVariant(build: BuildVariantName | BuildVariant | undefined): BuildVariant {
  if (build === undefined) return BUILD_VARIANTS.default;
  if (typeof build === 'string') {
    const known: BuildVariant | undefined = BUILD_VARIANTS[build];
    if (!known) {
      throw new Error(
        `Unknown build variant "${String(build)}". Known: ${Object.keys(BUILD_VARIANTS).join(', ')}.`,
      );
    }
    return known;
  }
  if (!VARIANT_NAME_PATTERN.test(build.name)) {
    throw new Error(
      `Build variant name "${build.name}" must be lower-case letters, digits and hyphens (it becomes a host name).`,
    );
  }
  return build;
}

/** The full environment of a variant for a given server URL. */
export function variantEnv(variant: BuildVariant, apiUrl: string): BuildEnv {
  return { ...baseBuildEnv(apiUrl), ...variant.env };
}

export interface ExportWebOptions {
  /** Folder to export into. Created if missing. */
  outDir: string;
  /** Every `EXPO_PUBLIC_*` value of the build. Use `baseBuildEnv` or `variantEnv`. */
  env: BuildEnv;
  /**
   * Keep the folder as it is when it was built from the same `env` and the app's sources have not
   * changed since. Default false.
   */
  reuse?: boolean;
  /** Give up after this long. Default five minutes. */
  timeoutMs?: number;
  /** Aborting stops the bundler. */
  signal?: AbortSignal;
}

export interface ExportWebResult {
  outDir: string;
  /** True when an existing build was kept. */
  reused: boolean;
  durationMs: number;
}

interface BuildStamp {
  env: BuildEnv;
  /** `sourceFingerprint()` at the time of the export. */
  sources: string;
  /** When the export finished. `null` while it is running, and for good if it was cut short. */
  builtAt: string | null;
}

const sameEnv = (a: BuildEnv, b: Partial<Record<string, unknown>>): boolean =>
  (Object.keys(a) as BuildEnvKey[]).every((key) => a[key] === b[key]) &&
  Object.keys(b).length === Object.keys(a).length;

/** What goes into the bundle: these folders and files of the repository. */
const SOURCE_ROOTS = [
  'src',
  'assets',
  'public',
  'app.json',
  'package.json',
  'package-lock.json',
  'tsconfig.json',
];

/**
 * A cheap fingerprint of the app's sources: how many files, their total size and the newest
 * modification time. It changes whenever a source file is added, removed or saved.
 */
export async function sourceFingerprint(root: string = REPO_ROOT): Promise<string> {
  let files = 0;
  let bytes = 0;
  let newest = 0;
  const visit = async (path: string): Promise<void> => {
    const info = await stat(path).catch(() => null);
    if (info === null) return;
    if (info.isDirectory()) {
      for (const entry of await readdir(path)) {
        if (entry !== 'node_modules') await visit(join(path, entry));
      }
      return;
    }
    files += 1;
    bytes += info.size;
    newest = Math.max(newest, info.mtimeMs);
  };
  for (const entry of SOURCE_ROOTS) await visit(join(root, entry));
  return `${files} files, ${bytes} bytes, newest ${new Date(newest).toISOString()}`;
}

async function readStamp(outDir: string): Promise<BuildStamp | null> {
  try {
    const parsed: unknown = JSON.parse(await readFile(buildStampPath(outDir), 'utf8'));
    if (typeof parsed !== 'object' || parsed === null || !('env' in parsed)) return null;
    const { env } = parsed as { env: unknown };
    if (typeof env !== 'object' || env === null) return null;
    return parsed as BuildStamp;
  } catch {
    return null;
  }
}

/**
 * `expo export` deletes whatever is in its output folder. This makes sure that is only ever an
 * earlier export: a folder with other things in it is refused.
 */
async function assertExportFolder(outDir: string): Promise<void> {
  if (!existsSync(outDir)) return;
  const entries = await readdir(outDir);
  if (entries.length === 0 || existsSync(buildStampPath(outDir))) return;
  if (entries.includes('_expo') && entries.includes('index.html')) return;
  throw new Error(`Refusing to export into ${outDir}: it is not empty and is not an earlier web export.`);
}

/**
 * Exports the web build (`expo export -p web`) with the given configuration into `outDir`.
 *
 * Runs offline and non-interactively. With `reuse`, an existing export is kept when it was made
 * with the same configuration from the same sources (see `sourceFingerprint`).
 *
 * @throws Error carrying the end of the bundler's output when the export fails or times out.
 */
export async function exportWeb(options: ExportWebOptions): Promise<ExportWebResult> {
  const outDir = resolve(options.outDir);
  const startedAt = Date.now();
  const sources = await sourceFingerprint();

  if (options.reuse) {
    const stamp = await readStamp(outDir);
    if (
      stamp &&
      stamp.builtAt !== null &&
      stamp.sources === sources &&
      sameEnv(options.env, stamp.env) &&
      existsSync(join(outDir, 'index.html'))
    ) {
      return { outDir, reused: true, durationMs: Date.now() - startedAt };
    }
  }

  await assertExportFolder(outDir);
  await mkdir(outDir, { recursive: true });
  // Written before the export starts, so a folder left behind by an export that was cut short is
  // still recognised as this harness's, and is never mistaken for a finished build.
  const writeStamp = (stamp: BuildStamp): Promise<void> =>
    writeFile(buildStampPath(outDir), `${JSON.stringify(stamp, null, 2)}\n`);
  await writeStamp({ env: options.env, sources, builtAt: null });

  const require = createRequire(import.meta.url);
  const cli = require.resolve('expo/bin/cli', { paths: [REPO_ROOT] });
  const output: string[] = [];
  const timeoutMs = options.timeoutMs ?? 5 * 60_000;

  const code = await new Promise<number | 'timeout' | 'aborted'>((settle, reject) => {
    const child = spawn(process.execPath, [cli, 'export', '-p', 'web', '--output-dir', outDir], {
      cwd: REPO_ROOT,
      env: { ...process.env, CI: '1', EXPO_OFFLINE: '1', EXPO_NO_TELEMETRY: '1', ...options.env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let outcome: 'timeout' | 'aborted' | null = null;
    const stop = (reason: 'timeout' | 'aborted'): void => {
      outcome = reason;
      child.kill('SIGTERM');
      // The bundler normally exits at once; make sure a stuck one does not outlive the run.
      backgroundTimeout(() => child.kill('SIGKILL'), 3000);
    };
    const timer = setTimeout(() => stop('timeout'), timeoutMs);
    const onAbort = (): void => stop('aborted');
    if (options.signal?.aborted) onAbort();
    else options.signal?.addEventListener('abort', onAbort, { once: true });

    const collect = (chunk: Buffer): void => {
      output.push(chunk.toString('utf8'));
    };
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);
    child.on('error', reject);
    child.on('close', (exitCode) => {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', onAbort);
      settle(outcome ?? exitCode ?? 1);
    });
  });

  if (code !== 0 || !existsSync(join(outDir, 'index.html'))) {
    const tail = output.join('').trim().split('\n').slice(-40).join('\n');
    const why =
      code === 'timeout'
        ? `timed out after ${timeoutMs / 1000} s`
        : code === 'aborted'
          ? 'was stopped'
          : `failed (exit code ${code})`;
    throw new Error(`The web export ${why}.\n${tail}`);
  }

  await writeStamp({ env: options.env, sources, builtAt: new Date().toISOString() });
  return { outDir, reused: false, durationMs: Date.now() - startedAt };
}
