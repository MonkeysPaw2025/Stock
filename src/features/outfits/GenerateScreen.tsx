import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { ScrollViewInstance } from 'react-native';

import { formatDayRelative, weatherPhrase } from '@/engine';
import type { SwapSuggestion } from '@/engine';
import {
  AiConsentSheet,
  AiSuggestionsPanel,
  DayPicker,
  formatOutfitCount,
  GarmentPickerSheet,
  OccasionPicker,
  occasionLabel,
  SHOW_DIFFERENT_MESSAGES,
  useAiGate,
  useDayWeather,
  useDefaultOccasion,
  useAddPiece,
  useSampleWardrobe,
  useGoBack,
  useOutfitActions,
  useOutfitContext,
  useOutfitSuggestions,
  useRouteParams,
  useToday,
  WeatherSummary,
} from '@/features/common';
import { routes } from '@/routes';
import type { DayKey, Garment } from '@/shared/domain';
import { OCCASIONS } from '@/shared/taxonomy';
import type { Occasion } from '@/shared/taxonomy';
import { selectGarmentIndex, useWardrobeStore } from '@/state';
import { createThemedStyles } from '@/theme';
import { Banner, Button, Card, EmptyState, Screen, ScreenHeader, Section, Text, useToast } from '@/ui';
import type { EmptyStateAction } from '@/ui';

import { setBuilderDraft } from './builderHandoff';
import { IdeaCard, toActionable } from './IdeaCard';
import { IdeaDetailSheet } from './IdeaDetailSheet';
import { dayStripRange, explainNoOutfits } from './outfitLogic';
import { RequiredPieces } from './RequiredPieces';
import { applySwap, savedSourceOf, shownFromSuggestion } from './shownOutfit';
import type { ShownOutfit } from './shownOutfit';
import { SwapSheet } from './SwapSheet';
import { WearDaySheet } from './WearDaySheet';

/** Most pieces that can be required. The server takes no more, and four already leaves little to choose. */
const MAX_REQUIRED = 4;
/** Room left above the outfits when the screen scrolls back to them. */
const RESULTS_SCROLL_MARGIN = 12;

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    content: { gap: theme.spacing.xxl, paddingTop: theme.spacing.xs },
    setup: { gap: theme.spacing.xl },
    field: { gap: theme.spacing.sm },
    cards: { gap: theme.spacing.md },
    after: { gap: theme.spacing.md },
  }),
);

type OpenSheet = 'detail' | 'swap' | 'wear' | null;

interface Adjustments {
  /** What the adjustments were made to. Another day, occasion or page of outfits starts clean. */
  scope: string;
  byKey: Record<string, ShownOutfit>;
}

const asSentence = (text: string): string => (/[.!?]$/.test(text.trim()) ? text.trim() : `${text.trim()}.`);

/**
 * The generator: pick the day and the occasion, optionally the pieces every outfit must hold,
 * and get outfits from the wardrobe, scored and explained. Each one can be worn, planned,
 * saved, changed by one piece, or taken to the builder. The AI stylist's outfits are one
 * explicit tap away and replace the device's only once they have arrived.
 */
