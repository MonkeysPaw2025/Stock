import { useState } from 'react';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { scoreOutfit, toProfileSummary } from '@/engine';
import {
  AiConsentSheet,
  AiNotice,
  ConnectedOutfitCard,
  contextForRequest,
  dayInSentence,
  DayPicker,
  FeatureLead,
  formatOutfitCount,
  formatPieceCount,
  GarmentPickerSheet,
  occasionLabel,
  OccasionPicker,
  OutfitActionBar,
  OutfitChooserSheet,
  PhotoSlot,
  ScoreBreakdown,
  ServerFailureNotice,
  SourceNote,
  useAiGate,
  useApiCall,
  useDefaultOccasion,
  useAddPiece,
  useGoBack,
  useOutfitContext,
  usePhotoUpload,
  useRouteParams,
  useToday,
  WeatherSummary,
} from '@/features/common';
import { api } from '@/services';
import type { DayKey } from '@/shared/domain';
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
  ListRow,
  Screen,
  ScreenHeader,
  SegmentedControl,
  Text,
} from '@/ui';
import type { SegmentOption } from '@/ui';

import {
  EMPTY_SELECTION,
  initialCheckMode,
  selectionFromOutfit,
  selectionFromPieces,
  selectionName,
} from './checkLogic';
import type { CheckMode, CheckSelection } from './checkLogic';
import { PhotoCheckResult } from './PhotoCheckResult';

const MODES: readonly SegmentOption<CheckMode>[] = [
  { value: 'photo', label: 'A photo', icon: 'camera-outline', testID: 'check-mode-photo' },
  { value: 'wardrobe', label: 'My wardrobe', icon: 'shirt-outline', testID: 'check-mode-wardrobe' },
];

/** Most pieces an outfit can hold. */
const MAX_PIECES = 10;

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    content: { gap: theme.spacing.xl, paddingTop: theme.spacing.xs },
    section: { gap: theme.spacing.lg },
    field: { gap: theme.spacing.sm },
    result: { gap: theme.spacing.lg },
    change: { flexDirection: 'row', gap: theme.spacing.sm },
    grow: { flex: 1, minWidth: 0 },
  }),
);

/** The occasion that was current when the screen opened leads the chips, so it is in view. */
const leadWith = (occasion: Occasion): readonly Occasion[] => [
  occasion,
  ...OCCASIONS.filter((entry) => entry !== occasion),
];

/**
 * "Is this outfit good?", two ways.
 *
 * A photo of what the user is wearing goes to the AI stylist and comes back with a score, a
 * verdict and what to change. A saved outfit, or any pieces from the wardrobe, is scored on the
 * device for a chosen occasion and day, with the engine's breakdown and notes. The second way
 * always works. Each result says which of the two produced it.
 */
