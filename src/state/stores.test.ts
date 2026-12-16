/**
 * The stores against (mocked) storage: saving, loading, and surviving bad data.
 *
 * Each test loads fresh copies of the store modules, so a test controls exactly what is in
 * storage when the stores first hydrate, the same way a cold app start does.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DEMO_GARMENTS } from '@/shared/demo';
import { DEFAULT_SETTINGS, DEFAULT_STYLE_PROFILE, SCHEMA_VERSION } from '@/shared/domain';
import type { GarmentAttributes } from '@/shared/domain';

const storage = vi.hoisted(() => ({
  data: new Map<string, string>(),
  failReads: false,
  failWrites: false,
  writes: [] as string[],
}));

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (key: string) => {
      if (storage.failReads) throw new Error('storage read failed');
      return storage.data.get(key) ?? null;
    },
    setItem: async (key: string, value: string) => {
      if (storage.failWrites) throw new Error('storage write failed');
      storage.writes.push(key);
      storage.data.set(key, value);
    },
    removeItem: async (key: string) => {
      storage.data.delete(key);
    },
    getAllKeys: async () => [...storage.data.keys()],
  },
}));

let uuid = 0;
vi.mock('expo-crypto', () => ({
  randomUUID: () => `00000000-0000-4000-8000-${String((uuid += 1)).padStart(12, '0')}`,
}));

const KEYS = { wardrobe: 'stock.wardrobe', profile: 'stock.profile', chat: 'stock.chat' } as const;

const attributes = (index: number): GarmentAttributes => {
  const found = DEMO_GARMENTS[index];
  if (!found) throw new Error(`No demo garment at ${index}`);
  return found;
};

/** Imports fresh store modules and waits until all three have loaded from storage. */
async function boot() {
  vi.resetModules();
  const persistence = await import('./persistence');
  const { useWardrobeStore } = await import('./wardrobeStore');
  const { useProfileStore } = await import('./profileStore');
  const { useChatStore } = await import('./chatStore');
  await vi.waitFor(() =>
    expect(persistence.selectHydrated(persistence.hydrationStore.getState())).toBe(true),
  );
  const report = () => persistence.selectHydrationReport(persistence.hydrationStore.getState());
  return { persistence, useWardrobeStore, useProfileStore, useChatStore, report };
}

function stored(key: string): { state: Record<string, unknown>; version: number } {
  const raw = storage.data.get(key);
  if (raw === undefined) throw new Error(`Nothing stored under ${key}`);
  return JSON.parse(raw) as { state: Record<string, unknown>; version: number };
}

beforeEach(() => {
  storage.data.clear();
  storage.failReads = false;
  storage.failWrites = false;
  storage.writes = [];
  uuid = 0;
});

describe('a fresh install', () => {
  it('hydrates to defaults with nothing to report', async () => {
    const { useWardrobeStore, useProfileStore, useChatStore, report } = await boot();
    expect(useWardrobeStore.getState()).toMatchObject({ garments: [], outfits: [], wearLogs: [], plans: [] });
    expect(useProfileStore.getState()).toMatchObject({
      profile: DEFAULT_STYLE_PROFILE,
      settings: DEFAULT_SETTINGS,
      onboardingCompleted: false,
      isPro: false,
    });
    expect(useChatStore.getState().messages).toEqual([]);
    expect(report()).toEqual({
      droppedRecords: 0,
      corruptStores: [],
      unreadableStores: [],
      failingStores: [],
      hasProblems: false,
    });
    // Loading must not write anything back.
    expect(storage.writes).toEqual([]);
  });
});

