/**
 * Id generation. Ids are opaque strings that satisfy `IdSchema` (1 to 64 characters).
 */
import * as Crypto from 'expo-crypto';

let fallbackCounter = 0;

/**
 * Id built from the clock, a process-wide counter and non-cryptographic randomness. Used only when
 * the platform cannot supply a UUID. The counter makes ids minted in the same millisecond differ
 * even if the random source repeats.
 *
 * @param now Milliseconds since the epoch. Injectable for tests.
 * @param random Source of numbers in [0, 1). Injectable for tests.
 */
export function fallbackId(now: number = Date.now(), random: () => number = Math.random): string {
  fallbackCounter = (fallbackCounter + 1) % 0x1000000;
  const time = Math.max(0, Math.floor(now)).toString(36);
  const count = fallbackCounter.toString(36).padStart(5, '0');
  let entropy = '';
  for (let index = 0; index < 3; index += 1) {
    entropy += Math.floor(random() * 0x100000000)
      .toString(36)
      .padStart(7, '0');
  }
  return `${time}-${count}-${entropy}`;
}

/**
 * A new collision-resistant id: a random UUID from `expo-crypto` (secure randomness on iOS,
 * Android and web), or {@link fallbackId} if the native module is missing or fails.
 */
export function newId(): string {
  try {
    const id = Crypto.randomUUID();
    if (typeof id === 'string' && id.length >= 16 && id.length <= 64) return id;
  } catch {
    // Fall through to the non-cryptographic generator below.
  }
  return fallbackId();
}
