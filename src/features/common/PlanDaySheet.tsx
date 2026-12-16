import { useState } from 'react';

import { addDays, formatDayLong, outfitKey } from '@/engine';
import type { DayKey, PlanEntry } from '@/shared/domain';
import type { Occasion } from '@/shared/taxonomy';
import { useOutfit, usePlanFor, useProfileStore } from '@/state';
import { Banner, Button, Sheet, Stack, Text } from '@/ui';

import { ConnectedOutfitCard } from './ConnectedOutfitCard';
import { defaultOccasionFor } from './context';
import { DayPicker } from './DayPicker';
import { dayInSentence } from './format';
import { OccasionPicker } from './OccasionPicker';
import { canSaveOutfit } from './suggestions';
import { useToday } from './useDayContext';
import { useOutfitActions } from './useOutfitActions';
import type { ActionableOutfit } from './useOutfitActions';

/** Props for {@link PlanDaySheet}. */
export interface PlanDaySheetProps {
  visible: boolean;
  /** Set `visible` to `false`. Also called just before the plan is saved, so the toast is not hidden behind the sheet. */
  onClose: () => void;
  /** The outfit to plan. The sheet shows nothing useful without one. */
  outfit: ActionableOutfit | null;
  /** The day selected when the sheet opens. Defaults to tomorrow. */
  initialDate?: DayKey;
  /** The occasion selected when the sheet opens. Defaults to the outfit's, then the day's default. */
  occasion?: Occasion | null;
  /** How many days ahead can be picked, today included. Defaults to 14. */
  days?: number;
  /** Called with the saved plan. */
  onPlanned?: (plan: PlanEntry) => void;
  testID?: string;
}

interface Draft {
  date: DayKey;
  /** `null` until the user picks one: the day's default applies. */
  occasion: Occasion | null;
}

/**
 * Picks a day (with its forecast) and an occasion for an outfit, then plans it with
 * `useOutfitActions().plan`: the sheet closes first and the toast, with Undo, follows. Says so
 * when the chosen day already has a plan that would be replaced.
 */
export function PlanDaySheet({
  visible,
  onClose,
  outfit,
  initialDate,
  occasion,
  days = 14,
  onPlanned,
  testID = 'plan-day-sheet',
}: PlanDaySheetProps) {
  const actions = useOutfitActions();
  const today = useToday();
  const weekdayOccasions = useProfileStore((state) => state.profile.weekdayOccasions);
  const fallbackDate = initialDate ?? addDays(today, 1);

  const [draft, setDraft] = useState<Draft>({ date: fallbackDate, occasion: null });
  // Each opening starts from the props again, not from where the last one was left.
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) setDraft({ date: fallbackDate, occasion: null });
  }

  const existing = usePlanFor(draft.date);
  const existingOutfit = useOutfit(existing?.outfitId);
  const chosenOccasion =
    draft.occasion ??
    occasion ??
    outfit?.occasion ??
    defaultOccasionFor(draft.date, null, { weekdayOccasions });

  const plannable = outfit !== null && (Boolean(outfit.id) || canSaveOutfit(outfit.itemIds));
  // The same pieces planned again are not a replacement, saved under an id or not.
  const replaces =
    existing !== null &&
    existingOutfit !== null &&
    outfit !== null &&
    existingOutfit.id !== outfit.id &&
    outfitKey(existingOutfit.itemIds) !== outfitKey(outfit.itemIds);

  const confirm = (): void => {
    if (outfit === null) return;
    // The toast is drawn under an open sheet: close first.
    onClose();
    const plan = actions.plan(outfit, draft.date, { occasion: chosenOccasion });
    if (plan) onPlanned?.(plan);
  };

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Plan this outfit"
      description={formatDayLong(draft.date)}
      footer={
        <Button
          label={`Plan for ${dayInSentence(draft.date, today)}`}
          icon="calendar-outline"
          fullWidth
          disabled={!plannable}
          onPress={confirm}
          testID={`${testID}-confirm`}
        />
      }
      testID={testID}
    >
      <Stack gap="xl">
        {outfit ? (
          <ConnectedOutfitCard
            name={outfit.name}
            itemIds={outfit.itemIds}
            occasion={chosenOccasion}
            layout="compact"
          />
        ) : null}
        <Stack gap="sm">
          <Text variant="label">Day</Text>
          <DayPicker
            value={draft.date}
            onChange={(date) => setDraft((current) => ({ ...current, date }))}
            days={days}
            bleed="xl"
            testID={`${testID}-days`}
          />
        </Stack>
        <Stack gap="sm">
          <Text variant="label">Occasion</Text>
          <OccasionPicker
            value={chosenOccasion}
            onChange={(next) => setDraft((current) => ({ ...current, occasion: next }))}
            bleed="xl"
            testID={`${testID}-occasion`}
          />
        </Stack>
        {replaces ? (
          <Banner
            tone="warning"
            message={`This day already has “${existingOutfit.name}” planned. Planning this one replaces it.`}
            testID={`${testID}-replaces`}
          />
        ) : null}
        {!plannable && outfit !== null ? (
          <Banner
            message="An outfit needs at least two pieces to be planned."
            testID={`${testID}-too-small`}
          />
        ) : null}
      </Stack>
    </Sheet>
  );
}
