import { usePreventRemove, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { describeOutfit, formatDayLong, outfitKey, scoreOutfit, slotOf } from '@/engine';
import {
  availabilityNote,
  dayInSentence,
  DayPicker,
  formatPieceCount,
  GarmentPickerSheet,
  occasionLabel,
  OccasionPicker,
  ScoreBreakdown,
  useAddPiece,
  useDefaultOccasion,
  useGoBack,
  useOutfitActions,
  useOutfitContext,
  useRouteParams,
  useSavedOutfit,
  useToday,
  WeatherSummary,
} from '@/features/common';
import { routes } from '@/routes';
import { haptic } from '@/services';
import type { DayKey, Garment, Outfit } from '@/shared/domain';
import type { Occasion } from '@/shared/taxonomy';
import {
  isStoreValidationError,
  selectGarmentIndex,
  useOutfit,
  useProfileStore,
  useWardrobeStore,
} from '@/state';
import { createThemedStyles } from '@/theme';
import {
  Banner,
  Button,
  Card,
  Divider,
  EmptyState,
  IconButton,
  OutfitCollage,
  Screen,
  ScreenHeader,
  ScoreRing,
  Section,
  Text,
  TextField,
  useConfirm,
  useToast,
  VERDICT_LABELS,
} from '@/ui';

import { clearBuilderDraft, peekBuilderDraft, resolveBuilderDraft } from './builderHandoff';
import type { BuilderDraft } from './builderHandoff';
import { BuilderRowView } from './BuilderRowView';
import {
  BUILDER_ROWS,
  groupByRow,
  isBuilderDirty,
  knownItemIds,
  saveBlocker,
  setRowPieces,
  suggestedName,
} from './outfitLogic';
import type { BuilderRow, BuilderRowId, BuilderSnapshot } from './outfitLogic';

const NAME_MAX = 60;
const COLLAGE_HEIGHT = 208;

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    content: { gap: theme.spacing.xxl, paddingTop: theme.spacing.xs },
    preview: { gap: theme.spacing.lg },
    collage: { borderRadius: theme.radius.lg, overflow: 'hidden', minHeight: COLLAGE_HEIGHT },
    rows: { paddingVertical: theme.spacing.xs },
    scoring: { gap: theme.spacing.lg },
    field: { gap: theme.spacing.sm },
    placeholder: { gap: theme.spacing.xxs },
    footer: { gap: theme.spacing.sm },
    footerRow: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md },
    footerScore: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm, minWidth: 96 },
    footerText: { gap: 0 },
    grow: { flex: 1, minWidth: 0 },
    missing: { flex: 1, justifyContent: 'center' },
  }),
);

/**
 * The builder's route: a new outfit, a saved one to edit (`id`), or a set of pieces handed over
 * by another screen. With `date` the result is planned on that day.
 */
export function BuilderScreen() {
  const styles = useStyles();
  const router = useRouter();
  const params = useRouteParams('outfitBuilder');
  const goBack = useGoBack('outfitBuilder');
  const outfit = useOutfit(params.id);
  // Read once: the draft belongs to this opening of the builder.
  const [draft] = useState<BuilderDraft | null>(() =>
    params.id === null ? resolveBuilderDraft(params.items, peekBuilderDraft()) : null,
  );
  // Set while a save is leaving the screen, so a deleted or renamed outfit does not flash "not found".
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    clearBuilderDraft();
  }, []);

  if (params.id !== null && outfit === null) {
    if (leaving) return <Screen testID="builder-screen" />;
    return (
      <Screen
        header={
          <ScreenHeader title="Edit outfit" size="compact" onBack={goBack} closes testID="builder-header" />
        }
        testID="builder-screen"
      >
        <View style={styles.missing}>
          <EmptyState
            icon="help-circle-outline"
            title="This outfit is not here"
            body="It may have been deleted. You can start a new one from the same place."
            action={{
              label: 'Start a new outfit',
              icon: 'add',
              onPress: () => router.replace(routes.outfitBuilder(params.date ? { date: params.date } : {})),
              testID: 'builder-not-found-new',
            }}
            secondaryAction={{
              label: 'Go to your outfits',
              onPress: () => router.replace(routes.wardrobe('outfits')),
              testID: 'builder-not-found-outfits',
            }}
            testID="builder-not-found"
          />
        </View>
      </Screen>
    );
  }

  return (
    <BuilderForm
      // A different outfit is a different form: nothing typed for one may leak into another.
      key={outfit?.id ?? 'new'}
      outfit={outfit}
      draft={draft}
      date={params.date}
      onLeaving={() => setLeaving(true)}
    />
  );
}

