import { describe, expect, it } from 'vitest';

import { ApiError } from '@/services/apiClient';

import {
  AI_UNAVAILABLE_REASONS,
  aiNoticeFor,
  apiFailure,
  CONSENT_REQUIRED_FAILURE,
  describeAiAvailability,
  describeApiError,
  isConnectionFailure,
  resolveAiAvailability,
} from './aiAvailability';
import type { AiAvailabilityInput } from './aiAvailability';

const ready: AiAvailabilityInput = { serverStatus: 'ok', isPro: true, consent: true, proGatesAi: true };

describe('resolveAiAvailability', () => {
  it('is ready when the server is up, the user is Pro and has agreed', () => {
    expect(resolveAiAvailability(ready)).toEqual({ status: 'ready' });
  });

  it('reports each reason', () => {
    expect(resolveAiAvailability({ ...ready, serverStatus: 'unconfigured' })).toEqual({
      status: 'unavailable',
      reason: 'no_server',
    });
    expect(resolveAiAvailability({ ...ready, serverStatus: 'unreachable' })).toEqual({
      status: 'unavailable',
      reason: 'unreachable',
    });
    expect(resolveAiAvailability({ ...ready, serverStatus: 'no_ai' })).toEqual({
      status: 'unavailable',
      reason: 'no_model',
    });
    expect(resolveAiAvailability({ ...ready, isPro: false })).toEqual({
      status: 'unavailable',
      reason: 'not_pro',
    });
    expect(resolveAiAvailability({ ...ready, consent: false })).toEqual({
      status: 'unavailable',
      reason: 'no_consent',
    });
  });

  it('checks what cannot work before what the user can unlock', () => {
    const nothing: AiAvailabilityInput = {
      serverStatus: 'unconfigured',
      isPro: false,
      consent: false,
      proGatesAi: true,
    };
    expect(resolveAiAvailability(nothing)).toMatchObject({ reason: 'no_server' });
    expect(resolveAiAvailability({ ...nothing, serverStatus: 'unreachable' })).toMatchObject({
      reason: 'unreachable',
    });
    expect(resolveAiAvailability({ ...nothing, serverStatus: 'no_ai' })).toMatchObject({
      reason: 'no_model',
    });
    // Pro before consent: nobody is asked to agree to something they cannot use yet.
    expect(resolveAiAvailability({ ...nothing, serverStatus: 'ok' })).toMatchObject({ reason: 'not_pro' });
    expect(resolveAiAvailability({ ...nothing, serverStatus: 'ok', isPro: true })).toMatchObject({
      reason: 'no_consent',
    });
  });

  it('does not ask for Pro when Pro does not gate AI', () => {
    expect(resolveAiAvailability({ ...ready, isPro: false, proGatesAi: false })).toEqual({ status: 'ready' });
    expect(
      resolveAiAvailability({ ...ready, isPro: false, proGatesAi: false, consent: false }),
    ).toMatchObject({
      reason: 'no_consent',
    });
  });

  it('treats a server that has not been checked yet as reachable', () => {
    expect(resolveAiAvailability({ ...ready, serverStatus: 'unknown' })).toEqual({ status: 'ready' });
    expect(resolveAiAvailability({ ...ready, serverStatus: 'unknown', consent: false })).toMatchObject({
      reason: 'no_consent',
    });
  });

  it('lets a feature that needs no model through a server without one', () => {
    expect(resolveAiAvailability({ ...ready, serverStatus: 'no_ai', needsModel: false })).toEqual({
      status: 'ready',
    });
    expect(
      resolveAiAvailability({ ...ready, serverStatus: 'no_ai', needsModel: false, consent: false }),
    ).toMatchObject({
      reason: 'no_consent',
    });
  });

  it('returns the same object for the same answer', () => {
    expect(resolveAiAvailability(ready)).toBe(resolveAiAvailability({ ...ready }));
    expect(resolveAiAvailability({ ...ready, isPro: false })).toBe(
      resolveAiAvailability({ ...ready, isPro: false }),
    );
  });
});

