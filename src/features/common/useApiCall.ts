/**
 * Runs one call to the AI server and holds its state: idle, running, failed or done.
 *
 *   const check = useApiCall(api.outfitCheck);
 *   ai.request(() => void check.run({ image, context, profile }));
 *   if (check.status === 'failed') <Banner tone="danger" message={check.error.message}
 *       action={check.error.retryable ? { label: 'Try again', onPress: () => void check.retry() } : undefined} />
 *
 * What it takes care of: the call is aborted when the component unmounts or another call
 * replaces it; the request is kept so a retry needs nothing re-entered; failures arrive as
 * words fit for the user (an aborted call is silent); and nothing is sent before the user has
 * agreed to it.
 */
import { useEffect, useRef, useState } from 'react';

import { useProfileStore, useSessionStore } from '@/state';

import { CONSENT_REQUIRED_FAILURE, describeApiError, isConnectionFailure } from './aiAvailability';
import type { ApiFailure } from './aiAvailability';

/** A function that performs the call: any method of `api`, or a wrapper around several. */
export type ApiCallFunction<Request, Response> = (
  request: Request,
  options: { signal: AbortSignal },
) => Promise<Response>;

/** Where a call stands. Narrow on `status`. */
export type ApiCallState<Request, Response> =
  | { status: 'idle'; request: Request | null; data: null; error: null }
  | { status: 'running'; request: Request; data: null; error: null }
  | { status: 'failed'; request: Request; data: null; error: ApiFailure }
  | { status: 'done'; request: Request; data: Response; error: null };

/** Options for {@link useApiCall}. */
export interface UseApiCallOptions<Request, Response> {
  /** Called with the answer, before the state turns `done`. Not called for a call that was replaced or aborted. */
  onSuccess?: (data: Response, request: Request) => void;
  /** Called with the failure. Not called for an aborted call. */
  onError?: (error: ApiFailure, request: Request) => void;
}

/** What {@link useApiCall} returns: the state, flattened, plus the actions. */
export type ApiCall<Request, Response> = ApiCallState<Request, Response> & {
  /** Shorthand for `status === 'running'`. */
  isRunning: boolean;
  /**
   * Starts the call, replacing (and aborting) one that is still running. Never rejects: resolves
   * with the answer, or `null` when it failed, was aborted or was replaced.
   */
  run: (request: Request) => Promise<Response | null>;
  /** Runs the kept request again. Resolves `null` when there is none. */
  retry: () => Promise<Response | null>;
  /** Aborts a running call and goes back to idle, keeping the request for `retry`. */
  cancel: () => void;
  /** Aborts and forgets everything, the request included. */
  reset: () => void;
};

/**
 * State and lifecycle for one server call.
 *
 * - `run(request)` moves to `running`, then to `done` with `data` or to `failed` with `error`.
 * - The request is kept in every state after the first run, so `retry()` repeats it as it was.
 * - Unmounting aborts the call. An abort never shows as a failure.
 * - If `settings.aiConsent` is false the call is not made at all and the state is `failed` with
 *   code `consent_required`. Use `useAiGate().request` to ask first; this is the backstop.
 * - A failure that looks like a connection problem triggers a fresh health check, so the shared
 *   availability state catches up.
 *
 * `call` may change between renders (an inline arrow function is fine): the latest one is used.
 */
export function useApiCall<Request, Response>(
  call: ApiCallFunction<Request, Response>,
  options: UseApiCallOptions<Request, Response> = {},
): ApiCall<Request, Response> {
  const [state, setState] = useState<ApiCallState<Request, Response>>({
    status: 'idle',
    request: null,
    data: null,
    error: null,
  });
  /** The controller of the call that currently owns the state. */
  const current = useRef<AbortController | null>(null);
  const latest = useRef({ call, options });
  useEffect(() => {
    latest.current = { call, options };
  });

  useEffect(
    () => () => {
      current.current?.abort();
      current.current = null;
    },
    [],
  );

  const run = async (request: Request): Promise<Response | null> => {
    current.current?.abort();

    if (!useProfileStore.getState().settings.aiConsent) {
      current.current = null;
      setState({ status: 'failed', request, data: null, error: CONSENT_REQUIRED_FAILURE });
      latest.current.options.onError?.(CONSENT_REQUIRED_FAILURE, request);
      return null;
    }

    const controller = new AbortController();
    current.current = controller;
    setState({ status: 'running', request, data: null, error: null });

    try {
      const data = await latest.current.call(request, { signal: controller.signal });
      // Replaced by a newer call, cancelled, or unmounted: this answer belongs to nobody.
      if (current.current !== controller) return null;
      current.current = null;
      latest.current.options.onSuccess?.(data, request);
      setState({ status: 'done', request, data, error: null });
      // An answer proves the server is up, whatever an earlier health check said.
      if (useSessionStore.getState().apiStatus === 'unreachable') void useSessionStore.getState().checkApi();
      return data;
    } catch (error) {
      if (current.current !== controller) return null;
      current.current = null;
      const failure = describeApiError(error);
      if (failure === null) {
        setState({ status: 'idle', request, data: null, error: null });
        return null;
      }
      if (isConnectionFailure(failure)) void useSessionStore.getState().checkApi();
      latest.current.options.onError?.(failure, request);
      setState({ status: 'failed', request, data: null, error: failure });
      return null;
    }
  };

  const retry = (): Promise<Response | null> =>
    state.request === null ? Promise.resolve(null) : run(state.request);

  const cancel = (): void => {
    current.current?.abort();
    current.current = null;
    setState((previous) =>
      previous.status === 'running'
        ? { status: 'idle', request: previous.request, data: null, error: null }
        : previous,
    );
  };

  const reset = (): void => {
    current.current?.abort();
    current.current = null;
    setState({ status: 'idle', request: null, data: null, error: null });
  };

  return { ...state, isRunning: state.status === 'running', run, retry, cancel, reset };
}
