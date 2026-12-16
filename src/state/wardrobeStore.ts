/**
 * The wardrobe store: garments, saved outfits, wear history and plans. Persisted.
 *
 * The rules live in `./wardrobeLogic` as pure functions; this file binds them to a zustand store,
 * the id service, the clock and storage. Read state in components through the hooks in `./hooks`.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

import { GarmentSchema, OutfitSchema, PlanEntrySchema, SCHEMA_VERSION, WearLogSchema } from '@/shared/domain';
import type { DayKey, Garment, Outfit, PlanEntry, WearLog } from '@/shared/domain';

import { newId } from '@/services/ids';
import { salvageList } from '@/services/salvage';

import { runMigrations, WARDROBE_MIGRATIONS } from './migrations';
import {
  createPersistStorage,
  discardRecoveryCopies,
  reportDropped,
  STORAGE_KEYS,
  trackHydration,
} from './persistence';
import { salvageWardrobe } from './salvage';
import type {
  GarmentPatch,
  LogWearInput,
  NewGarmentInput,
  OutfitPatch,
  RemoveDemoResult,
  ReplaceWardrobeResult,
  SaveOutfitInput,
  SetPlanInput,
  WardrobeData,
  WearLogPatch,
} from './types';
import * as logic from './wardrobeLogic';
import type { MutationContext } from './wardrobeLogic';

/**
 * Actions of the wardrobe store.
 *
 * Actions that take an id do nothing (and return `null` or `false`) when the id is unknown.
 * Actions that would store something invalid throw `StoreValidationError` and change nothing.
 */
export interface WardrobeActions {
  /** Adds a garment. `favorite`, `inLaundry` and `archived` start false. */
  addGarment: (input: NewGarmentInput) => Garment;
  /** Adds several garments in one update. All or nothing. */
  addGarments: (inputs: readonly NewGarmentInput[]) => Garment[];
  /** Changes a garment and stamps `updatedAt`. */
  updateGarment: (id: string, patch: GarmentPatch) => Garment | null;
  /**
   * Removes a garment and repairs everything that referred to it: it is taken out of every
   * outfit, outfits left with fewer than two pieces are deleted along with their plans, and wear
   * logs keep their other pieces (logs left empty are deleted).
   *
   * @returns The removed garment's `imageRef` so the caller can delete the file, or `null` when it
   * had no photo, the id is unknown, or another garment still uses the same photo.
   */
  removeGarment: (id: string) => string | null;
  /** Flips a garment's favourite flag. Returns `false` when the id is unknown. */
  toggleGarmentFavorite: (id: string) => boolean;
  /** Marks a garment as temporarily unavailable. Returns `false` when the id is unknown. */
  setGarmentLaundry: (id: string, value: boolean) => boolean;
  /** Retires a garment from rotation, or brings it back. Returns `false` when the id is unknown. */
  setGarmentArchived: (id: string, value: boolean) => boolean;

  /**
   * Saves an outfit of at least two wardrobe pieces. If an outfit with the same set of pieces
   * already exists, returns that one instead of adding a duplicate.
   */
  saveOutfit: (input: SaveOutfitInput) => Outfit;
  /** Changes an outfit and stamps `updatedAt`. */
  updateOutfit: (id: string, patch: OutfitPatch) => Outfit | null;
  /** Removes an outfit and its plans. Wear logs keep their pieces and lose the `outfitId`. */
  removeOutfit: (id: string) => boolean;
  /** Flips an outfit's favourite flag. Returns `false` when the id is unknown. */
  toggleOutfitFavorite: (id: string) => boolean;

  /** Records something worn on a day. */
  logWear: (input: LogWearInput) => WearLog;
  /** Changes a wear log. New `itemIds` are cleaned like in `logWear`. */
  updateWearLog: (id: string, patch: WearLogPatch) => WearLog | null;
  /** Deletes a wear log. */
  removeWearLog: (id: string) => boolean;

  /** Plans an outfit for a day, replacing any plan already on that day. */
  setPlan: (input: SetPlanInput) => PlanEntry;
  /** Clears the plan for a day. */
  removePlan: (date: DayKey) => boolean;

  /**
   * Adds the demo capsule, skipping pieces whose name is already in the wardrobe.
   *
   * @returns How many garments were added.
   */
  loadDemoWardrobe: () => number;
  /**
   * Removes every garment that came from the demo capsule, with the usual clean-up.
   *
   * @returns How many garments were removed, and the photos only they used (a sample piece can
   * have been given one). Delete those with `deleteImage`.
   */
  removeDemoWardrobe: () => RemoveDemoResult;
  /**
   * Replaces the whole wardrobe, for restoring a backup. Records are validated one by one and
   * links between them are repaired; nothing invalid gets in.
   */
  replaceAll: (data: WardrobeData) => ReplaceWardrobeResult;
  /**
   * Empties the wardrobe, in memory and in storage, including any copy of it that was set aside
   * while loading damaged storage. `orphanedImageRefs` lists every photo that was in use.
   */
  clearAll: () => ReplaceWardrobeResult;
}

/** State and actions of the wardrobe store. */
export type WardrobeState = WardrobeData & WardrobeActions;

const context: MutationContext = { newId, now: () => new Date().toISOString() };

const pickData = (state: WardrobeData): WardrobeData => ({
  garments: state.garments,
  outfits: state.outfits,
  wearLogs: state.wearLogs,
  plans: state.plans,
});

