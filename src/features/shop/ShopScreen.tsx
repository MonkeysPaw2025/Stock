import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import type { ScrollViewInstance } from 'react-native';

import { evaluatePurchase, toGarmentSummaries, toProfileSummary } from '@/engine';
import {
  AiConsentSheet,
  AiNotice,
  emptyGarmentForm,
  FeatureLead,
  formatPieceCount,
  GarmentForm,
  garmentFormFromAttributes,
  itemLimitLabel,
  PhotoSlot,
  ServerFailureNotice,
  useAiGate,
  useApiCall,
  useEntitlements,
  useGarmentForm,
  useGoBack,
  usePhotoUpload,
  useToday,
} from '@/features/common';
import { routes } from '@/routes';
import { api, deleteImage, haptic, saveImage } from '@/services';
import { isStoreValidationError, useProfileStore, useWardrobeStore } from '@/state';
import { createThemedStyles } from '@/theme';
import { Banner, Button, Row, Screen, ScreenHeader, SegmentedControl, Text, useToast } from '@/ui';
import type { SegmentOption } from '@/ui';

import { AdviceView } from './AdviceView';
import { adviceFromEvaluation, adviceFromServer, candidateKey, initialShopMode } from './shopLogic';
import type { ShopAdvice, ShopMode } from './shopLogic';

const MODES: readonly SegmentOption<ShopMode>[] = [
  { value: 'photo', label: 'A photo', icon: 'camera-outline', testID: 'shop-mode-photo' },
  { value: 'describe', label: 'Describe it', icon: 'create-outline', testID: 'shop-mode-describe' },
];

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    content: { gap: theme.spacing.xl, paddingTop: theme.spacing.xs },
    section: { gap: theme.spacing.lg },
    footer: { gap: theme.spacing.sm },
    grow: { flex: 1, minWidth: 0 },
  }),
);

/**
 * "Should I buy this": advice on a piece the user is thinking of buying, judged against what
 * they already own.
 *
 * Described with the attributes form, the piece is judged on the device: buy, think it over or
 * skip, with the reasons, the new outfits it would make, what it pairs with and what it would
 * duplicate. Photographed, it is identified and judged by the AI stylist; what the stylist read
 * from the photo can be corrected and judged again on the device. If the user buys it, one tap
 * adds it to the wardrobe, within the free plan's limit.
 */