describe('describeAiAvailability', () => {
  it('has nothing to say when ready', () => {
    expect(describeAiAvailability({ status: 'ready' })).toBeNull();
  });

  it('gives every reason words and the action that fixes it', () => {
    const fixes = Object.fromEntries(
      AI_UNAVAILABLE_REASONS.map((reason) => [reason, aiNoticeFor(reason).fix]),
    );
    expect(fixes).toEqual({
      no_server: 'settings',
      unreachable: 'retry',
      no_model: 'retry',
      not_pro: 'paywall',
      no_consent: 'consent',
    });
    for (const reason of AI_UNAVAILABLE_REASONS) {
      const notice = describeAiAvailability({ status: 'unavailable', reason });
      expect(notice?.reason).toBe(reason);
      expect(notice?.title.length).toBeGreaterThan(5);
      expect(notice?.message.length).toBeGreaterThan(20);
      expect(notice?.fixLabel.length).toBeGreaterThan(3);
      // Copy rules: no exclamation marks, sentence case.
      expect(`${notice?.title}${notice?.message}${notice?.fixLabel}`).not.toContain('!');
    }
  });
});

describe('describeApiError', () => {
  it('is silent for an aborted call', () => {
    expect(describeApiError(new ApiError('aborted'))).toBeNull();
    const domAbort = Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' });
    expect(describeApiError(domAbort)).toBeNull();
  });

  it('shows the server detail for a photo that cannot be used', () => {
    const failure = describeApiError(
      new ApiError('unusable_input', {
        status: 422,
        detail: 'No outfit is visible in the photo. Try a full-length shot.',
      }),
    );
    expect(failure).toEqual({
      code: 'unusable_input',
      message: 'No outfit is visible in the photo. Try a full-length shot.',
      retryable: false,
      needsNewInput: true,
    });
  });

  it('falls back to the client message when a photo error has no detail', () => {
    const failure = describeApiError(new ApiError('unusable_input', { status: 422, detail: '  ' }));
    expect(failure?.message).toBe(new ApiError('unusable_input').message);
  });

  it('never shows the server detail for other codes', () => {
    const failure = describeApiError(
      new ApiError('internal', { status: 500, detail: 'TypeError at stylist.ts:41' }),
    );
    expect(failure?.message).toBe(new ApiError('internal').message);
    expect(failure?.message).not.toContain('TypeError');
    expect(failure?.retryable).toBe(true);
  });

  it('marks what a retry cannot fix', () => {
    expect(describeApiError(new ApiError('network'))).toMatchObject({
      retryable: true,
      needsNewInput: false,
    });
    expect(describeApiError(new ApiError('timeout'))).toMatchObject({ retryable: true });
    expect(describeApiError(new ApiError('rate_limited'))).toMatchObject({ retryable: true });
    expect(describeApiError(new ApiError('ai_bad_output'))).toMatchObject({ retryable: true });
    expect(describeApiError(new ApiError('payload_too_large'))).toMatchObject({
      retryable: false,
      needsNewInput: true,
    });
    expect(describeApiError(new ApiError('ai_refused'))).toMatchObject({
      retryable: false,
      needsNewInput: true,
    });
    expect(describeApiError(new ApiError('unconfigured'))).toMatchObject({
      retryable: false,
      needsNewInput: false,
    });
    expect(describeApiError(new ApiError('unauthorized'))).toMatchObject({ retryable: false });
  });

  it('has plain words for anything unexpected', () => {
    expect(describeApiError(new Error('boom'))).toEqual({
      code: 'unknown',
      message: 'Something went wrong. Try again.',
      retryable: true,
      needsNewInput: false,
    });
    expect(describeApiError('nope')).toMatchObject({ code: 'unknown' });
    expect(describeApiError(null)).toMatchObject({ code: 'unknown' });
  });
});

describe('failure helpers', () => {
  it('knows which failures point at the connection', () => {
    expect(isConnectionFailure(apiFailure('network', 'x'))).toBe(true);
    expect(isConnectionFailure(apiFailure('timeout', 'x'))).toBe(true);
    expect(isConnectionFailure(apiFailure('ai_unavailable', 'x'))).toBe(true);
    expect(isConnectionFailure(apiFailure('unusable_input', 'x'))).toBe(false);
    expect(isConnectionFailure(apiFailure('rate_limited', 'x'))).toBe(false);
  });

  it('keeps consent failures retryable, since agreeing fixes them', () => {
    expect(CONSENT_REQUIRED_FAILURE).toMatchObject({
      code: 'consent_required',
      retryable: true,
      needsNewInput: false,
    });
  });
});