export function CheckScreen() {
  const styles = useStyles();
  const params = useRouteParams('outfitCheck');
  const goBack = useGoBack('outfitCheck');
  const ai = useAiGate();
  const today = useToday();
  const addPiece = useAddPiece();
  const garments = useWardrobeStore((state) => state.garments);
  const outfits = useWardrobeStore((state) => state.outfits);
  const profile = useProfileStore((state) => state.profile);

  // The outfit a link named, as it was when the screen opened.
  const [linked] = useState(() =>
    params.outfitId ? (outfits.find((outfit) => outfit.id === params.outfitId) ?? null) : null,
  );
  const [linkBroken, setLinkBroken] = useState(params.outfitId !== null && linked === null);
  const [mode, setMode] = useState<CheckMode>(() =>
    initialCheckMode({ hasOutfitParam: params.outfitId !== null, aiReady: ai.ready }),
  );

  // --- From the wardrobe ------------------------------------------------------------------------

  const [selection, setSelection] = useState<CheckSelection>(() =>
    linked ? selectionFromOutfit(linked) : EMPTY_SELECTION,
  );
  const [date, setDate] = useState<DayKey>(today);
  const dayOccasion = useDefaultOccasion(date);
  // Until the user picks one, the occasion is the saved outfit's own, then the day's.
  const [pickedOccasion, setPickedOccasion] = useState<Occasion | null>(linked?.occasion ?? null);
  const occasion = pickedOccasion ?? dayOccasion;
  const [occasionOrder] = useState(() => leadWith(occasion));
  const context = useOutfitContext(date, occasion);
  const [sheet, setSheet] = useState<'outfits' | 'pieces' | null>(null);

  const items = pickGarments(selectGarmentIndex(garments), selection.itemIds);
  // A piece deleted while it was selected simply drops out of the check.
  const itemIds = items.map((garment) => garment.id);
  const score = items.length > 0 ? scoreOutfit(items, context, profile) : null;
  const name = selectionName(selection, items, outfits, context);
  const savedOutfit = selection.outfitId
    ? (outfits.find((outfit) => outfit.id === selection.outfitId) ?? null)
    : null;

  // --- From a photo -----------------------------------------------------------------------------

  const upload = usePhotoUpload();
  const todayOccasion = useDefaultOccasion(today);
  const [pickedPhotoOccasion, setPickedPhotoOccasion] = useState<Occasion | null>(null);
  const photoOccasion = pickedPhotoOccasion ?? todayOccasion;
  const [photoOccasionOrder] = useState(() => leadWith(photoOccasion));
  const photoContext = useOutfitContext(today, photoOccasion);
  const check = useApiCall(api.outfitCheck);
  const photoResult = check.status === 'done' ? check.data : null;

  const runCheck = (): void => {
    const photo = upload.photo;
    if (photo === null) return;
    ai.request(
      () =>
        void check.run({
          image: photo.payload,
          context: contextForRequest(photoContext),
          profile: toProfileSummary(profile),
        }),
    );
  };

  // --- What is on screen ------------------------------------------------------------------------

  let footer: ReactNode;
  if (mode === 'photo' && upload.photo !== null) {
    if (check.isRunning) {
      footer = (
        <Button label="Cancel" variant="secondary" fullWidth onPress={check.cancel} testID="check-cancel" />
      );
    } else if (photoResult) {
      footer = (
        <Button
          label="Check another photo"
          variant="secondary"
          icon="camera-outline"
          fullWidth
          onPress={upload.ask}
          testID="check-another"
        />
      );
    } else if (check.status === 'failed' && check.error.needsNewInput) {
      // The same photo would get the same answer: the way on is another photo.
      footer = (
        <Button
          label="Retake the photo"
          icon="camera-outline"
          fullWidth
          onPress={upload.ask}
          testID="check-retake"
        />
      );
    } else {
      footer = (
        <Button
          label="Check this outfit"
          icon="sparkles-outline"
          fullWidth
          disabled={upload.busy}
          onPress={runCheck}
          testID="check-run"
        />
      );
    }
  }

  const photoSection = (
    <View style={styles.section} testID="check-photo-section">
      {!ai.ready && upload.photo === null ? (
        <FeatureLead
          icon="scan-outline"
          title="A second opinion from a photo"
          body="The AI stylist looks at a photo of what you are wearing and gives a score, a verdict, what works and what to change first."
          testID="check-photo-lead"
        />
      ) : null}
      <AiNotice
        gate={ai}
        hostConsentSheet={false}
        fallback="A saved outfit, or pieces from your wardrobe, can still be checked on this device."
        testID="check-ai-notice"
      />
      {!ai.ready && upload.photo === null ? (
        <Button
          label="Check from my wardrobe instead"
          variant="secondary"
          icon="shirt-outline"
          fullWidth
          onPress={() => setMode('wardrobe')}
          testID="check-use-wardrobe"
        />
      ) : (
        <>
          <PhotoSlot
            upload={upload}
            title="A photo of what you are wearing"
            hint="Head to toe, in good light. A mirror photo works well."
            photoLabel="your outfit"
            height={photoResult ? 200 : 320}
            workingLabel={check.isRunning ? 'Looking at your outfit' : null}
            locked={check.isRunning || photoResult !== null}
            sheetTitle="Photo of your outfit"
            sheetDescription="Stand back far enough to show the whole outfit."
            onChanged={check.reset}
            testID="check-photo"
          />
          {upload.photo === null ? (
            <Text variant="caption" tone="muted" align="center" testID="check-photo-promise">
              You get a score, a verdict, what works and what to change first.
            </Text>
          ) : null}
          {upload.photo !== null && photoResult === null ? (
            <View style={styles.field}>
              <Text variant="label">What is it for</Text>
              <OccasionPicker
                value={photoOccasion}
                onChange={setPickedPhotoOccasion}
                occasions={photoOccasionOrder}
                bleed="lg"
                testID="check-photo-occasion"
              />
            </View>
          ) : null}
          {check.status === 'failed' ? (
            <ServerFailureNotice
              failure={check.error}
              onRetry={() => ai.request(() => void check.retry())}
              onNewPhoto={upload.ask}
              newPhotoLabel="Retake the photo"
              testID="check-failure"
            />
          ) : null}
          {photoResult ? (
            <PhotoCheckResult result={photoResult} occasion={check.request?.context?.occasion ?? null} />
          ) : null}
        </>
      )}
    </View>
  );

  const nothingToChoose = garments.length === 0;
  const wardrobeSection = (
    <View style={styles.section} testID="check-wardrobe-section">
      {linkBroken ? (
        <Banner
          tone="warning"
          message="That outfit is no longer saved. Choose another, or pick the pieces yourself."
          onDismiss={() => setLinkBroken(false)}
          testID="check-missing-outfit"
        />
      ) : null}

      {nothingToChoose ? (
        <Card padding="none">
          <EmptyState
            compact
            icon="shirt-outline"
            title="Nothing to check yet"
            body="Add what you own and any combination can be scored here."
            action={{ label: 'Add a piece', icon: 'add', onPress: addPiece, testID: 'check-add-piece' }}
            testID="check-empty"
          />
        </Card>
      ) : items.length === 0 ? (
        <Card padding="none" testID="check-choose">
          <ListRow
            title="A saved outfit"
            subtitle={outfits.length > 0 ? `${formatOutfitCount(outfits.length)} saved` : 'None saved yet'}
            icon="albums-outline"
            disabled={outfits.length === 0}
            onPress={() => setSheet('outfits')}
            testID="check-choose-outfit"
          />
          <Divider inset={50} />
          <ListRow
            title="Pieces from my wardrobe"
            subtitle="Pick what you have on, or plan to wear"
            icon="shirt-outline"
            onPress={() => setSheet('pieces')}
            testID="check-choose-pieces"
          />
        </Card>
      ) : (
        <View style={styles.field}>
          <ConnectedOutfitCard
            name={name}
            itemIds={itemIds}
            eyebrow={savedOutfit ? 'Saved outfit' : formatPieceCount(items.length)}
            favorite={savedOutfit?.favorite ?? false}
            layout="compact"
            testID="check-selection"
          />
          <View style={styles.change}>
            <Button
              label="Change pieces"
              size="sm"
              variant="secondary"
              onPress={() => setSheet('pieces')}
              style={styles.grow}
              testID="check-change-pieces"
            />
            <Button
              label="Saved outfits"
              size="sm"
              variant="secondary"
              disabled={outfits.length === 0}
              onPress={() => setSheet('outfits')}
              style={styles.grow}
              testID="check-change-outfit"
            />
          </View>
        </View>
      )}

      {nothingToChoose ? null : (
        <>
          <View style={styles.field}>
            <Text variant="label">Occasion</Text>
            <OccasionPicker
              value={occasion}
              onChange={setPickedOccasion}
              occasions={occasionOrder}
              bleed="lg"
              testID="check-occasion"
            />
          </View>
          <View style={styles.field}>
            <Text variant="label">Day</Text>
            <DayPicker value={date} onChange={setDate} bleed="lg" testID="check-day" />
            <WeatherSummary date={date} variant="inline" testID="check-weather" />
          </View>
        </>
      )}

      {!nothingToChoose && score === null ? (
        <Text variant="caption" tone="muted" align="center" testID="check-hint">
          Choose an outfit or some pieces and the score appears here.
        </Text>
      ) : null}

      {score ? (
        <Card padding="lg" testID="check-engine-result">
          <View style={styles.result}>
            <SourceNote
              source="device"
              label={`Scored on this device · ${occasionLabel(occasion).toLowerCase()}, ${dayInSentence(date, today)}`}
              testID="check-engine-source"
            />
            <ScoreBreakdown score={score} title={name} testID="check-score" />
            <Divider />
            <OutfitActionBar
              outfit={{
                id: savedOutfit?.id ?? null,
                name,
                itemIds,
                occasion,
                source: savedOutfit?.source ?? 'manual',
                rationale: savedOutfit?.rationale ?? null,
              }}
              occasion={occasion}
              date={date}
              testID="check-actions"
            />
          </View>
        </Card>
      ) : null}
    </View>
  );

  return (
    <>
      <Screen
        scroll
        contentStyle={styles.content}
        header={
          <ScreenHeader
            title="Outfit check"
            subtitle="Is this outfit good? A second look before you go."
            size="compact"
            onBack={goBack}
            closes
            testID="check-header"
          />
        }
        footer={footer}
        testID="check-screen"
      >
        <SegmentedControl
          options={MODES}
          value={mode}
          onChange={setMode}
          accessibilityLabel="What to check"
          testID="check-mode"
        />
        {mode === 'photo' ? photoSection : wardrobeSection}
      </Screen>

      <OutfitChooserSheet
        visible={sheet === 'outfits'}
        onClose={() => setSheet(null)}
        onChoose={(outfit) => {
          setSheet(null);
          setSelection(selectionFromOutfit(outfit));
          if (outfit.occasion) setPickedOccasion(outfit.occasion);
        }}
        title="Check a saved outfit"
        testID="check-outfits"
      />
      <GarmentPickerSheet
        visible={sheet === 'pieces'}
        onClose={() => setSheet(null)}
        onSubmit={(ids) => {
          setSheet(null);
          setSelection((current) => selectionFromPieces(ids, current, outfits));
        }}
        multiple
        max={MAX_PIECES}
        selectedIds={itemIds}
        title="What are you wearing"
        onAddGarment={() => {
          setSheet(null);
          addPiece();
        }}
        testID="check-pieces"
      />
      <AiConsentSheet {...ai.consentSheet} />
    </>
  );
}
