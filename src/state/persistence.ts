/**
 * Storage for the persisted stores, built on AsyncStorage (localStorage on web).
 *
 * zustand's `persist` middleware does the bookkeeping; this file supplies its storage and makes
 * the unhappy paths safe:
 *
 * - Reading never throws. A blob that is not JSON is set aside under `<key>.corrupt` and treated
 *   as absent, so the app starts with defaults instead of crashing, and the bytes are still there
 *   for recovery.
 * - A blob that parses but loses records to validation is set aside under `<key>.damaged` before
 *   anything overwrites it.
 * - Nothing is written before the stored value has been read, and nothing is written at all if
 *   reading failed: an empty in-memory store must never replace data it could not load.
 * - Writes for one key are serialised and coalesced: while one is in flight only the latest
 *   state is kept, so a burst of updates costs one or two writes and they cannot land out of order.
 * - When the user wipes a store, every stored copy of it goes: the set-aside ones, and a blob
 *   that could not be read (`discardRecoveryCopies`). "Delete my data" must not leave a hidden
 *   copy behind.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { PersistStorage, StorageValue } from 'zustand/middleware';
import { createStore } from 'zustand/vanilla';

import { SCHEMA_VERSION } from '@/shared/domain';

import { isRecord } from '@/services/salvage';

/** The stores that are saved to disk. */
export type PersistedStoreName = 'wardrobe' | 'profile' | 'chat';

/** One storage key per store. Changing a key orphans existing data: migrate instead. */
export const STORAGE_KEYS: Readonly<Record<PersistedStoreName, string>> = {
  wardrobe: 'stock.wardrobe',
  profile: 'stock.profile',
  chat: 'stock.chat',
};

const STORE_NAMES: readonly PersistedStoreName[] = ['wardrobe', 'profile', 'chat'];

// ---------------------------------------------------------------------------------------------
// Hydration tracking
// ---------------------------------------------------------------------------------------------

/** What the last load from storage did to one store. */
export interface StoreHydration {
  /** False until the store has finished loading (successfully or not). */
  ready: boolean;
  /** Stored records or fields that did not validate and were left out. */
  dropped: number;
  /** The stored blob was not readable JSON and was set aside. The store started from defaults. */
  corrupt: boolean;
  /** Storage could not be read. The store runs on defaults and is not saved this session. */
  unreadable: boolean;
  /** A write failed after loading. Recent changes may not survive a restart. */
  writeFailed: boolean;
}

/** Hydration state of every persisted store. */
export type HydrationState = Readonly<Record<PersistedStoreName, StoreHydration>>;

const PENDING: StoreHydration = {
  ready: false,
  dropped: 0,
  corrupt: false,
  unreadable: false,
  writeFailed: false,
};

/** Observable hydration state. Components read it through `useHydrated` and `useHydrationReport`. */
export const hydrationStore = createStore<HydrationState>(() => ({
  wardrobe: PENDING,
  profile: PENDING,
  chat: PENDING,
}));

function patchHydration(name: PersistedStoreName, patch: Partial<StoreHydration>): void {
  hydrationStore.setState((state) => ({ ...state, [name]: { ...state[name], ...patch } }));
}

/** Summary of what loading from storage cost, for a "some data could not be restored" notice. */
export interface HydrationReport {
  /** Total records or fields dropped because they no longer validated. */
  droppedRecords: number;
  /** Stores whose saved data was unreadable and has been set aside. */
  corruptStores: PersistedStoreName[];
  /** Stores that could not be read from storage; their changes are not being saved. */
  unreadableStores: PersistedStoreName[];
  /** Stores with a failed write since launch. */
  failingStores: PersistedStoreName[];
  /** True when any of the above is non-empty: there is something to tell the user. */
  hasProblems: boolean;
}

const reportCache = new WeakMap<HydrationState, HydrationReport>();

/** Derives the report from the hydration state. Returns the same object for the same state. */
export function selectHydrationReport(state: HydrationState): HydrationReport {
  const cached = reportCache.get(state);
  if (cached) return cached;
  const droppedRecords = STORE_NAMES.reduce((total, name) => total + state[name].dropped, 0);
  const corruptStores = STORE_NAMES.filter((name) => state[name].corrupt);
  const unreadableStores = STORE_NAMES.filter((name) => state[name].unreadable);
  const failingStores = STORE_NAMES.filter((name) => state[name].writeFailed);
  const report: HydrationReport = {
    droppedRecords,
    corruptStores,
    unreadableStores,
    failingStores,
    hasProblems:
      droppedRecords > 0 ||
      corruptStores.length > 0 ||
      unreadableStores.length > 0 ||
      failingStores.length > 0,
  };
  reportCache.set(state, report);
  return report;
}