interface BuilderFormProps {
  /** The saved outfit being edited, or `null` for a new one. */
  outfit: Outfit | null;
  /** Pieces handed over by another screen, for a new outfit. */
  draft: BuilderDraft | null;
  /** The day from the route: the result is planned on it when it is today or later. */
  date: DayKey | null;
  onLeaving: () => void;
}

function BuilderForm({ outfit, draft, date, onLeaving }: BuilderFormProps) {
  const styles = useStyles();
  const router = useRouter();
  const toast = useToast();
  const confirm = useConfirm();
  const actions = useOutfitActions();
  const addPiece = useAddPiece();
  const today = useToday();

  const garments = useWardrobeStore((state) => state.garments);
  const profile = useProfileStore((state) => state.profile);
  const index = selectGarmentIndex(garments);

  const planDate = date !== null && date >= today ? date : null;
  const goBack = useGoBack(planDate ? routes.planner(planDate) : 'outfitBuilder');

  // --- What is being built ------------------------------------------------------------------------

  const [start] = useState(() => {
    const itemIds = knownItemIds(outfit?.itemIds ?? draft?.itemIds ?? [], garments);
    const items = itemIds
      .map((id) => index.get(id))
      .filter((garment): garment is Garment => garment !== undefined);
    const suggestion = suggestedName(items, { date: today, occasion: 'everyday', weather: null });
    const given = outfit?.name ?? draft?.name ?? '';
    // A name that is the engine's own follows the pieces; anything else is the user's (or the stylist's) and stays.
    const nameTouched = given.trim().length > 0 && given.trim() !== suggestion;
    const occasion: Occasion | null = outfit?.occasion ?? draft?.occasion ?? null;
    const snapshot: BuilderSnapshot = { name: nameTouched ? given : suggestion, itemIds, occasion };
    return { itemIds, name: given, nameTouched, occasion, snapshot };
  });

  const [itemIds, setItemIds] = useState<string[]>(start.itemIds);
  const [typedName, setTypedName] = useState(start.name);
  const [nameTouched, setNameTouched] = useState(start.nameTouched);
  const [pickedOccasion, setPickedOccasion] = useState<Occasion | null>(start.occasion);
  const [day, setDay] = useState<DayKey>(planDate ?? today);
  const [pickerRow, setPickerRow] = useState<BuilderRowId | null>(null);
  // The row stays set while its picker closes, so the sheet's title does not change on the way out.
  const [lastRow, setLastRow] = useState<BuilderRow>(BUILDER_ROWS[0] as BuilderRow);
  const [collageWidth, setCollageWidth] = useState(0);
  const [saved, setSaved] = useState(false);
  /** The user chose to discard: the unsaved-changes guard steps aside for that navigation. */
  const [discarding, setDiscarding] = useState(false);

  const defaultOccasion = useDefaultOccasion(day);
  const occasion = pickedOccasion ?? defaultOccasion;
  const context = useOutfitContext(day, occasion);

  // Pieces deleted elsewhere while the builder is open simply drop out.
  const items = itemIds
    .map((id) => index.get(id))
    .filter((garment): garment is Garment => garment !== undefined);
  const liveIds = items.map((garment) => garment.id);
  const rows = groupByRow(items);
  const score = items.length > 0 ? scoreOutfit(items, context, profile) : null;
  const suggestion = suggestedName(items, context);
  const name = nameTouched ? typedName : suggestion;

  const sameSet = useSavedOutfit(liveIds);
  const duplicate = sameSet !== null && sameSet.id !== outfit?.id ? sameSet : null;
  const blocker = saveBlocker(liveIds, name);
  const unavailable = availabilityNote(items);
  const hasOnePiece = items.some((garment) => garment.category === 'onepiece');
  const hasKnit = items.some((garment) => slotOf(garment) === 'midlayer');
  /** What an empty row says when another piece already does its job. */
  const emptyHintFor = (row: BuilderRow): string | undefined => {
    if (row.id === 'bottom' && hasOnePiece) return 'Not needed with a one-piece';
    if (row.id === 'top' && hasKnit) return 'Optional: the knit can be the top on its own';
    return undefined;
  };

  const dirty = isBuilderDirty(start.snapshot, { name, itemIds: liveIds, occasion: pickedOccasion });
  const guard = dirty && !saved && !discarding;

  // --- Leaving ------------------------------------------------------------------------------------

  const disableGuard = usePreventRemove(guard, ({ repeat }) => {
    void confirm({
      title: outfit ? 'Discard your changes?' : 'Discard this outfit?',
      message: outfit
        ? 'The outfit stays as it was saved.'
        : 'What you have put together here is not saved yet.',
      confirmLabel: 'Discard',
      cancelLabel: 'Keep editing',
      destructive: true,
    }).then((discard) => {
      if (!discard) return;
      // Dropped in the same step as the navigation is let through, so the two never disagree.
      setDiscarding(true);
      repeat();
    });
  });

  /** Leaves after a save, past the unsaved-changes guard. */
  const leave = (go: () => void): void => {
    setSaved(true);
    onLeaving();
    disableGuard();
    go();
  };

  const feel = (kind: 'success' | 'error' | 'selection'): void =>
    haptic(kind, useProfileStore.getState().settings.haptics);

  // --- Saving -------------------------------------------------------------------------------------

  const save = (): void => {
    if (blocker !== null) return;
    const wardrobe = useWardrobeStore.getState();
    const trimmed = name.trim().slice(0, NAME_MAX);

    // The same pieces are already saved as another outfit: use that one instead of a copy.
    if (duplicate) {
      if (planDate) {
        const planned = actions.plan(duplicate, planDate, { occasion });
        if (planned) leave(goBack);
        return;
      }
      leave(() => router.replace(routes.outfit(duplicate.id)));
      return;
    }

    // An edit that changed nothing has nothing to save, or to announce.
    if (outfit && !dirty && !planDate) {
      leave(goBack);
      return;
    }

    try {
      // What the pieces say about themselves now, unless they are exactly what was handed over.
      const unchanged = draft !== null && outfitKey(draft.itemIds) === outfitKey(liveIds);
      const rationale = unchanged ? draft.rationale : describeOutfit(items, context).rationale;

      if (outfit) {
        const updated = wardrobe.updateOutfit(outfit.id, {
          name: trimmed,
          itemIds: liveIds,
          // What was stored, unless the user picked one here: an outfit saved for any occasion is
          // scored for the day's usual one, and stays for any occasion.
          occasion: pickedOccasion,
          rationale,
        });
        if (updated === null) {
          toast.show({ message: 'This outfit was deleted in the meantime.', tone: 'danger' });
          return;
        }
        if (planDate) {
          const planned = actions.plan(updated, planDate, { occasion });
          if (planned) leave(goBack);
          return;
        }
        feel('success');
        toast.show({ message: 'Changes saved', tone: 'success' });
        leave(goBack);
        return;
      }

      const source = unchanged ? draft.source : 'manual';
      if (planDate) {
        // Planning saves the outfit first, and its Undo takes both back.
        const planned = actions.plan(
          { name: trimmed, itemIds: liveIds, occasion, source, rationale },
          planDate,
          {
            occasion,
          },
        );
        if (planned) leave(goBack);
        return;
      }
      const created = wardrobe.saveOutfit({ name: trimmed, itemIds: liveIds, occasion, source, rationale });
      feel('success');
      toast.show({ message: 'Outfit saved', tone: 'success' });
      leave(() => router.replace(routes.outfit(created.id)));
    } catch (error) {
      feel('error');
      toast.show({
        message: isStoreValidationError(error) ? error.message : 'That could not be saved. Try again.',
        tone: 'danger',
      });
    }
  };

  // --- Picking ------------------------------------------------------------------------------------

  const openRow = (row: BuilderRow): void => {
    setLastRow(row);
    setPickerRow(row.id);
  };

  const choose = (row: BuilderRow, chosen: readonly string[]): void => {
    setPickerRow(null);
    // A single-choice row is replaced by the tap; a multiple one by what was ticked.
    setItemIds(setRowPieces(liveIds, row, chosen, garments));
    feel('selection');
  };

  const addFromPicker = (): void => {
    setPickerRow(null);
    addPiece();
  };

  const saveLabel = duplicate
    ? planDate
      ? 'Plan the saved outfit'
      : 'Open the saved outfit'
    : planDate
      ? 'Save and plan'
      : outfit
        ? 'Save changes'
        : 'Save outfit';

  const title = outfit ? 'Edit outfit' : 'New outfit';

  return (
    <>
      <Screen
        scroll
        contentStyle={styles.content}
        header={
          <ScreenHeader
            title={title}
            subtitle={planDate ? `For ${formatDayLong(planDate)}` : undefined}
            size="compact"
            onBack={goBack}
            closes
            testID="builder-header"
          />
        }
        footer={
          <View style={styles.footer}>
            {blocker !== null ? (
              <Text variant="caption" tone="muted" testID="builder-blocker">
                {blocker}
              </Text>
            ) : duplicate ? (
              <Text variant="caption" tone="muted" testID="builder-duplicate-note">
                {`These pieces are already saved as “${duplicate.name}”. No copy is made.`}
              </Text>
            ) : null}
            <View style={styles.footerRow}>
              {score ? (
                <View style={styles.footerScore} testID="builder-live-score">
                  <ScoreRing
                    score={score.total}
                    verdict={score.verdict}
                    size={44}
                    testID="builder-live-ring"
                  />
                  <View style={styles.footerText}>
                    <Text variant="label" testID="builder-live-verdict">
                      {VERDICT_LABELS[score.verdict]}
                    </Text>
                    <Text variant="caption" tone="muted" testID="builder-count">
                      {formatPieceCount(items.length)}
                    </Text>
                  </View>
                </View>
              ) : null}
              <Button
                label={saveLabel}
                icon={duplicate ? undefined : planDate ? 'calendar-outline' : 'checkmark'}
                disabled={blocker !== null}
                onPress={save}
                style={styles.grow}
                testID="builder-save"
              />
            </View>
          </View>
        }
        testID="builder-screen"
      >
        <View style={styles.preview}>
          <View
            style={styles.collage}
            onLayout={(event) => {
              const next = Math.round(event.nativeEvent.layout.width);
              if (next !== collageWidth) setCollageWidth(next);
            }}
          >
            {collageWidth > 0 ? (
              <OutfitCollage
                garments={items}
                width={collageWidth}
                height={COLLAGE_HEIGHT}
                testID="builder-collage"
              />
            ) : null}
          </View>
          <TextField
            label="Name"
            value={name}
            onChangeText={(text) => {
              setTypedName(text);
              setNameTouched(true);
            }}
            placeholder="Named after its pieces once it has some"
            maxLength={NAME_MAX}
            helper={
              items.length === 0
                ? undefined
                : nameTouched
                  ? undefined
                  : 'Suggested from the pieces. Type to give it your own.'
            }
            trailing={
              nameTouched && suggestion.length > 0 && typedName.trim() !== suggestion ? (
                <IconButton
                  icon="refresh"
                  size="sm"
                  tone="muted"
                  accessibilityLabel="Use the suggested name"
                  onPress={() => setNameTouched(false)}
                  testID="builder-name-reset"
                />
              ) : undefined
            }
            returnKeyType="done"
            autoCapitalize="sentences"
            testID="builder-name"
          />
        </View>

        <Section title="Pieces" description="Tap a row to choose from your wardrobe." testID="builder-pieces">
          {unavailable ? (
            <Banner
              tone="warning"
              message={`${unavailable} You can still save the outfit.`}
              testID="builder-unavailable"
            />
          ) : null}
          <Card padding="none" style={styles.rows}>
            {BUILDER_ROWS.map((row, position) => (
              <View key={row.id}>
                {position > 0 ? <Divider inset="lg" /> : null}
                <BuilderRowView
                  row={row}
                  garments={rows[row.id]}
                  emptyHint={emptyHintFor(row)}
                  onPress={() => openRow(row)}
                  onClear={() => setItemIds(setRowPieces(liveIds, row, [], garments))}
                />
              </View>
            ))}
          </Card>
        </Section>

        <Section
          title="How it scores"
          description={`For ${occasionLabel(occasion).toLowerCase()}, ${dayInSentence(day, today)}`}
          gap="lg"
          testID="builder-scoring"
        >
          <View style={styles.scoring}>
            <View style={styles.field}>
              <Text variant="label">Occasion</Text>
              <OccasionPicker
                value={occasion}
                onChange={setPickedOccasion}
                bleed="lg"
                testID="builder-occasion"
              />
            </View>
            <View style={styles.field}>
              <Text variant="label">{planDate ? 'Day' : 'Scored for'}</Text>
              {planDate ? (
                <WeatherSummary date={planDate} testID="builder-weather" />
              ) : (
                <>
                  <DayPicker
                    value={day}
                    onChange={setDay}
                    days={7}
                    showPlans={false}
                    bleed="lg"
                    testID="builder-day"
                  />
                  <WeatherSummary date={day} variant="inline" testID="builder-weather" />
                </>
              )}
            </View>
          </View>
          <Card testID="builder-score">
            {score ? (
              <ScoreBreakdown score={score} maxNotes={6} testID="builder-breakdown" />
            ) : (
              <View style={styles.placeholder} testID="builder-score-empty">
                <Text variant="bodyStrong">No score yet</Text>
                <Text variant="caption" tone="muted">
                  Add a piece and the score appears here. It updates with every change.
                </Text>
              </View>
            )}
          </Card>
        </Section>
      </Screen>

      <GarmentPickerSheet
        visible={pickerRow !== null}
        onClose={() => setPickerRow(null)}
        onSubmit={(ids) => choose(lastRow, ids)}
        multiple={lastRow.max > 1}
        max={lastRow.max > 1 ? lastRow.max : undefined}
        selectedIds={rows[lastRow.id].map((garment) => garment.id)}
        slots={lastRow.slots}
        title={lastRow.pickerTitle}
        onAddGarment={addFromPicker}
        testID="builder-picker"
      />
    </>
  );
}