describe('round trip', () => {
  it('restores everything exactly after a restart', async () => {
    const first = await boot();
    const wardrobe = first.useWardrobeStore.getState();
    const [tee, jeans, shoes] = wardrobe.addGarments([attributes(0), attributes(10), attributes(23)]);
    if (!tee || !jeans || !shoes) throw new Error('garments were not added');
    wardrobe.updateGarment(tee.id, {
      brand: 'Acme',
      price: 25,
      purchasedOn: '2025-05-01',
      imageRef: 'stock-file:abc.jpg',
    });
    wardrobe.toggleGarmentFavorite(jeans.id);
    wardrobe.setGarmentLaundry(shoes.id, true);
    const outfit = wardrobe.saveOutfit({
      name: 'Weekend',
      itemIds: [tee.id, jeans.id, shoes.id],
      occasion: 'everyday',
      source: 'engine',
      rationale: 'Easy and clean.',
    });
    wardrobe.toggleOutfitFavorite(outfit.id);
    wardrobe.logWear({
      date: '2026-12-14',
      itemIds: [tee.id, jeans.id],
      outfitId: outfit.id,
      occasion: 'everyday',
      rating: 4,
      note: 'Comfortable',
    });
    wardrobe.setPlan({ date: '2026-12-16', outfitId: outfit.id, occasion: 'work', note: null });

    const account = first.useProfileStore.getState();
    account.updateProfile({ displayName: ' Sam ', vibes: ['minimal', 'classic'], likedColors: ['#1b2a49'] });
    account.updateSettings({
      units: 'imperial',
      location: { mode: 'manual', name: 'Lisbon', latitude: 38.72, longitude: -9.14 },
    });
    account.completeOnboarding();
    account.setPro(true);

    const chat = first.useChatStore.getState();
    chat.append({ role: 'user', text: 'What should I wear?' });
    const reply = chat.append({ role: 'assistant', text: '', source: 'ai', status: 'streaming' });
    chat.updateMessage(reply.id, {
      text: 'Try the weekend outfit.',
      status: 'done',
      outfits: [{ name: 'Weekend', itemIds: [tee.id, jeans.id], rationale: 'Easy.' }],
    });

    await first.persistence.flushPersistence();
    const before = {
      wardrobe: structuredClone(stored(KEYS.wardrobe)),
      profile: structuredClone(stored(KEYS.profile)),
      chat: structuredClone(stored(KEYS.chat)),
    };
    expect(before.wardrobe.version).toBe(SCHEMA_VERSION);
    // Only data is persisted, never the action functions.
    expect(Object.keys(before.wardrobe.state).sort()).toEqual(['garments', 'outfits', 'plans', 'wearLogs']);
    expect(Object.keys(before.profile.state).sort()).toEqual([
      'isPro',
      'onboardingCompleted',
      'profile',
      'settings',
    ]);

    const second = await boot();
    const restored = second.useWardrobeStore.getState();
    expect({
      garments: restored.garments,
      outfits: restored.outfits,
      wearLogs: restored.wearLogs,
      plans: restored.plans,
    }).toEqual(before.wardrobe.state);
    expect(restored.garments[0]).toMatchObject({ brand: 'Acme', price: 25, imageRef: 'stock-file:abc.jpg' });
    expect(restored.garments[1]?.favorite).toBe(true);
    expect(restored.garments[2]?.inLaundry).toBe(true);
    expect(restored.outfits[0]).toMatchObject({ favorite: true, itemIds: [tee.id, jeans.id, shoes.id] });

    const account2 = second.useProfileStore.getState();
    expect(account2.profile).toMatchObject({
      displayName: 'Sam',
      vibes: ['minimal', 'classic'],
      likedColors: ['#1B2A49'],
    });
    expect(account2.settings).toMatchObject({
      units: 'imperial',
      location: { mode: 'manual', name: 'Lisbon' },
    });
    expect(account2.onboardingCompleted).toBe(true);
    expect(account2.isPro).toBe(true);

    expect(
      second.useChatStore.getState().messages.map((message) => [message.role, message.text, message.status]),
    ).toEqual([
      ['user', 'What should I wear?', 'done'],
      ['assistant', 'Try the weekend outfit.', 'done'],
    ]);
    expect(second.report().hasProblems).toBe(false);

    // Actions still work on the restored stores, and write the same shape back.
    restored.removeGarment(shoes.id);
    await second.persistence.flushPersistence();
    expect(stored(KEYS.wardrobe).state.garments).toHaveLength(2);
  });

  it('keeps one storage key per store', async () => {
    const { useWardrobeStore, useProfileStore, useChatStore, persistence } = await boot();
    useWardrobeStore.getState().addGarment(attributes(0));
    useProfileStore.getState().completeOnboarding();
    useChatStore.getState().append({ role: 'user', text: 'Hi' });
    await persistence.flushPersistence();
    expect([...storage.data.keys()].sort()).toEqual([KEYS.chat, KEYS.profile, KEYS.wardrobe]);
  });
});

