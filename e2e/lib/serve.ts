/**
 * Static server for exported web builds, in the test process so it can never outlive a run.
 *
 * Behaves like `scripts/serve-dist.mjs`: files are served as they are and any path without a file
 * extension that matches no file gets `index.html`, which is what a single-page export needs.
 *
 * One server can hold several builds. Each is reached under its own host name on the same port,
 * `http://<name>.localhost:<port>` (browsers resolve every `*.localhost` name to this machine), so
 * every build is its own origin with its own storage. Requests for any other host name, such as
 * `127.0.0.1`, get the first build.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.ttf': 'font/ttf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.map': 'application/json',
  '.wasm': 'application/wasm',
};

export interface ServeStaticOptions {
  /** Port to listen on. `0` lets the system choose; read the result's `port`. */
  port: number;
  /** One folder, or folders by build name for several builds on one port. */
  root: string | Readonly<Record<string, string>>;
}

export interface StaticServer {
  readonly port: number;
  /** Origin of the first (or only) build: `http://127.0.0.1:<port>`. */
  readonly origin: string;
  /** Origin of a named build: `http://<name>.localhost:<port>`. */
  originFor(name: string): string;
  /** Every origin this server answers on, for a CORS allow-list. */
  readonly origins: readonly string[];
  /** Stops listening and drops open connections. Safe to call twice. */
  close(): Promise<void>;
}

async function fileFor(root: string, urlPath: string): Promise<string | null> {
  let decoded: string;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  const candidate = resolve(join(root, normalize(decoded)));
  if (candidate !== root && !candidate.startsWith(root + sep)) return null;
  try {
    const found = await stat(candidate);
    if (found.isFile()) return candidate;
    if (found.isDirectory()) {
      const index = join(candidate, 'index.html');
      if ((await stat(index)).isFile()) return index;
    }
  } catch {
    // Not a file: the caller decides whether the single-page fallback applies.
  }
  return null;
}

/** Listens on `port` and resolves once the server accepts connections. Rejects when the port is taken. */
export function listen(server: Server, port: number, host = '127.0.0.1'): Promise<number> {
  return new Promise((resolvePort, reject) => {
    const onError = (error: NodeJS.ErrnoException): void => {
      reject(
        error.code === 'EADDRINUSE'
          ? new Error(`Port ${port} is already in use. Choose another one (--port, --api-port).`)
          : error,
      );
    };
    server.once('error', onError);
    server.listen(port, host, () => {
      server.off('error', onError);
      const address = server.address();
      resolvePort(typeof address === 'object' && address !== null ? address.port : port);
    });
  });
}

/** Stops a server now: open connections (keep-alive, event streams) are dropped, not waited for. */
export function closeServer(server: Server): Promise<void> {
  return new Promise((done) => {
    if (!server.listening) {
      done();
      return;
    }
    server.close(() => done());
    server.closeAllConnections();
  });
}

/** Serves one or more exported builds. See the file header for how several builds share a port. */
export async function serveStatic(options: ServeStaticOptions): Promise<StaticServer> {
  const roots = new Map<string, string>(
    typeof options.root === 'string'
      ? [['default', resolve(options.root)]]
      : Object.entries(options.root).map(([name, folder]) => [name, resolve(folder)]),
  );
  const [firstRoot] = roots.values();
  if (firstRoot === undefined) throw new Error('serveStatic needs at least one folder.');

  const rootForHost = (host: string | undefined): string => {
    const name = (host ?? '').split(':')[0]?.toLowerCase() ?? '';
    const label = name.endsWith('.localhost') ? name.slice(0, -'.localhost'.length) : '';
    return roots.get(label) ?? firstRoot;
  };

  const handle = async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
    const root = rootForHost(request.headers.host);
    const { pathname } = new URL(request.url ?? '/', 'http://localhost');
    let file = await fileFor(root, pathname);
    if (file === null && extname(pathname) === '') file = join(root, 'index.html');
    if (file === null) {
      response.writeHead(404, { 'content-type': 'text/plain' });
      response.end('Not found');
      return;
    }
    const body = await readFile(file);
    response.writeHead(200, {
      'content-type': CONTENT_TYPES[extname(file)] ?? 'application/octet-stream',
      'cache-control': 'no-store',
    });
    response.end(request.method === 'HEAD' ? undefined : body);
  };

  const server = createServer((request, response) => {
    handle(request, response).catch((error: unknown) => {
      if (!response.headersSent) response.writeHead(500, { 'content-type': 'text/plain' });
      response.end(String(error));
    });
  });
  const port = await listen(server, options.port);
  const originFor = (name: string): string => `http://${name}.localhost:${port}`;

  return {
    port,
    origin: `http://127.0.0.1:${port}`,
    originFor,
    origins: [`http://127.0.0.1:${port}`, `http://localhost:${port}`, ...[...roots.keys()].map(originFor)],
    close: () => closeServer(server),
  };
}
