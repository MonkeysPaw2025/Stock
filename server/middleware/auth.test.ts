import { describe, expect, it } from 'vitest';

import { createKeyHasher, parseBearerToken, tokensMatch } from './auth';

describe('parseBearerToken', () => {
  it('reads the token of a Bearer header, whatever the case of the scheme', () => {
    expect(parseBearerToken('Bearer abc.def-123')).toBe('abc.def-123');
    expect(parseBearerToken('bearer abc')).toBe('abc');
    expect(parseBearerToken('BEARER   abc  ')).toBe('abc');
  });

  it('returns null for anything else', () => {
    expect(parseBearerToken(undefined)).toBeNull();
    expect(parseBearerToken('')).toBeNull();
    expect(parseBearerToken('Bearer')).toBeNull();
    expect(parseBearerToken('Bearer ')).toBeNull();
    expect(parseBearerToken('Basic dXNlcjpwYXNz')).toBeNull();
    expect(parseBearerToken('Bearer two tokens')).toBeNull();
    expect(parseBearerToken('abc')).toBeNull();
  });
});

describe('tokensMatch', () => {
  it('accepts only the exact token', () => {
    expect(tokensMatch('correct horse', 'correct horse')).toBe(true);
    expect(tokensMatch('correct horsE', 'correct horse')).toBe(false);
    expect(tokensMatch('', 'correct horse')).toBe(false);
  });

  it('handles tokens of different lengths without throwing', () => {
    expect(tokensMatch('short', 'a much longer expected token')).toBe(false);
    expect(tokensMatch('a much longer presented token', 'short')).toBe(false);
  });
});

describe('createKeyHasher', () => {
  it('is stable within a process and reveals nothing of the key', () => {
    const hash = createKeyHasher(Buffer.from('fixed secret'));
    expect(hash('token:super-secret')).toBe(hash('token:super-secret'));
    expect(hash('token:super-secret')).toMatch(/^[0-9a-f]{12}$/);
    expect(hash('token:super-secret')).not.toBe(hash('token:super-secreu'));
  });

  it('differs between processes, so hashes cannot be matched against a precomputed table', () => {
    expect(createKeyHasher()('addr:203.0.113.7')).not.toBe(createKeyHasher()('addr:203.0.113.7'));
  });
});
