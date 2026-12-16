/**
 * The three things every outfit card can do: save, log as worn, and plan on a day. Each one
 * updates the store, answers with a toast and a haptic, offers undo where undoing is cheap, and
 * shows a store validation error as its own message.
 *
 * Toasts are drawn under an open `Sheet` or dialog. Close the sheet first, then call the action.
 */
import { formatDayShort, outfitKey } from '@/engine';
import { haptic } from '@/services';
import type { DayKey, Outfit, OutfitSource, PlanEntry, WearLog } from '@/shared/domain';
import type { Occasion } from '@/shared/taxonomy';
import { isStoreValidationError, useProfileStore, useWardrobeStore } from '@/state';
import { useToast } from '@/ui';

import { dayInSentence } from './format';
import { canSaveOutfit } from './suggestions';
import { getToday, useToday } from './useDayContext';

/**
 * Anything that can be saved, worn or planned: a suggestion, a saved outfit, or a set of pieces
 * from the builder. An `OutfitSuggestion` and an `Outfit` both fit as they are.
 */
export interface ActionableOutfit {
  /** The saved outfit's id, when this is one. */
  id?: string | null;
  name: string;
  itemIds: readonly string[];
  occasion?: Occasion | null;
  /** Where it came from. Defaults to `manual` when saved. */
  source?: OutfitSource;
  rationale?: string | null;
}

/** Options shared by the actions. */
export interface OutfitActionOptions {
  /** The occasion to record. Defaults to the outfit's own. */
  occasion?: Occasion | null;
}

/** What {@link useOutfitActions} returns. Each action returns `null` when it did not happen. */
export interface OutfitActions {
  /**
   * Saves the outfit. Needs at least two pieces. Saving a set that is already saved changes
   * nothing and returns the existing outfit. Toast: "Outfit saved" with Undo.
   */
  save: (outfit: ActionableOutfit, options?: OutfitActionOptions) => Outfit | null;
  /**
   * Logs the outfit as worn on a day (today by default). Works for a single piece too. Logging
   * the same set twice on one day changes nothing. Toast with Undo.
   */
  wear: (outfit: ActionableOutfit, options?: OutfitActionOptions & { date?: DayKey }) => WearLog | null;
  /**
   * Plans the outfit on a day, replacing that day's plan. An unsaved outfit is saved first (so
   * it needs two pieces). Toast with Undo, which also brings back the plan it replaced.
   */
  plan: (
    outfit: ActionableOutfit,
    date: DayKey,
    options?: OutfitActionOptions & { note?: string | null },
  ) => PlanEntry | null;
  /** Removes a wear log, with a toast and Undo. For "worn today" toggles. */
  unwear: (wearLog: WearLog) => boolean;
}

const outfitIndexes = new WeakMap<readonly Outfit[], ReadonlyMap<string, Outfit>>();

/** Saved outfits by the identity of their set of pieces. Cached per outfits array. */
function outfitsByKey(outfits: readonly Outfit[]): ReadonlyMap<string, Outfit> {
  let index = outfitIndexes.get(outfits);
  if (!index) {
    index = new Map(outfits.map((outfit) => [outfitKey(outfit.itemIds), outfit]));
    outfitIndexes.set(outfits, index);
  }
  return index;
}

/** The saved outfit made of exactly these pieces, or `null`. Order does not matter. */
export function findSavedOutfit(outfits: readonly Outfit[], itemIds: readonly string[]): Outfit | null {
  return outfitsByKey(outfits).get(outfitKey(itemIds)) ?? null;
}

/** The saved outfit made of exactly these pieces, or `null`. For a card's "saved" state. */
export function useSavedOutfit(itemIds: readonly string[]): Outfit | null {
  const key = outfitKey(itemIds);
  return useWardrobeStore((state) => outfitsByKey(state.outfits).get(key) ?? null);
}

/** The wear log of exactly these pieces on a day, or `null`. For a card's "worn today" state. */
export function useWornOn(itemIds: readonly string[], date?: DayKey): WearLog | null {
  const today = useToday();
  const day = date ?? today;
  const key = outfitKey(itemIds);
  return useWardrobeStore(
    (state) => state.wearLogs.find((log) => log.date === day && outfitKey(log.itemIds) === key) ?? null,
  );
}

/** "today", "yesterday", or "on Fri 18 Dec": a day as it reads after "worn". */
const wornWhen = (date: DayKey, today: DayKey): string => {
  const when = dayInSentence(date, today);
  return /^[A-Z]/.test(when) ? `on ${when}` : when;
};

const messageOf = (error: unknown, fallback: string): string =>
  isStoreValidationError(error) ? error.message : fallback;

