import { useNavigation, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import {
  findSavedOutfit,
  GarmentPickerSheet,
  useAddPiece,
  useOutfitContext,
  useRouteParams,
  useToday,
} from '@/features/common';
import { routes } from '@/routes';
import { haptic } from '@/services';
import type { DayKey, Outfit } from '@/shared/domain';
import type { Occasion } from '@/shared/taxonomy';
import { isStoreValidationError, usePlanFor, useProfileStore, useWardrobeStore } from '@/state';
import { createThemedStyles } from '@/theme';
import { Banner, Button, Screen, ScreenHeader, SegmentedControl, useToast } from '@/ui';
import type { SegmentOption } from '@/ui';

import { DaySheet } from './DaySheet';
import { MonthView } from './MonthView';
import { purposeLine } from './plannerLogic';
import type { PickTarget, PlannerData } from './plannerLogic';
import { SavedOutfitSheet } from './SavedOutfitSheet';
import { WeekPlanSheet } from './WeekPlanSheet';
import { WeekView } from './WeekView';

type PlannerViewMode = 'week' | 'month';
type OpenSheet = 'day' | 'saved' | 'pieces' | 'week' | null;

const VIEWS: readonly SegmentOption<PlannerViewMode>[] = [
  { value: 'week', label: 'Week', testID: 'planner-view-week' },
  { value: 'month', label: 'Month', testID: 'planner-view-month' },
];

/** The one thing this screen asks of its navigation object: dropping the `date` param. */
interface DateParamNavigation {
  setParams: (params: { date: DayKey | undefined }) => void;
}

/** Most pieces a wear log holds (the wear log schema's limit). */
const MAX_WORN_ITEMS = 10;

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    switcher: { paddingHorizontal: theme.spacing.lg, paddingBottom: theme.spacing.md },
    content: { gap: theme.spacing.xl, paddingTop: theme.spacing.xs },
  }),
);

/**
 * The planner: the week at a glance (or the month), each day with its plan or what was worn and
 * its forecast. Opening a day is where planning and logging happen; "Plan my week" fills the
 * open days ahead as a preview first. Days behind today are history: they show what was logged
 * and never ask for more.
 */
