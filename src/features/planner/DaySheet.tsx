import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { describeOutfit, formatDayLong, formatDayShort, formatDaysAgo, scoreOutfit } from '@/engine';
import {
  availabilityNote,
  ConnectedOutfitCard,
  formatOutfitCount,
  OccasionPicker,
  useOutfitActions,
  useOutfitContext,
  useToday,
  WeatherSummary,
} from '@/features/common';
import { haptic } from '@/services';
import type { DayKey, Outfit, OutfitContext, PlanEntry, WearLog } from '@/shared/domain';
import type { Occasion } from '@/shared/taxonomy';
import {
  isStoreValidationError,
  useOutfit,
  useOutfitGarments,
  useProfileStore,
  useWardrobeStore,
} from '@/state';
import { createThemedStyles } from '@/theme';
import { Banner, Button, Card, Divider, ListRow, Sheet, Text, useToast } from '@/ui';

import { NoteField } from './NoteField';
import { dayKind, summarizeDay } from './plannerLogic';
import type { PickTarget } from './plannerLogic';
import { ratingLabel, RatingStars } from './RatingStars';

/** Props for {@link DaySheet}. */
export interface DaySheetProps {
  visible: boolean;
  onClose: () => void;
  /** The day to show. Keep passing the last one while the sheet closes. */
  date: DayKey;
  /** The occasion picked for a day that has no plan yet, or `null` for the day's usual one. */
  draftOccasion: Occasion | null;
  onDraftOccasion: (occasion: Occasion) => void;
  /** Open the saved-outfit picker. The screen swaps the sheets. */
  onPickSaved: (target: PickTarget) => void;
  /** Open the piece picker, for logging or correcting what was worn. */
  onPickPieces: (target: PickTarget) => void;
  /** Leave for the generator, for this day and occasion. */
  onGenerate: (occasion: Occasion) => void;
  /** Leave for the builder, to plan the result on this day. */
  onBuild: () => void;
  /** Leave for an outfit's own page. */
  onOpenOutfit: (outfitId: string) => void;
}

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    root: { gap: theme.spacing.xxl },
    block: { gap: theme.spacing.md },
    entry: { gap: theme.spacing.md },
    field: { gap: theme.spacing.sm },
    rating: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm, flexWrap: 'wrap' },
    buttons: { flexDirection: 'row', gap: theme.spacing.sm },
    grow: { flex: 1, minWidth: 0 },
    group: { paddingVertical: theme.spacing.xs },
  }),
);

const upperFirst = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * A day, opened. Ahead of today it is about the plan: an outfit (a saved one, fresh ideas, or
 * one built by hand), the occasion, a note. Today and earlier it is about what was worn: one tap
 * when that was the plan, then a rating and a note, and a way to correct or remove the log.
 *
 * Changes that stay on the day are saved as they are made and shown in place. The two that end
 * it (clearing the plan, removing a log) close the sheet and answer with a toast and Undo.
 */