describe('damaged storage', () => {
  it('survives a blob that is not JSON: defaults, a report, and the bytes set aside', async () => {
    storage.data.set(KEYS.wardrobe, '{"state":{"garments":[{"id":"g1","na');
    storage.data.set(
      KEYS.profile,
      JSON.stringify({ state: { onboardingCompleted: true }, version: SCHEMA_VERSION }),
    );
    const { useWardrobeStore, useProfileStore, report, persistence } = await boot();

    expect(useWardrobeStore.getState().garments).toEqual([]);
    // The other stores are unaffected.
    expect(useProfileStore.getState().onboardingCompleted).toBe(true);
    expect(report()).toMatchObject({ corruptStores: ['wardrobe'], droppedRecords: 0, hasProblems: true });
    expect(storage.data.get(`${KEYS.wardrobe}.corrupt`)).toBe('{"state":{"garments":[{"id":"g1","na');

    // The store is usable again and saves normally from here on.
    useWardrobeStore.getState().addGarment(attributes(0));
    await persistence.flushPersistence();
    expect(stored(KEYS.wardrobe).state.garments).toHaveLength(1);
    expect(storage.data.get(`${KEYS.wardrobe}.corrupt`)).toBeDefined();
  });

  it('survives JSON of the wrong shape', async () => {
    for (const raw of ['null', '[]', '"text"', '42', '{"version":1}']) {
      storage.data.clear();
      storage.data.set(KEYS.chat, raw);
      const { useChatStore, report } = await boot();
      expect(useChatStore.getState().messages, raw).toEqual([]);
      expect(report().corruptStores, raw).toEqual(['chat']);
    }
  });

  it('salvages a partly invalid blob: keeps the good records, counts the bad, sets the original aside', async () => {
    const seedRun = await boot();
    const wardrobe = seedRun.useWardrobeStore.getState();
    const [a, b, c] = wardrobe.addGarments([attributes(0), attributes(1), attributes(2)]);
    if (!a || !b || !c) throw new Error('garments were not added');
    const outfit = wardrobe.saveOutfit({
      name: 'Trio',
      itemIds: [a.id, b.id, c.id],
      occasion: null,
      source: 'manual',
      rationale: null,
    });
    wardrobe.setPlan({ date: '2026-12-16', outfitId: outfit.id, occasion: null, note: null });
    await seedRun.persistence.flushPersistence();

    // Simulate an older build having written a garment this build no longer accepts, plus junk.
    const blob = stored(KEYS.wardrobe);
    const garments = blob.state.garments as Record<string, unknown>[];
    garments[1] = { ...garments[1], category: 'cape' };
    garments.push({ id: 'half-written' });
    const damagedText = JSON.stringify(blob);
    storage.data.set(KEYS.wardrobe, damagedText);

    const { useWardrobeStore, report, persistence } = await boot();
    const state = useWardrobeStore.getState();
    expect(state.garments.map((garment) => garment.id)).toEqual([a.id, c.id]);
    // The outfit keeps its two surviving pieces, so it and its plan are still there.
    expect(state.outfits.map((item) => item.itemIds)).toEqual([[a.id, c.id]]);
    expect(state.plans).toHaveLength(1);
    expect(report()).toMatchObject({ droppedRecords: 2, corruptStores: [], hasProblems: true });

    await persistence.flushPersistence();
    expect(storage.data.get(`${KEYS.wardrobe}.damaged`)).toBe(damagedText);
  });

  it('deletes the set-aside copies too when the user wipes a store', async () => {
    const secret = '{"state":{"garments":[{"id":"g1","name":"Private blazer","na';
    storage.data.set(KEYS.wardrobe, secret);
    storage.data.set(KEYS.chat, '{"state":{"messages":[{"id":"m1","text":"private note"');
    storage.data.set(
      KEYS.profile,
      JSON.stringify({
        state: { profile: { ...DEFAULT_STYLE_PROFILE, displayName: 'Sam', fitPreference: 'baggy' } },
        version: SCHEMA_VERSION + 1,
      }),
    );
    const { useWardrobeStore, useProfileStore, useChatStore, persistence, report } = await boot();
    await persistence.flushPersistence();
    await vi.waitFor(() => expect(storage.data.has(`${KEYS.profile}.damaged`)).toBe(true));
    expect(storage.data.get(`${KEYS.wardrobe}.corrupt`)).toBe(secret);
    expect(storage.data.has(`${KEYS.chat}.corrupt`)).toBe(true);
    expect(storage.data.has(`${KEYS.profile}.v${SCHEMA_VERSION + 1}`)).toBe(true);

    // Wiping one store leaves the other stores' copies alone.
    useWardrobeStore.getState().clearAll();
    await vi.waitFor(() => expect(storage.data.has(`${KEYS.wardrobe}.corrupt`)).toBe(false));
    expect(storage.data.has(`${KEYS.chat}.corrupt`)).toBe(true);
    expect(report().corruptStores).toEqual(['chat']);

    // The chat is already empty in memory (its blob was unreadable), and is still wiped on disk.
    const messages = useChatStore.getState().messages;
    useChatStore.getState().clear();
    expect(useChatStore.getState().messages).toBe(messages);
    useProfileStore.getState().resetAll();
    await persistence.flushPersistence();
    await vi.waitFor(() =>
      expect([...storage.data.keys()].filter((key) => /\.(corrupt|damaged|v\d+)$/.test(key))).toEqual([]),
    );
    // Nothing of the old data is left anywhere in storage, and there is nothing left to report.
    expect([...storage.data.values()].join('')).not.toMatch(/Private blazer|private note|Sam/);
    expect(stored(KEYS.chat).state).toEqual({ messages: [] });
    expect(report().hasProblems).toBe(false);
  });

  it('wipes a blob it could not read when the user asks for a wipe, and saves normally afterwards', async () => {
    const original = JSON.stringify({
      state: { garments: [{ id: 'g1', name: 'Private blazer' }], outfits: [], wearLogs: [], plans: [] },
      version: SCHEMA_VERSION,
    });
    storage.data.set(KEYS.wardrobe, original);
    storage.failReads = true;
    const { useWardrobeStore, report, persistence } = await boot();
    storage.failReads = false;
    expect(report().unreadableStores).toContain('wardrobe');

    // Ordinary use does not touch what could not be read ...
    useWardrobeStore.getState().addGarment(attributes(0));
    await persistence.flushPersistence();
    expect(storage.data.get(KEYS.wardrobe)).toBe(original);

    // ... a deliberate wipe does, and from then on the store is saved again.
    useWardrobeStore.getState().clearAll();
    await persistence.flushPersistence();
    expect(stored(KEYS.wardrobe).state).toEqual({ garments: [], outfits: [], wearLogs: [], plans: [] });
    expect(report().unreadableStores).not.toContain('wardrobe');
    useWardrobeStore.getState().addGarment(attributes(1));
    await persistence.flushPersistence();
    expect(stored(KEYS.wardrobe).state.garments).toHaveLength(1);
  });

  it('repairs a profile field by field', async () => {
    storage.data.set(
      KEYS.profile,
      JSON.stringify({
        state: {
          profile: { ...DEFAULT_STYLE_PROFILE, displayName: 'Sam', fitPreference: 'baggy' },
          settings: { ...DEFAULT_SETTINGS, themeMode: 'dark', units: 'kelvin' },
          onboardingCompleted: true,
          isPro: true,
        },
        version: SCHEMA_VERSION,
      }),
    );
    const { useProfileStore, report } = await boot();
    const state = useProfileStore.getState();
    expect(state.profile).toEqual({ ...DEFAULT_STYLE_PROFILE, displayName: 'Sam' });
    expect(state.settings).toEqual({ ...DEFAULT_SETTINGS, themeMode: 'dark' });
    expect(state.onboardingCompleted).toBe(true);
    expect(state.isPro).toBe(true);
    expect(report().droppedRecords).toBe(2);
  });

  it('does not overwrite data it could not read', async () => {
    const original = JSON.stringify({
      state: { garments: [], outfits: [], wearLogs: [], plans: [] },
      version: SCHEMA_VERSION,
    });
    storage.data.set(KEYS.wardrobe, original);
    storage.failReads = true;
    const { useWardrobeStore, report, persistence } = await boot();
    expect(report()).toMatchObject({ unreadableStores: ['wardrobe', 'profile', 'chat'], hasProblems: true });

    storage.failReads = false;
    useWardrobeStore.getState().addGarment(attributes(0));
    await persistence.flushPersistence();
    // The in-memory store works, but what is on disk is left exactly as it was.
    expect(useWardrobeStore.getState().garments).toHaveLength(1);
    expect(storage.data.get(KEYS.wardrobe)).toBe(original);
    expect(storage.writes).toEqual([]);
  });

  it('still starts, and does not save over the blob, if loading fails in a way nobody planned for', async () => {
    const original = JSON.stringify({
      state: { garments: [], outfits: [], wearLogs: [], plans: [] },
      version: SCHEMA_VERSION,
    });
    storage.data.set(KEYS.wardrobe, original);
    // Stand-in for a bug in the load path: validation itself blows up.
    vi.doMock('./salvage', async (importOriginal) => ({
      ...(await importOriginal<typeof import('./salvage')>()),
      salvageWardrobe: () => {
        throw new Error('unexpected failure while loading');
      },
    }));
    try {
      const { useWardrobeStore, useProfileStore, report, persistence } = await boot();
      // The app is not stuck on its splash screen, and the other stores are fine.
      expect(report()).toMatchObject({ unreadableStores: ['wardrobe'], hasProblems: true });
      expect(useProfileStore.getState().onboardingCompleted).toBe(false);

      useWardrobeStore.getState().addGarment(attributes(0));
      await persistence.flushPersistence();
      expect(useWardrobeStore.getState().garments).toHaveLength(1);
      expect(storage.data.get(KEYS.wardrobe)).toBe(original);
    } finally {
      vi.doUnmock('./salvage');
    }
  });

  it('reports a failed write and keeps working', async () => {
    const { useWardrobeStore, report, persistence } = await boot();
    storage.failWrites = true;
    useWardrobeStore.getState().addGarment(attributes(0));
    await persistence.flushPersistence();
    expect(report()).toMatchObject({ failingStores: ['wardrobe'], hasProblems: true });
    expect(useWardrobeStore.getState().garments).toHaveLength(1);

    storage.failWrites = false;
    useWardrobeStore.getState().addGarment(attributes(1));
    await persistence.flushPersistence();
    expect(stored(KEYS.wardrobe).state.garments).toHaveLength(2);
  });
});

