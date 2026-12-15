/**
 * Whether the user has asked the system for less motion. Internal to `src/ui`.
 */
import { useSyncExternalStore } from 'react';
import { AccessibilityInfo } from 'react-native';

let reduced = false;
let started = false;
const listeners = new Set<() => void>();

function publish(value: boolean): void {
  if (reduced === value) return;
  reduced = value;
  for (const listener of listeners) listener();
}

/** One system subscription for the whole app, started the first time a component asks. */
function start(): void {
  if (started) return;
  started = true;
  AccessibilityInfo.isReduceMotionEnabled()
    .then(publish)
    .catch(() => undefined);
  // The web implementation returns nothing here when the browser lacks `matchMedia`.
  AccessibilityInfo.addEventListener('reduceMotionChanged', publish);
}

function subscribe(listener: () => void): () => void {
  start();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const getSnapshot = (): boolean => reduced;
const getServerSnapshot = (): boolean => false;

/**
 * True when the "reduce motion" accessibility setting is on. Components use it to swap slides
 * and pulses for plain cuts. Updates live when the setting changes.
 */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
