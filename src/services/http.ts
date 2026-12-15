/**
 * Small request helpers shared by the network services.
 */

/** An abort signal that fires on a timeout or when the caller's own signal fires. */
export interface Deadline {
  /** Pass this to `fetch`. */
  readonly signal: AbortSignal;
  /** True when the abort was caused by the timeout rather than by the caller. */
  didTimeOut(): boolean;
  /** Restarts the countdown. Used while a streamed response keeps making progress. */
  extend(): void;
  /** Stops the timer and detaches from the caller's signal. Always call it when done. */
  clear(): void;
}

/**
 * Combines a timeout with an optional caller-supplied signal. `AbortSignal.any` and
 * `AbortSignal.timeout` are not available on every runtime the app targets, so this does the
 * wiring by hand.
 */
export function createDeadline(timeoutMs: number, external?: AbortSignal | null): Deadline {
  const controller = new AbortController();
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const onExternalAbort = (): void => controller.abort();
  const stopTimer = (): void => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };
  const startTimer = (): void => {
    stopTimer();
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
  };

  if (external?.aborted) {
    controller.abort();
  } else {
    external?.addEventListener('abort', onExternalAbort, { once: true });
    startTimer();
  }

  return {
    signal: controller.signal,
    didTimeOut: () => timedOut,
    extend: () => {
      if (!controller.signal.aborted) startTimer();
    },
    clear: () => {
      stopTimer();
      external?.removeEventListener('abort', onExternalAbort);
    },
  };
}

/** Builds a `?a=1&b=2` query string, skipping `undefined` values. */
export function toQuery(params: Record<string, string | number | undefined>): string {
  const parts: string[] = [];
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined) continue;
    parts.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`);
  }
  return parts.length > 0 ? `?${parts.join('&')}` : '';
}
