import { describe, expect, it } from 'vitest';

import { DEMO_GARMENTS } from '@/shared/demo';
import { SCHEMA_VERSION } from '@/shared/domain';
import { parseImageRef } from '@/services/imageRefs';
import { STORAGE_KEYS } from '@/state/persistence';
import { salvageChat, salvageProfile, salvageWardrobe } from '@/state/salvage';

import { SEED_PRESETS, SeedError, buildSeed, localDayKey, seed, shiftDay } from './seed';
import type { SeedPresetName } from './seed';

const TODAY = '2026-12-15';

const stateOf = (storage: Readonly<Record<string, string>>, key: string): unknown => {
  const parsed = JSON.parse(storage[key] ?? 'null') as { state: unknown; version: number };
  expect(parsed.version).toBe(SCHEMA_VERSION);
  return parsed.state;
};

describe('seed presets', () => {
  it.each(Object.keys(SEED_PRESETS) as SeedPresetName[])(
    '"%s" is loaded by the stores unchanged',
    async (name) => {
      const built = await seed(name, name === 'fresh' ? {} : { today: TODAY });
      if (name === 'fresh') {
        expect(built.storage).toEqual({});
        return;
      }
      expect(Object.keys(built.storage).sort()).toEqual(Object.values(STORAGE_KEYS).sort());

      const wardrobe = salvageWardrobe(stateOf(built.storage, STORAGE_KEYS.wardrobe));
      expect(wardrobe.dropped).toBe(0);
      expect(wardrobe.data).toEqual(built.wardrobe);
      const profile = salvageProfile(stateOf(built.storage, STORAGE_KEYS.profile));
      expect(profile.dropped).toBe(0);
      expect(profile.data).toEqual(built.profile);
      const chat = salvageChat(stateOf(built.storage, STORAGE_KEYS.chat));
      expect(chat.dropped).toBe(0);
      expect(chat.data).toEqual(built.chat);
    },
  );

  it('sample is the whole sample wardrobe with history behind it and plans ahead', async () => {
    const built = await seed('sample', { today: TODAY });
    expect(built.wardrobe.garments.map((garment) => garment.name)).toEqual(
      DEMO_GARMENTS.map((garment) => garment.name),
    );
    expect(built.wardrobe.garments.every((garment) => garment.source === 'demo')).toBe(true);
    expect(built.wardrobe.outfits.map((outfit) => outfit.name)).toEqual([
      'Weekend denim',
      'Office blue',
      'Cold morning',
      'Dinner out',
    ]);
    expect(built.wardrobe.plans.map((plan) => plan.date)).toEqual(['2026-12-16', '2026-12-17', '2026-12-18']);
    expect(built.wardrobe.wearLogs.length).toBeGreaterThan(8);
    expect(built.wardrobe.wearLogs.every((log) => log.date < TODAY && log.date >= '2026-12-01')).toBe(true);
    expect(built.profile).toMatchObject({ onboardingCompleted: true, isPro: false });
    expect(built.profile.settings).toMatchObject({ aiConsent: false, units: 'metric', themeMode: 'system' });
    expect(built.profile.settings.location.mode).toBe('manual');
    expect(built.garment('Navy blazer').id).toBe('g-navy-blazer');
    expect(built.outfit('Office blue').itemIds).toContain('g-navy-blazer');
  });

  it('covers the wardrobe sizes the screens branch on', async () => {
    expect((await seed('empty')).wardrobe.garments).toHaveLength(0);
    expect((await seed('single')).wardrobe.garments).toHaveLength(1);
    expect((await seed('small')).wardrobe.garments).toHaveLength(3);
    expect((await seed('large')).wardrobe.garments).toHaveLength(152);

    const atLimit = await seed('atLimit');
    expect(atLimit.wardrobe.garments).toHaveLength(10);
    expect(atLimit.wardrobe.garments.some((garment) => garment.source === 'demo')).toBe(false);
    expect(atLimit.profile.isPro).toBe(false);
  });

  it('pro is ready for every AI feature', async () => {
    const built = await seed('pro');
    expect(built.profile.isPro).toBe(true);
    expect(built.profile.settings.aiConsent).toBe(true);
  });

  it('takes overrides, also on top of a blank preset', async () => {
    const dark = await seed('sample', { theme: 'dark', units: 'imperial', pro: true });
    expect(dark.profile.settings).toMatchObject({ themeMode: 'dark', units: 'imperial' });
    expect(dark.profile.isPro).toBe(true);
    expect(dark.profile.profile.displayName).toBe('Sam');

    const pending = await seed('fresh', { theme: 'dark' });
    expect(pending.profile.onboardingCompleted).toBe(false);
    expect(pending.profile.settings.themeMode).toBe('dark');
    expect(Object.keys(pending.storage)).toHaveLength(3);
  });
});

