/**
 * Environment parsing. Everything the server reads from `process.env` is declared here, parsed with
 * zod, and turned into one immutable `ServerConfig`. Nothing else in `server/` reads the environment
 * (the Anthropic SDK resolves its own credentials; see "AI availability" below).
 *
 * AI availability
 * The SDK resolves credentials in this order: `ANTHROPIC_API_KEY`, then `ANTHROPIC_AUTH_TOKEN`, then
 * an `ant auth login` profile (or workload identity) on the machine. A profile cannot be detected
 * from the environment, so:
 * - a non-empty `ANTHROPIC_API_KEY` or `ANTHROPIC_AUTH_TOKEN` turns AI on;
 * - `AI_ENABLED=1` turns AI on with neither set, trusting the SDK to find a profile;
 * - `AI_ENABLED=0` turns AI off regardless (cutout-only server).
 * The values of the credential variables are never copied into the config.
 */
import { z } from 'zod';

import { MAX_IMAGE_BASE64_LENGTH } from '../src/shared/api';

/** Model used when `STYLIST_MODEL` is not set. */
export const DEFAULT_MODEL = 'claude-opus-5-5';
/** Port used when `PORT` is not set. */
export const DEFAULT_PORT = 8787;
/** Requests per minute per client when `RATE_LIMIT_PER_MINUTE` is not set. */
export const DEFAULT_RATE_LIMIT_PER_MINUTE = 30;
/**
 * Default request body cap: two images at the contract's largest base64 size (the outfit battle),
 * plus 1 MiB for the JSON around them (a 400-garment wardrobe and a full chat history fit in that).
 */
export const DEFAULT_MAX_BODY_BYTES = 2 * MAX_IMAGE_BASE64_LENGTH + 1_048_576;

/** Where model credentials are expected to come from. `none` means AI routes answer `ai_unavailable`. */
export type AiCredentialSource = 'api_key' | 'auth_token' | 'profile' | 'none';

/** Parsed, validated server configuration. */
export interface ServerConfig {
  /** TCP port to listen on. `0` lets the OS pick one. */
  readonly port: number;
  /** Model id for every AI route. */
  readonly model: string;
  /** Shared bearer token required on `/v1/*`, or `null` when the server is open. */
  readonly apiToken: string | null;
  /** Allowed browser origins (exact `scheme://host[:port]`). Empty means any origin. */
  readonly corsOrigins: readonly string[];
  /** Token-bucket size and refill per minute, per client. `0` disables rate limiting. */
  readonly rateLimitPerMinute: number;
  /** Largest accepted request body, in bytes. */
  readonly maxBodyBytes: number;
  /**
   * Take the client address from the last `X-Forwarded-For` entry. Only correct behind exactly one
   * reverse proxy that appends to that header; leave off when clients connect directly.
   */
  readonly trustProxy: boolean;
  readonly ai: {
    /** Whether a `StylistAi` should be built. */
    readonly enabled: boolean;
    readonly credentialSource: AiCredentialSource;
    /** Retry policy-declined requests on the provider's default fallback model, server-side. */
    readonly refusalFallback: boolean;
  };
  /** Reported by `GET /health`. */
  readonly version: string;
}

/** Thrown by `loadConfig` with a message that names the offending variable. Safe to print. */
export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigError';
  }
}

const TRUE_WORDS = new Set(['1', 'true', 'yes', 'on']);
const FALSE_WORDS = new Set(['0', 'false', 'no', 'off']);

const flag = z
  .string()
  .transform((value) => value.trim().toLowerCase())
  .refine((value) => TRUE_WORDS.has(value) || FALSE_WORDS.has(value), 'must be 1 or 0')
  .transform((value) => TRUE_WORDS.has(value));

const integer = (min: number, max: number) =>
  z
    .string()
    .trim()
    .regex(/^\d{1,15}$/, `must be a whole number from ${min} to ${max}`)
    .transform(Number)
    .refine((value) => value >= min && value <= max, `must be a whole number from ${min} to ${max}`);

