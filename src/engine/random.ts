/**
 * Seeded pseudo-random numbers. The engine never calls `Math.random()`: anything that needs
 * variety takes a seed, so the same inputs always give the same output. Internal to the engine.
 */

/** A function returning the next pseudo-random number in `[0, 1)`. */
export type Rng = () => number;

/** 32-bit FNV-1a hash of a string, as an unsigned integer. */
export function hashString(text: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** Mulberry32 generator seeded from a string. Fast, well distributed, and fully reproducible. */
export function createRng(seed: string): Rng {
  let state = hashString(seed) || 0x9e3779b9;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A stable pseudo-random number in `[0, 1)` for one (seed, key) pair. Unlike drawing from a shared
 * generator, the value for a key does not depend on how many other keys were asked for first.
 */
export function seededUnit(seed: string, key: string): number {
  return createRng(`${seed}\u0000${key}`)();
}