export function ShopScreen() {
  const styles = useStyles();
  const router = useRouter();
  const toast = useToast();
  const goBack = useGoBack('shop');
  const ai = useAiGate();
  const today = useToday();
  const entitlements = useEntitlements();
  const garments = useWardrobeStore((state) => state.garments);
  const profile = useProfileStore((state) => state.profile);
  const scrollRef = useRef<ScrollViewInstance>(null);

  const [mode, setMode] = useState<ShopMode>(() => initialShopMode({ aiReady: ai.ready }));

  // --- Described ---------------------------------------------------------------------------------

  const form = useGarmentForm(() => emptyGarmentForm({ fit: profile.fitPreference }), {
    attributesOnly: true,
  });
  const [deviceAdvice, setDeviceAdvice] = useState<ShopAdvice | null>(null);
  /** The form holds what the AI stylist read from the photo, so the photo still belongs to the piece. */
  const [formFromPhoto, setFormFromPhoto] = useState(false);

  // --- Photographed ------------------------------------------------------------------------------

  const upload = usePhotoUpload();
  const advise = useApiCall(api.shopAdvice);
  const aiAdvice = advise.status === 'done' ? adviceFromServer(advise.data, garments) : null;

  // --- Bought ------------------------------------------------------------------------------------

  const [added, setAdded] = useState<{ key: string; garmentId: string } | null>(null);
  const [adding, setAdding] = useState(false);

  const toTop = (): void => scrollRef.current?.scrollTo({ y: 0, animated: false });

  const judge = (): void => {
    const result = form.validate();
    if (!result.ok) {
      // The form opens the group that holds the problem; the first fields are at the top.
      toTop();
      toast.show({ message: 'Fix what is marked in the form.', tone: 'danger' });
      return;
    }
    const wardrobe = useWardrobeStore.getState();
    const evaluation = evaluatePurchase({
      candidate: result.attributes,
      garments: wardrobe.garments,
      profile,
      wearLogs: wardrobe.wearLogs,
      today,
    });
    setDeviceAdvice(adviceFromEvaluation(result.attributes, evaluation, wardrobe.garments));
    toTop();
  };

  const askStylist = (): void => {
    const photo = upload.photo;
    if (photo === null) return;
    ai.request(() => {
      const wardrobe = useWardrobeStore.getState();
      void advise
        .run({
          image: photo.payload,
          garments: toGarmentSummaries(wardrobe.garments, wardrobe.wearLogs, today),
          profile: toProfileSummary(profile),
        })
        .then((answer) => (answer ? toTop() : undefined));
    });
  };

  /** Takes what the AI stylist read from the photo into the form, to be corrected and judged on the device. */
  const correctAiReading = (advice: ShopAdvice): void => {
    form.setValue(garmentFormFromAttributes(advice.candidate));
    setFormFromPhoto(true);
    setDeviceAdvice(null);
    setMode('describe');
    toTop();
  };

  const describeAnother = (): void => {
    form.setValue(emptyGarmentForm({ fit: profile.fitPreference }));
    setFormFromPhoto(false);
    setDeviceAdvice(null);
    toTop();
  };

  const addToWardrobe = async (advice: ShopAdvice, photoUri: string | null): Promise<void> => {
    if (adding || !entitlements.requireRoomFor(1)) return;
    setAdding(true);
    let imageRef: string | null = null;
    let photoLost = false;
    if (photoUri !== null) {
      try {
        imageRef = await saveImage({ uri: photoUri });
      } catch {
        // The piece is still worth adding; it gets a drawn picture instead.
        photoLost = true;
      }
    }
    try {
      const garment = useWardrobeStore.getState().addGarment({
        ...advice.candidate,
        imageRef,
        purchasedOn: today,
        source: imageRef ? 'photo' : 'manual',
      });
      setAdded({ key: candidateKey(advice.candidate), garmentId: garment.id });
      haptic('success', useProfileStore.getState().settings.haptics);
      toast.show({
        message: photoLost
          ? `${garment.name} added, without its photo`
          : `${garment.name} added to your wardrobe`,
        tone: 'success',
        action: {
          label: 'Undo',
          onPress: () => {
            const orphan = useWardrobeStore.getState().removeGarment(garment.id);
            if (orphan) void deleteImage(orphan).catch(() => undefined);
            setAdded((current) => (current?.garmentId === garment.id ? null : current));
          },
        },
      });
    } catch (error) {
      if (imageRef) void deleteImage(imageRef).catch(() => undefined);
      toast.show({
        message: isStoreValidationError(error) ? error.message : 'That piece could not be added.',
        tone: 'danger',
      });
    } finally {
      setAdding(false);
    }
  };

  // --- What is on screen ------------------------------------------------------------------------

  const advice = mode === 'describe' ? deviceAdvice : aiAdvice;
  const advicePhoto = upload.photo !== null && (mode === 'photo' || formFromPhoto) ? upload.photo.uri : null;
  const addedPiece =
    advice !== null && added !== null && added.key === candidateKey(advice.candidate)
      ? (garments.find((garment) => garment.id === added.garmentId) ?? null)
      : null;
  const planFull = !entitlements.items.canAdd;

  let footer: ReactNode;
  if (advice !== null) {
    footer = (
      <View style={styles.footer}>
        <Text variant="caption" tone="muted" align="center" testID="shop-add-note">
          {addedPiece
            ? `${addedPiece.name} is in your wardrobe.`
            : planFull
              ? `Your free plan is full (${itemLimitLabel(entitlements.items) ?? 'no room left'}). Adding it needs Pro.`
              : 'Bought it? One tap adds it to your wardrobe.'}
        </Text>
        <Row gap="sm">
          <Button
            label={mode === 'photo' ? 'Another photo' : 'Another piece'}
            variant="secondary"
            onPress={mode === 'photo' ? upload.ask : describeAnother}
            style={styles.grow}
            testID="shop-another"
          />
          {addedPiece ? (
            <Button
              label="Open it"
              variant="secondary"
              icon="checkmark"
              onPress={() => router.push(routes.garment(addedPiece.id))}
              style={styles.grow}
              testID="shop-open-added"
            />
          ) : (
            <Button
              // With the free plan full, the same tap leads to Pro instead, and the label says so.
              label={planFull ? 'See Pro' : 'I bought it'}
              icon={planFull ? undefined : 'add'}
              loading={adding}
              onPress={() => void addToWardrobe(advice, advicePhoto)}
              style={styles.grow}
              testID="shop-add"
            />
          )}
        </Row>
      </View>
    );
  } else if (mode === 'describe') {
    footer = <Button label="Should I buy it" fullWidth onPress={judge} testID="shop-judge" />;
  } else if (upload.photo !== null) {
    footer = advise.isRunning ? (
      <Button label="Cancel" variant="secondary" fullWidth onPress={advise.cancel} testID="shop-cancel" />
    ) : advise.status === 'failed' && advise.error.needsNewInput ? (
      // The same photo would get the same answer: the way on is another photo.
      <Button
        label="Choose another photo"
        icon="camera-outline"
        fullWidth
        onPress={upload.ask}
        testID="shop-rephoto"
      />
    ) : (
      <Button
        label="Ask the AI stylist"
        icon="sparkles-outline"
        fullWidth
        disabled={upload.busy}
        onPress={askStylist}
        testID="shop-ask"
      />
    );
  }

  const adviceView = advice ? (
    <AdviceView
      advice={advice}
      photoUri={advicePhoto}
      wardrobeSize={garments.filter((garment) => !garment.archived).length}
      onCorrect={() => (advice.source === 'ai' ? correctAiReading(advice) : setDeviceAdvice(null))}
      onOpenPiece={(garment) => router.push(routes.garment(garment.id))}
    />
  ) : null;

  const describeSection = adviceView ?? (
    <View style={styles.section} testID="shop-form">
      {formFromPhoto ? (
        <Banner
          message="Filled in from your photo. Correct anything that is off, then have it judged on this device."
          testID="shop-from-photo"
        />
      ) : (
        <Text variant="body" tone="muted" testID="shop-intro">
          {garments.length > 0
            ? `Describe the piece you are looking at. It is judged against the ${formatPieceCount(garments.filter((garment) => !garment.archived).length)} in your wardrobe.`
            : 'Describe the piece you are looking at. With an empty wardrobe there is little to judge it against yet.'}
        </Text>
      )}
      <GarmentForm {...form.props} showExtras={false} bleed="lg" testID="shop-piece" />
    </View>
  );

  const photoSection = (
    <View style={styles.section} testID="shop-photo-section">
      {!ai.ready && upload.photo === null && advice === null ? (
        <FeatureLead
          icon="pricetag-outline"
          title="Advice from a photo"
          body="The AI stylist works out what the piece is from a photo and says whether it earns a place next to what you own."
          testID="shop-photo-lead"
        />
      ) : null}
      <AiNotice
        gate={ai}
        hostConsentSheet={false}
        fallback="Describing the piece still gets it judged on this device."
        testID="shop-ai-notice"
      />
      {adviceView}
      {advice === null && !ai.ready && upload.photo === null ? (
        <Button
          label="Describe it instead"
          variant="secondary"
          icon="create-outline"
          fullWidth
          onPress={() => setMode('describe')}
          testID="shop-use-form"
        />
      ) : (
        <>
          {/* Once the advice is on screen it shows the photo itself; the slot stays for "another photo". */}
          <PhotoSlot
            upload={upload}
            frame={advice === null}
            title="A photo of the piece"
            hint="On a hanger, a shelf or a screen. One piece, in full."
            photoLabel="the piece you are thinking of buying"
            height={320}
            icon="pricetag-outline"
            workingLabel={advise.isRunning ? 'Looking at it next to your wardrobe' : null}
            locked={advise.isRunning}
            sheetTitle="Photo of the piece"
            sheetDescription="One piece, in full, with nothing covering it."
            onChanged={() => {
              advise.reset();
              setFormFromPhoto(false);
              toTop();
            }}
            testID="shop-photo"
          />
          {advice === null && upload.photo === null ? (
            <Text variant="caption" tone="muted" align="center" testID="shop-photo-promise">
              You get a verdict, the reasons, and the pieces you own that it goes with.
            </Text>
          ) : null}
          {advise.status === 'failed' ? (
            <ServerFailureNotice
              failure={advise.error}
              onRetry={() => ai.request(() => void advise.retry())}
              onNewPhoto={upload.ask}
              testID="shop-failure"
            />
          ) : null}
        </>
      )}
    </View>
  );

  return (
    <>
      <Screen
        scroll
        scrollRef={scrollRef}
        contentStyle={styles.content}
        header={
          <ScreenHeader
            title="Should I buy this"
            subtitle="Advice on a piece, judged against what you already own."
            size="compact"
            onBack={goBack}
            closes
            testID="shop-header"
          />
        }
        footer={footer}
        testID="shop-screen"
      >
        <SegmentedControl
          options={MODES}
          value={mode}
          onChange={setMode}
          accessibilityLabel="How to show the piece"
          testID="shop-mode"
        />
        {mode === 'describe' ? describeSection : photoSection}
      </Screen>
      <AiConsentSheet {...ai.consentSheet} />
    </>
  );
}
