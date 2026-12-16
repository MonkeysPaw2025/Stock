import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { formatDayLong, formatDayRelative, scoreOutfit, sortBySlot, weatherPhrase, yearOf } from '@/engine';
import {
  availabilityNote,
  formatPieceCount,
  garmentStateLabel,
  occasionLabel,
  OccasionPicker,
  OutfitActionBar,
  outfitSourceLabel,
  ScoreBreakdown,
  subcategoryLabel,
  useGoBack,
  useOutfitContext,
  useToday,
} from '@/features/common';
import { routes } from '@/routes';
import { haptic } from '@/services';
import type { Outfit, WearLog } from '@/shared/domain';
import {
  isStoreValidationError,
  useOutfit,
  useOutfitGarments,
  useProfileStore,
  useWardrobeStore,
} from '@/state';
import { createThemedStyles } from '@/theme';
import {
  Banner,
  Button,
  Card,
  Chip,
  Divider,
  EmptyState,
  GarmentTile,
  IconButton,
  ListRow,
  OutfitCollage,
  Screen,
  ScreenHeader,
  Section,
  Sheet,
  Stack,
  Text,
  TextField,
  useConfirm,
  useToast,
} from '@/ui';

import { deleteOutfitMessage, upcomingPlansOf, wearLogsOf, wornSummary } from './outfitLogic';

/** Props for {@link OutfitDetailScreen}. */
export interface OutfitDetailScreenProps {
  /** The outfit's id from the route, or `null` when the link carried none that could be one. */
  id: string | null;
}

const NAME_MAX = 60;
const COLUMNS = 3;
const GAP = 12;
/** Wear logs listed before "show all". */
const WEARS_SHOWN = 4;

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    content: { paddingTop: theme.spacing.xs },
    hero: { borderRadius: theme.radius.lg, overflow: 'hidden', minHeight: 220 },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.xs + 2 },
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: GAP },
    group: { paddingVertical: theme.spacing.xs },
    more: { alignSelf: 'flex-start' },
    missing: { flex: 1, justifyContent: 'center' },
  }),
);

/** A saved outfit's page. Shows a calm "not here" state for an unknown or deleted outfit. */
export function OutfitDetailScreen({ id }: OutfitDetailScreenProps) {
  const styles = useStyles();
  const router = useRouter();
  const goBack = useGoBack('outfit');
  const outfit = useOutfit(id);
  // Set just before the outfit is deleted, so the page does not flash "not found" on its way out.
  const [leaving, setLeaving] = useState(false);

  if (outfit === null) {
    if (leaving) return <Screen testID="outfit-screen" />;
    return (
      <Screen
        header={<ScreenHeader title="Outfit" size="compact" onBack={goBack} testID="outfit-header" />}
        testID="outfit-screen"
      >
        <View style={styles.missing}>
          <EmptyState
            icon="help-circle-outline"
            title="This outfit is not here"
            body="It may have been deleted, or the link is not quite right."
            action={{
              label: 'Go to your outfits',
              onPress: () => router.replace(routes.wardrobe('outfits')),
              testID: 'outfit-not-found-outfits',
            }}
            testID="outfit-not-found"
          />
        </View>
      </Screen>
    );
  }

  return <OutfitPage outfit={outfit} onBack={goBack} onDeleting={() => setLeaving(true)} />;
}

interface OutfitPageProps {
  outfit: Outfit;
  onBack: () => void;
  /** Called right before the outfit is removed from the store. */
  onDeleting: () => void;
}

/** "Today", "Yesterday", or the full date, with the year when it is not this one. */
function wearDayLabel(log: Pick<WearLog, 'date'>, today: string): string {
  const relative = formatDayRelative(log.date, today);
  if (relative === 'Today' || relative === 'Yesterday') return relative;
  return formatDayLong(log.date, yearOf(log.date) !== yearOf(today));
}