describe('versions', () => {
  it('loads a blob from an older schema version through the migration path and rewrites it as current', async () => {
    const seedRun = await boot();
    seedRun.useWardrobeStore.getState().addGarment(attributes(0));
    await seedRun.persistence.flushPersistence();
    const blob = stored(KEYS.wardrobe);
    storage.data.set(KEYS.wardrobe, JSON.stringify({ ...blob, version: 0 }));
    storage.writes = [];

    const { useWardrobeStore, persistence, report } = await boot();
    expect(useWardrobeStore.getState().garments).toHaveLength(1);
    await persistence.flushPersistence();
    expect(stored(KEYS.wardrobe).version).toBe(SCHEMA_VERSION);
    expect(report().hasProblems).toBe(false);
  });

  it('keeps a copy of a blob written by a newer build before touching it', async () => {
    const newer = JSON.stringify({
      state: {
        garments: [{ id: 'future', shape: 'unknown' }],
        outfits: [],
        wearLogs: [],
        plans: [],
        somethingNew: true,
      },
      version: SCHEMA_VERSION + 3,
    });
    storage.data.set(KEYS.wardrobe, newer);
    const { useWardrobeStore, report } = await boot();
    expect(useWardrobeStore.getState().garments).toEqual([]);
    expect(report().droppedRecords).toBe(1);
    expect(storage.data.get(`${KEYS.wardrobe}.v${SCHEMA_VERSION + 3}`)).toBe(newer);
  });
});

