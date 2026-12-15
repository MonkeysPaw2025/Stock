/**
 * Process entry point: read the environment, build the real dependencies, listen, and shut down
 * cleanly on SIGINT and SIGTERM. Run with `npm run server`.
 */
import { serve } from '@hono/node-server';

import { createAnthropicClient, createAnthropicStylist } from './ai/anthropic';
import { createApp } from './app';
import { ConfigError, loadConfig, type ServerConfig } from './config';

/** How long in-flight requests get to finish after a shutdown signal, in milliseconds. */
const SHUTDOWN_GRACE_MS = 10_000;

const logLine = (entry: object): void => {
  console.log(JSON.stringify(entry));
};

/** Load `.env` from the working directory when there is one. Variables already set in the environment win. */
function loadDotEnv(): void {
  try {
    process.loadEnvFile();
  } catch (error) {
    if (!(error instanceof Error) || !('code' in error) || error.code !== 'ENOENT') throw error;
  }
}

function readConfig(): ServerConfig {
  try {
    loadDotEnv();
    return loadConfig(process.env);
  } catch (error) {
    if (error instanceof ConfigError) {
      console.error(error.message);
      process.exit(1);
    }
    throw error;
  }
}

function main(): void {
  const config = readConfig();
  const ai = config.ai.enabled
    ? createAnthropicStylist({
        client: createAnthropicClient(),
        model: config.model,
        refusalFallback: config.ai.refusalFallback,
        onUsage: logLine,
      })
    : null;
  const app = createApp({ ai, config });

  const server = serve({ fetch: app.fetch, port: config.port }, (info) => {
    logLine({
      event: 'listening',
      port: info.port,
      model: config.model,
      aiConfigured: ai !== null,
      tokenRequired: config.apiToken !== null,
    });
  });

  let shuttingDown = false;
  const shutdown = (signal: NodeJS.Signals): void => {
    if (shuttingDown) return;
    shuttingDown = true;
    logLine({ event: 'shutdown', signal });
    // Stop accepting connections; exit once in-flight requests have finished.
    server.close((error) => process.exit(error === undefined ? 0 : 1));
    if ('closeIdleConnections' in server) server.closeIdleConnections();
    // No need to unref: the close callback above exits the process as soon as the server is idle.
    setTimeout(() => {
      // Grace period over: drop what is still open (long event streams, stalled uploads).
      if ('closeAllConnections' in server) server.closeAllConnections();
      else process.exit(0);
    }, SHUTDOWN_GRACE_MS);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main();
