/**
 * Runs `run` after `ms` milliseconds without keeping the process alive for it.
 *
 * The project's TypeScript setup types `setTimeout` as the browser's (it returns a number), so
 * Node's `unref` is reached for by hand here, once.
 */
export function backgroundTimeout(run: () => void, ms: number): void {
  const timer: unknown = setTimeout(run, ms);
  if (typeof timer === 'object' && timer !== null && 'unref' in timer && typeof timer.unref === 'function') {
    timer.unref();
  }
}
