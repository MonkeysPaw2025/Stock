/**
 * Everything a run needs, started together and stopped together: the stub AI server, the builds
 * of the variants in use, the static server in front of them, and the browser.
 */
import { join, resolve } from 'node:path';

import { exportWeb, variantEnv, type BuildEnv, type BuildVariant } from './build';
import { loadPlaywright, type Browser } from './pw';
import { serveStatic, type StaticServer } from './serve';
import { startStubServer, type StubServer } from './stubServer';

export interface SessionOptions {
  /** Port of the static server. Every variant is served on it, each under its own host name. */
  port: number;
  /** Port of the stub AI server. Builds are made to talk to it, so it is part of what a build is. */
  apiPort: number;
  /** Folder the builds go into, one subfolder per variant. */
  distDir: string;
  /** Keep builds that were made with the same configuration from the same sources. Default false. */
  reuse?: boolean;
  /** The variants to build and serve. */
  variants: readonly BuildVariant[];
  /** Show the browser window. Default false. */
  headed?: boolean;
  /** Slow every browser action down by this many milliseconds. Default 0. */
  slowMo?: number;
  /** Start without a browser (to list or serve only). Default false. */
  noBrowser?: boolean;
  /** Progress lines: what was started, what was built. */
  log?: (line: string) => void;
  /** One line per request the stub server answers. */
  onStubRequest?: (line: string) => void;
}

export interface Session {
  readonly stub: StubServer;
  readonly static: StaticServer;
  /** The browser. Throws when the session was started with `noBrowser`. */
  readonly browser: Browser;
  /** Origin a variant is served on. */
  origin(variant: string): string;
  /** The configuration a variant was built with. */
  env(variant: string): BuildEnv;
  /** The server URL a variant talks to, or `null` when it was built without one. */
  apiUrl(variant: string): string | null;
  /** Stops everything this session started. Safe to call twice, and while it is still starting. */
  close(): Promise<void>;
}

/**
 * Starts the servers first (so a taken port fails before any build time is spent), then builds,
 * then the browser.
 *
 * @throws Error when a port is taken, a build fails, or the browser cannot start. Whatever had
 * been started by then is stopped again.
 */
export async function startSession(options: SessionOptions): Promise<Session> {
  const log = options.log ?? (() => undefined);
  const stopBuilds = new AbortController();
  const closers: (() => Promise<void>)[] = [];
  let closed = false;
  const close = async (): Promise<void> => {
    if (closed) return;
    closed = true;
    stopBuilds.abort();
    for (const closer of closers.reverse()) await closer().catch(() => undefined);
  };

  try {
    const names = options.variants.map((variant) => variant.name);
    const repeated = names.find((name, index) => names.indexOf(name) !== index);
    if (repeated !== undefined) throw new Error(`Two build variants are called "${repeated}".`);
    const distDir = resolve(options.distDir);
    const folders = Object.fromEntries(names.map((name) => [name, join(distDir, name)]));

    const staticServer = await serveStatic({ port: options.port, root: folders });
    closers.push(() => staticServer.close());
    const stub = await startStubServer({
      port: options.apiPort,
      corsOrigins: staticServer.origins,
      ...(options.onStubRequest ? { onRequest: options.onStubRequest } : {}),
    });
    closers.push(() => stub.close());
    log(`static  ${staticServer.origin}`);
    log(`stub    ${stub.url}`);

    const envs = new Map<string, BuildEnv>();
    for (const variant of options.variants) {
      const env = variantEnv(variant, stub.url);
      envs.set(variant.name, env);
      const built = await exportWeb({
        outDir: join(distDir, variant.name),
        env,
        reuse: options.reuse ?? false,
        signal: stopBuilds.signal,
      });
      log(
        `build   ${variant.name.padEnd(12)} ${(built.durationMs / 1000).toFixed(1)}s${built.reused ? ' (reused)' : ''}`,
      );
    }

    let browser: Browser | null = null;
    if (!options.noBrowser) {
      const launched = await loadPlaywright().chromium.launch({
        headless: !options.headed,
        ...(options.slowMo ? { slowMo: options.slowMo } : {}),
      });
      browser = launched;
      closers.push(() => launched.close());
    }

    const envOf = (variant: string): BuildEnv => {
      const env = envs.get(variant);
      if (!env) throw new Error(`Build variant "${variant}" is not part of this session.`);
      return env;
    };

    return {
      stub,
      static: staticServer,
      get browser() {
        if (browser === null) throw new Error('This session was started without a browser.');
        return browser;
      },
      origin(variant) {
        envOf(variant);
        return staticServer.originFor(variant);
      },
      env: envOf,
      apiUrl: (variant) => envOf(variant).EXPO_PUBLIC_API_URL || null,
      close,
    };
  } catch (error) {
    await close();
    throw error;
  }
}