export function PlannerScreen() {
  const styles = useStyles();
  const router = useRouter();
  const toast = useToast();
  const params = useRouteParams('planner');
  const today = useToday();
  const addPiece = useAddPiece();

  const plans = useWardrobeStore((state) => state.plans);
  const outfits = useWardrobeStore((state) => state.outfits);
  const wearLogs = useWardrobeStore((state) => state.wearLogs);
  const hasPieces = useWardrobeStore((state) => state.garments.length > 0);
  const data = useMemo((): PlannerData => ({ plans, outfits, wearLogs }), [plans, outfits, wearLogs]);

  const [view, setView] = useState<PlannerViewMode>('week');
  const [anchor, setAnchor] = useState<DayKey>(params.date ?? today);
  // The open day stays set while its sheet closes, so the content does not vanish on the way out.
  const [openDate, setOpenDate] = useState<DayKey>(params.date ?? today);
  const [sheet, setSheet] = useState<OpenSheet>(params.date ? 'day' : null);
  const [target, setTarget] = useState<PickTarget>({ kind: 'plan' });
  const [draftOccasion, setDraftOccasion] = useState<Occasion | null>(null);

  const openDay = (date: DayKey): void => {
    setOpenDate(date);
    setAnchor(date);
    setDraftOccasion(null);
    setSheet('day');
  };

  // A link to a day opens it. The param is then dropped, so the same link works again later and
  // coming back to the tab does not reopen a day that was closed.
  const [seenParam, setSeenParam] = useState<DayKey | null>(params.date);
  if (params.date !== seenParam) {
    setSeenParam(params.date);
    if (params.date !== null) openDay(params.date);
  }
  // The screen's own navigation object: the global router is not ready yet when a link opens the app here.
  const navigation = useNavigation<DateParamNavigation>();
  useEffect(() => {
    if (params.date !== null) navigation.setParams({ date: undefined });
  }, [params.date, navigation]);

  const openPlan = usePlanFor(openDate);
  const context = useOutfitContext(openDate, draftOccasion ?? openPlan?.occasion ?? null);
  const correcting =
    target.kind === 'correct' ? (wearLogs.find((log) => log.id === target.logId) ?? null) : null;

  const feel = (): void => haptic('success', useProfileStore.getState().settings.haptics);

  /** Runs a store change made from a picker. The day's sheet comes back either way. */
  const apply = (change: () => void): void => {
    try {
      change();
      feel();
    } catch (error) {
      toast.show({
        message: isStoreValidationError(error) ? error.message : 'That could not be saved. Try again.',
        tone: 'danger',
      });
    }
    setSheet('day');
  };

  const chooseSaved = (outfit: Outfit): void => {
    const wardrobe = useWardrobeStore.getState();
    if (target.kind === 'plan') {
      apply(() =>
        wardrobe.setPlan({
          date: openDate,
          outfitId: outfit.id,
          occasion: draftOccasion ?? openPlan?.occasion ?? outfit.occasion ?? context.occasion,
          note: openPlan?.note ?? null,
        }),
      );
      return;
    }
    if (target.kind === 'wear') {
      apply(() =>
        wardrobe.logWear({
          date: openDate,
          itemIds: outfit.itemIds,
          outfitId: outfit.id,
          occasion: outfit.occasion ?? openPlan?.occasion ?? null,
          rating: null,
          note: null,
        }),
      );
      return;
    }
    apply(() => wardrobe.updateWearLog(target.logId, { itemIds: outfit.itemIds, outfitId: outfit.id }));
  };

  const choosePieces = (itemIds: string[]): void => {
    if (itemIds.length === 0) {
      setSheet('day');
      return;
    }
    const wardrobe = useWardrobeStore.getState();
    const savedId = findSavedOutfit(wardrobe.outfits, itemIds)?.id ?? null;
    if (target.kind === 'correct') {
      apply(() => wardrobe.updateWearLog(target.logId, { itemIds, outfitId: savedId }));
      return;
    }
    apply(() =>
      wardrobe.logWear({
        date: openDate,
        itemIds,
        outfitId: savedId,
        occasion: openPlan?.occasion ?? null,
        rating: null,
        note: null,
      }),
    );
  };

  const leave = (go: () => void): void => {
    setSheet(null);
    go();
  };

  return (
    <>
      <Screen
        scroll
        edges={['top']}
        contentStyle={styles.content}
        header={
          <View>
            <ScreenHeader
              title="Planner"
              right={
                <Button
                  label="Plan my week"
                  size="sm"
                  accessibilityHint="Shows a preview before anything is saved"
                  onPress={() => setSheet('week')}
                  testID="planner-plan-week"
                />
              }
              testID="planner-header"
            />
            <View style={styles.switcher}>
              <SegmentedControl
                options={VIEWS}
                value={view}
                onChange={setView}
                accessibilityLabel="Planner view"
                testID="planner-views"
              />
            </View>
          </View>
        }
        testID="planner-screen"
      >
        {hasPieces ? null : (
          <Banner
            message="Your wardrobe is empty. Add a few pieces and the planner can fill your week."
            action={{ label: 'Add a piece', onPress: addPiece, testID: 'planner-add-piece' }}
            testID="planner-empty-wardrobe"
          />
        )}
        {view === 'week' ? (
          <WeekView
            anchor={anchor}
            today={today}
            data={data}
            onAnchorChange={setAnchor}
            onOpenDay={openDay}
          />
        ) : (
          <MonthView
            anchor={anchor}
            today={today}
            data={data}
            onAnchorChange={setAnchor}
            onOpenDay={openDay}
          />
        )}
      </Screen>

      <DaySheet
        visible={sheet === 'day'}
        onClose={() => setSheet(null)}
        date={openDate}
        draftOccasion={draftOccasion}
        onDraftOccasion={setDraftOccasion}
        onPickSaved={(next) => {
          setTarget(next);
          setSheet('saved');
        }}
        onPickPieces={(next) => {
          setTarget(next);
          setSheet('pieces');
        }}
        onGenerate={(occasion) =>
          leave(() => router.push(routes.outfitGenerate({ date: openDate, occasion })))
        }
        onBuild={() => leave(() => router.push(routes.outfitBuilder({ date: openDate })))}
        onOpenOutfit={(id) => leave(() => router.push(routes.outfit(id)))}
      />
      <SavedOutfitSheet
        visible={sheet === 'saved'}
        onClose={() => setSheet('day')}
        purpose={purposeLine(target, openDate, today)}
        context={context}
        excludeId={target.kind === 'plan' ? (openPlan?.outfitId ?? null) : null}
        onChoose={chooseSaved}
        onGenerate={
          target.kind === 'plan'
            ? () =>
                leave(() =>
                  router.push(routes.outfitGenerate({ date: openDate, occasion: context.occasion })),
                )
            : undefined
        }
        onBuild={
          target.kind === 'plan'
            ? () => leave(() => router.push(routes.outfitBuilder({ date: openDate })))
            : undefined
        }
      />
      <GarmentPickerSheet
        visible={sheet === 'pieces'}
        onClose={() => setSheet('day')}
        onSubmit={choosePieces}
        multiple
        max={MAX_WORN_ITEMS}
        selectedIds={correcting?.itemIds}
        title={target.kind === 'correct' ? 'What was worn' : 'What did you wear?'}
        onAddGarment={() => leave(addPiece)}
        testID="planner-pieces"
      />
      <WeekPlanSheet
        visible={sheet === 'week'}
        onClose={() => setSheet(null)}
        onAddPiece={() => leave(addPiece)}
      />
    </>
  );
}