describe('writes', () => {
  it('coalesces a burst of chat updates into few writes and saves the final text', async () => {
    const { useChatStore, persistence } = await boot();
    const chat = useChatStore.getState();
    const reply = chat.append({ role: 'assistant', text: '', source: 'ai', status: 'streaming' });
    let text = '';
    for (let index = 0; index < 200; index += 1) {
      text += `word${index} `;
      chat.updateMessage(reply.id, { text });
    }
    chat.updateMessage(reply.id, { status: 'done' });
    await persistence.flushPersistence();
    expect(storage.writes.filter((key) => key === KEYS.chat).length).toBeLessThanOrEqual(2);
    const messages = stored(KEYS.chat).state.messages as { text: string; status: string }[];
    expect(messages[0]).toMatchObject({ text, status: 'done' });
  });

  it('writes the latest state when updates arrive faster than storage', async () => {
    const { useWardrobeStore, persistence } = await boot();
    const wardrobe = useWardrobeStore.getState();
    for (let index = 0; index < 12; index += 1) wardrobe.addGarment(attributes(index));
    await persistence.flushPersistence();
    expect(stored(KEYS.wardrobe).state.garments).toHaveLength(12);
    expect(storage.writes.filter((key) => key === KEYS.wardrobe).length).toBeLessThan(12);
  });
});

describe('loading again', () => {
  it('stays ready while a store is rehydrated by hand, and picks up what is in storage', async () => {
    const { useWardrobeStore, persistence } = await boot();
    useWardrobeStore.getState().addGarment(attributes(0));
    await persistence.flushPersistence();
    const blob = stored(KEYS.wardrobe);

    // Another writer (a second browser tab) empties the stored wardrobe.
    storage.data.set(KEYS.wardrobe, JSON.stringify({ ...blob, state: { ...blob.state, garments: [] } }));
    const reloading = useWardrobeStore.persist.rehydrate();
    // The app is on screen: it must not drop back to its launch state while this runs.
    expect(persistence.selectHydrated(persistence.hydrationStore.getState())).toBe(true);
    await reloading;
    expect(useWardrobeStore.getState().garments).toEqual([]);
    expect(persistence.selectHydrated(persistence.hydrationStore.getState())).toBe(true);
  });
});

