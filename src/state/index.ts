/**
 * State: the stores, the hooks that read them, and the helpers around persistence.
 *
 * Components read through the hooks (`useGarment`, `useItemLimit`, ...) or a store with a
 * selector (`useProfileStore((state) => state.settings.units)`), and change state by calling
 * actions: `useWardrobeStore.getState().addGarment(...)` or an action picked with a selector.
 *
 * Four stores: wardrobe, profile and chat are saved to the device; session (weather, server
 * status) is not. Nothing should read or write a store before `useHydrated()` is true.
 *
 * Actions validate what they are given in every build and throw `StoreValidationError` (with a
 * message that is safe to show) instead of storing something invalid, so wrap an action that
 * takes free-form input in a try/catch.
 */

// Stores
export { useWardrobeStore } from './wardrobeStore';
export type { WardrobeActions, WardrobeState } from './wardrobeStore';
export { useProfileStore } from './profileStore';
export type { ProfileActions, ProfileState } from './profileStore';
export { useSessionStore } from './sessionStore';
export type { ApiStatus, RefreshWeatherOptions, SessionState, WeatherStatus } from './sessionStore';
export { useChatStore } from './chatStore';
export type { ChatActions, ChatState } from './chatStore';

// Hooks
export {
  useActiveGarments,
  useGarment,
  useHydrated,
  useHydrationReport,
  useItemLimit,
  useOutfit,
  useOutfitGarments,
  usePlanFor,
  useWearCount,
  useWearLogsFor,
} from './hooks';

// Selectors for use outside React or inside a store selector
export {
  computeItemLimit,
  countsTowardItemLimit,
  pickGarments,
  selectActiveGarments,
  selectGarmentIndex,
  selectLastWornDays,
  selectLimitedGarmentCount,
  selectOutfitIndex,
  selectWearCounts,
  selectWearLogsByDay,
} from './selectors';
export type { ItemLimit } from './selectors';

// Types
export { ChatMessageSchema, MAX_CHAT_MESSAGE_LENGTH, MAX_CHAT_MESSAGES } from './types';
export type {
  ChatData,
  ChatMessage,
  ChatMessagePatch,
  GarmentPatch,
  LogWearInput,
  NewChatMessageInput,
  NewGarmentInput,
  OutfitPatch,
  ProfileData,
  ProfilePatch,
  RemoveDemoResult,
  ReplaceWardrobeResult,
  SaveOutfitInput,
  SetPlanInput,
  SettingsPatch,
  WardrobeData,
  WearLogPatch,
} from './types';
// `outfitKey` is the engine's (`@/engine` exports the same function): the store's "this outfit is
// already saved" and the generator's `GeneratedOutfit.key` are one notion of identity.
export { MIN_OUTFIT_ITEMS, outfitKey } from './wardrobeLogic';
// Stored chat messages as the wire contract's turns. Build every chat request through it.
export { toChatTurns } from './chatLogic';

// Errors
export { isStoreValidationError, StoreValidationError } from './errors';

// Persistence and backup
export { discardRecoveryCopies, flushPersistence, STORAGE_KEYS } from './persistence';
export type { HydrationReport, PersistedStoreName } from './persistence';
export { migrateBackupDocument } from './migrations';
export { applyBackup, collectBackupData } from './backup';
