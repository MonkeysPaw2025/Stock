import { describe, expect, it } from 'vitest';

import { DEMO_GARMENTS } from '@/shared/demo';
import { DEFAULT_SETTINGS, DEFAULT_STYLE_PROFILE, SettingsSchema, StyleProfileSchema } from '@/shared/domain';
import type { Garment } from '@/shared/domain';

import { DEFAULT_PROFILE_DATA, salvageChat, salvageFields, salvageProfile, salvageWardrobe } from './salvage';
import { MAX_CHAT_MESSAGES } from './types';
import type { ChatMessage } from './types';
import { EMPTY_WARDROBE } from './wardrobeLogic';

const NOW = '2026-12-15T10:00:00.000Z';

const garment = (id: string, index = 0): Garment => {
  const attributes = DEMO_GARMENTS[index];
  if (!attributes) throw new Error(`No demo garment at ${index}`);
  return {
    ...attributes,
    id,
    imageRef: null,
    brand: null,
    price: null,
    purchasedOn: null,
    notes: null,
    favorite: false,
    inLaundry: false,
    archived: false,
    source: 'manual',
    createdAt: NOW,
    updatedAt: NOW,
  };
};

const message = (id: string, overrides: Partial<ChatMessage> = {}): ChatMessage => ({
  id,
  role: 'assistant',
  text: `Message ${id}`,
  outfits: [],
  source: 'ai',
  createdAt: NOW,
  status: 'done',
  ...overrides,
});

/** Inputs that are not a state object at all. None may throw. */
const GARBAGE: unknown[] = ['text', 42, true, [], [1, 2], () => 1];

describe('salvageWardrobe', () => {
  it('gives an empty wardrobe for nothing stored, without counting a loss', () => {
    expect(salvageWardrobe(undefined)).toEqual({ data: EMPTY_WARDROBE, dropped: 0 });
    expect(salvageWardrobe(null)).toEqual({ data: EMPTY_WARDROBE, dropped: 0 });
    expect(salvageWardrobe({})).toEqual({ data: EMPTY_WARDROBE, dropped: 0 });
  });

  it('never throws on garbage and reports it as a loss', () => {
    for (const raw of GARBAGE) expect(salvageWardrobe(raw)).toEqual({ data: EMPTY_WARDROBE, dropped: 1 });
    expect(salvageWardrobe({ garments: 'nope', outfits: 7 })).toEqual({ data: EMPTY_WARDROBE, dropped: 2 });
  });

  it('keeps valid records, drops invalid ones, and then repairs the links between survivors', () => {
    const raw = {
      garments: [
        garment('g1', 0),
        { ...garment('g2', 1), warmth: 11 },
        garment('g3', 2),
        null,
        garment('g4', 3),
      ],
      outfits: [
        {
          id: 'o1',
          name: 'Kept',
          itemIds: ['g1', 'g3', 'g2'],
          occasion: null,
          source: 'manual',
          rationale: null,
          favorite: false,
          createdAt: NOW,
          updatedAt: NOW,
        },
        {
          id: 'o2',
          name: 'Loses a piece',
          itemIds: ['g2', 'g4'],
          occasion: null,
          source: 'manual',
          rationale: null,
          favorite: false,
          createdAt: NOW,
          updatedAt: NOW,
        },
        {
          id: 'o3',
          name: 'Bad source',
          itemIds: ['g1', 'g4'],
          occasion: null,
          source: 'robot',
          rationale: null,
          favorite: false,
          createdAt: NOW,
          updatedAt: NOW,
        },
      ],
      wearLogs: [
        {
          id: 'w1',
          date: '2026-12-14',
          itemIds: ['g2'],
          outfitId: null,
          occasion: null,
          rating: null,
          note: null,
          createdAt: NOW,
        },
        {
          id: 'w2',
          date: '2026-12-14',
          itemIds: ['g1', 'g2'],
          outfitId: 'o2',
          occasion: null,
          rating: 3,
          note: null,
          createdAt: NOW,
        },
      ],
      plans: [
        { id: 'p1', date: '2026-12-16', outfitId: 'o1', occasion: null, note: null, createdAt: NOW },
        { id: 'p2', date: '2026-12-17', outfitId: 'o2', occasion: null, note: null, createdAt: NOW },
      ],
    };
    const { data, dropped } = salvageWardrobe(raw);
    expect(data.garments.map((item) => item.id)).toEqual(['g1', 'g3', 'g4']);
    // o1 keeps its two surviving pieces; o2 is down to one piece and goes; o3 never validated.
    expect(data.outfits.map((outfit) => [outfit.id, outfit.itemIds])).toEqual([['o1', ['g1', 'g3']]]);
    // w1 has no pieces left; w2 keeps g1 and loses its deleted outfit.
    expect(data.wearLogs).toHaveLength(1);
    expect(data.wearLogs[0]).toMatchObject({ id: 'w2', itemIds: ['g1'], outfitId: null, rating: 3 });
    expect(data.plans.map((plan) => plan.id)).toEqual(['p1']);
    // Invalid: 2 garments + 1 outfit. Unrepairable: 1 outfit + 1 log + 1 plan.
    expect(dropped).toBe(6);
  });
});