describe('wardrobe store actions', () => {
  it('returns the image ref of a removed garment and null otherwise', async () => {
    const { useWardrobeStore } = await boot();
    const wardrobe = useWardrobeStore.getState();
    const withPhoto = wardrobe.addGarment({ ...attributes(0), imageRef: 'stock-file:abc.jpg' });
    const withoutPhoto = wardrobe.addGarment(attributes(1));
    expect(wardrobe.removeGarment(withPhoto.id)).toBe('stock-file:abc.jpg');
    expect(wardrobe.removeGarment(withoutPhoto.id)).toBeNull();
    expect(wardrobe.removeGarment('ghost')).toBeNull();
    expect(useWardrobeStore.getState().garments).toEqual([]);
  });

  it('does not hand out a photo for deletion while another garment still uses it', async () => {
    const { useWardrobeStore } = await boot();
    const wardrobe = useWardrobeStore.getState();
    const first = wardrobe.addGarment({ ...attributes(0), imageRef: 'stock-file:shared.jpg' });
    const second = wardrobe.addGarment({ ...attributes(1), imageRef: 'stock-file:shared.jpg' });
    expect(wardrobe.removeGarment(first.id)).toBeNull();
    expect(useWardrobeStore.getState().garments.map((garment) => garment.id)).toEqual([second.id]);
    // The last garment that shows the photo releases it.
    expect(wardrobe.removeGarment(second.id)).toBe('stock-file:shared.jpg');
  });

  it('leaves the store untouched when an action is refused', async () => {
    const { useWardrobeStore } = await boot();
    const wardrobe = useWardrobeStore.getState();
    const garment = wardrobe.addGarment(attributes(0));
    const before = useWardrobeStore.getState();
    expect(() =>
      wardrobe.saveOutfit({
        name: 'Solo',
        itemIds: [garment.id],
        occasion: null,
        source: 'manual',
        rationale: null,
      }),
    ).toThrow();
    expect(() => wardrobe.addGarment({ ...attributes(1), name: '' })).toThrow();
    expect(() =>
      wardrobe.setPlan({ date: '2026-12-16', outfitId: 'ghost', occasion: null, note: null }),
    ).toThrow();
    expect(useWardrobeStore.getState()).toBe(before);
  });

  it('does not notify subscribers for a no-op', async () => {
    const { useWardrobeStore } = await boot();
    const wardrobe = useWardrobeStore.getState();
    const garment = wardrobe.addGarment(attributes(0));
    const listener = vi.fn();
    const unsubscribe = useWardrobeStore.subscribe(listener);
    expect(wardrobe.setGarmentLaundry(garment.id, false)).toBe(true);
    expect(wardrobe.setGarmentArchived('ghost', true)).toBe(false);
    expect(wardrobe.setGarmentLaundry('ghost', true)).toBe(false);
    expect(wardrobe.toggleGarmentFavorite('ghost')).toBe(false);
    expect(wardrobe.toggleOutfitFavorite('ghost')).toBe(false);
    wardrobe.removeOutfit('ghost');
    wardrobe.removePlan('2026-12-16');
    expect(listener).not.toHaveBeenCalled();
    wardrobe.setGarmentLaundry(garment.id, true);
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
  });

  it('loads and removes the demo wardrobe without touching the user’s own pieces', async () => {
    const { useWardrobeStore } = await boot();
    const wardrobe = useWardrobeStore.getState();
    const own = wardrobe.addGarment({ ...attributes(0), name: 'My own jacket' });
    expect(wardrobe.loadDemoWardrobe()).toBe(DEMO_GARMENTS.length);
    expect(wardrobe.loadDemoWardrobe()).toBe(0);

    const demo = useWardrobeStore.getState().garments.filter((garment) => garment.source === 'demo');
    const [first, second] = demo;
    if (!first || !second) throw new Error('demo garments are missing');
    const mixed = wardrobe.saveOutfit({
      name: 'Mixed',
      itemIds: [own.id, first.id, second.id],
      occasion: null,
      source: 'manual',
      rationale: null,
    });
    wardrobe.setPlan({ date: '2026-12-16', outfitId: mixed.id, occasion: null, note: null });
    wardrobe.logWear({
      date: '2026-12-14',
      itemIds: [own.id, first.id],
      outfitId: mixed.id,
      occasion: null,
      rating: null,
      note: null,
    });

    expect(wardrobe.removeDemoWardrobe()).toEqual({ removed: DEMO_GARMENTS.length, orphanedImageRefs: [] });
    const after = useWardrobeStore.getState();
    expect(after.garments.map((garment) => garment.id)).toEqual([own.id]);
    expect(after.outfits).toEqual([]);
    expect(after.plans).toEqual([]);
    expect(after.wearLogs.map((log) => [log.itemIds, log.outfitId])).toEqual([[[own.id], null]]);
  });

  it('reports the photos only the removed sample pieces used', async () => {
    const { useWardrobeStore } = await boot();
    const wardrobe = useWardrobeStore.getState();
    const own = wardrobe.addGarment({ ...attributes(0), name: 'My own jacket', imageRef: 'stock-file:shared.jpg' });
    wardrobe.loadDemoWardrobe();
    const [first, second] = useWardrobeStore.getState().garments.filter((garment) => garment.source === 'demo');
    if (!first || !second) throw new Error('demo garments are missing');
    // A sample piece can be given a photo of the user's; it stays a sample piece.
    wardrobe.updateGarment(first.id, { imageRef: 'stock-file:sample.jpg' });
    wardrobe.updateGarment(second.id, { imageRef: 'stock-file:shared.jpg' });

    const result = wardrobe.removeDemoWardrobe();
    expect(result.removed).toBe(DEMO_GARMENTS.length);
    // The photo the user's own piece still shows is not reported.
    expect(result.orphanedImageRefs).toEqual(['stock-file:sample.jpg']);
    expect(useWardrobeStore.getState().garments.map((garment) => garment.id)).toEqual([own.id]);
    expect(wardrobe.removeDemoWardrobe()).toEqual({ removed: 0, orphanedImageRefs: [] });
  });

  it('replaces everything from a backup, repairing links and reporting orphaned photos', async () => {
    const { useWardrobeStore } = await boot();
    const wardrobe = useWardrobeStore.getState();
    const kept = wardrobe.addGarment({ ...attributes(0), imageRef: 'stock-file:kept.jpg' });
    wardrobe.addGarment({ ...attributes(1), imageRef: 'stock-file:gone.jpg' });
    const other = wardrobe.addGarment(attributes(2));
    const outfit = wardrobe.saveOutfit({
      name: 'Pair',
      itemIds: [kept.id, other.id],
      occasion: null,
      source: 'manual',
      rationale: null,
    });
    const snapshot = useWardrobeStore.getState();

    const result = wardrobe.replaceAll({
      garments: [snapshot.garments[0], snapshot.garments[2]].filter((garment) => garment !== undefined),
      outfits: [outfit, { ...outfit, id: 'dangling', itemIds: [kept.id, 'ghost'] }],
      wearLogs: [],
      plans: [
        {
          id: 'p1',
          date: '2026-12-16',
          outfitId: 'dangling',
          occasion: null,
          note: null,
          createdAt: outfit.createdAt,
        },
      ],
    });
    expect(result).toEqual({ droppedRecords: 2, orphanedImageRefs: ['stock-file:gone.jpg'] });
    const after = useWardrobeStore.getState();
    expect(after.garments).toHaveLength(2);
    expect(after.outfits.map((item) => item.id)).toEqual([outfit.id]);
    expect(after.plans).toEqual([]);

    expect(wardrobe.clearAll()).toEqual({ droppedRecords: 0, orphanedImageRefs: ['stock-file:kept.jpg'] });
    expect(useWardrobeStore.getState()).toMatchObject({ garments: [], outfits: [], wearLogs: [], plans: [] });
  });
});