export function DaySheet({
  visible,
  onClose,
  date,
  draftOccasion,
  onDraftOccasion,
  onPickSaved,
  onPickPieces,
  onGenerate,
  onBuild,
  onOpenOutfit,
}: DaySheetProps) {
  const styles = useStyles();
  const toast = useToast();
  const actions = useOutfitActions();
  const today = useToday();

  const plans = useWardrobeStore((state) => state.plans);
  const outfits = useWardrobeStore((state) => state.outfits);
  const wearLogs = useWardrobeStore((state) => state.wearLogs);
  const summary = summarizeDay(date, today, { plans, outfits, wearLogs });
  const { planned, worn } = summary;
  const kind = dayKind(date, today);

  const plannedGarments = useOutfitGarments(planned?.outfit);
  const profile = useProfileStore((state) => state.profile);
  const occasionOfDay = planned ? (planned.plan.occasion ?? planned.outfit.occasion) : draftOccasion;
  const context = useOutfitContext(date, occasionOfDay);

  const [changing, setChanging] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // Each opening, and each other day, starts with the options folded away and no stale error.
  const [seen, setSeen] = useState(`${String(visible)}|${date}`);
  if (seen !== `${String(visible)}|${date}`) {
    setSeen(`${String(visible)}|${date}`);
    setChanging(false);
    setProblem(null);
  }

  const wardrobe = useWardrobeStore.getState;
  const feel = (kindOfFeel: 'selection' | 'success'): void =>
    haptic(kindOfFeel, useProfileStore.getState().settings.haptics);

  /** Runs a store change and shows its validation error in the sheet, where a toast would be hidden. */
  const attempt = (change: () => void): void => {
    try {
      change();
      setProblem(null);
    } catch (error) {
      setProblem(isStoreValidationError(error) ? error.message : 'That could not be saved. Try again.');
    }
  };

  // --- The plan -----------------------------------------------------------------------------------

  const updatePlan = (patch: Partial<Pick<PlanEntry, 'occasion' | 'note'>>): void => {
    // Read again: a note is committed when the field goes away, which may be after the plan did.
    const current = wardrobe().plans.find((plan) => plan.date === date);
    if (!current) return;
    attempt(() =>
      wardrobe().setPlan({
        date,
        outfitId: current.outfitId,
        occasion: current.occasion,
        note: current.note,
        ...patch,
      }),
    );
  };

  const clearPlan = (): void => {
    if (!planned) return;
    const previous = planned.plan;
    onClose();
    wardrobe().removePlan(date);
    toast.show({
      message: `Plan cleared for ${formatDayShort(date)}`,
      action: {
        label: 'Undo',
        onPress: () => {
          try {
            wardrobe().setPlan({
              date: previous.date,
              outfitId: previous.outfitId,
              occasion: previous.occasion,
              note: previous.note,
            });
          } catch {
            // The outfit was deleted meanwhile: there is nothing to bring back.
          }
        },
      },
    });
  };

  // --- What was worn --------------------------------------------------------------------------------

  const wearPlanned = (): void => {
    if (!planned) return;
    attempt(() => {
      wardrobe().logWear({
        date,
        itemIds: planned.outfit.itemIds,
        outfitId: planned.outfit.id,
        occasion: planned.plan.occasion ?? planned.outfit.occasion,
        rating: null,
        note: null,
      });
      feel('success');
    });
  };

  const removeLog = (log: WearLog): void => {
    onClose();
    actions.unwear(log);
  };

  const canPlan = kind !== 'past';
  const canLog = kind !== 'future';
  // Once something is worn today, the day is about that: the plan it had is no longer an open question.
  const showPlan = canPlan && worn.length === 0;
  const planScore =
    planned && plannedGarments.length > 0 ? scoreOutfit(plannedGarments, context, profile) : null;
  const planNote = planned ? availabilityNote(plannedGarments) : null;

  const options = (
    <Card padding="none" style={styles.group} testID="planner-sheet-options">
      <ListRow
        title="Pick a saved outfit"
        subtitle={outfits.length > 0 ? formatOutfitCount(outfits.length) : 'None saved yet'}
        icon="albums-outline"
        disabled={outfits.length === 0}
        onPress={() => onPickSaved({ kind: 'plan' })}
        testID="planner-sheet-pick-saved"
      />
      <Divider inset="lg" />
      <ListRow
        title="Get outfit ideas"
        subtitle="Picked for this day's forecast and occasion"
        icon="sparkles-outline"
        onPress={() => onGenerate(context.occasion)}
        testID="planner-sheet-generate"
      />
      <Divider inset="lg" />
      <ListRow
        title="Build by hand"
        subtitle="Piece by piece, with a live score"
        icon="hand-left-outline"
        onPress={onBuild}
        testID="planner-sheet-build"
      />
    </Card>
  );

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={formatDayLong(date)}
      description={upperFirst(formatDaysAgo(date, today))}
      testID="planner-sheet"
    >
      <View style={styles.root}>
        {canPlan ? (
          <WeatherSummary date={date} variant="inline" actions={false} testID="planner-sheet-weather" />
        ) : null}

        {problem ? (
          <Banner
            tone="danger"
            message={problem}
            onDismiss={() => setProblem(null)}
            testID="planner-sheet-problem"
          />
        ) : null}

        {worn.length > 0 ? (
          <View style={styles.block} testID="planner-sheet-worn">
            <Text variant="subheading" accessibilityRole="header" aria-level={3}>
              {kind === 'today' ? 'Worn today' : 'Worn'}
            </Text>
            {worn.map((log, position) => (
              <View key={log.id} style={styles.entry}>
                {position > 0 ? <Divider /> : null}
                <WornEntry
                  log={log}
                  context={context}
                  asPlanned={position === 0 && summary.wornAsPlanned}
                  onOpenOutfit={onOpenOutfit}
                  onRate={(rating) => attempt(() => wardrobe().updateWearLog(log.id, { rating }))}
                  onNote={(note) => attempt(() => wardrobe().updateWearLog(log.id, { note }))}
                  onCorrect={() => onPickPieces({ kind: 'correct', logId: log.id })}
                  onRemove={() => removeLog(log)}
                />
              </View>
            ))}
            <View style={styles.buttons}>
              <Button
                label="Log another outfit"
                variant="ghost"
                size="sm"
                icon="add"
                onPress={() =>
                  outfits.length > 0 ? onPickSaved({ kind: 'wear' }) : onPickPieces({ kind: 'wear' })
                }
                testID="planner-sheet-log-another"
              />
            </View>
          </View>
        ) : null}

        {showPlan ? (
          <View style={styles.block} testID="planner-sheet-plan">
            <Text variant="subheading" accessibilityRole="header" aria-level={3}>
              {planned ? 'Planned' : 'Plan an outfit'}
            </Text>
            {planned ? (
              <>
                <ConnectedOutfitCard
                  name={planned.outfit.name}
                  itemIds={planned.outfit.itemIds}
                  occasion={planned.plan.occasion ?? planned.outfit.occasion}
                  favorite={planned.outfit.favorite}
                  score={planScore}
                  layout="compact"
                  onPress={() => onOpenOutfit(planned.outfit.id)}
                  testID="planner-sheet-plan-card"
                />
                {planNote ? (
                  <Banner
                    tone="warning"
                    message={planNote}
                    action={{
                      label: 'Pick another outfit',
                      onPress: () => setChanging(true),
                      testID: 'planner-sheet-unavailable-change',
                    }}
                    testID="planner-sheet-unavailable"
                  />
                ) : null}
                <View style={styles.field}>
                  <Text variant="label">Occasion</Text>
                  <OccasionPicker
                    value={context.occasion}
                    onChange={(next) => updatePlan({ occasion: next })}
                    bleed="xl"
                    testID="planner-sheet-occasion"
                  />
                </View>
                <NoteField
                  key={`plan-${date}`}
                  value={planned.plan.note}
                  onCommit={(note) => updatePlan({ note })}
                  label="Note"
                  placeholder="Something to remember for the day"
                  testID="planner-sheet-plan-note"
                />
                <View style={styles.buttons}>
                  <Button
                    label={changing ? 'Keep this outfit' : 'Pick another outfit'}
                    variant="secondary"
                    size="sm"
                    onPress={() => setChanging(!changing)}
                    style={styles.grow}
                    testID="planner-sheet-change"
                  />
                  <Button
                    label="Clear plan"
                    variant="ghost"
                    size="sm"
                    onPress={clearPlan}
                    style={styles.grow}
                    testID="planner-sheet-clear"
                  />
                </View>
                {changing ? options : null}
              </>
            ) : (
              <>
                <View style={styles.field}>
                  <Text variant="label">What is the day for?</Text>
                  <OccasionPicker
                    value={context.occasion}
                    onChange={onDraftOccasion}
                    bleed="xl"
                    testID="planner-sheet-occasion"
                  />
                </View>
                {options}
              </>
            )}
          </View>
        ) : null}

        {canLog && worn.length === 0 ? (
          <View style={styles.block} testID="planner-sheet-log">
            <Text variant="subheading" accessibilityRole="header" aria-level={3}>
              {kind === 'today' ? 'What did you wear?' : 'What was worn'}
            </Text>
            {planned ? (
              <>
                {kind === 'past' ? (
                  <ConnectedOutfitCard
                    name={planned.outfit.name}
                    itemIds={planned.outfit.itemIds}
                    occasion={planned.plan.occasion ?? planned.outfit.occasion}
                    eyebrow="Was planned"
                    layout="compact"
                    onPress={() => onOpenOutfit(planned.outfit.id)}
                    testID="planner-sheet-past-plan"
                  />
                ) : null}
                <Button
                  label={kind === 'today' ? 'I wore the plan' : 'I wore this'}
                  icon="checkmark"
                  fullWidth
                  onPress={wearPlanned}
                  testID="planner-sheet-wore-plan"
                />
              </>
            ) : kind === 'past' ? (
              <Text variant="body" tone="muted" testID="planner-sheet-nothing-logged">
                Nothing was logged for this day.
              </Text>
            ) : null}
            <View style={styles.field}>
              {planned ? (
                <Text variant="caption" tone="muted">
                  Or something else:
                </Text>
              ) : null}
              <View style={styles.buttons}>
                <Button
                  label="A saved outfit"
                  variant="secondary"
                  size="sm"
                  icon="albums-outline"
                  disabled={outfits.length === 0}
                  onPress={() => onPickSaved({ kind: 'wear' })}
                  style={styles.grow}
                  testID="planner-sheet-log-saved"
                />
                <Button
                  label="Choose pieces"
                  variant="secondary"
                  size="sm"
                  icon="shirt-outline"
                  onPress={() => onPickPieces({ kind: 'wear' })}
                  style={styles.grow}
                  testID="planner-sheet-log-pieces"
                />
              </View>
            </View>
          </View>
        ) : null}
      </View>
    </Sheet>
  );
}