/** `useWardrobeStore(selector)` in components, `useWardrobeStore.getState()` elsewhere. */
export const useWardrobeStore = create<WardrobeState>()(
  persist<WardrobeState, [], [], WardrobeData>(
    (set, get) => {
      /** Runs a pure mutation against the current data and stores the outcome if it changed. */
      const apply = <R extends { data: WardrobeData }>(mutation: (data: WardrobeData) => R): R => {
        const current = pickData(get());
        const outcome = mutation(current);
        if (outcome.data !== current) set(pickData(outcome.data));
        return outcome;
      };

      return {
        ...logic.EMPTY_WARDROBE,

        addGarment: (input) => {
          const [garment] = apply((data) => logic.addGarments(data, [input], context)).garments;
          if (!garment) throw new Error('addGarments returned nothing for one input');
          return garment;
        },
        addGarments: (inputs) => apply((data) => logic.addGarments(data, inputs, context)).garments,
        updateGarment: (id, patch) => apply((data) => logic.updateGarment(data, id, patch, context)).garment,
        removeGarment: (id) => {
          const [removed] = apply((data) => logic.removeGarments(data, [id], context)).removed;
          const imageRef = removed?.imageRef ?? null;
          // A photo another garment still shows is not the caller's to delete.
          const stillUsed =
            imageRef !== null && get().garments.some((garment) => garment.imageRef === imageRef);
          return stillUsed ? null : imageRef;
        },
        toggleGarmentFavorite: (id) => {
          const garment = get().garments.find((candidate) => candidate.id === id);
          if (!garment) return false;
          apply((data) => logic.updateGarment(data, id, { favorite: !garment.favorite }, context));
          return true;
        },
        setGarmentLaundry: (id, value) =>
          apply((data) => logic.updateGarment(data, id, { inLaundry: value }, context)).garment !== null,
        setGarmentArchived: (id, value) =>
          apply((data) => logic.updateGarment(data, id, { archived: value }, context)).garment !== null,

        saveOutfit: (input) => apply((data) => logic.saveOutfit(data, input, context)).outfit,
        updateOutfit: (id, patch) => apply((data) => logic.updateOutfit(data, id, patch, context)).outfit,
        removeOutfit: (id) => apply((data) => logic.removeOutfit(data, id)).removed,
        toggleOutfitFavorite: (id) => {
          const outfit = get().outfits.find((candidate) => candidate.id === id);
          if (!outfit) return false;
          apply((data) => logic.updateOutfit(data, id, { favorite: !outfit.favorite }, context));
          return true;
        },

        logWear: (input) => apply((data) => logic.logWear(data, input, context)).wearLog,
        updateWearLog: (id, patch) => apply((data) => logic.updateWearLog(data, id, patch)).wearLog,
        removeWearLog: (id) => apply((data) => logic.removeWearLog(data, id)).removed,

        setPlan: (input) => apply((data) => logic.setPlan(data, input, context)).plan,
        removePlan: (date) => apply((data) => logic.removePlan(data, date)).removed,

        loadDemoWardrobe: () => apply((data) => logic.addDemoGarments(data, context)).added,
        removeDemoWardrobe: () => {
          const before = get().garments;
          const demoIds = before.filter((garment) => garment.source === 'demo').map((garment) => garment.id);
          const removed = apply((data) => logic.removeGarments(data, demoIds, context)).removed.length;
          return { removed, orphanedImageRefs: logic.orphanedImageRefs(before, get().garments) };
        },
        replaceAll: (incoming) => {
          const before = get().garments;
          const garments = salvageList(GarmentSchema, incoming.garments);
          const outfits = salvageList(OutfitSchema, incoming.outfits);
          const wearLogs = salvageList(WearLogSchema, incoming.wearLogs);
          const plans = salvageList(PlanEntrySchema, incoming.plans);
          const normalized = logic.normalizeWardrobe({
            garments: garments.items,
            outfits: outfits.items,
            wearLogs: wearLogs.items,
            plans: plans.items,
          });
          set(normalized.data);
          return {
            droppedRecords:
              garments.dropped + outfits.dropped + wearLogs.dropped + plans.dropped + normalized.dropped,
            orphanedImageRefs: logic.orphanedImageRefs(before, normalized.data.garments),
          };
        },
        clearAll: () => {
          const before = get().garments;
          // A wipe is a wipe: copies set aside from a damaged load go too, and the write below
          // replaces the stored blob even if it could not be read.
          void discardRecoveryCopies('wardrobe');
          set({ ...logic.EMPTY_WARDROBE });
          return { droppedRecords: 0, orphanedImageRefs: logic.orphanedImageRefs(before, []) };
        },
      };
    },
    {
      name: STORAGE_KEYS.wardrobe,
      version: SCHEMA_VERSION,
      storage: createPersistStorage<WardrobeData>('wardrobe'),
      partialize: pickData,
      migrate: (persisted, version) => {
        // Hands the upgraded blob on untyped: `merge` below is what validates it.
        const migrated: unknown = runMigrations(persisted, version, WARDROBE_MIGRATIONS);
        return migrated as WardrobeData;
      },
      merge: (persisted, current) => {
        const salvaged = salvageWardrobe(persisted);
        reportDropped('wardrobe', salvaged.dropped);
        return { ...current, ...salvaged.data };
      },
      onRehydrateStorage: trackHydration('wardrobe'),
    },
  ),
);
