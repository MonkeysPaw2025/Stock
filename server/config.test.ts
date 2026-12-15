import { describe, expect, it } from 'vitest';

import {
  ConfigError,
  DEFAULT_MAX_BODY_BYTES,
  DEFAULT_MODEL,
  DEFAULT_PORT,
  DEFAULT_RATE_LIMIT_PER_MINUTE,
  loadConfig,
} from './config';

describe('loadConfig', () => {
  it('runs with an empty environment: defaults, open server, AI off', () => {
    const config = loadConfig({});
    expect(config).toMatchObject({
      port: DEFAULT_PORT,
      model: DEFAULT_MODEL,
      apiToken: null,
      corsOrigins: [],
      rateLimitPerMinute: DEFAULT_RATE_LIMIT_PER_MINUTE,
      maxBodyBytes: DEFAULT_MAX_BODY_BYTES,
      trustProxy: false,
      ai: { enabled: false, credentialSource: 'none', refusalFallback: true },
    });
    expect(DEFAULT_MODEL).toBe('claude-opus-5-5');
    expect(DEFAULT_PORT).toBe(8787);
    expect(DEFAULT_RATE_LIMIT_PER_MINUTE).toBe(30);
  });

  it('treats empty variables as unset, the way a copied .env.example leaves them', () => {
    const config = loadConfig({ APP_API_TOKEN: '', ANTHROPIC_API_KEY: '  ', PORT: '', CORS_ORIGINS: '' });
    expect(config.apiToken).toBeNull();
    expect(config.ai.enabled).toBe(false);
    expect(config.port).toBe(DEFAULT_PORT);
  });

  it('sizes the default body limit for two images at the contract maximum', () => {
    expect(DEFAULT_MAX_BODY_BYTES).toBeGreaterThanOrEqual(2 * 8_000_000);
  });

  it('reads every documented variable', () => {
    const config = loadConfig({
      PORT: '9000',
      STYLIST_MODEL: ' claude-sonnet-5-5 ',
      APP_API_TOKEN: 'shared-token',
      CORS_ORIGINS: 'https://app.example.com, http://localhost:8081/ ,https://app.example.com',
      RATE_LIMIT_PER_MINUTE: '5',
      MAX_BODY_BYTES: '4096',
      TRUST_PROXY: 'true',
      AI_REFUSAL_FALLBACK: '0',
      npm_package_version: '1.2.3',
    });
    expect(config).toMatchObject({
      port: 9000,
      model: 'claude-sonnet-5-5',
      apiToken: 'shared-token',
      corsOrigins: ['https://app.example.com', 'http://localhost:8081'],
      rateLimitPerMinute: 5,
      maxBodyBytes: 4096,
      trustProxy: true,
      version: '1.2.3',
    });
    expect(config.ai.refusalFallback).toBe(false);
  });

  it('treats a wildcard origin as "any origin"', () => {
    expect(loadConfig({ CORS_ORIGINS: 'https://a.example, *' }).corsOrigins).toEqual([]);
  });

  describe('AI availability', () => {
    it('is on with an API key', () => {
      expect(loadConfig({ ANTHROPIC_API_KEY: 'sk-ant-test' }).ai).toMatchObject({
        enabled: true,
        credentialSource: 'api_key',
      });
    });

    it('is on with an auth token, and the API key wins when both are set (as in the SDK)', () => {
      expect(loadConfig({ ANTHROPIC_AUTH_TOKEN: 'token' }).ai.credentialSource).toBe('auth_token');
      expect(
        loadConfig({ ANTHROPIC_AUTH_TOKEN: 'token', ANTHROPIC_API_KEY: 'key' }).ai.credentialSource,
      ).toBe('api_key');
    });

    it('is on with AI_ENABLED=1 alone, relying on a signed-in profile', () => {
      expect(loadConfig({ AI_ENABLED: '1' }).ai).toMatchObject({
        enabled: true,
        credentialSource: 'profile',
      });
    });

    it('is forced off by AI_ENABLED=0 even when a key is present', () => {
      expect(loadConfig({ AI_ENABLED: '0', ANTHROPIC_API_KEY: 'sk-ant-test' }).ai).toMatchObject({
        enabled: false,
        credentialSource: 'none',
      });
    });

    it('never copies a credential into the config', () => {
      const config = loadConfig({
        ANTHROPIC_API_KEY: 'sk-ant-very-secret',
        ANTHROPIC_AUTH_TOKEN: 'oauth-very-secret',
      });
      expect(JSON.stringify(config)).not.toContain('very-secret');
    });
  });

  describe('invalid values', () => {
    it.each([
      ['PORT', 'eighty'],
      ['PORT', '70000'],
      ['PORT', '-1'],
      ['RATE_LIMIT_PER_MINUTE', '1.5'],
      ['MAX_BODY_BYTES', '10'],
      ['TRUST_PROXY', 'maybe'],
      ['AI_ENABLED', '2'],
      ['CORS_ORIGINS', 'not a url'],
      ['CORS_ORIGINS', 'ftp://files.example.com'],
    ])('rejects %s=%s with an error that names the variable', (name, value) => {
      expect(() => loadConfig({ [name]: value })).toThrow(ConfigError);
      expect(() => loadConfig({ [name]: value })).toThrow(new RegExp(`^Invalid configuration: ${name} `));
    });

    it('does not echo the offending value', () => {
      let message = '';
      try {
        loadConfig({ APP_API_TOKEN: 'x'.repeat(600) });
      } catch (error) {
        message = error instanceof Error ? error.message : '';
      }
      expect(message).toBe('Invalid configuration: APP_API_TOKEN is not valid');
    });
  });
});
