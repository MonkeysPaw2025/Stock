import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { formatDayShort } from '@/engine';
import { routes } from '@/routes';
import type { DayKey } from '@/shared/domain';
import type { Occasion } from '@/shared/taxonomy';
import { useWardrobeStore } from '@/state';
import { Button, IconButton, Row, Stack, Text, useToast } from '@/ui';

import { PlanDaySheet } from './PlanDaySheet';
import { canSaveOutfit } from './suggestions';
import { useToday } from './useDayContext';
import { useOutfitActions, useSavedOutfit, useWornOn } from './useOutfitActions';
import type { ActionableOutfit } from './useOutfitActions';

/** Props for {@link OutfitActionBar}. */
export interface OutfitActionBarProps {
  /** A suggestion, a saved outfit, or any set of pieces with a name. */
  outfit: ActionableOutfit;
  /** The occasion to record with a wear log, a plan or a save. Defaults to the outfit's own. */
  occasion?: Occasion | null;
  /**
   * The day the outfit is for. Today (the default) offers "Wear today" and "Plan"; a later day
   * offers "Plan for" that day; an earlier day offers "Log for" that day.
   */
  date?: DayKey;
  /** Hide the save button, for an outfit that is shown on its own saved page. Defaults to `false`. */
  hideSave?: boolean;
  /**
   * Draw the first action without the accent, for a place that holds several outfits at once (a
   * chat reply): a clay button under each would shout over the content. Defaults to `false`.
   */
  quiet?: boolean;
  testID?: string;
}

const styles = StyleSheet.create({ grow: { flex: 1, minWidth: 0 }, save: { alignSelf: 'center' } });

/**
 * The actions of an outfit card, as one row for `OutfitCard`'s footer: wear (or plan, for a
 * future day), plan on another day, and save. It reflects what is already true (worn today,
 * saved), hosts the day sheet for planning, and explains why a one-piece outfit can be worn but
 * neither saved nor planned.
 */
export function OutfitActionBar({
  outfit,
  occasion,
  date,
  hideSave = false,
  quiet = false,
  testID = 'outfit-actions',
}: OutfitActionBarProps) {
  const router = useRouter();
  const toast = useToast();
  const actions = useOutfitActions();
  const today = useToday();
  const day = date ?? today;
  const saved = useSavedOutfit(outfit.itemIds);
  const wornLog = useWornOn(outfit.itemIds, day);
  const plannedHere = useWardrobeStore(
    (state) => saved !== null && state.plans.some((plan) => plan.date === day && plan.outfitId === saved.id),
  );
  const [planOpen, setPlanOpen] = useState(false);
  /** The outfit this bar saved, while that can still be taken back with one tap. */
  const [savedHereId, setSavedHereId] = useState<string | null>(null);

  const savable = Boolean(outfit.id) || canSaveOutfit(outfit.itemIds);
  const isFuture = day > today;
  const isPast = day < today;
  const options = occasion === undefined ? {} : { occasion };

  const toggleWear = (): void => {
    if (wornLog) actions.unwear(wornLog);
    else actions.wear(outfit, { ...options, date: day });
  };

  const toggleSave = (): void => {
    if (!saved) {
      const result = actions.save(outfit, options);
      if (result) setSavedHereId(result.id);
      return;
    }
    if (saved.id === savedHereId) {
      // Saved a moment ago from this very button: taking it back loses nothing.
      useWardrobeStore.getState().removeOutfit(saved.id);
      setSavedHereId(null);
      toast.show('Removed from your outfits');
      return;
    }
    toast.show({
      message: 'Already in your outfits',
      action: { label: 'Open', onPress: () => router.push(routes.outfit(saved.id)) },
    });
  };

  const wearLabel = isPast
    ? wornLog
      ? `Logged for ${formatDayShort(day)}`
      : `Log for ${formatDayShort(day)}`
    : wornLog
      ? 'Worn today'
      : 'Wear today';

  return (
    <Stack gap="sm" testID={testID}>
      <Row gap="sm">
        {isFuture ? (
          <Button
            label={plannedHere ? `Planned for ${formatDayShort(day)}` : `Plan for ${formatDayShort(day)}`}
            size="sm"
            variant={plannedHere || quiet ? 'secondary' : 'primary'}
            icon={plannedHere ? 'checkmark' : 'calendar-outline'}
            disabled={!savable || plannedHere}
            onPress={() => actions.plan(outfit, day, options)}
            style={styles.grow}
            testID={`${testID}-plan-day`}
          />
        ) : (
          <Button
            label={wearLabel}
            size="sm"
            variant={wornLog || quiet ? 'secondary' : 'primary'}
            // Without the accent the two states look alike, so the done state gets a fuller mark.
            icon={wornLog && quiet ? 'checkmark-circle' : 'checkmark'}
            accessibilityHint={wornLog ? 'Removes it from the log' : undefined}
            onPress={toggleWear}
            style={styles.grow}
            testID={`${testID}-wear`}
          />
        )}
        <Button
          label={isFuture ? 'Other day' : 'Plan'}
          size="sm"
          variant="secondary"
          icon={isFuture ? undefined : 'calendar-outline'}
          disabled={!savable}
          onPress={() => setPlanOpen(true)}
          style={styles.grow}
          testID={`${testID}-plan`}
        />
        {hideSave ? null : (
          <View style={styles.save}>
            <IconButton
              icon={saved ? 'bookmark' : 'bookmark-outline'}
              size="sm"
              variant="outline"
              tone={saved ? 'accent' : 'default'}
              selected={saved !== null}
              disabled={!savable}
              accessibilityLabel={saved ? 'Saved to your outfits' : 'Save outfit'}
              onPress={toggleSave}
              testID={`${testID}-save`}
            />
          </View>
        )}
      </Row>
      {savable ? null : (
        <Text variant="caption" tone="muted" testID={`${testID}-single`}>
          A single piece can be logged as worn. Saving and planning need at least two.
        </Text>
      )}
      <PlanDaySheet
        visible={planOpen}
        onClose={() => setPlanOpen(false)}
        outfit={outfit}
        occasion={occasion}
        initialDate={isFuture ? day : undefined}
        testID={`${testID}-plan-sheet`}
      />
    </Stack>
  );
}