function OutfitPage({ outfit, onBack, onDeleting }: OutfitPageProps) {
  const styles = useStyles();
  const router = useRouter();
  const toast = useToast();
  const confirm = useConfirm();
  const today = useToday();

  const garments = sortBySlot(useOutfitGarments(outfit));
  const profile = useProfileStore((state) => state.profile);
  const allWearLogs = useWardrobeStore((state) => state.wearLogs);
  const allPlans = useWardrobeStore((state) => state.plans);
  const wearLogs = useMemo(() => wearLogsOf(outfit, allWearLogs), [outfit, allWearLogs]);
  const plans = useMemo(() => upcomingPlansOf(outfit.id, allPlans, today), [outfit.id, allPlans, today]);
  const planCount = allPlans.filter((plan) => plan.outfitId === outfit.id).length;

  const context = useOutfitContext(today, outfit.occasion);
  const score = garments.length > 0 ? scoreOutfit(garments, context, profile) : null;
  const unavailable = availabilityNote(garments);
  const sky = weatherPhrase(context.weather);

  const [width, setWidth] = useState(0);
  const [renameOpen, setRenameOpen] = useState(false);
  const [draftName, setDraftName] = useState(outfit.name);
  const [occasionOpen, setOccasionOpen] = useState(false);
  const [allWears, setAllWears] = useState(false);

  const store = useWardrobeStore.getState;
  const feel = (kind: 'selection' | 'success' | 'warning'): void =>
    haptic(kind, useProfileStore.getState().settings.haptics);

  const heroHeight = Math.min(340, Math.max(220, Math.round(width * 0.78)));
  const cell = width > 0 ? Math.floor((width - GAP * (COLUMNS - 1)) / COLUMNS) : 0;
  const shownWears = allWears ? wearLogs : wearLogs.slice(0, WEARS_SHOWN);

  const openBuilder = (): void => router.push(routes.outfitBuilder({ id: outfit.id }));

  const rename = (): void => {
    const next = draftName.trim();
    if (next.length === 0) return;
    setRenameOpen(false);
    try {
      store().updateOutfit(outfit.id, { name: next });
      if (next !== outfit.name) toast.show({ message: 'Outfit renamed', tone: 'success' });
    } catch (error) {
      toast.show({
        message: isStoreValidationError(error) ? error.message : 'That name could not be saved. Try again.',
        tone: 'danger',
      });
    }
  };

  const remove = async (): Promise<void> => {
    const confirmed = await confirm({
      title: `Delete ${outfit.name}?`,
      message: deleteOutfitMessage(planCount, wearLogs.length),
      confirmLabel: 'Delete',
      destructive: true,
    });
    if (!confirmed) return;
    onDeleting();
    store().removeOutfit(outfit.id);
    feel('warning');
    toast.show('Outfit deleted');
    onBack();
  };

  return (
    <>
      <Screen
        scroll
        contentStyle={styles.content}
        header={
          <ScreenHeader
            title={outfit.name}
            size="compact"
            onBack={onBack}
            right={
              <>
                <IconButton
                  icon={outfit.favorite ? 'heart' : 'heart-outline'}
                  tone={outfit.favorite ? 'accent' : 'default'}
                  selected={outfit.favorite}
                  accessibilityLabel="Favourite"
                  onPress={() => {
                    feel('selection');
                    store().toggleOutfitFavorite(outfit.id);
                  }}
                  testID="outfit-favorite"
                />
                <IconButton
                  icon="create-outline"
                  accessibilityLabel="Edit in the builder"
                  onPress={openBuilder}
                  testID="outfit-edit"
                />
              </>
            }
            testID="outfit-header"
          />
        }
        testID="outfit-screen"
      >
        <Stack gap="xl">
          <View
            style={styles.hero}
            onLayout={(event) => {
              const next = Math.floor(event.nativeEvent.layout.width);
              if (next !== width) setWidth(next);
            }}
          >
            {width > 0 ? (
              <OutfitCollage garments={garments} width={width} height={heroHeight} testID="outfit-collage" />
            ) : null}
          </View>

          <View style={styles.chips} testID="outfit-facts">
            <Chip
              label={occasionLabel(outfit.occasion)}
              icon="pricetag-outline"
              size="sm"
              role="button"
              accessibilityLabel={`Occasion: ${occasionLabel(outfit.occasion)}. Change`}
              onPress={() => setOccasionOpen(true)}
              testID="outfit-occasion"
            />
            <Chip label={outfitSourceLabel(outfit.source)} size="sm" testID="outfit-source" />
            <Chip label={formatPieceCount(garments.length)} size="sm" testID="outfit-piece-count" />
          </View>

          {unavailable ? (
            <Banner
              tone="warning"
              message={`${unavailable} Suggestions leave this outfit out until that changes.`}
              action={{ label: 'Edit the outfit', onPress: openBuilder, testID: 'outfit-unavailable-edit' }}
              testID="outfit-unavailable"
            />
          ) : null}

          <OutfitActionBar outfit={outfit} hideSave testID="outfit-actions" />

          {score ? (
            <Section
              title="Score for today"
              description={
                sky
                  ? `For ${occasionLabel(context.occasion).toLowerCase()}, ${sky}`
                  : `For ${occasionLabel(context.occasion).toLowerCase()}`
              }
              testID="outfit-score-section"
            >
              <Card>
                <ScoreBreakdown score={score} testID="outfit-score" />
              </Card>
              {outfit.rationale ? (
                <Text variant="body" tone="muted" testID="outfit-rationale">
                  {outfit.rationale}
                </Text>
              ) : null}
            </Section>
          ) : null}

          <Section title="Pieces" testID="outfit-pieces">
            <View style={styles.grid}>
              {cell > 0
                ? garments.map((garment) => (
                    <View key={garment.id} style={{ width: cell }}>
                      <GarmentTile
                        garment={garment}
                        caption={garmentStateLabel(garment) ?? subcategoryLabel(garment.subcategory)}
                        accessibilityHint="Opens the piece"
                        onPress={() => router.push(routes.garment(garment.id))}
                        testID={`outfit-piece-${garment.id}`}
                      />
                    </View>
                  ))
                : null}
            </View>
          </Section>

          {plans.length > 0 ? (
            <Section title="Planned" testID="outfit-plans">
              <Card padding="none" style={styles.group}>
                {plans.map((plan, position) => (
                  <View key={plan.id}>
                    {position > 0 ? <Divider inset="lg" /> : null}
                    <ListRow
                      title={formatDayRelative(plan.date, today)}
                      subtitle={
                        [occasionLabel(plan.occasion, ''), plan.note].filter(Boolean).join(' · ') || undefined
                      }
                      icon="calendar-outline"
                      accessibilityLabel={`Planned for ${formatDayLong(plan.date)}. Open in the planner`}
                      onPress={() => router.push(routes.planner(plan.date))}
                      testID={`outfit-plan-${plan.date}`}
                    />
                  </View>
                ))}
              </Card>
            </Section>
          ) : null}

          <Section title="Worn" description={wornSummary(wearLogs, today)} testID="outfit-worn">
            {wearLogs.length === 0 ? (
              <Text variant="body" tone="muted" testID="outfit-worn-empty">
                Log it with “Wear today”, or from a day in the planner.
              </Text>
            ) : (
              <>
                <Card padding="none" style={styles.group}>
                  {shownWears.map((log, position) => (
                    <View key={log.id}>
                      {position > 0 ? <Divider inset="lg" /> : null}
                      <ListRow
                        title={wearDayLabel(log, today)}
                        subtitle={
                          [occasionLabel(log.occasion, ''), log.note].filter(Boolean).join(' · ') || undefined
                        }
                        icon="checkmark-circle-outline"
                        value={log.rating ? `${log.rating} of 5` : undefined}
                        accessibilityLabel={`Worn ${wearDayLabel(log, today)}. Open in the planner`}
                        onPress={() => router.push(routes.planner(log.date))}
                        testID={`outfit-wear-${log.id}`}
                      />
                    </View>
                  ))}
                </Card>
                {wearLogs.length > WEARS_SHOWN ? (
                  <View style={styles.more}>
                    <Button
                      label={allWears ? 'Show fewer' : `Show all ${wearLogs.length}`}
                      variant="ghost"
                      size="sm"
                      onPress={() => setAllWears(!allWears)}
                      testID="outfit-worn-more"
                    />
                  </View>
                ) : null}
              </>
            )}
          </Section>

          <Card padding="none" style={styles.group} testID="outfit-manage">
            <ListRow
              title="Rename"
              icon="text-outline"
              onPress={() => {
                setDraftName(outfit.name);
                setRenameOpen(true);
              }}
              testID="outfit-rename"
            />
            <Divider inset="lg" />
            <ListRow
              title="Edit in the builder"
              subtitle="Change its pieces, name or occasion"
              icon="create-outline"
              onPress={openBuilder}
              testID="outfit-edit-row"
            />
            <Divider inset="lg" />
            <ListRow
              title="Check this outfit"
              subtitle="A closer look at what works and what does not"
              icon="scan-outline"
              onPress={() => router.push(routes.outfitCheck({ outfitId: outfit.id }))}
              testID="outfit-check"
            />
            <Divider inset="lg" />
            <ListRow
              title="Compare with another"
              icon="git-compare-outline"
              onPress={() => router.push(routes.battle({ a: outfit.id }))}
              testID="outfit-compare"
            />
            <Divider inset="lg" />
            <ListRow
              title="Delete outfit"
              icon="trash-outline"
              destructive
              onPress={() => void remove()}
              testID="outfit-delete"
            />
          </Card>
        </Stack>
      </Screen>

      <Sheet
        visible={renameOpen}
        onClose={() => setRenameOpen(false)}
        title="Rename outfit"
        footer={
          <Button
            label="Save name"
            fullWidth
            disabled={draftName.trim().length === 0}
            onPress={rename}
            testID="outfit-rename-save"
          />
        }
        testID="outfit-rename-sheet"
      >
        <TextField
          label="Name"
          value={draftName}
          onChangeText={setDraftName}
          maxLength={NAME_MAX}
          showCount
          autoFocus
          returnKeyType="done"
          onSubmitEditing={rename}
          testID="outfit-rename-input"
        />
      </Sheet>

      <Sheet
        visible={occasionOpen}
        onClose={() => setOccasionOpen(false)}
        title="Occasion"
        description="What this outfit is for. Tap the selected one to clear it."
        footer={
          <Button
            label="Done"
            fullWidth
            onPress={() => setOccasionOpen(false)}
            testID="outfit-occasion-done"
          />
        }
        testID="outfit-occasion-sheet"
      >
        <OccasionPicker
          allowNone
          value={outfit.occasion}
          onChange={(next) => {
            feel('selection');
            store().updateOutfit(outfit.id, { occasion: next });
          }}
          layout="wrap"
          showHint
          testID="outfit-occasion-picker"
        />
      </Sheet>
    </>
  );
}
