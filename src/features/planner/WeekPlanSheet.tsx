import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { addDays, formatDayRelative, formatDayShort, formatTemperature } from '@/engine';
import type { GeneratedOutfit } from '@/engine';
import {
  defaultOccasionFor,
  findSavedOutfit,
  formatPieceCount,
  OccasionPicker,
  occasionLabel,
  pluralize,
  useToday,
  weatherForDay,
} from '@/features/common';
import { haptic } from '@/services';
import type { DayKey } from '@/shared/domain';
import type { Occasion } from '@/shared/taxonomy';
import {
  isStoreValidationError,
  useOutfitGarments,
  useProfileStore,
  useSessionStore,
  useWardrobeStore,
} from '@/state';
import { createThemedStyles } from '@/theme';
import {
  Button,
  Card,
  Chip,
  EmptyState,
  OutfitCollage,
  ScoreRing,
  Sheet,
  Text,
  useToast,
  WeatherIcon,
} from '@/ui';

import { openDaysAhead, plansInWindow } from './plannerLogic';
import { chosenOutfit, nextOptionIndex, proposeDay, proposeWeek } from './planWeek';
import type { TakenDay, WeekDayChoice, WeekDayProposal, WeekPlanSource } from './planWeek';

/** Props for {@link WeekPlanSheet}. */
export interface WeekPlanSheetProps {
  visible: boolean;
  onClose: () => void;
  /** Offered when the wardrobe cannot make outfits yet. Close the sheet here. */
  onAddPiece: () => void;
}

/** The days the plan covers: today and the six after it. */
const SPAN = 7;
/** Days before the window whose plans still count as "just worn" for its first days. */
const LOOK_BACK = 2;

interface Preview {
  /** The first and last day of the window, for the copy. */
  from: DayKey;
  to: DayKey;
  proposals: WeekDayProposal[];
  choices: Record<DayKey, WeekDayChoice>;
  /** The wardrobe as it was when the preview was made, so a later change to a day uses the same one. */
  source: WeekPlanSource;
  /** Outfits already on days in and just before the window. */
  planned: TakenDay[];
  /** How many of the window's days were left alone because they have a plan (or today is worn). */
  keptDays: number;
}

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    root: { gap: theme.spacing.md },
    intro: { paddingBottom: theme.spacing.xs },
    day: { gap: theme.spacing.md },
    head: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm },
    headText: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm },
    weather: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.xs },
    buttons: { flexDirection: 'row', gap: theme.spacing.sm },
    outfit: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md },
    outfitText: { flex: 1, minWidth: 0, gap: theme.spacing.xxs },
    grow: { flex: 1, minWidth: 0 },
    footer: { gap: theme.spacing.sm },
  }),
);

/** Builds the preview from the stores as they are now. */
function buildPreview(today: DayKey): Preview {
  const { garments, wearLogs, plans, outfits } = useWardrobeStore.getState();
  const { profile } = useProfileStore.getState();
  const { weather, forecast } = useSessionStore.getState();

  const days = openDaysAhead(today, { plans, wearLogs }, SPAN);
  const requests = days.map((date) => ({
    date,
    occasion: defaultOccasionFor(date, null, profile),
    weather: weatherForDay(date, today, { weather, forecast }),
  }));
  const planned: TakenDay[] = plansInWindow(addDays(today, -LOOK_BACK), SPAN + LOOK_BACK, {
    plans,
    outfits,
  }).map(({ plan, outfit }) => ({ date: plan.date, itemIds: outfit.itemIds }));
  const source: WeekPlanSource = { garments, profile, wearLogs };
  const proposals = proposeWeek(requests, source, planned);
  const choices: Record<DayKey, WeekDayChoice> = {};
  for (const proposal of proposals) {
    choices[proposal.date] = { date: proposal.date, optionIndex: 0, skipped: false };
  }
  return {
    from: today,
    to: addDays(today, SPAN - 1),
    proposals,
    choices,
    source,
    planned,
    keptDays: SPAN - days.length,
  };
}

/**
 * "Plan my week" as a preview: an outfit for each open day from today, picked for that day's
 * forecast and usual occasion, no outfit twice and the same pieces not leaned on. Every day can
 * be given another outfit, another occasion, or left open. Nothing is saved until the button at
 * the bottom is pressed, and that can be undone in one tap.
 */