// ---------------------------------------------------------------------------------------------
// One wear log
// ---------------------------------------------------------------------------------------------

interface WornEntryProps {
  log: WearLog;
  /** The day's context, for a name when the log is not of a saved outfit. */
  context: OutfitContext;
  asPlanned: boolean;
  onOpenOutfit: (outfitId: string) => void;
  onRate: (rating: number | null) => void;
  onNote: (note: string | null) => void;
  onCorrect: () => void;
  onRemove: () => void;
}

function WornEntry({
  log,
  context,
  asPlanned,
  onOpenOutfit,
  onRate,
  onNote,
  onCorrect,
  onRemove,
}: WornEntryProps) {
  const styles = useStyles();
  const outfit: Outfit | null = useOutfit(log.outfitId);
  const garments = useOutfitGarments(log);
  const name =
    outfit?.name ??
    (garments.length > 0
      ? describeOutfit(garments, { ...context, occasion: log.occasion ?? context.occasion }).name
      : 'Outfit');

  return (
    <View style={styles.entry} testID={`planner-log-${log.id}`}>
      <ConnectedOutfitCard
        name={name}
        itemIds={log.itemIds}
        occasion={log.occasion}
        favorite={outfit?.favorite ?? false}
        eyebrow={asPlanned ? 'Worn as planned' : undefined}
        layout="compact"
        onPress={outfit ? () => onOpenOutfit(outfit.id) : undefined}
        testID={`planner-log-${log.id}-card`}
      />
      <View style={styles.field}>
        <Text variant="label">How was it?</Text>
        <View style={styles.rating}>
          <RatingStars value={log.rating} onChange={onRate} testID={`planner-log-${log.id}-rating`} />
          <Text variant="caption" tone="muted" testID={`planner-log-${log.id}-rating-label`}>
            {ratingLabel(log.rating)}
          </Text>
        </View>
      </View>
      <NoteField
        key={`log-${log.id}`}
        value={log.note}
        onCommit={onNote}
        label="Note"
        placeholder="How it went, what to change next time"
        testID={`planner-log-${log.id}-note`}
      />
      <View style={styles.buttons}>
        <Button
          label="Change pieces"
          variant="secondary"
          size="sm"
          accessibilityLabel={`Change the pieces of ${name}`}
          onPress={onCorrect}
          style={styles.grow}
          testID={`planner-log-${log.id}-correct`}
        />
        <Button
          label="Remove"
          variant="ghost"
          size="sm"
          accessibilityLabel={`Remove ${name} from this day`}
          onPress={onRemove}
          style={styles.grow}
          testID={`planner-log-${log.id}-remove`}
        />
      </View>
    </View>
  );
}
