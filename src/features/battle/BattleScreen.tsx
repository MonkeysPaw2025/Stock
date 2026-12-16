import { useRouter } from 'expo-router';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { compareOutfits } from '@/engine';
import {
  AiConsentSheet,
  AiNotice,
  contextForRequest,
  dayInSentence,
  DayPicker,
  FeatureLead,
  occasionLabel,
  OccasionPicker,
  OutfitActionBar,
  OutfitChooserSheet,
  PhotoSlot,
  ServerFailureNotice,
  SourceNote,
  useAiGate,
  useApiCall,
  useDefaultOccasion,
  useGoBack,
  useOutfitContext,
  usePhotoUpload,
  useRouteParams,
  useToday,
  WeatherSummary,
} from '@/features/common';
import { routes } from '@/routes';
import { api } from '@/services';
import type { DayKey, Outfit } from '@/shared/domain';
import { OCCASIONS } from '@/shared/taxonomy';
import type { Occasion } from '@/shared/taxonomy';
import { pickGarments, selectGarmentIndex, useProfileStore, useWardrobeStore } from '@/state';
import { createThemedStyles } from '@/theme';
import {
  Banner,
  Button,
  Card,
  Divider,
  EmptyState,
  Screen,
  ScreenHeader,
  ScoreRing,
  SegmentedControl,
  Text,
} from '@/ui';
import type { SegmentOption } from '@/ui';

import {
  battleHeadline,
  initialBattleMode,
  marginLine,
  photoWinner,
  resolveSlots,
  runnerUpLine,
  withSlot,
} from './battleLogic';
import type { BattleMode, BattleSide, BattleSlots } from './battleLogic';
import { OutfitSlot } from './OutfitSlot';

const MODES: readonly SegmentOption<BattleMode>[] = [
  { value: 'saved', label: 'Saved outfits', icon: 'albums-outline', testID: 'battle-mode-saved' },
  { value: 'photos', label: 'Two photos', icon: 'camera-outline', testID: 'battle-mode-photos' },
];

const PHOTO_HEIGHT = 228;

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    content: { gap: theme.spacing.xl, paddingTop: theme.spacing.xs },
    section: { gap: theme.spacing.lg },
    field: { gap: theme.spacing.sm },
    corners: { flexDirection: 'row', alignItems: 'flex-start', gap: theme.spacing.md },
    corner: { flex: 1, minWidth: 0 },
    result: { gap: theme.spacing.lg },
    words: { gap: theme.spacing.xs },
    scores: { flexDirection: 'row', alignItems: 'flex-start', gap: theme.spacing.md },
    score: { flex: 1, minWidth: 0, alignItems: 'center', gap: theme.spacing.sm },
    versus: { height: 72, justifyContent: 'center' },
    block: { gap: theme.spacing.xs },
    next: { gap: theme.spacing.md },
  }),
);

const leadWith = (occasion: Occasion): readonly Occasion[] => [
  occasion,
  ...OCCASIONS.filter((entry) => entry !== occasion),
];

/**
 * Two outfits, one winner, and the reason.
 *
 * Two saved outfits are compared on the device for a chosen occasion and day: both scores, the
 * winner or a tie, what decided it, and the next step for the winner (wear it, plan it). Two
 * photos are compared by the AI stylist. The saved battle always works; each result says who
 * judged it.
 */