export function WeekPlanSheet({ visible, onClose, onAddPiece }: WeekPlanSheetProps) {
  const styles = useStyles();
  const toast = useToast();
  const today = useToday();
  const units = useProfileStore((state) => state.settings.units);

  const [preview, setPreview] = useState<Preview | null>(null);
  const [editingOccasion, setEditingOccasion] = useState<DayKey | null>(null);
  // Each opening makes a fresh preview from the wardrobe and plans as they are then.
  const [wasVisible, setWasVisible] = useState(false);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) {
      setPreview(buildPreview(today));
      setEditingOccasion(null);
    }
  }

  const proposals = preview?.proposals ?? [];
  const choices = preview?.choices ?? {};
  const picks = proposals
    .map((proposal) => ({ proposal, outfit: chosenOutfit(proposal, choices[proposal.date]) }))
    .filter(
      (entry): entry is { proposal: WeekDayProposal; outfit: NonNullable<ReturnType<typeof chosenOutfit>> } =>
        entry.outfit !== null,
    );
  const nothingPossible =
    proposals.length > 0 && proposals.every((proposal) => proposal.options.length === 0);

  const otherKeys = (date: DayKey): string[] =>
    picks.filter((entry) => entry.proposal.date !== date).map((entry) => entry.outfit.key);

  const setChoice = (date: DayKey, patch: Partial<WeekDayChoice>): void => {
    setPreview((current) => {
      if (current === null) return current;
      const existing = current.choices[date] ?? { date, optionIndex: 0, skipped: false };
      return { ...current, choices: { ...current.choices, [date]: { ...existing, ...patch } } };
    });
  };

  const another = (proposal: WeekDayProposal): void => {
    const choice = choices[proposal.date];
    if (!choice) return;
    setChoice(proposal.date, {
      optionIndex: nextOptionIndex(proposal, choice.optionIndex, otherKeys(proposal.date)),
    });
  };

  const changeOccasion = (proposal: WeekDayProposal, occasion: Occasion): void => {
    setEditingOccasion(null);
    if (preview === null || occasion === proposal.occasion) return;
    const taken: TakenDay[] = [
      ...preview.planned,
      ...picks
        .filter((entry) => entry.proposal.date !== proposal.date)
        .map((entry) => ({ date: entry.proposal.date, itemIds: entry.outfit.itemIds })),
    ];
    const next = proposeDay(
      { date: proposal.date, occasion, weather: proposal.weather },
      preview.source,
      taken,
    );
    setPreview({
      ...preview,
      proposals: preview.proposals.map((entry) => (entry.date === proposal.date ? next : entry)),
      choices: {
        ...preview.choices,
        [proposal.date]: { date: proposal.date, optionIndex: 0, skipped: false },
      },
    });
  };

  const accept = (): void => {
    if (picks.length === 0) return;
    // The confirmation is a toast, and a toast is drawn under an open sheet.
    onClose();
    const createdOutfitIds: string[] = [];
    const plannedDates: DayKey[] = [];
    try {
      for (const { proposal, outfit } of picks) {
        const wardrobe = useWardrobeStore.getState();
        const existing = findSavedOutfit(wardrobe.outfits, outfit.itemIds);
        const saved =
          existing ??
          wardrobe.saveOutfit({
            name: outfit.name,
            itemIds: outfit.itemIds,
            occasion: proposal.occasion,
            source: 'engine',
            rationale: outfit.rationale,
          });
        if (!existing) createdOutfitIds.push(saved.id);
        useWardrobeStore
          .getState()
          .setPlan({ date: proposal.date, outfitId: saved.id, occasion: proposal.occasion, note: null });
        plannedDates.push(proposal.date);
      }
    } catch (error) {
      toast.show({
        message: isStoreValidationError(error) ? error.message : 'The week could not be planned. Try again.',
        tone: 'danger',
      });
    }
    if (plannedDates.length === 0) return;
    haptic('success', useProfileStore.getState().settings.haptics);
    toast.show({
      message: `${pluralize(plannedDates.length, 'day')} planned`,
      tone: 'success',
      action: {
        label: 'Undo',
        onPress: () => {
          const wardrobe = useWardrobeStore.getState();
          for (const date of plannedDates) wardrobe.removePlan(date);
          // Outfits that were saved only for this plan go with it.
          for (const id of createdOutfitIds) useWardrobeStore.getState().removeOutfit(id);
        },
      },
    });
  };

  const rangeLabel = preview ? `${formatDayShort(preview.from)} to ${formatDayShort(preview.to)}` : '';

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Plan my week"
      description={rangeLabel}
      footer={
        proposals.length > 0 && !nothingPossible ? (
          <View style={styles.footer}>
            <Button
              label={picks.length === 0 ? 'Nothing to plan' : `Plan ${pluralize(picks.length, 'day')}`}
              icon="checkmark"
              fullWidth
              disabled={picks.length === 0}
              onPress={accept}
              testID="planner-week-plan-accept"
            />
            <Text variant="caption" tone="muted" align="center">
              Nothing is saved until you accept. You can undo it afterwards.
            </Text>
          </View>
        ) : undefined
      }
      testID="planner-week-plan-sheet"
    >
      {preview === null ? null : nothingPossible ? (
        <EmptyState
          compact
          icon="shirt-outline"
          title="Not enough to plan with yet"
          body={
            proposals[0]?.missing ? `${proposals[0].missing}.` : 'Add a top and a bottom, or a one-piece.'
          }
          action={{ label: 'Add a piece', icon: 'add', onPress: onAddPiece, testID: 'planner-week-plan-add' }}
          testID="planner-week-plan-missing"
        />
      ) : proposals.length === 0 ? (
        <EmptyState
          compact
          icon="checkmark-done-outline"
          title="The week ahead is planned"
          body={`Every day from ${rangeLabel} already has an outfit. Open a day to change it.`}
          testID="planner-week-plan-full"
        />
      ) : (
        <View style={styles.root}>
          <Text variant="caption" tone="muted" style={styles.intro} testID="planner-week-plan-intro">
            {preview.keptDays > 0
              ? `Picked on this device for each open day. ${
                  preview.keptDays === 1
                    ? '1 day already has an outfit and is left as it is.'
                    : `${preview.keptDays} days already have an outfit and are left as they are.`
                }`
              : 'Picked on this device for each day: its forecast, its usual occasion, and no outfit twice.'}
          </Text>
          {proposals.map((proposal) => {
            const choice = choices[proposal.date];
            const outfit = chosenOutfit(proposal, choice);
            const skipped = choice?.skipped === true;
            const editing = editingOccasion === proposal.date;
            return (
              <Card key={proposal.date} padding="md" testID={`planner-week-plan-day-${proposal.date}`}>
                <View style={styles.day}>
                  <View style={styles.head}>
                    <View style={styles.headText}>
                      <Text variant="bodyStrong" numberOfLines={1}>
                        {formatDayRelative(proposal.date, today) === 'Today' ||
                        formatDayRelative(proposal.date, today) === 'Tomorrow'
                          ? formatDayRelative(proposal.date, today)
                          : formatDayShort(proposal.date)}
                      </Text>
                      {proposal.weather ? (
                        <View style={styles.weather}>
                          <WeatherIcon
                            condition={proposal.weather.condition}
                            isDay
                            size={16}
                            tone="muted"
                            decorative
                          />
                          <Text variant="caption" tone="muted">
                            {formatTemperature(proposal.weather.highC, units)}
                          </Text>
                        </View>
                      ) : null}
                    </View>
                    <Chip
                      label={occasionLabel(proposal.occasion)}
                      icon={editing ? 'chevron-up' : 'chevron-down'}
                      size="sm"
                      role="button"
                      selected={editing}
                      accessibilityLabel={`Occasion: ${occasionLabel(proposal.occasion)}. Change`}
                      onPress={() => setEditingOccasion(editing ? null : proposal.date)}
                      testID={`planner-week-plan-occasion-${proposal.date}`}
                    />
                  </View>
                  {editing ? (
                    <OccasionPicker
                      value={proposal.occasion}
                      onChange={(next) => changeOccasion(proposal, next)}
                      layout="wrap"
                      testID={`planner-week-plan-occasions-${proposal.date}`}
                    />
                  ) : null}
                  {proposal.options.length === 0 ? (
                    <Text variant="caption" tone="muted" testID={`planner-week-plan-none-${proposal.date}`}>
                      {`${proposal.missing ?? 'Nothing fits this day'}. This day is left open.`}
                    </Text>
                  ) : skipped || outfit === null ? (
                    <View style={styles.buttons}>
                      <Text variant="body" tone="muted" style={styles.grow}>
                        Left open
                      </Text>
                      <Button
                        label="Include"
                        variant="secondary"
                        size="sm"
                        accessibilityLabel={`Include ${formatDayShort(proposal.date)}`}
                        onPress={() => setChoice(proposal.date, { skipped: false })}
                        testID={`planner-week-plan-include-${proposal.date}`}
                      />
                    </View>
                  ) : (
                    <>
                      <ProposedOutfit outfit={outfit} testID={`planner-week-plan-outfit-${proposal.date}`} />
                      <View style={styles.buttons}>
                        <Button
                          label="Another"
                          variant="secondary"
                          size="sm"
                          icon="shuffle-outline"
                          disabled={proposal.options.length < 2}
                          accessibilityLabel={`Another outfit for ${formatDayShort(proposal.date)}`}
                          onPress={() => another(proposal)}
                          style={styles.grow}
                          testID={`planner-week-plan-another-${proposal.date}`}
                        />
                        <Button
                          label="Leave open"
                          variant="ghost"
                          size="sm"
                          accessibilityLabel={`Leave ${formatDayShort(proposal.date)} open`}
                          onPress={() => setChoice(proposal.date, { skipped: true })}
                          style={styles.grow}
                          testID={`planner-week-plan-skip-${proposal.date}`}
                        />
                      </View>
                    </>
                  )}
                </View>
              </Card>
            );
          })}
        </View>
      )}
    </Sheet>
  );
}

/** A proposed outfit inside a day's card: the collage, the name in full, and the engine's score. */
function ProposedOutfit({ outfit, testID }: { outfit: GeneratedOutfit; testID: string }) {
  const styles = useStyles();
  const garments = useOutfitGarments(outfit);
  return (
    <View style={styles.outfit} testID={testID}>
      <OutfitCollage garments={garments} width={76} radius="md" />
      <View style={styles.outfitText}>
        <Text variant="label" numberOfLines={3} testID={`${testID}-name`}>
          {outfit.name}
        </Text>
        <Text variant="caption" tone="muted">
          {formatPieceCount(outfit.itemIds.length)}
        </Text>
      </View>
      <ScoreRing score={outfit.score.total} verdict={outfit.score.verdict} size={44} />
    </View>
  );
}