/** Save, wear and plan, with their toasts. See {@link OutfitActions}. */
export function useOutfitActions(): OutfitActions {
  const toast = useToast();

  const feel = (kind: Parameters<typeof haptic>[0]): void =>
    haptic(kind, useProfileStore.getState().settings.haptics);

  const fail = (error: unknown, fallback: string): null => {
    feel('error');
    toast.show({ message: messageOf(error, fallback), tone: 'danger' });
    return null;
  };

  /** Saves without a toast. Returns the outfit and whether this call created it. */
  const store = (
    outfit: ActionableOutfit,
    options: OutfitActionOptions,
  ): { outfit: Outfit; created: boolean } => {
    const wardrobe = useWardrobeStore.getState();
    const existing =
      (outfit.id ? wardrobe.outfits.find((entry) => entry.id === outfit.id) : undefined) ??
      findSavedOutfit(wardrobe.outfits, outfit.itemIds);
    if (existing) return { outfit: existing, created: false };
    const saved = wardrobe.saveOutfit({
      name: outfit.name,
      itemIds: outfit.itemIds,
      occasion: options.occasion === undefined ? (outfit.occasion ?? null) : options.occasion,
      source: outfit.source ?? 'manual',
      rationale: outfit.rationale ?? null,
    });
    return { outfit: saved, created: true };
  };

  const save: OutfitActions['save'] = (outfit, options = {}) => {
    if (!outfit.id && !canSaveOutfit(outfit.itemIds)) {
      feel('warning');
      toast.show({ message: 'An outfit needs at least two pieces to be saved.', tone: 'danger' });
      return null;
    }
    try {
      const result = store(outfit, options);
      if (!result.created) {
        toast.show('Already in your outfits');
        return result.outfit;
      }
      feel('success');
      toast.show({
        message: 'Outfit saved',
        tone: 'success',
        action: {
          label: 'Undo',
          onPress: () => {
            useWardrobeStore.getState().removeOutfit(result.outfit.id);
          },
        },
      });
      return result.outfit;
    } catch (error) {
      return fail(error, 'That outfit could not be saved. Try again.');
    }
  };

  const wear: OutfitActions['wear'] = (outfit, options = {}) => {
    const today = getToday();
    const date = options.date ?? today;
    const wardrobe = useWardrobeStore.getState();
    const key = outfitKey(outfit.itemIds);
    const already = wardrobe.wearLogs.find((log) => log.date === date && outfitKey(log.itemIds) === key);
    if (already) {
      toast.show(`Already logged for ${dayInSentence(date, today)}`);
      return already;
    }
    try {
      const savedId = outfit.id ?? findSavedOutfit(wardrobe.outfits, outfit.itemIds)?.id ?? null;
      const wearLog = wardrobe.logWear({
        date,
        itemIds: outfit.itemIds,
        outfitId: savedId,
        occasion: options.occasion === undefined ? (outfit.occasion ?? null) : options.occasion,
        rating: null,
        note: null,
      });
      feel('success');
      toast.show({
        message: `Logged as worn ${wornWhen(date, today)}`,
        tone: 'success',
        action: {
          label: 'Undo',
          onPress: () => {
            useWardrobeStore.getState().removeWearLog(wearLog.id);
          },
        },
      });
      return wearLog;
    } catch (error) {
      return fail(error, 'That could not be logged. Try again.');
    }
  };

  const unwear: OutfitActions['unwear'] = (wearLog) => {
    const removed = useWardrobeStore.getState().removeWearLog(wearLog.id);
    if (!removed) return false;
    feel('light');
    toast.show({
      message: `Removed from ${wearLog.date === getToday() ? "today's" : `${formatDayShort(wearLog.date)}'s`} log`,
      action: {
        label: 'Undo',
        onPress: () => {
          try {
            useWardrobeStore.getState().logWear({
              date: wearLog.date,
              itemIds: wearLog.itemIds,
              outfitId: wearLog.outfitId,
              occasion: wearLog.occasion,
              rating: wearLog.rating,
              note: wearLog.note,
            });
          } catch {
            // The pieces are gone meanwhile. Nothing to bring back.
          }
        },
      },
    });
    return true;
  };

  const plan: OutfitActions['plan'] = (outfit, date, options = {}) => {
    if (!outfit.id && !canSaveOutfit(outfit.itemIds)) {
      feel('warning');
      toast.show({ message: 'An outfit needs at least two pieces to be planned.', tone: 'danger' });
      return null;
    }
    const today = getToday();
    try {
      const previous = useWardrobeStore.getState().plans.find((entry) => entry.date === date) ?? null;
      const saved = store(outfit, {
        occasion: options.occasion === undefined ? outfit.occasion : options.occasion,
      });
      const occasion =
        options.occasion === undefined ? (outfit.occasion ?? saved.outfit.occasion) : options.occasion;
      const entry = useWardrobeStore
        .getState()
        .setPlan({ date, outfitId: saved.outfit.id, occasion: occasion ?? null, note: options.note ?? null });
      feel('success');
      const replaced = previous !== null && previous.outfitId !== saved.outfit.id;
      toast.show({
        message: `Planned for ${dayInSentence(date, today)}${replaced ? ', replacing the earlier plan' : ''}`,
        tone: 'success',
        action: {
          label: 'Undo',
          onPress: () => {
            const wardrobe = useWardrobeStore.getState();
            try {
              if (previous) {
                wardrobe.setPlan({
                  date: previous.date,
                  outfitId: previous.outfitId,
                  occasion: previous.occasion,
                  note: previous.note,
                });
              } else {
                wardrobe.removePlan(date);
              }
            } catch {
              // The earlier plan's outfit is gone meanwhile: the day is simply left without a plan.
              wardrobe.removePlan(date);
            }
            // An outfit that was saved only to be planned goes with the plan.
            if (saved.created) useWardrobeStore.getState().removeOutfit(saved.outfit.id);
          },
        },
      });
      return entry;
    } catch (error) {
      return fail(error, 'That could not be planned. Try again.');
    }
  };

  return { save, wear, plan, unwear };
}