describe('buildSeed', () => {
  it('defaults to an onboarded, free, empty install built around today', async () => {
    const built = await buildSeed();
    expect(built.today).toBe(localDayKey());
    expect(built.profile).toMatchObject({ onboardingCompleted: true, isPro: false });
    expect(built.profile.settings.location.mode).toBe('off');
    expect(built.wardrobe).toEqual({ garments: [], outfits: [], wearLogs: [], plans: [] });
    expect(built.chat.messages).toEqual([]);
  });

  it('builds custom wardrobes, outfits, history, plans and chat by name', async () => {
    const built = await buildSeed({
      today: TODAY,
      wardrobe: [
        'White crew tee',
        'Dark indigo jeans',
        {
          like: 'Navy blazer',
          attributes: { name: 'My blazer' },
          favorite: true,
          price: 180,
          source: 'photo',
        },
        { like: 'White leather sneakers', archived: true },
      ],
      patch: { 'Dark indigo jeans': { inLaundry: true } },
      outfits: [{ name: 'Simple', pieces: ['White crew tee', 'Dark indigo jeans'], occasion: 'everyday' }],
      wear: [
        { daysAgo: 0, outfit: 'Simple', rating: 5 },
        { daysAgo: 3, pieces: ['My blazer'], note: 'Interview' },
      ],
      plans: [{ inDays: 0, outfit: 'Simple', note: 'Lunch' }],
      chat: [
        { role: 'user', text: 'Hello' },
        { role: 'assistant', text: 'Hello. What are you dressing for?', source: 'ai' },
      ],
    });
    expect(built.garment('My blazer')).toMatchObject({
      id: 'g-my-blazer',
      favorite: true,
      price: 180,
      source: 'photo',
    });
    expect(built.garment('Dark indigo jeans').inLaundry).toBe(true);
    expect(built.garment('White leather sneakers').archived).toBe(true);
    expect(built.wardrobe.wearLogs.map((log) => log.date)).toEqual([TODAY, shiftDay(TODAY, -3)]);
    expect(built.wardrobe.wearLogs[0]?.outfitId).toBe(built.outfit('Simple').id);
    expect(built.wardrobe.plans).toMatchObject([{ date: TODAY, note: 'Lunch' }]);
    expect(built.chat.messages.map((message) => message.source)).toEqual(['local', 'ai']);
  });

  it('gives pieces photos in the web image store', async () => {
    const built = await seed('atLimit', { photos: 3 });
    expect(built.images).toHaveLength(3);
    const withPhotos = built.wardrobe.garments.filter((garment) => garment.imageRef !== null);
    expect(withPhotos).toHaveLength(3);
    for (const [index, garment] of withPhotos.entries()) {
      expect(parseImageRef(garment.imageRef ?? '')).toEqual({ kind: 'idb', key: built.images[index]?.key });
    }
    expect(built.images[0]?.mediaType).toBe('image/png');
    expect(
      Buffer.from(built.images[0]?.base64 ?? '', 'base64')
        .subarray(1, 4)
        .toString('latin1'),
    ).toBe('PNG');

    const one = await buildSeed({ wardrobe: ['White crew tee', { like: 'Navy blazer', photo: true }] });
    expect(one.garment('Navy blazer').imageRef).not.toBeNull();
    expect(one.garment('White crew tee').imageRef).toBeNull();
  });

  it('fails loudly on anything the stores would not load as it is', async () => {
    await expect(buildSeed({ wardrobe: ['Purple cape'] })).rejects.toThrow(SeedError);
    await expect(buildSeed({ wardrobe: 'small', outfits: 3 })).rejects.toThrow(/can dress 0/);
    await expect(buildSeed({ wardrobe: 'sample', plans: 2 })).rejects.toThrow(/plans need saved outfits/);
    await expect(buildSeed({ wardrobe: 'sample', patch: { 'Navy blazer': { price: -5 } } })).rejects.toThrow(
      /garments\[\d+\]\.price/,
    );
    await expect(buildSeed({ wardrobe: ['White crew tee', 'White crew tee'] })).rejects.toThrow(/Two pieces/);
    await expect(
      buildSeed({ wardrobe: 'small', outfits: [{ name: 'One piece', pieces: ['White crew tee'] }] }),
    ).rejects.toThrow(/wardrobe store would not load/);
    await expect(buildSeed({ wardrobe: 'small', profile: { displayName: 'x'.repeat(60) } })).rejects.toThrow(
      /profile store would not load/,
    );
    await expect(buildSeed({ chat: [{ role: 'user', text: 'x'.repeat(9000) }] })).rejects.toThrow(
      /chat store would not load/,
    );
    await expect(buildSeed({ chat: 'short' })).rejects.toThrow(/not a piece of this seed/);
  });
});
