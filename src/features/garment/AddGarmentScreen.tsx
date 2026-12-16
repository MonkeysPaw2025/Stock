import { usePreventRemove, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import type { ScrollViewInstance } from 'react-native';

import {
  AiNotice,
  BILLING_NOTE,
  PhotoProblemNotice,
  PhotoSourceSheet,
  useEntitlements,
  useGoBack,
  useToday,
} from '@/features/common';
import type { GarmentNewSource, PhotoSource } from '@/features/common';
import { routes } from '@/routes';
import { createThemedStyles } from '@/theme';
import {
  Banner,
  Button,
  Card,
  Divider,
  EmptyState,
  Icon,
  ListRow,
  Screen,
  ScreenHeader,
  Spinner,
  Stack,
  Text,
  useConfirm,
  useToast,
} from '@/ui';

import {
  canCutOut,
  isChoosingSource,
  isCuttingOut,
  isPristine,
  isReading,
  limitNotice,
  photosReadableLater,
  readingProgress,
  reviewTitle,
  savedMessage,
  saveLabel,
} from './addFlow';
import { DraftCard } from './DraftCard';
import { PhotoCard } from './PhotoCard';
import { useAddFlow } from './useAddFlow';

/** Props for {@link AddGarmentScreen}. */
export interface AddGarmentScreenProps {
  /** From the route: where the piece comes from, when the caller already knows. */
  source: GarmentNewSource | null;
}

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    content: { paddingTop: theme.spacing.sm },
    sources: { paddingVertical: theme.spacing.xs },
    aside: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: theme.spacing.md,
      paddingHorizontal: theme.spacing.xs,
    },
    asideIcon: { paddingTop: 1 },
    asideText: { flex: 1, minWidth: 0 },
    footer: { gap: theme.spacing.md },
    footerNote: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: theme.spacing.sm,
    },
    listTools: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: theme.spacing.sm },
  }),
);

/** What the server would add here, appended to the notice that says why it is not in use. */
const AI_FALLBACK = 'The AI reads each photo and fills in the details. Without it you add them by hand.';

/**
 * Whether the system photo picker can be opened without a tap. Native pickers can. A browser only
 * opens a file picker while the page still holds the user's gesture, which it does right after a
 * tap that led here and does not after a reload or a typed address.
 */
function canOpenPickerUnprompted(): boolean {
  if (Platform.OS !== 'web') return true;
  if (typeof navigator === 'undefined') return false;
  return navigator.userActivation?.isActive === true;
}

/**
 * Adding pieces: choose where they come from, let the photos be read (or fill the details in by
 * hand), check each piece, and save everything at once.
 *
 * With the AI server ready a photo is read for the user and can hold several pieces. Without it,
 * for whatever reason, the flow is the same with the form filled in by hand, and one notice says
 * what is missing and how to get it. Nothing is stored until the user saves, and whatever the
 * flow made on the way is cleaned up when it ends.
 */