export function GenerateScreen() {
  const styles = useStyles();
  const router = useRouter();
  const toast = useToast();
  const params = useRouteParams('outfitGenerate');
  const goBack = useGoBack('outfitGenerate');
  const today = useToday();
  const ai = useAiGate();
  const actions = useOutfitActions();
  const addPiece = useAddPiece();
  const sample = useSampleWardrobe();
  const scrollRef = useRef<ScrollViewInstance>(null);
  const resultsTop = useRef(0);

  const garments = useWardrobeStore((state) => state.garments);

  // --- What to dress for ------------------------------------------------------------------------

  const [date, setDate] = useState<DayKey>(params.date ?? today);
  const defaultOccasion = useDefaultOccasion(date);
  // Until the user picks one, the occasion follows the day: a weekday's usual plan, or its own.
  const [pickedOccasion, setPickedOccasion] = useState<Occasion | null>(params.occasion);
  const occasion = pickedOccasion ?? defaultOccasion;
  // The occasion the screen opened with leads the chips, so it is in view. Fixed, so a tap never moves a chip.
  const [occasionOrder] = useState<readonly Occasion[]>(() => [
    occasion,
    ...OCCASIONS.filter((entry) => entry !== occasion),
  ]);
  const [strip] = useState(() => dayStripRange(today, date));

  const [requiredIds, setRequiredIds] = useState<string[]>(() =>
    params.mustInclude ? [params.mustInclude] : [],
  );
  const index = selectGarmentIndex(garments);
  const required = requiredIds
    .map((id) => index.get(id))
    .filter((garment): garment is Garment => garment !== undefined);
  const requiredKey = required.map((garment) => garment.id).join('|');
  // "Style this piece" only when the link's piece is really there.
  const [startedFromPiece] = useState(() => params.mustInclude !== null && index.has(params.mustInclude));

  const context = useOutfitContext(date, occasion);
  const weather = useDayWeather(date);
  const picks = useOutfitSuggestions({ context, mustIncludeIds: required.map((garment) => garment.id) });

  // --- The outfits on screen, with the user's swaps ----------------------------------------------

  const scope = `${context.date}|${context.occasion}|${requiredKey}|${picks.round}|${picks.source}`;
  const [adjusted, setAdjusted] = useState<Adjustments>({ scope, byKey: {} });
  const adjustments = adjusted.scope === scope ? adjusted.byKey : {};
  const shown = picks.suggestions.map(
    (suggestion) => adjustments[suggestion.key] ?? shownFromSuggestion(suggestion),
  );

  const [sheet, setSheet] = useState<OpenSheet>(null);
  // Stays set while a sheet closes, so its content does not vanish on the way out.
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [swapPieceId, setSwapPieceId] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const active = shown.find((outfit) => outfit.baseKey === activeKey) ?? null;

  const open = (
    outfit: ShownOutfit,
    which: Exclude<OpenSheet, null>,
    pieceId: string | null = null,
  ): void => {
    setActiveKey(outfit.baseKey);
    setSwapPieceId(pieceId);
    setSheet(which);
  };

  const scrollToResults = (): void => {
    scrollRef.current?.scrollTo({
      y: Math.max(0, resultsTop.current - RESULTS_SCROLL_MARGIN),
      animated: true,
    });
  };

  // The AI stylist's outfits replace the cards above the button that asked for them.
  const source = picks.source;
  useEffect(() => {
    if (source !== 'ai') return;
    scrollRef.current?.scrollTo({
      y: Math.max(0, resultsTop.current - RESULTS_SCROLL_MARGIN),
      animated: true,
    });
  }, [source]);

  const showDifferent = (): void => {
    const result = picks.showDifferent();
    const message = SHOW_DIFFERENT_MESSAGES[result];
    if (message !== null) toast.show(message);
    if (result !== 'nothing_else') scrollToResults();
  };

  const applySwapTo = (outfit: ShownOutfit, swap: SwapSuggestion, replacement: Garment): void => {
    const previous = adjustments[outfit.baseKey] ?? null;
    const next = applySwap(outfit, swap, garments, context);
    setAdjusted({ scope, byKey: { ...adjustments, [outfit.baseKey]: next } });
    setSheet(null);
    toast.show({
      message: `${replacement.name} swapped in`,
      tone: 'success',
      action: {
        label: 'Undo',
        onPress: () =>
          setAdjusted((current) => {
            if (current.scope !== scope) return current;
            const byKey = { ...current.byKey };
            if (previous) byKey[outfit.baseKey] = previous;
            else delete byKey[outfit.baseKey];
            return { scope, byKey };
          }),
      },
    });
  };

  const editInBuilder = (outfit: ShownOutfit): void => {
    setSheet(null);
    setBuilderDraft({
      itemIds: outfit.itemIds,
      name: outfit.name,
      occasion: context.occasion,
      source: savedSourceOf(outfit),
      rationale: outfit.rationale,
    });
    router.push(
      routes.outfitBuilder({
        items: outfit.itemIds,
        date: context.date > today ? context.date : undefined,
      }),
    );
  };

  // --- Nothing to show ---------------------------------------------------------------------------

  const hasOutfits = shown.length > 0;
  const explanation = hasOutfits ? null : explainNoOutfits(picks.diagnosis, garments, required.length);
  const addAction: EmptyStateAction = {
    label: 'Add a piece',
    icon: 'add',
    onPress: addPiece,
    testID: 'generate-add-piece',
  };
  let emptyAction: EmptyStateAction = addAction;
  let emptySecondary: EmptyStateAction | undefined;
  if (explanation?.remedy === 'open_wardrobe') {
    emptyAction = {
      label: 'Open the wardrobe',
      onPress: () => router.push(routes.wardrobe('pieces')),
      testID: 'generate-open-wardrobe',
    };
    emptySecondary = addAction;
  } else if (explanation?.remedy === 'loosen' && required.length > 0) {
    emptyAction = {
      label: required.length === 1 ? 'Take the piece out' : 'Take the pieces out',
      onPress: () => setRequiredIds([]),
      testID: 'generate-clear-required',
    };
    emptySecondary = addAction;
  } else if (
    !garments.some((garment) => garment.source === 'demo') &&
    garments.every((garment) => garment.archived)
  ) {
    emptySecondary = {
      label: 'Try the sample wardrobe',
      onPress: sample.load,
      testID: 'generate-load-samples',
    };
  }

  const sky = weatherPhrase(context.weather);
  const dayLabel = formatDayRelative(context.date, today);
  const resultsTitle =
    picks.source === 'ai'
      ? `${formatOutfitCount(shown.length)} from the AI stylist`
      : `${formatOutfitCount(shown.length)} for ${occasionLabel(context.occasion).toLowerCase()}`;
  const hint = hasOutfits ? picks.diagnosis.hints[0] : undefined;

  return (
    <>
      <Screen
        scroll
        scrollRef={scrollRef}
        contentStyle={styles.content}
        header={
          <ScreenHeader
            title={startedFromPiece ? 'Style this piece' : 'Outfit ideas'}
            size="compact"
            onBack={goBack}
            closes
            testID="generate-header"
          />
        }
        testID="generate-screen"
      >
        <View style={styles.setup}>
          <View style={styles.field}>
            <Text variant="label">Day</Text>
            <DayPicker
              value={date}
              onChange={setDate}
              from={strip.from}
              days={strip.days}
              bleed="lg"
              testID="generate-day"
            />
            {weather ? (
              <WeatherSummary date={date} variant="inline" testID="generate-weather" />
            ) : (
              <WeatherSummary date={date} testID="generate-weather" />
            )}
          </View>
          <View style={styles.field}>
            <Text variant="label">Occasion</Text>
            <OccasionPicker
              value={occasion}
              onChange={setPickedOccasion}
              occasions={occasionOrder}
              bleed="lg"
              showHint
              testID="generate-occasion"
            />
          </View>
          <RequiredPieces
            garments={required}
            max={MAX_REQUIRED}
            onRemove={(id) => setRequiredIds((current) => current.filter((entry) => entry !== id))}
            onChoose={() => setPickerOpen(true)}
          />
        </View>

        <View
          onLayout={(event) => {
            resultsTop.current = event.nativeEvent.layout.y;
          }}
        >
          {explanation ? (
            <Card padding="none" testID="generate-empty">
              <EmptyState
                compact
                icon="shirt-outline"
                title={explanation.title}
                body={explanation.body}
                action={emptyAction}
                secondaryAction={emptySecondary}
                testID="generate-empty-state"
              />
            </Card>
          ) : (
            <Section
              title={resultsTitle}
              description={sky ? `${dayLabel} · ${sky}` : dayLabel}
              gap="lg"
              testID="generate-results"
            >
              {hint ? <Banner message={asSentence(hint)} testID="generate-hint" /> : null}
              <View style={styles.cards}>
                {shown.map((outfit, position) => (
                  <IdeaCard
                    key={outfit.baseKey}
                    outfit={outfit}
                    context={context}
                    onOpen={() => open(outfit, 'detail')}
                    onSwap={() => open(outfit, 'swap')}
                    onEdit={() => editInBuilder(outfit)}
                    testID={`generate-outfit-${position}`}
                  />
                ))}
              </View>
              <View style={styles.after}>
                <Button
                  label="Show different ones"
                  variant="secondary"
                  icon="shuffle-outline"
                  fullWidth
                  onPress={showDifferent}
                  testID="generate-show-different"
                />
                <AiSuggestionsPanel gate={ai} server={picks.server} testID="generate-ai" />
              </View>
            </Section>
          )}
        </View>
      </Screen>

      <GarmentPickerSheet
        visible={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onSubmit={(ids) => {
          setPickerOpen(false);
          setRequiredIds(ids);
        }}
        multiple
        max={MAX_REQUIRED}
        selectedIds={required.map((garment) => garment.id)}
        title="Build around"
        onAddGarment={() => {
          setPickerOpen(false);
          addPiece();
        }}
        testID="generate-picker"
      />
      <IdeaDetailSheet
        visible={sheet === 'detail'}
        onClose={() => setSheet(null)}
        outfit={active}
        context={context}
        onSwapPiece={(pieceId) => {
          if (active) open(active, 'swap', pieceId);
        }}
        onEdit={() => {
          if (active) editInBuilder(active);
        }}
        onWearEarlier={() => {
          if (active) open(active, 'wear');
        }}
      />
      <SwapSheet
        visible={sheet === 'swap'}
        onClose={() => setSheet(null)}
        outfit={active}
        context={context}
        initialPieceId={swapPieceId}
        onApply={(swap, _replaced, replacement) => {
          if (active) applySwapTo(active, swap, replacement);
        }}
        testID="generate-swap"
      />
      <WearDaySheet
        visible={sheet === 'wear'}
        onClose={() => setSheet(null)}
        itemIds={active?.itemIds ?? []}
        onConfirm={(day) => {
          setSheet(null);
          if (active) actions.wear(toActionable(active, context), { occasion: context.occasion, date: day });
        }}
        testID="generate-wear-day"
      />
      {/* One consent sheet for the screen: asking the AI stylist opens it when consent is what is missing. */}
      <AiConsentSheet {...ai.consentSheet} />
    </>
  );
}
