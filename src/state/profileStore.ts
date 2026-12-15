/**
 * The profile store: style profile, settings, onboarding and Pro status. Persisted.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

import { SCHEMA_VERSION } from '@/shared/domain';
import type { ColorProfile } from '@/shared/domain';

import { PROFILE_MIGRATIONS, runMigrations } from './migrations';
import {
  createPersistStorage,
  discardRecoveryCopies,
  reportDropped,
  STORAGE_KEYS,
  trackHydration,
} from './persistence';
import { applyColorProfile, applyProfilePatch, applySettingsPatch } from './profileLogic';
import { DEFAULT_PROFILE_DATA, salvageProfile } from './salvage';
import type { ProfileData, ProfilePatch, SettingsPatch } from './types';

/** Actions of the profile store. Invalid values throw `StoreValidationError` and change nothing. */
export interface ProfileActions {
  /** Changes style profile fields. */
  updateProfile: (patch: ProfilePatch) => void;
  /**
   * Changes settings. The nested `location` and `dailyReminder` objects are merged, so a partial
   * object changes only the keys it names.
   */
  updateSettings: (patch: SettingsPatch) => void;
  /** Stores the result of a colour analysis, or clears it with `null`. */
  setColorProfile: (value: ColorProfile | null) => void;
  /** Marks onboarding as done. The root layout then lets the user into the app. */
  completeOnboarding: () => void;
  /** Sends the user through onboarding again. Keeps the profile and settings. */
  resetOnboarding: () => void;
  /** Records the Pro entitlement reported by the purchase provider. */
  setPro: (value: boolean) => void;
  /**
   * Back to a fresh install: default profile and settings, onboarding not done, not Pro. Also
   * removes any copy of the profile that was set aside while loading damaged storage.
   */
  resetAll: () => void;
}

/** State and actions of the profile store. */
export type ProfileState = ProfileData & ProfileActions;

const pickData = (state: ProfileData): ProfileData => ({
  profile: state.profile,
  settings: state.settings,
  onboardingCompleted: state.onboardingCompleted,
  isPro: state.isPro,
});

/** `useProfileStore(selector)` in components, `useProfileStore.getState()` elsewhere. */
export const useProfileStore = create<ProfileState>()(
  persist<ProfileState, [], [], ProfileData>(
    (set, get) => ({
      ...DEFAULT_PROFILE_DATA,

      // The pure functions return the very same object for a no-op, which skips the update (and
      // the write to storage) entirely.
      updateProfile: (patch) => {
        const profile = applyProfilePatch(get().profile, patch);
        if (profile !== get().profile) set({ profile });
      },
      updateSettings: (patch) => {
        const settings = applySettingsPatch(get().settings, patch);
        if (settings !== get().settings) set({ settings });
      },
      setColorProfile: (value) => {
        const profile = applyColorProfile(get().profile, value);
        if (profile !== get().profile) set({ profile });
      },
      completeOnboarding: () => {
        if (!get().onboardingCompleted) set({ onboardingCompleted: true });
      },
      resetOnboarding: () => {
        if (get().onboardingCompleted) set({ onboardingCompleted: false });
      },
      setPro: (value) => {
        if (get().isPro !== value) set({ isPro: value });
      },
      resetAll: () => {
        // A reset is a wipe: copies set aside from a damaged load go too, and the write below
        // replaces the stored blob even if it could not be read.
        void discardRecoveryCopies('profile');
        set({ ...DEFAULT_PROFILE_DATA });
      },
    }),
    {
      name: STORAGE_KEYS.profile,
      version: SCHEMA_VERSION,
      storage: createPersistStorage<ProfileData>('profile'),
      partialize: pickData,
      migrate: (persisted, version) => {
        // Hands the upgraded blob on untyped: `merge` below is what validates it.
        const migrated: unknown = runMigrations(persisted, version, PROFILE_MIGRATIONS);
        return migrated as ProfileData;
      },
      merge: (persisted, current) => {
        const salvaged = salvageProfile(persisted);
        reportDropped('profile', salvaged.dropped);
        return { ...current, ...salvaged.data };
      },
      onRehydrateStorage: trackHydration('profile'),
    },
  ),
);