export function AddGarmentScreen({ source }: AddGarmentScreenProps) {
  const styles = useStyles();
  const router = useRouter();
  const goBack = useGoBack('garmentNew');
  const toast = useToast();
  const confirm = useConfirm();
  const today = useToday();
  const entitlements = useEntitlements();

  // Set once the user is leaving on purpose (saved, or chose to discard): the guard below then
  // lets the navigation through.
  const [leaving, setLeaving] = useState(false);
  const passGuard = useRef<() => void>(() => undefined);

  const flow = useAddFlow({
    startManual: source === 'manual',
    onSaved: (garments) => {
      toast.show({ message: savedMessage(garments.map((garment) => garment.name)), tone: 'success' });
      setLeaving(true);
      passGuard.current();
      const only = garments.length === 1 ? garments[0] : undefined;
      // One piece: show it. A batch: back to the wardrobe, where they sit at the top.
      if (only) router.replace(routes.garment(only.id));
      else router.dismissTo(routes.wardrobe('pieces'));
    },
  });
  const { state } = flow;
  const [sourceSheetOpen, setSourceSheetOpen] = useState(false);

  // The route can name the source. Camera and library open straight away where the platform lets
  // a picker open without a tap; otherwise the choice is shown as usual.
  const opened = useRef(false);
  const { pick } = flow;
  const full = flow.remaining === 0;
  useEffect(() => {
    if (opened.current) return;
    opened.current = true;
    if ((source === 'camera' || source === 'library') && !full && canOpenPickerUnprompted()) pick(source);
    // Runs once for the screen: the source is where the user came from, not something to follow.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Where each piece sits in the list, so the screen can bring one into view: the piece that
  // stopped a save, or the one whose form was just closed.
  const scrollRef = useRef<ScrollViewInstance>(null);
  const positions = useRef(new Map<string, number>());
  const bringIntoView = (draftId: string | null): void => {
    // After the layout has settled: opening one form closes another, which moves the cards.
    setTimeout(() => {
      const y = draftId === null ? 0 : (positions.current.get(draftId) ?? 0);
      scrollRef.current?.scrollTo({ y: Math.max(0, y - 8), animated: true });
    }, 60);
  };

  const choosing = isChoosingSource(state);
  const reading = isReading(state);
  const progress = readingProgress(state);
  const saving = state.save.status === 'saving';
  const hasPhotos = state.photos.length > 0;

  // --- Leaving ------------------------------------------------------------------------------------

  /** Whether leaving now would lose something the user did here. */
  const unsaved = !choosing && !(state.drafts.every(isPristine) && !hasPhotos);
  const confirmDiscard = (): Promise<boolean> =>
    confirm({
      title: 'Discard what you added?',
      message: 'Nothing here is in your wardrobe yet. The photos you picked stay where they were.',
      confirmLabel: 'Discard',
      cancelLabel: 'Keep editing',
      destructive: true,
    });

  // Every way out that is not the close button asks the same question: the browser's or the
  // phone's back, and a swipe on the sheet.
  const disableGuard = usePreventRemove(unsaved && !leaving, ({ repeat }) => {
    void confirmDiscard().then((discard) => {
      if (!discard) return;
      setLeaving(true);
      repeat();
    });
  });
  useEffect(() => {
    passGuard.current = disableGuard;
  }, [disableGuard]);

  const close = async (): Promise<void> => {
    if (unsaved) {
      if (!(await confirmDiscard())) return;
      setLeaving(true);
      disableGuard();
    }
    goBack();
  };

  const choose = (choice: PhotoSource | 'none'): void => {
    if (choice === 'none') flow.addManual();
    else flow.pick(choice);
  };

  const header = (
    <ScreenHeader
      title={choosing ? 'Add pieces' : reviewTitle(state)}
      subtitle={choosing && !full ? 'A photo is quickest, and one photo can hold several pieces.' : undefined}
      size="compact"
      onBack={() => void close()}
      closes
      testID="garment-new-header"
    />
  );

  // ----- The free plan is full ------------------------------------------------------------------

  if (choosing && full) {
    return (
      <Screen header={header} testID="garment-new-screen">
        <EmptyState
          icon="file-tray-full-outline"
          title="Your free wardrobe is full"
          body={`The free plan holds ${entitlements.items.limit ?? 0} pieces of your own. Pro removes the limit. ${BILLING_NOTE[entitlements.billing]}`}
          action={{
            label: 'See Pro',
            onPress: () => entitlements.openPaywall('item_limit'),
            testID: 'garment-new-full-pro',
          }}
          secondaryAction={{
            label: 'Back to the wardrobe',
            onPress: goBack,
            testID: 'garment-new-full-back',
          }}
          testID="garment-new-full"
        />
      </Screen>
    );
  }

  // ----- Where does the piece come from? --------------------------------------------------------

  if (choosing) {
    return (
      <Screen scroll header={header} contentStyle={styles.content} testID="garment-new-screen">
        <Stack gap="xl">
          <PhotoProblemNotice
            photos={flow.photos}
            onResolved={({ photos: picked }) => flow.addPicked(picked)}
          />

          <Card padding="none" style={styles.sources}>
            <ListRow
              title="Take a photo"
              subtitle="Use the camera now"
              icon="camera-outline"
              onPress={() => choose('camera')}
              testID="garment-new-source-camera"
            />
            <Divider inset={50} />
            <ListRow
              title="Choose from library"
              subtitle="Several photos at once"
              icon="images-outline"
              onPress={() => choose('library')}
              testID="garment-new-source-library"
            />
            <Divider inset={50} />
            <ListRow
              title="Add without a photo"
              subtitle="Describe the piece by hand"
              icon="create-outline"
              onPress={() => choose('none')}
              testID="garment-new-source-manual"
            />
          </Card>

          {flow.ai.ready ? (
            <View style={styles.aside} testID="garment-new-ai-ready">
              <View style={styles.asideIcon}>
                <Icon name="sparkles-outline" size={18} tone="muted" />
              </View>
              <Text variant="caption" tone="muted" style={styles.asideText}>
                Photos are read for you: type, colours, material and more. You check every piece before it is
                saved.
              </Text>
            </View>
          ) : null}
          <AiNotice gate={flow.ai} fallback={AI_FALLBACK} testID="garment-new-ai-notice" />

          <View style={styles.aside}>
            <View style={styles.asideIcon}>
              <Icon name="sunny-outline" size={18} tone="muted" />
            </View>
            <Text variant="caption" tone="muted" style={styles.asideText}>
              For a clean picture, lay the piece flat on a plain surface in daylight.
            </Text>
          </View>

          {flow.remaining !== null ? (
            <View style={styles.aside} testID="garment-new-room">
              <View style={styles.asideIcon}>
                <Icon name="file-tray-outline" size={18} tone="muted" />
              </View>
              <Text variant="caption" tone="muted" style={styles.asideText}>
                {`The free plan has room for ${flow.remaining} more ${flow.remaining === 1 ? 'piece' : 'pieces'} of your own.`}
              </Text>
            </View>
          ) : null}
        </Stack>
      </Screen>
    );
  }

  // ----- Checking the pieces --------------------------------------------------------------------

  const single = state.drafts.length === 1 && state.photos.length <= 1;
  const waiting = state.photos.filter((photo) => photo.status !== 'done');
  const readable = flow.ai.ready ? photosReadableLater(state) : [];
  const overLimit = limitNotice(state.drafts, flow.remaining);
  const cutting = isCuttingOut(state);
  const cuttable = flow.cutoutOffered ? state.drafts.filter((draft) => draft.keep && canCutOut(draft)) : [];
  const count = flow.toSave.length;

  const saveFailed = state.save.status === 'failed';
  const save = (): void => {
    const incompleteId = flow.save();
    // The piece that needs something is opened by the flow; make sure it is also on screen.
    if (incompleteId !== null) bringIntoView(single ? null : incompleteId);
  };

  const footer = (
    <View style={styles.footer}>
      {state.save.status === 'failed' ? (
        <Banner
          tone="danger"
          title="Not saved"
          message={`${state.save.message} Everything you entered is still here.`}
          testID="garment-new-save-error"
        />
      ) : null}
      {progress && progress.total > 1 ? (
        <View style={styles.footerNote} accessibilityLiveRegion="polite">
          <Spinner size="small" label="Working on your photos" />
          <Text variant="caption" tone="muted" testID="garment-new-progress">
            {`Photo ${progress.current} of ${progress.total}`}
          </Text>
        </View>
      ) : null}
      <Button
        label={
          reading && count === 0 ? 'Getting your photos ready' : saveFailed ? 'Try again' : saveLabel(count)
        }
        icon={saveFailed ? 'refresh' : undefined}
        fullWidth
        loading={saving}
        disabled={count === 0 || reading || cutting}
        onPress={save}
        testID="garment-new-save"
      />
    </View>
  );

  return (
    <Screen
      scroll
      scrollRef={scrollRef}
      header={header}
      footer={footer}
      contentStyle={styles.content}
      testID="garment-new-screen"
    >
      <Stack gap="lg">
        <PhotoProblemNotice
          photos={flow.photos}
          onResolved={({ photos: picked }) => flow.addPicked(picked)}
        />

        {hasPhotos ? (
          <View>
            <AiNotice gate={flow.ai} variant="inline" testID="garment-new-ai-notice" />
            {flow.ai.ready ? null : (
              <Text variant="caption" tone="muted" testID="garment-new-ai-fallback">
                {AI_FALLBACK}
              </Text>
            )}
          </View>
        ) : null}

        {readable.length > 0 && !reading ? (
          <Banner
            tone="info"
            icon="sparkles"
            message={
              readable.length === 1
                ? 'This photo can be read for you now.'
                : `${readable.length} photos can be read for you now.`
            }
            action={{
              label: readable.length === 1 ? 'Read the photo' : 'Read the photos',
              onPress: flow.readUntouchedPhotos,
              testID: 'garment-new-read-photos',
            }}
            testID="garment-new-readable"
          />
        ) : null}

        {overLimit !== null ? (
          <Banner
            tone="warning"
            title="More than the free plan holds"
            message={`${overLimit} ${BILLING_NOTE[entitlements.billing]}`}
            action={{
              label: 'See Pro',
              onPress: () => entitlements.openPaywall('item_limit'),
              testID: 'garment-new-limit-pro',
            }}
            testID="garment-new-limit"
          />
        ) : null}

        {!single && state.drafts.length > 0 ? (
          <Text variant="body" tone="muted" testID="garment-new-intro">
            Untick what you do not want and fix what is off.
          </Text>
        ) : null}

        {!single && cuttable.length > 1 ? (
          <View style={styles.listTools}>
            <Button
              label={`Remove ${cuttable.length} backgrounds`}
              icon="cut-outline"
              variant="secondary"
              size="sm"
              onPress={() => flow.requestCutout(cuttable.map((draft) => draft.id))}
              testID="garment-new-cutout-all"
            />
          </View>
        ) : null}

        {state.drafts.map((draft, index) => (
          <View
            key={draft.id}
            onLayout={(event) => {
              positions.current.set(draft.id, event.nativeEvent.layout.y);
            }}
          >
            <DraftCard
              draft={draft}
              fate={flow.fates.get(draft.id) ?? 'save'}
              layout={single ? 'single' : 'list'}
              open={state.openDraftId === draft.id}
              today={today}
              cutoutOffered={flow.cutoutOffered}
              onChange={(form) => flow.changeDraft(draft.id, form)}
              onAccept={() => flow.acceptDraft(draft.id)}
              onKeepChange={(keep) => flow.setKeep(draft.id, keep)}
              onOpen={() => {
                flow.openDraft(draft.id);
                bringIntoView(draft.id);
              }}
              onClose={() => {
                flow.openDraft(null);
                bringIntoView(draft.id);
              }}
              onRequestCutout={() => flow.requestCutout([draft.id])}
              onChooseCutout={(useCutout) => flow.chooseCutout(draft.id, useCutout)}
              testID={`draft-${index}`}
            />
          </View>
        ))}

        {waiting.map((photo) => (
          <PhotoCard
            key={photo.id}
            photo={photo}
            onRetry={() => flow.retryPhoto(photo.id)}
            onFillByHand={() => flow.fillPhotoByHand(photo.id)}
            onRemove={() => flow.removePhoto(photo.id)}
            testID={`photo-${state.photos.indexOf(photo)}`}
          />
        ))}

        {hasPhotos ? (
          <Button
            label="Add more photos"
            icon="add"
            variant="ghost"
            onPress={() => setSourceSheetOpen(true)}
            testID="garment-new-more"
          />
        ) : null}
      </Stack>

      <PhotoSourceSheet
        visible={sourceSheetOpen}
        onClose={() => setSourceSheetOpen(false)}
        onSelect={(choice) => {
          // The picker must open from this tap: close the sheet and pick in the same handler.
          setSourceSheetOpen(false);
          if (choice !== 'none') flow.pick(choice);
        }}
        title="Add more photos"
        description="They join the pieces you are checking."
        testID="garment-new-more-sheet"
      />
    </Screen>
  );
}