describe('profile store actions', () => {
  it('merges nested settings instead of replacing them', async () => {
    const { useProfileStore } = await boot();
    const account = useProfileStore.getState();
    account.updateSettings({
      location: { mode: 'manual', name: 'Lisbon', latitude: 38.72, longitude: -9.14 },
      dailyReminder: { hour: 6, minute: 45 },
    });
    account.updateSettings({
      dailyReminder: { enabled: true },
      location: { mode: 'device' },
      haptics: false,
    });
    expect(useProfileStore.getState().settings).toEqual({
      ...DEFAULT_SETTINGS,
      haptics: false,
      location: { mode: 'device', name: 'Lisbon', latitude: 38.72, longitude: -9.14 },
      dailyReminder: { enabled: true, hour: 6, minute: 45 },
    });
  });

  it('keeps the identity of everything a patch does not change, and skips no-op updates', async () => {
    const { useProfileStore, persistence } = await boot();
    const account = useProfileStore.getState();
    account.updateSettings({
      location: { mode: 'manual', name: 'Lisbon', latitude: 38.72, longitude: -9.14 },
    });
    account.updateProfile({ vibes: ['minimal'], likedColors: ['#112233'] });
    await persistence.flushPersistence();
    const before = useProfileStore.getState();
    storage.writes = [];
    let notifications = 0;
    const unsubscribe = useProfileStore.subscribe(() => {
      notifications += 1;
    });

    // An unrelated setting: effects keyed on the location or the reminder must not re-run.
    account.updateSettings({ haptics: false });
    const afterToggle = useProfileStore.getState();
    expect(afterToggle.settings).not.toBe(before.settings);
    expect(afterToggle.settings.location).toBe(before.settings.location);
    expect(afterToggle.settings.dailyReminder).toBe(before.settings.dailyReminder);
    expect(afterToggle.profile).toBe(before.profile);

    account.updateProfile({ displayName: 'Sam' });
    const afterName = useProfileStore.getState();
    expect(afterName.profile.vibes).toBe(before.profile.vibes);
    expect(afterName.profile.likedColors).toBe(before.profile.likedColors);
    expect(afterName.profile.weekdayOccasions).toBe(before.profile.weekdayOccasions);
    expect(notifications).toBe(2);

    // Patches that change nothing: same state object, no notification, no write.
    await persistence.flushPersistence();
    storage.writes = [];
    account.updateSettings({ haptics: false, location: { name: 'Lisbon' }, dailyReminder: {} });
    account.updateProfile({ displayName: ' Sam ', vibes: ['minimal'] });
    account.setColorProfile(null);
    expect(useProfileStore.getState()).toBe(afterName);
    expect(notifications).toBe(2);
    await persistence.flushPersistence();
    expect(storage.writes).toEqual([]);

    // A real change to a nested object still replaces it.
    account.updateSettings({ location: { name: 'Porto' } });
    expect(useProfileStore.getState().settings.location).not.toBe(before.settings.location);
    expect(useProfileStore.getState().settings.location.name).toBe('Porto');
    unsubscribe();
  });

  it('ignores undefined keys and refuses invalid values without changing anything', async () => {
    const { useProfileStore } = await boot();
    const account = useProfileStore.getState();
    account.updateProfile({ displayName: 'Sam' });
    account.updateProfile({ displayName: undefined, presentation: 'menswear' });
    expect(useProfileStore.getState().profile).toMatchObject({
      displayName: 'Sam',
      presentation: 'menswear',
    });

    const before = useProfileStore.getState();
    expect(() => account.updateSettings({ dailyReminder: { hour: 24 } })).toThrow();
    expect(() => account.updateSettings({ location: { latitude: 123 } })).toThrow();
    expect(() => account.updateProfile({ weekdayOccasions: ['work'] })).toThrow();
    expect(useProfileStore.getState()).toBe(before);
  });

  it('stores and clears a colour profile, and resets cleanly', async () => {
    const { useProfileStore } = await boot();
    const account = useProfileStore.getState();
    account.setColorProfile({
      season: 'deep_autumn',
      undertone: 'warm',
      depth: 'deep',
      chroma: 'soft',
      palette: [
        { hex: '#6b4226', name: 'Brown' },
        { hex: '#1F4D3A', name: 'Forest' },
        { hex: '#B4532A', name: 'Rust' },
        { hex: '#D4A017', name: 'Mustard' },
      ],
      avoid: [],
      summary: 'Warm and deep.',
      source: 'quiz',
      analyzedAt: '2026-12-15T10:00:00.000Z',
    });
    expect(useProfileStore.getState().profile.colorProfile?.palette[0]?.hex).toBe('#6B4226');
    account.setColorProfile(null);
    expect(useProfileStore.getState().profile.colorProfile).toBeNull();

    account.completeOnboarding();
    account.setPro(true);
    account.resetOnboarding();
    expect(useProfileStore.getState()).toMatchObject({ onboardingCompleted: false, isPro: true });
    account.resetAll();
    expect(useProfileStore.getState()).toMatchObject({
      profile: DEFAULT_STYLE_PROFILE,
      settings: DEFAULT_SETTINGS,
      onboardingCompleted: false,
      isPro: false,
    });
  });
});