describe('salvageFields', () => {
  it('returns the fallback untouched when nothing is stored', () => {
    expect(salvageFields(SettingsSchema, undefined, DEFAULT_SETTINGS)).toEqual({
      data: DEFAULT_SETTINGS,
      dropped: 0,
    });
  });

  it('keeps every good field when one is bad', () => {
    const stored = {
      ...DEFAULT_SETTINGS,
      units: 'imperial',
      themeMode: 'sepia',
      location: { mode: 'manual', name: 'Lisbon', latitude: 38.72, longitude: -9.14 },
      aiConsent: true,
    };
    const { data, dropped } = salvageFields(SettingsSchema, stored, DEFAULT_SETTINGS);
    expect(dropped).toBe(1);
    expect(data).toEqual({
      ...DEFAULT_SETTINGS,
      units: 'imperial',
      location: stored.location,
      aiConsent: true,
    });
  });

  it('fills in fields that a previous version did not have', () => {
    const { data, dropped } = salvageFields(SettingsSchema, { units: 'imperial' }, DEFAULT_SETTINGS);
    expect(dropped).toBe(0);
    expect(data).toEqual({ ...DEFAULT_SETTINGS, units: 'imperial' });
  });

  it('falls back entirely for a value that is not an object', () => {
    for (const raw of [null, ...GARBAGE]) {
      expect(salvageFields(StyleProfileSchema, raw, DEFAULT_STYLE_PROFILE)).toEqual({
        data: DEFAULT_STYLE_PROFILE,
        dropped: 1,
      });
    }
  });
});

describe('salvageProfile', () => {
  it('gives defaults for nothing stored and never throws on garbage', () => {
    expect(salvageProfile(undefined)).toEqual({ data: DEFAULT_PROFILE_DATA, dropped: 0 });
    expect(salvageProfile({})).toEqual({ data: DEFAULT_PROFILE_DATA, dropped: 0 });
    for (const raw of GARBAGE)
      expect(salvageProfile(raw)).toEqual({ data: DEFAULT_PROFILE_DATA, dropped: 1 });
  });

  it('repairs a partly invalid profile without losing the rest', () => {
    const { data, dropped } = salvageProfile({
      profile: {
        ...DEFAULT_STYLE_PROFILE,
        displayName: 'Sam',
        vibes: ['minimal', 'vaporwave'],
        weekdayOccasions: ['work'],
      },
      settings: {
        ...DEFAULT_SETTINGS,
        dailyReminder: { enabled: true, hour: 25, minute: 0 },
        haptics: false,
      },
      onboardingCompleted: true,
      isPro: 'yes',
    });
    expect(data.profile).toEqual({ ...DEFAULT_STYLE_PROFILE, displayName: 'Sam' });
    expect(data.settings).toEqual({ ...DEFAULT_SETTINGS, haptics: false });
    expect(data.onboardingCompleted).toBe(true);
    expect(data.isPro).toBe(false);
    // vibes, weekdayOccasions, dailyReminder, isPro.
    expect(dropped).toBe(4);
  });

  it('accepts a blob that only carries the onboarding flag', () => {
    const { data, dropped } = salvageProfile({ onboardingCompleted: true });
    expect(data).toEqual({ ...DEFAULT_PROFILE_DATA, onboardingCompleted: true });
    expect(dropped).toBe(0);
  });
});

describe('salvageChat', () => {
  it('keeps valid messages, drops broken and duplicate ones', () => {
    const { data, dropped } = salvageChat({
      messages: [
        message('m1'),
        { ...message('m2'), role: 'system' },
        message('m3'),
        message('m1', { text: 'again' }),
        'junk',
      ],
    });
    expect(data.messages.map((item) => item.id)).toEqual(['m1', 'm3']);
    expect(data.messages[0]?.text).toBe('Message m1');
    expect(dropped).toBe(3);
  });

  it('turns a reply that was still streaming into an error the user can retry', () => {
    const { data } = salvageChat({
      messages: [message('m1', { status: 'streaming', text: 'Try the' }), message('m2')],
    });
    expect(data.messages.map((item) => item.status)).toEqual(['error', 'done']);
    expect(data.messages[0]?.text).toBe('Try the');
  });

  it('caps the history at the most recent messages', () => {
    const many = Array.from({ length: MAX_CHAT_MESSAGES + 25 }, (_unused, index) => message(`m${index}`));
    const { data, dropped } = salvageChat({ messages: many });
    expect(data.messages).toHaveLength(MAX_CHAT_MESSAGES);
    expect(data.messages[0]?.id).toBe('m25');
    expect(data.messages.at(-1)?.id).toBe(`m${MAX_CHAT_MESSAGES + 24}`);
    expect(dropped).toBe(0);
  });

  it('never throws on garbage', () => {
    expect(salvageChat(undefined)).toEqual({ data: { messages: [] }, dropped: 0 });
    for (const raw of GARBAGE) expect(salvageChat(raw)).toEqual({ data: { messages: [] }, dropped: 1 });
    expect(salvageChat({ messages: { m1: message('m1') } })).toEqual({ data: { messages: [] }, dropped: 1 });
  });
});