export function BattleScreen() {
  const styles = useStyles();
  const router = useRouter();
  const params = useRouteParams('battle');
  const goBack = useGoBack('battle');
  const ai = useAiGate();
  const today = useToday();
  const garments = useWardrobeStore((state) => state.garments);
  const outfits = useWardrobeStore((state) => state.outfits);
  const profile = useProfileStore((state) => state.profile);

  const [start] = useState(() => resolveSlots(params.a, params.b, outfits));
  const [linkBroken, setLinkBroken] = useState(start.missing);
  const [mode, setMode] = useState<BattleMode>(() =>
    initialBattleMode({
      hasParams: params.a !== null || params.b !== null,
      savedCount: outfits.length,
      aiReady: ai.ready,
    }),
  );

  // --- Saved outfits ----------------------------------------------------------------------------

  const [slots, setSlots] = useState<BattleSlots>(start.slots);
  const [choosing, setChoosing] = useState<BattleSide | null>(null);
  const [date, setDate] = useState<DayKey>(today);
  const dayOccasion = useDefaultOccasion(date);
  const [pickedOccasion, setPickedOccasion] = useState<Occasion | null>(null);
  const occasion = pickedOccasion ?? dayOccasion;
  const [occasionOrder] = useState(() => leadWith(occasion));
  const context = useOutfitContext(date, occasion);

  // An outfit deleted while the screen is open simply leaves its corner.
  const outfitA = slots.a ? (outfits.find((outfit) => outfit.id === slots.a) ?? null) : null;
  const outfitB = slots.b ? (outfits.find((outfit) => outfit.id === slots.b) ?? null) : null;
  const index = selectGarmentIndex(garments);
  const comparison =
    outfitA && outfitB
      ? compareOutfits(
          pickGarments(index, outfitA.itemIds),
          pickGarments(index, outfitB.itemIds),
          context,
          profile,
        )
      : null;

  // --- Two photos -------------------------------------------------------------------------------

  const photoA = usePhotoUpload();
  const photoB = usePhotoUpload();
  const todayOccasion = useDefaultOccasion(today);
  const [pickedPhotoOccasion, setPickedPhotoOccasion] = useState<Occasion | null>(null);
  const photoOccasion = pickedPhotoOccasion ?? todayOccasion;
  const [photoOccasionOrder] = useState(() => leadWith(photoOccasion));
  const photoContext = useOutfitContext(today, photoOccasion);
  const battle = useApiCall(api.outfitBattle);
  const photoResult = battle.status === 'done' ? battle.data : null;
  const photoVictor = photoResult ? photoWinner(photoResult) : null;
  const anyPhoto = photoA.photo !== null || photoB.photo !== null;
  const bothPhotos = photoA.photo !== null && photoB.photo !== null;

  const runBattle = (): void => {
    const a = photoA.photo;
    const b = photoB.photo;
    if (a === null || b === null) return;
    ai.request(
      () =>
        void battle.run({ imageA: a.payload, imageB: b.payload, context: contextForRequest(photoContext) }),
    );
  };

  const startOver = (): void => {
    battle.reset();
    photoA.clear();
    photoB.clear();
  };

  // --- What is on screen ------------------------------------------------------------------------

  let footer: ReactNode;
  if (mode === 'photos' && anyPhoto) {
    if (battle.isRunning) {
      footer = (
        <Button label="Cancel" variant="secondary" fullWidth onPress={battle.cancel} testID="battle-cancel" />
      );
    } else if (photoResult) {
      footer = (
        <Button
          label="Compare two others"
          variant="secondary"
          icon="camera-outline"
          fullWidth
          onPress={startOver}
          testID="battle-another"
        />
      );
    } else if (battle.status === 'failed' && battle.error.needsNewInput) {
      // The same photos would get the same answer: the way on is other photos.
      footer = (
        <Button
          label="Choose other photos"
          icon="camera-outline"
          fullWidth
          onPress={startOver}
          testID="battle-restart"
        />
      );
    } else {
      footer = (
        <Button
          label={bothPhotos ? 'Pick the winner' : 'Add both photos to compare'}
          icon="sparkles-outline"
          fullWidth
          disabled={!bothPhotos || photoA.busy || photoB.busy}
          onPress={runBattle}
          testID="battle-run"
        />
      );
    }
  }

  const winnerOutfit: Outfit | null =
    comparison === null || comparison.winner === 'tie' ? null : comparison.winner === 'a' ? outfitA : outfitB;
  const loserOutfit: Outfit | null =
    comparison === null || comparison.winner === 'tie' ? null : comparison.winner === 'a' ? outfitB : outfitA;

  const savedSection =
    outfits.length < 2 ? (
      <Card padding="none" testID="battle-empty">
        <EmptyState
          compact
          icon="albums-outline"
          title="A battle needs two saved outfits"
          body={
            outfits.length === 0
              ? 'Save a couple of outfits and they can go head to head here.'
              : 'You have one so far. Save another and they can go head to head.'
          }
          action={{
            label: 'Get outfit ideas',
            onPress: () => router.push(routes.outfitGenerate()),
            testID: 'battle-get-ideas',
          }}
          secondaryAction={{
            label: 'Build by hand',
            onPress: () => router.push(routes.outfitBuilder()),
            testID: 'battle-build',
          }}
          testID="battle-empty-state"
        />
      </Card>
    ) : (
      <View style={styles.section} testID="battle-saved-section">
        {linkBroken ? (
          <Banner
            tone="warning"
            message="One of those outfits is no longer saved. Choose another for its corner."
            onDismiss={() => setLinkBroken(false)}
            testID="battle-missing-outfit"
          />
        ) : null}
        <View style={styles.corners}>
          <OutfitSlot
            tag="A"
            outfit={outfitA}
            winner={comparison?.winner === 'a'}
            onPress={() => setChoosing('a')}
            testID="battle-slot-a"
          />
          <OutfitSlot
            tag="B"
            outfit={outfitB}
            winner={comparison?.winner === 'b'}
            onPress={() => setChoosing('b')}
            testID="battle-slot-b"
          />
        </View>

        <View style={styles.field}>
          <Text variant="label">Occasion</Text>
          <OccasionPicker
            value={occasion}
            onChange={setPickedOccasion}
            occasions={occasionOrder}
            bleed="lg"
            testID="battle-occasion"
          />
        </View>
        <View style={styles.field}>
          <Text variant="label">Day</Text>
          <DayPicker value={date} onChange={setDate} bleed="lg" testID="battle-day" />
          <WeatherSummary date={date} variant="inline" testID="battle-weather" />
        </View>

        {comparison && outfitA && outfitB ? (
          <Card padding="lg" testID="battle-result">
            <View style={styles.result}>
              <View style={styles.words}>
                <SourceNote
                  source="device"
                  label={`Compared on this device · ${occasionLabel(occasion).toLowerCase()}, ${dayInSentence(date, today)}`}
                  testID="battle-result-source"
                />
                <Text variant="title" accessibilityRole="header" aria-level={2} testID="battle-headline">
                  {battleHeadline(comparison.winner, outfitA.name, outfitB.name)}
                </Text>
                <Text variant="body" tone="muted" testID="battle-margin">
                  {marginLine(comparison.winner, comparison.scoreA.total, comparison.scoreB.total)}
                </Text>
              </View>

              <View style={styles.scores}>
                <View style={styles.score}>
                  <ScoreRing
                    score={comparison.scoreA.total}
                    verdict={comparison.scoreA.verdict}
                    size={72}
                    testID="battle-score-a"
                  />
                  <Text variant="label" align="center" numberOfLines={2}>
                    A · {outfitA.name}
                  </Text>
                </View>
                <View style={styles.versus}>
                  <Text variant="overline" tone="faint">
                    VS
                  </Text>
                </View>
                <View style={styles.score}>
                  <ScoreRing
                    score={comparison.scoreB.total}
                    verdict={comparison.scoreB.verdict}
                    size={72}
                    testID="battle-score-b"
                  />
                  <Text variant="label" align="center" numberOfLines={2}>
                    B · {outfitB.name}
                  </Text>
                </View>
              </View>

              <View style={styles.block}>
                <Text variant="overline" tone="muted">
                  What decided it
                </Text>
                <Text variant="body" testID="battle-deciding">
                  {comparison.deciding}
                </Text>
                {loserOutfit ? (
                  <Text variant="caption" tone="muted" testID="battle-runner-up">
                    {runnerUpLine(
                      loserOutfit.name,
                      comparison.winner === 'a' ? comparison.scoreB.verdict : comparison.scoreA.verdict,
                    )}
                  </Text>
                ) : null}
              </View>

              <Divider />
              {winnerOutfit ? (
                <View style={styles.next}>
                  <Text variant="label">Go with {winnerOutfit.name}</Text>
                  <OutfitActionBar
                    outfit={winnerOutfit}
                    occasion={occasion}
                    date={date}
                    hideSave
                    testID="battle-winner-actions"
                  />
                </View>
              ) : (
                <View style={styles.next}>
                  <Text variant="label">{outfitA.name}</Text>
                  <OutfitActionBar
                    outfit={outfitA}
                    occasion={occasion}
                    date={date}
                    hideSave
                    testID="battle-a-actions"
                  />
                  <Text variant="label">{outfitB.name}</Text>
                  <OutfitActionBar
                    outfit={outfitB}
                    occasion={occasion}
                    date={date}
                    hideSave
                    testID="battle-b-actions"
                  />
                </View>
              )}
            </View>
          </Card>
        ) : (
          <Text variant="caption" tone="muted" align="center" testID="battle-hint">
            Choose two outfits and the result appears here.
          </Text>
        )}
      </View>
    );

  const photoSection = (
    <View style={styles.section} testID="battle-photo-section">
      {!ai.ready && !anyPhoto ? (
        <FeatureLead
          icon="git-compare-outline"
          title="Two photos, one winner"
          body="The AI stylist compares two photos of outfits, scores both and says what decided it."
          testID="battle-photo-lead"
        />
      ) : null}
      <AiNotice
        gate={ai}
        hostConsentSheet={false}
        fallback="Saved outfits can still be compared on this device."
        testID="battle-ai-notice"
      />
      {!ai.ready && !anyPhoto ? (
        <Button
          label="Compare saved outfits instead"
          variant="secondary"
          icon="albums-outline"
          fullWidth
          onPress={() => setMode('saved')}
          testID="battle-use-saved"
        />
      ) : (
        <>
          <View style={styles.corners}>
            <View style={styles.corner}>
              <PhotoSlot
                upload={photoA}
                title="First outfit"
                photoLabel="the first outfit"
                height={PHOTO_HEIGHT}
                tag="A"
                winnerTag={photoVictor === 'a' ? 'Winner' : null}
                workingLabel={battle.isRunning ? 'Comparing' : null}
                locked={battle.isRunning || photoResult !== null}
                compact
                sheetTitle="Photo of the first outfit"
                sheetDescription="Show the whole outfit, head to toe."
                onChanged={battle.reset}
                testID="battle-photo-a"
              />
            </View>
            <View style={styles.corner}>
              <PhotoSlot
                upload={photoB}
                title="Second outfit"
                photoLabel="the second outfit"
                height={PHOTO_HEIGHT}
                tag="B"
                winnerTag={photoVictor === 'b' ? 'Winner' : null}
                workingLabel={battle.isRunning ? 'Comparing' : null}
                locked={battle.isRunning || photoResult !== null}
                compact
                sheetTitle="Photo of the second outfit"
                sheetDescription="Show the whole outfit, head to toe."
                onChanged={battle.reset}
                testID="battle-photo-b"
              />
            </View>
          </View>

          {anyPhoto ? null : (
            <Text variant="caption" tone="muted" align="center" testID="battle-photo-promise">
              You get a score for each, the winner, and what decided it.
            </Text>
          )}
          {anyPhoto && photoResult === null ? (
            <View style={styles.field}>
              <Text variant="label">What are they for</Text>
              <OccasionPicker
                value={photoOccasion}
                onChange={setPickedPhotoOccasion}
                occasions={photoOccasionOrder}
                bleed="lg"
                testID="battle-photo-occasion"
              />
            </View>
          ) : null}

          {battle.status === 'failed' ? (
            <ServerFailureNotice
              failure={battle.error}
              onRetry={() => ai.request(() => void battle.retry())}
              onNewPhoto={startOver}
              newPhotoLabel="Choose other photos"
              testID="battle-failure"
            />
          ) : null}

          {photoResult ? (
            <Card padding="lg" testID="battle-ai-result">
              <View style={styles.result}>
                <View style={styles.words}>
                  <SourceNote
                    source="ai"
                    label={`From the AI stylist · for ${occasionLabel(battle.request?.context?.occasion ?? photoOccasion).toLowerCase()}`}
                    testID="battle-ai-source"
                  />
                  <Text variant="title" accessibilityRole="header" aria-level={2} testID="battle-ai-headline">
                    {photoResult.headline}
                  </Text>
                </View>

                <View style={styles.scores}>
                  <View style={styles.score}>
                    <ScoreRing
                      score={photoResult.scoreA}
                      size={72}
                      accessibilityLabel={`The AI stylist's score for A: ${Math.round(photoResult.scoreA)} out of 100`}
                      testID="battle-ai-score-a"
                    />
                    <Text variant="label" align="center">
                      A
                    </Text>
                  </View>
                  <View style={styles.versus}>
                    <Text variant="overline" tone="faint">
                      VS
                    </Text>
                  </View>
                  <View style={styles.score}>
                    <ScoreRing
                      score={photoResult.scoreB}
                      size={72}
                      accessibilityLabel={`The AI stylist's score for B: ${Math.round(photoResult.scoreB)} out of 100`}
                      testID="battle-ai-score-b"
                    />
                    <Text variant="label" align="center">
                      B
                    </Text>
                  </View>
                </View>

                <View style={styles.block}>
                  <Text variant="overline" tone="muted">
                    What decided it
                  </Text>
                  <Text variant="body" testID="battle-ai-deciding">
                    {photoResult.deciding}
                  </Text>
                </View>
                <Divider />
                <View style={styles.block}>
                  <Text variant="overline" tone="muted">
                    Outfit A
                  </Text>
                  <Text variant="body" testID="battle-ai-comment-a">
                    {photoResult.commentA}
                  </Text>
                </View>
                <View style={styles.block}>
                  <Text variant="overline" tone="muted">
                    Outfit B
                  </Text>
                  <Text variant="body" testID="battle-ai-comment-b">
                    {photoResult.commentB}
                  </Text>
                </View>
              </View>
            </Card>
          ) : null}
        </>
      )}
    </View>
  );

  return (
    <>
      <Screen
        scroll
        contentStyle={styles.content}
        header={
          <ScreenHeader
            title="Outfit battle"
            subtitle="Two outfits, one winner, and the reason."
            size="compact"
            onBack={goBack}
            closes
            testID="battle-header"
          />
        }
        footer={footer}
        testID="battle-screen"
      >
        <SegmentedControl
          options={MODES}
          value={mode}
          onChange={setMode}
          accessibilityLabel="What to compare"
          testID="battle-mode"
        />
        {mode === 'saved' ? savedSection : photoSection}
      </Screen>

      <OutfitChooserSheet
        visible={choosing !== null}
        onClose={() => setChoosing(null)}
        onChoose={(outfit) => {
          if (choosing !== null) setSlots((current) => withSlot(current, choosing, outfit.id));
          setChoosing(null);
        }}
        excludeIds={choosing === 'a' ? (slots.b ? [slots.b] : []) : slots.a ? [slots.a] : []}
        title={choosing === 'b' ? 'Outfit B' : 'Outfit A'}
        onCreate={() => {
          setChoosing(null);
          router.push(routes.outfitGenerate());
        }}
        testID="battle-outfits"
      />
      <AiConsentSheet {...ai.consentSheet} />
    </>
  );
}
