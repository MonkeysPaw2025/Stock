/**
 * What should happen right after onboarding ends, when the last answer asks for more than
 * "open the app": "add my first piece" ends in the add flow.
 *
 * Finishing onboarding flips a guard in the root layout, which replaces this screen with the
 * tabs. A navigation started from here would race that replacement, so the wish is left here
 * instead and the Today screen, the first one to open, picks it up. Kept in memory only: it is
 * meaningless after a restart.
 */

/** Where to go once the app has opened. */
export type AfterOnboarding = 'add_piece';

let pending: AfterOnboarding | null = null;

/** Leaves a wish for the first screen after onboarding. `null` clears it. */
export function setAfterOnboarding(next: AfterOnboarding | null): void {
  pending = next;
}

/** Returns the wish and forgets it, so it is acted on once. */
export function takeAfterOnboarding(): AfterOnboarding | null {
  const taken = pending;
  pending = null;
  return taken;
}