/** True once every persisted store has finished loading. */
export function selectHydrated(state: HydrationState): boolean {
  return STORE_NAMES.every((name) => state[name].ready);
}

// ---------------------------------------------------------------------------------------------
// Write channels
// ---------------------------------------------------------------------------------------------

interface Channel {
  readonly name: PersistedStoreName;
  readonly key: string;
  readonly writeDelayMs: number;
  /** The stored value has been read (or found absent). Writes are allowed from here on. */
  loaded: boolean;
  /** Reading failed. Writes stay off so the unread data is not overwritten. */
  blocked: boolean;
  /** Raw text of the last read, kept until hydration ends in case it must be set aside. */
  lastRaw: string | null;
  /** Latest value waiting to be written. */
  pending: { value: unknown } | null;
  timer: ReturnType<typeof setTimeout> | null;
  /** Resolves when the write loop is idle. */
  draining: Promise<void> | null;
}

const channels = new Map<PersistedStoreName, Channel>();

async function setAside(channel: Channel, raw: string, suffix: string): Promise<void> {
  try {
    await AsyncStorage.setItem(`${channel.key}.${suffix}`, raw);
  } catch {
    // Keeping a copy is best effort; failing to do so must not stop the app from starting.
  }
}

async function drain(channel: Channel): Promise<void> {
  while (channel.pending !== null) {
    const { value } = channel.pending;
    channel.pending = null;
    try {
      await AsyncStorage.setItem(channel.key, JSON.stringify(value));
    } catch {
      patchHydration(channel.name, { writeFailed: true });
    }
  }
}

function startDrain(channel: Channel): Promise<void> {
  if (channel.timer !== null) {
    clearTimeout(channel.timer);
    channel.timer = null;
  }
  if (channel.draining) return channel.draining;
  if (channel.pending === null) return Promise.resolve();
  const draining = drain(channel).finally(() => {
    channel.draining = null;
  });
  channel.draining = draining;
  return draining;
}

function queueWrite(channel: Channel, value: unknown): void {
  if (!channel.loaded || channel.blocked) return;
  channel.pending = { value };
  if (channel.writeDelayMs <= 0) {
    void startDrain(channel);
  } else if (channel.timer === null && channel.draining === null) {
    channel.timer = setTimeout(() => {
      channel.timer = null;
      void startDrain(channel);
    }, channel.writeDelayMs);
  }
}

/**
 * Call this right BEFORE a store is deliberately wiped (the wardrobe's `clearAll`, the profile's
 * `resetAll`, the chat's `clear`). "Delete my data" has to mean every copy of it:
 *
 * - every copy that was set aside while loading (`<key>.corrupt`, `<key>.damaged`, `<key>.v<N>`)
 *   is deleted;
 * - if the stored blob could not be read, the block on writing is lifted, so the wipe that
 *   follows replaces it. That block exists to protect data the store never saw, and the user has
 *   just said they do not want it kept.
 *
 * The store's loading problems are cleared from the hydration report, since nothing of them is
 * left. Best effort and never throws: a copy that cannot be removed is no worse off than before.
 */
export function discardRecoveryCopies(name: PersistedStoreName): Promise<void> {
  const channel = channels.get(name);
  // Before the first load there is nothing to lift: the load itself decides what is readable.
  if (channel && hydrationStore.getState()[name].ready) {
    channel.lastRaw = null;
    channel.blocked = false;
    channel.loaded = true;
    const { dropped, corrupt, unreadable } = hydrationStore.getState()[name];
    if (dropped > 0 || corrupt || unreadable) {
      patchHydration(name, { dropped: 0, corrupt: false, unreadable: false });
    }
  }
  return removeRecoveryCopies(name);
}

async function removeRecoveryCopies(name: PersistedStoreName): Promise<void> {
  const prefix = `${STORAGE_KEYS[name]}.`;
  try {
    const keys = await AsyncStorage.getAllKeys();
    await Promise.all(
      keys.filter((key) => key.startsWith(prefix)).map((key) => AsyncStorage.removeItem(key)),
    );
  } catch {
    // Nothing more to do here; the wipe of the main key does not depend on this.
  }
}

