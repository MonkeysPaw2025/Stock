/**
 * Shapes used by the stores: the persisted data of each store, and the inputs and patches their
 * actions accept. Entity types themselves come from `@/shared/domain`.
 */
import { z } from 'zod';

import { AiOutfitSchema } from '@/shared/api';
import { IdSchema, IsoDateTimeSchema } from '@/shared/domain';
import type {
  DayKey,
  Garment,
  GarmentAttributes,
  GarmentSource,
  LocationSetting,
  Outfit,
  OutfitSource,
  PlanEntry,
  Settings,
  StyleProfile,
  WearLog,
} from '@/shared/domain';
import type { Occasion } from '@/shared/taxonomy';

// ---------------------------------------------------------------------------------------------
// Wardrobe
// ---------------------------------------------------------------------------------------------

/** Everything the wardrobe store persists. */
export interface WardrobeData {
  garments: Garment[];
  outfits: Outfit[];
  wearLogs: WearLog[];
  /** At most one per day, sorted by date. */
  plans: PlanEntry[];
}

/** What `addGarment` needs: the attributes, plus optional details. Omitted details become `null`. */
export type NewGarmentInput = GarmentAttributes & {
  imageRef?: string | null;
  brand?: string | null;
  price?: number | null;
  purchasedOn?: DayKey | null;
  notes?: string | null;
  /** Defaults to `manual`. */
  source?: GarmentSource;
};

/** Fields `updateGarment` may change. Keys set to `undefined` are left alone. */
export type GarmentPatch = Partial<Omit<Garment, 'id' | 'createdAt' | 'updatedAt'>>;

/** What `saveOutfit` needs. */
export interface SaveOutfitInput {
  name: string;
  /** Garment ids. Duplicates and ids that are not in the wardrobe are dropped. */
  itemIds: readonly string[];
  occasion: Occasion | null;
  source: OutfitSource;
  rationale: string | null;
}

/** Fields `updateOutfit` may change. Keys set to `undefined` are left alone. */
export type OutfitPatch = Partial<Pick<Outfit, 'name' | 'itemIds' | 'occasion' | 'rationale' | 'favorite'>>;

/** What `logWear` needs. */
export interface LogWearInput {
  date: DayKey;
  /** Garment ids. Duplicates and ids that are not in the wardrobe are dropped. */
  itemIds: readonly string[];
  /** The saved outfit this was, if any. Cleared when that outfit does not exist. */
  outfitId: string | null;
  occasion: Occasion | null;
  /** 1 to 5, or `null`. */
  rating: number | null;
  note: string | null;
}

/** Fields `updateWearLog` may change. Keys set to `undefined` are left alone. */
export type WearLogPatch = Partial<
  Pick<WearLog, 'date' | 'itemIds' | 'outfitId' | 'occasion' | 'rating' | 'note'>
>;

/** What `setPlan` needs. */
export interface SetPlanInput {
  date: DayKey;
  outfitId: string;
  occasion: Occasion | null;
  note: string | null;
}

/** What `removeDemoWardrobe` reports back. */
export interface RemoveDemoResult {
  /** How many garments were removed. */
  removed: number;
  /** Image refs only the removed garments used. Delete them with `deleteImage`. */
  orphanedImageRefs: string[];
}

/** What `replaceAll` and `clearAll` report back. */
export interface ReplaceWardrobeResult {
  /** Records that were not kept: invalid ones, duplicates, and ones whose links could not be repaired. */
  droppedRecords: number;
  /** Image refs the previous wardrobe used and the new one does not. Delete them with `deleteImage`. */
  orphanedImageRefs: string[];
}

// ---------------------------------------------------------------------------------------------
// Profile
// ---------------------------------------------------------------------------------------------

/** Everything the profile store persists. */
export interface ProfileData {
  profile: StyleProfile;
  settings: Settings;
  onboardingCompleted: boolean;
  /** Pro entitlement as last reported by the purchase provider. */
  isPro: boolean;
}

/** Fields `updateProfile` may change. Keys set to `undefined` are left alone. */
export type ProfilePatch = Partial<StyleProfile>;

/** Fields `updateSettings` may change. The nested objects are merged, not replaced. */
export type SettingsPatch = Partial<Omit<Settings, 'location' | 'dailyReminder'>> & {
  location?: Partial<LocationSetting>;
  dailyReminder?: Partial<Settings['dailyReminder']>;
};

// ---------------------------------------------------------------------------------------------
// Chat
// ---------------------------------------------------------------------------------------------

/** Longest chat message text kept. Longer text is cut when a message is stored. */
export const MAX_CHAT_MESSAGE_LENGTH = 8000;
/** Chat history is capped at this many most recent messages. */
export const MAX_CHAT_MESSAGES = 100;

/** One message in the stylist conversation, as stored. */
export const ChatMessageSchema = z.object({
  id: IdSchema,
  role: z.enum(['user', 'assistant']),
  text: z.string().max(MAX_CHAT_MESSAGE_LENGTH),
  /** Outfit cards attached to an assistant message. Empty for user messages. */
  outfits: z.array(AiOutfitSchema).max(4),
  /** Who produced it: the AI server, or the device (the local stylist, and everything the user typed). */
  source: z.enum(['ai', 'local']),
  createdAt: IsoDateTimeSchema,
  /** `streaming` while reply text is still arriving; `error` when the reply failed or was cut off. */
  status: z.enum(['done', 'streaming', 'error']),
});
/** One message in the stylist conversation. */
export type ChatMessage = z.infer<typeof ChatMessageSchema>;

/** What `append` needs. Defaults: no outfits, source `local`, status `done`. */
export interface NewChatMessageInput {
  role: ChatMessage['role'];
  text: string;
  outfits?: ChatMessage['outfits'];
  source?: ChatMessage['source'];
  status?: ChatMessage['status'];
}

/** Fields `updateMessage` may change. Keys set to `undefined` are left alone. */
export type ChatMessagePatch = Partial<Pick<ChatMessage, 'text' | 'outfits' | 'source' | 'status'>>;

/** Everything the chat store persists. */
export interface ChatData {
  /** Oldest first. */
  messages: ChatMessage[];
}
