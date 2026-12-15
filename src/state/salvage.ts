/**
 * Turns whatever was read from storage into valid store data. Used when the stores rehydrate.
 *
 * Nothing here throws, whatever the input: a missing blob gives the defaults, and a damaged one
 * gives everything in it that still validates plus a count of what had to be dropped.
 */
import { z } from 'zod';

import {
  DEFAULT_SETTINGS,
  DEFAULT_STYLE_PROFILE,
  GarmentSchema,
  OutfitSchema,
  PlanEntrySchema,
  SettingsSchema,
  StyleProfileSchema,
  WearLogSchema,
} from '@/shared/domain';

import { isRecord, salvageList } from '@/services/salvage';

import { ChatMessageSchema, MAX_CHAT_MESSAGES } from './types';
import type { ChatData, ChatMessage, ProfileData, WardrobeData } from './types';
import { EMPTY_WARDROBE, normalizeWardrobe } from './wardrobeLogic';

/** The profile store before onboarding. */
export const DEFAULT_PROFILE_DATA: ProfileData = {
  profile: DEFAULT_STYLE_PROFILE,
  settings: DEFAULT_SETTINGS,
  onboardingCompleted: false,
  isPro: false,
};

/** Salvaged data plus how many stored records or fields could not be kept. */
export interface SalvageResult<T> {
  data: T;
  dropped: number;
}

/**
 * Validates an object field by field: a field that does not validate falls back to its default
 * instead of taking the whole object down with it. One bad value in the settings must not reset
 * the user's name, palette and every other preference.
 */
export function salvageFields<Shape extends z.ZodRawShape>(
  schema: z.ZodObject<Shape>,
  raw: unknown,
  fallback: z.output<z.ZodObject<Shape>>,
): SalvageResult<z.output<z.ZodObject<Shape>>> {
  if (raw === undefined) return { data: fallback, dropped: 0 };
  const whole = schema.safeParse(raw);
  if (whole.success) return { data: whole.data, dropped: 0 };
  if (!isRecord(raw)) return { data: fallback, dropped: 1 };

  const fallbackFields: Record<string, unknown> = fallback;
  const candidate: Record<string, unknown> = { ...fallbackFields };
  let dropped = 0;
  for (const [key, fieldSchema] of Object.entries(schema.shape)) {
    if (raw[key] === undefined) continue;
    const field = z.safeParse(fieldSchema, raw[key]);
    if (field.success) candidate[key] = field.data;
    else dropped += 1;
  }
  const repaired = schema.safeParse(candidate);
  return repaired.success
    ? { data: repaired.data, dropped }
    : { data: fallback, dropped: Math.max(dropped, 1) };
}

function salvageBoolean(raw: unknown, fallback: boolean): { value: boolean; dropped: number } {
  if (typeof raw === 'boolean') return { value: raw, dropped: 0 };
  return { value: fallback, dropped: raw === undefined ? 0 : 1 };
}

/** Wardrobe data from a stored blob: valid records only, with broken links repaired. */
export function salvageWardrobe(raw: unknown): SalvageResult<WardrobeData> {
  if (raw === undefined || raw === null) return { data: EMPTY_WARDROBE, dropped: 0 };
  if (!isRecord(raw)) return { data: EMPTY_WARDROBE, dropped: 1 };
  const garments = salvageList(GarmentSchema, raw.garments);
  const outfits = salvageList(OutfitSchema, raw.outfits);
  const wearLogs = salvageList(WearLogSchema, raw.wearLogs);
  const plans = salvageList(PlanEntrySchema, raw.plans);
  const normalized = normalizeWardrobe({
    garments: garments.items,
    outfits: outfits.items,
    wearLogs: wearLogs.items,
    plans: plans.items,
  });
  return {
    data: normalized.data,
    dropped: garments.dropped + outfits.dropped + wearLogs.dropped + plans.dropped + normalized.dropped,
  };
}

/** Profile data from a stored blob, repaired field by field. */
export function salvageProfile(raw: unknown): SalvageResult<ProfileData> {
  if (raw === undefined || raw === null) return { data: DEFAULT_PROFILE_DATA, dropped: 0 };
  if (!isRecord(raw)) return { data: DEFAULT_PROFILE_DATA, dropped: 1 };
  const profile = salvageFields(StyleProfileSchema, raw.profile, DEFAULT_STYLE_PROFILE);
  const settings = salvageFields(SettingsSchema, raw.settings, DEFAULT_SETTINGS);
  const onboardingCompleted = salvageBoolean(raw.onboardingCompleted, false);
  const isPro = salvageBoolean(raw.isPro, false);
  return {
    data: {
      profile: profile.data,
      settings: settings.data,
      onboardingCompleted: onboardingCompleted.value,
      isPro: isPro.value,
    },
    dropped: profile.dropped + settings.dropped + onboardingCompleted.dropped + isPro.dropped,
  };
}

/**
 * Chat history from a stored blob: valid messages only, capped at the most recent
 * `MAX_CHAT_MESSAGES`. A message that was still streaming when the app closed can never finish,
 * so it comes back as `error`, which lets the UI offer a retry.
 */
export function salvageChat(raw: unknown): SalvageResult<ChatData> {
  if (raw === undefined || raw === null) return { data: { messages: [] }, dropped: 0 };
  if (!isRecord(raw)) return { data: { messages: [] }, dropped: 1 };
  const salvaged = salvageList(ChatMessageSchema, raw.messages);
  const seen = new Set<string>();
  const messages: ChatMessage[] = [];
  let duplicates = 0;
  for (const message of salvaged.items) {
    if (seen.has(message.id)) {
      duplicates += 1;
      continue;
    }
    seen.add(message.id);
    messages.push(message.status === 'streaming' ? { ...message, status: 'error' } : message);
  }
  return { data: { messages: messages.slice(-MAX_CHAT_MESSAGES) }, dropped: salvaged.dropped + duplicates };
}