/**
 * Writes everything that is still waiting and resolves when storage has it. Call it when the app
 * goes to the background, and in tests before inspecting storage.
 */
export async function flushPersistence(): Promise<void> {
  await Promise.all([...channels.values()].map((channel) => startDrain(channel)));
}

/** Options for {@link createPersistStorage}. */
export interface PersistStorageOptions {
  /**
   * Batch writes: at most one write per this many milliseconds. Zero (the default) writes right
   * away. Use a delay for stores that update many times a second, such as a streaming chat reply.
   */
  writeDelayMs?: number;
}

/**
 * Builds the `storage` option for a store's `persist` middleware.
 *
 * @typeParam S The store's persisted shape. Nothing read from disk is actually trusted to have
 * it: the store's `merge` validates and salvages whatever comes back.
 */
export function createPersistStorage<S>(
  name: PersistedStoreName,
  options: PersistStorageOptions = {},
): PersistStorage<S> {
  const channel: Channel = {
    name,
    key: STORAGE_KEYS[name],
    writeDelayMs: options.writeDelayMs ?? 0,
    loaded: false,
    blocked: false,
    lastRaw: null,
    pending: null,
    timer: null,
    draining: null,
  };
  channels.set(name, channel);

  return {
    getItem: async (key): Promise<StorageValue<S> | null> => {
      let raw: string | null;
      try {
        raw = await AsyncStorage.getItem(key);
      } catch {
        channel.blocked = true;
        patchHydration(name, { unreadable: true });
        return null;
      }
      channel.blocked = false;
      channel.loaded = true;
      channel.lastRaw = raw;
      if (raw === null) return null;

      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        parsed = undefined;
      }
      if (!isRecord(parsed) || !('state' in parsed)) {
        await setAside(channel, raw, 'corrupt');
        patchHydration(name, { corrupt: true });
        return null;
      }
      const version = typeof parsed.version === 'number' ? parsed.version : undefined;
      // Written by a newer build (the app was downgraded). Keep the original before this build
      // rewrites it in the shape it understands.
      if (version !== undefined && version > SCHEMA_VERSION) await setAside(channel, raw, `v${version}`);
      // The cast is the one place stored data is given a type it has not earned yet. Every store
      // passes it straight to a `merge` that treats it as `unknown` and validates it.
      return { state: parsed.state as S, version };
    },
    setItem: (_key, value) => queueWrite(channel, value),
    removeItem: async (key) => {
      channel.pending = null;
      if (channel.timer !== null) {
        clearTimeout(channel.timer);
        channel.timer = null;
      }
      try {
        await AsyncStorage.removeItem(key);
      } catch {
        patchHydration(name, { writeFailed: true });
      }
    },
  };
}

/**
 * Records how many stored records a store's `merge` had to drop, and sets the original blob aside
 * (under `<key>.damaged`) so the dropped records are not lost when the store next saves.
 */
export function reportDropped(name: PersistedStoreName, dropped: number): void {
  if (dropped <= 0) return;
  patchHydration(name, { dropped });
  const channel = channels.get(name);
  if (channel?.lastRaw != null) void setAside(channel, channel.lastRaw, 'damaged');
}

/**
 * Builds the `onRehydrateStorage` option for a store's `persist` middleware: marks the store as
 * loading, then as ready when loading ends. If loading ends in an unexpected error the store is
 * still marked ready (the app must start) but is flagged unreadable and no longer saved.
 */
export function trackHydration(name: PersistedStoreName): () => (state?: unknown, error?: unknown) => void {
  return () => {
    // A store that is loaded again later (a manual `rehydrate()`) stays `ready` meanwhile: the app
    // is already on screen and must not fall back to its launch state.
    hydrationStore.setState((state) => ({ ...state, [name]: { ...PENDING, ready: state[name].ready } }));
    return (_state, error) => {
      const channel = channels.get(name);
      if (channel) channel.lastRaw = null;
      if (error !== undefined) {
        if (channel) channel.blocked = true;
        patchHydration(name, { ready: true, unreadable: true });
        return;
      }
      patchHydration(name, { ready: true });
    };
  };
}