describe('chat store actions', () => {
  it('caps the history at the most recent 100 messages', async () => {
    const { useChatStore } = await boot();
    const chat = useChatStore.getState();
    for (let index = 0; index < 130; index += 1)
      chat.append({ role: index % 2 === 0 ? 'user' : 'assistant', text: `message ${index}` });
    const messages = useChatStore.getState().messages;
    expect(messages).toHaveLength(100);
    expect(messages[0]?.text).toBe('message 30');
    expect(messages.at(-1)?.text).toBe('message 129');
  });

  it('appends with defaults, updates, removes and clears', async () => {
    const { useChatStore } = await boot();
    const chat = useChatStore.getState();
    const question = chat.append({ role: 'user', text: 'Hi' });
    expect(question).toMatchObject({
      role: 'user',
      text: 'Hi',
      outfits: [],
      source: 'local',
      status: 'done',
    });
    const reply = chat.append({ role: 'assistant', text: '', source: 'ai', status: 'streaming' });

    expect(chat.updateMessage(reply.id, { text: 'Hello' })).toMatchObject({
      text: 'Hello',
      status: 'streaming',
      source: 'ai',
    });
    expect(chat.updateMessage(reply.id, { status: 'error' })).toMatchObject({
      text: 'Hello',
      status: 'error',
    });
    expect(chat.updateMessage('ghost', { text: 'x' })).toBeNull();
    expect(() =>
      chat.updateMessage(reply.id, { outfits: [{ name: 'One piece', itemIds: ['a'], rationale: 'x' }] }),
    ).toThrow();

    expect(chat.removeMessage(question.id)).toBe(true);
    expect(chat.removeMessage(question.id)).toBe(false);
    expect(useChatStore.getState().messages.map((message) => message.id)).toEqual([reply.id]);
    chat.clear();
    expect(useChatStore.getState().messages).toEqual([]);
  });

  it('cuts text that is longer than a message may be', async () => {
    const { useChatStore } = await boot();
    const chat = useChatStore.getState();
    const long = chat.append({ role: 'assistant', text: 'x'.repeat(9000) });
    expect(long.text).toHaveLength(8000);
    expect(chat.updateMessage(long.id, { text: 'y'.repeat(9000) })?.text).toHaveLength(8000);
  });
});