/** One origin per entry, normalised to `scheme://host[:port]`. `*` or an empty list means any origin. */
const originList = z.string().transform((value, context) => {
  const origins: string[] = [];
  for (const entry of value.split(',')) {
    const trimmed = entry.trim();
    if (trimmed === '') continue;
    if (trimmed === '*') return [];
    let url: URL;
    try {
      url = new URL(trimmed);
    } catch {
      context.addIssue({
        code: 'custom',
        message: 'must be a comma-separated list of origins like https://app.example.com',
      });
      return z.NEVER;
    }
    if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.origin === 'null') {
      context.addIssue({
        code: 'custom',
        message: 'must only list origins that start with http:// or https://',
      });
      return z.NEVER;
    }
    if (!origins.includes(url.origin)) origins.push(url.origin);
  }
  return origins;
});

const EnvSchema = z.object({
  PORT: integer(0, 65_535).default(DEFAULT_PORT),
  STYLIST_MODEL: z.string().trim().min(1).max(200).default(DEFAULT_MODEL),
  APP_API_TOKEN: z.string().min(1).max(512).optional(),
  CORS_ORIGINS: originList.default([]),
  RATE_LIMIT_PER_MINUTE: integer(0, 100_000).default(DEFAULT_RATE_LIMIT_PER_MINUTE),
  MAX_BODY_BYTES: integer(1024, 1_073_741_824).default(DEFAULT_MAX_BODY_BYTES),
  TRUST_PROXY: flag.default(false),
  AI_ENABLED: flag.optional(),
  AI_REFUSAL_FALLBACK: flag.default(true),
  ANTHROPIC_API_KEY: z.string().optional(),
  ANTHROPIC_AUTH_TOKEN: z.string().optional(),
  npm_package_version: z.string().max(64).optional(),
});

type EnvKey = keyof z.input<typeof EnvSchema>;
const ENV_KEYS = Object.keys(EnvSchema.shape) as EnvKey[];

function resolveAi(
  env: z.output<typeof EnvSchema>,
): Pick<ServerConfig['ai'], 'enabled' | 'credentialSource'> {
  const source: AiCredentialSource = env.ANTHROPIC_API_KEY
    ? 'api_key'
    : env.ANTHROPIC_AUTH_TOKEN
      ? 'auth_token'
      : env.AI_ENABLED === true
        ? 'profile'
        : 'none';
  const enabled = env.AI_ENABLED === false ? false : source !== 'none';
  return { enabled, credentialSource: enabled ? source : 'none' };
}

/**
 * Parse the environment into a `ServerConfig`. Unset and empty variables fall back to defaults
 * (an `.env` file with `APP_API_TOKEN=` means "no token").
 *
 * @throws ConfigError naming the first invalid variable. The message never contains a value.
 */
export function loadConfig(env: Readonly<Record<string, string | undefined>>): ServerConfig {
  const present: Record<string, string> = {};
  for (const key of ENV_KEYS) {
    const value = env[key];
    if (value !== undefined && value.trim() !== '') present[key] = value;
  }

  const parsed = EnvSchema.safeParse(present);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const name = String(issue?.path[0] ?? 'environment');
    throw new ConfigError(`Invalid configuration: ${name} ${describeEnvIssue(issue?.message)}`);
  }

  const data = parsed.data;
  return {
    port: data.PORT,
    model: data.STYLIST_MODEL,
    apiToken: data.APP_API_TOKEN ?? null,
    corsOrigins: data.CORS_ORIGINS,
    rateLimitPerMinute: data.RATE_LIMIT_PER_MINUTE,
    maxBodyBytes: data.MAX_BODY_BYTES,
    trustProxy: data.TRUST_PROXY,
    ai: { ...resolveAi(data), refusalFallback: data.AI_REFUSAL_FALLBACK },
    version: data.npm_package_version ?? '0.0.0',
  };
}

/** Our own messages (they all start with "must") are safe to show; anything else gets a generic phrase. */
function describeEnvIssue(message: string | undefined): string {
  return message !== undefined && message.startsWith('must ') ? message : 'is not valid';
}
