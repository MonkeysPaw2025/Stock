import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import {
  ConnectedOutfitCard,
  deleteConfirmation,
  deletedMessage,
  describeImageError,
  GarmentForm,
  garmentFormFromGarment,
  garmentStateLabel,
  PhotoProblemNotice,
  PhotoSourceSheet,
  useGarmentForm,
  useGoBack,
  usePhotoPicker,
  useToday,
} from '@/features/common';
import { routes } from '@/routes';
import { deleteImage, haptic, releaseTemporaryImage, saveImage } from '@/services';
import type { PickedImage } from '@/services';
import type { Garment } from '@/shared/domain';
import {
  isStoreValidationError,
  selectLastWornDays,
  useGarment,
  useProfileStore,
  useWardrobeStore,
  useWearCount,
} from '@/state';
import { createThemedStyles } from '@/theme';
import {
  Badge,
  Button,
  Card,
  Chip,
  Divider,
  EmptyState,
  GarmentImage,
  IconButton,
  ListRow,
  Screen,
  ScreenHeader,
  Section,
  Spinner,
  Stack,
  StatTile,
  Text,
  ToggleRow,
  useConfirm,
  useToast,
} from '@/ui';

import {
  detailRows,
  factChips,
  isImageUnshared,
  outfitsContaining,
  outfitsHeading,
  wearStats,
} from './detail';

/** Props for {@link GarmentDetailScreen}. */
export interface GarmentDetailScreenProps {
  /** The garment's id from the route, or `null` when the link carried none that could be one. */
  id: string | null;
}

const HERO_HEIGHT = 272;
const HERO_PICTURE = 228;
/** Outfits listed before "show all". */
const OUTFITS_SHOWN = 4;

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    content: { paddingTop: theme.spacing.xs },
    hero: {
      height: HERO_HEIGHT,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: theme.radius.lg,
      backgroundColor: theme.colors.surfaceAlt,
      overflow: 'hidden',
    },
    heroBadges: {
      position: 'absolute',
      top: theme.spacing.md,
      left: theme.spacing.md,
      right: theme.spacing.md,
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: theme.spacing.xs + 2,
    },
    heroBusy: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.colors.scrim,
    },
    titles: { gap: theme.spacing.xs },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.xs + 2 },
    // Two figures share a row on a phone and a third wraps to its own; a wide column fits three.
    stats: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm },
    stat: { flexGrow: 1, flexShrink: 1, flexBasis: 150, minWidth: 0 },
    unworn: { gap: theme.spacing.xxs },
    group: { paddingVertical: theme.spacing.xs },
    notes: { paddingHorizontal: theme.spacing.lg, paddingVertical: theme.spacing.md, gap: theme.spacing.xxs },
    manage: { paddingVertical: theme.spacing.xs },
    missing: { flex: 1, justifyContent: 'center' },
  }),
);

/**
 * A piece's page: the picture large, the facts that matter, how it is worn, and what can be done
 * with it. "Style this piece" is the main action; editing swaps the page for the shared form.
 */
export function GarmentDetailScreen({ id }: GarmentDetailScreenProps) {
  const styles = useStyles();
  const router = useRouter();
  const goBack = useGoBack('garment');
  const garment = useGarment(id);
  const [editing, setEditing] = useState(false);
  // Set just before the piece is deleted, so the page does not flash "not found" on its way out.
  const [leaving, setLeaving] = useState(false);

  if (garment === null) {
    if (leaving) return <Screen testID="garment-screen" />;
    return (
      <Screen
        header={<ScreenHeader title="Piece" size="compact" onBack={goBack} testID="garment-header" />}
        testID="garment-screen"
      >
        <View style={styles.missing}>
          <EmptyState
            icon="help-circle-outline"
            title="This piece is not here"
            body="It may have been deleted, or the link is not quite right."
            action={{
              label: 'Go to the wardrobe',
              onPress: () => router.replace(routes.wardrobe('pieces')),
              testID: 'garment-not-found-wardrobe',
            }}
            testID="garment-not-found"
          />
        </View>
      </Screen>
    );
  }

  if (editing) return <GarmentEditor garment={garment} onDone={() => setEditing(false)} />;

  return (
    <GarmentPage
      garment={garment}
      onBack={goBack}
      onEdit={() => setEditing(true)}
      onDeleting={() => setLeaving(true)}
      onDeleted={goBack}
    />
  );
}

// ---------------------------------------------------------------------------------------------
// The page
// ---------------------------------------------------------------------------------------------

interface GarmentPageProps {
  garment: Garment;
  onBack: () => void;
  onEdit: () => void;
  /** Called right before the garment is removed from the store. */
  onDeleting: () => void;
  /** Called once it is gone. */
  onDeleted: () => void;
}

function GarmentPage({ garment, onBack, onEdit, onDeleting, onDeleted }: GarmentPageProps) {
  const styles = useStyles();
  const router = useRouter();
  const toast = useToast();
  const confirm = useConfirm();
  const today = useToday();
  const photos = usePhotoPicker();

  const wearCount = useWearCount(garment.id);
  const lastWorn = useWardrobeStore((state) => selectLastWornDays(state.wearLogs).get(garment.id) ?? null);
  const savedOutfits = useWardrobeStore((state) => state.outfits);
  const outfits = useMemo(() => outfitsContaining(savedOutfits, garment.id), [savedOutfits, garment.id]);

  const [sourceSheetOpen, setSourceSheetOpen] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [allOutfits, setAllOutfits] = useState(false);

  const store = useWardrobeStore.getState;
  const feedback = (kind: 'selection' | 'success' | 'warning'): void => {
    haptic(kind, useProfileStore.getState().settings.haptics);
  };

  const chips = factChips(garment);
  const stats = wearStats(garment, wearCount, lastWorn, today);
  const details = detailRows(garment);
  const state = garmentStateLabel(garment);
  const shownOutfits = allOutfits ? outfits : outfits.slice(0, OUTFITS_SHOWN);

  /** Lets go of a stored photo the garment no longer uses, unless another piece shares it. */
  const discardPhoto = (imageRef: string | null): void => {
    if (imageRef !== null && isImageUnshared(store().garments, garment.id, imageRef))
      void deleteImage(imageRef);
  };

  const applyPicked = async (picked: readonly PickedImage[]): Promise<void> => {
    const [photo, ...extra] = picked;
    for (const image of extra) releaseTemporaryImage(image.uri);
    if (!photo) return;
    setPhotoBusy(true);
    let stored: string | null = null;
    try {
      stored = await saveImage({ uri: photo.uri });
      const previous = garment.imageRef;
      const updated = store().updateGarment(garment.id, { imageRef: stored });
      if (updated === null) {
        // The piece was deleted while the photo was being stored.
        void deleteImage(stored);
        return;
      }
      discardPhoto(previous);
      feedback('success');
      toast.show({ message: previous === null ? 'Photo added' : 'Photo replaced', tone: 'success' });
    } catch (error) {
      if (stored !== null) void deleteImage(stored);
      const problem = describeImageError(error, { source: null, canOpenSettings: false });
      toast.show({
        message: isStoreValidationError(error) ? error.message : problem.message,
        tone: 'danger',
      });
    } finally {
      releaseTemporaryImage(photo.uri);
      setPhotoBusy(false);
    }
  };

  const removePhoto = async (): Promise<void> => {
    const confirmed = await confirm({
      title: 'Remove the photo?',
      message: 'The piece keeps its details and gets a drawing in its colour instead.',
      confirmLabel: 'Remove photo',
      destructive: true,
    });
    if (!confirmed) return;
    const previous = garment.imageRef;
    store().updateGarment(garment.id, { imageRef: null });
    discardPhoto(previous);
    toast.show('Photo removed');
  };

  const remove = async (): Promise<void> => {
    const confirmed = await confirm({ ...deleteConfirmation([garment], savedOutfits), destructive: true });
    if (!confirmed) return;
    onDeleting();
    // The store says which stored photo is now unused: one another piece shares is kept.
    const orphaned = store().removeGarment(garment.id);
    if (orphaned !== null) void deleteImage(orphaned);
    feedback('warning');
    toast.show(deletedMessage(1, garment.name));
    onDeleted();
  };

  return (
    <Screen
      scroll
      contentStyle={styles.content}
      header={
        <ScreenHeader
          title={garment.name}
          subtitle={garment.brand ?? undefined}
          size="compact"
          onBack={onBack}
          right={
            <>
              <IconButton
                icon={garment.favorite ? 'heart' : 'heart-outline'}
                tone={garment.favorite ? 'accent' : 'default'}
                selected={garment.favorite}
                accessibilityLabel="Favourite"
                onPress={() => {
                  feedback('selection');
                  store().toggleGarmentFavorite(garment.id);
                }}
                testID="garment-favorite"
              />
              <IconButton
                icon="create-outline"
                accessibilityLabel="Edit details"
                onPress={onEdit}
                testID="garment-edit"
              />
            </>
          }
          testID="garment-header"
        />
      }
      testID="garment-screen"
    >
      <Stack gap="xl">
        <PhotoProblemNotice photos={photos} onResolved={({ photos: picked }) => void applyPicked(picked)} />

        <View style={styles.hero} testID="garment-hero">
          <GarmentImage
            garment={garment}
            size={HERO_PICTURE}
            variant="bare"
            dimmed={garment.inLaundry}
            accessibilityLabel={
              garment.imageRef === null ? `Drawing of ${garment.name}` : `Photo of ${garment.name}`
            }
          />
          <View style={styles.heroBadges}>
            {state !== null ? (
              <Badge
                label={state}
                tone="inverse"
                icon={garment.archived ? 'archive' : 'water'}
                testID="garment-state"
              />
            ) : null}
            {garment.source === 'demo' ? (
              <Badge label="Sample piece" tone="neutral" testID="garment-sample" />
            ) : null}
          </View>
          {photoBusy ? (
            <View style={styles.heroBusy}>
              <Spinner size="large" tone="onInverse" label="Saving the photo" />
            </View>
          ) : null}
        </View>

        <View style={styles.chips} testID="garment-facts">
          {chips.map((chip) => (
            <Chip
              key={chip.key}
              label={chip.label}
              color={chip.color}
              size="sm"
              testID={`garment-fact-${chip.key}`}
            />
          ))}
        </View>

        <Button
          label="Style this piece"
          icon="sparkles-outline"
          size="lg"
          fullWidth
          accessibilityHint="Opens outfits built around this piece"
          onPress={() => router.push(routes.outfitGenerate({ mustInclude: garment.id }))}
          testID="garment-style"
        />

        {stats.length > 1 || wearCount > 0 ? (
          <View style={styles.stats} testID="garment-stats">
            {stats.map((stat) => (
              <View key={stat.key} style={styles.stat}>
                <StatTile
                  value={stat.value}
                  label={stat.label}
                  caption={stat.caption}
                  testID={`garment-stat-${stat.key}`}
                />
              </View>
            ))}
          </View>
        ) : (
          <Card variant="recessed" testID="garment-stats">
            <View style={styles.unworn}>
              <Text variant="bodyStrong" testID="garment-stat-wears">
                Not worn yet
              </Text>
              <Text variant="caption" tone="muted">
                Log an outfit with it and the count starts here.
              </Text>
            </View>
          </Card>
        )}

        <Card padding="lg" style={styles.group}>
          <ToggleRow
            label="In the laundry"
            description="Left out of outfits until it is clean"
            icon="water-outline"
            value={garment.inLaundry}
            onValueChange={(value) => {
              feedback('selection');
              store().setGarmentLaundry(garment.id, value);
            }}
            testID="garment-laundry"
          />
          <Divider inset={34} />
          <ToggleRow
            label="Archived"
            description="Out of the wardrobe and outfits. Its history is kept"
            icon="archive-outline"
            value={garment.archived}
            onValueChange={(value) => {
              feedback('selection');
              store().setGarmentArchived(garment.id, value);
            }}
            testID="garment-archive"
          />
        </Card>

        {details.length > 0 || garment.notes ? (
          <Section title="Details">
            <Card padding="none" style={styles.group} testID="garment-details">
              {details.map((row, index) => (
                <View key={row.key}>
                  {index > 0 ? <Divider inset="lg" /> : null}
                  <ListRow title={row.label} value={row.value} testID={`garment-detail-${row.key}`} />
                </View>
              ))}
              {garment.notes ? (
                <>
                  {details.length > 0 ? <Divider inset="lg" /> : null}
                  <View style={styles.notes}>
                    <Text variant="bodyStrong">Notes</Text>
                    <Text variant="body" tone="muted" testID="garment-detail-notes">
                      {garment.notes}
                    </Text>
                  </View>
                </>
              ) : null}
            </Card>
          </Section>
        ) : null}

        <Section title={outfitsHeading(outfits.length)} testID="garment-outfits">
          {outfits.length === 0 ? (
            <Text variant="body" tone="muted" testID="garment-outfits-empty">
              Not in a saved outfit yet. Style it to see what it goes with.
            </Text>
          ) : (
            <Stack gap="sm">
              {shownOutfits.map((outfit) => (
                <ConnectedOutfitCard
                  key={outfit.id}
                  name={outfit.name}
                  itemIds={outfit.itemIds}
                  occasion={outfit.occasion}
                  favorite={outfit.favorite}
                  layout="compact"
                  onPress={() => router.push(routes.outfit(outfit.id))}
                  testID={`garment-outfit-${outfit.id}`}
                />
              ))}
              {outfits.length > OUTFITS_SHOWN && !allOutfits ? (
                <Button
                  label={`Show all ${outfits.length}`}
                  variant="ghost"
                  onPress={() => setAllOutfits(true)}
                  testID="garment-outfits-all"
                />
              ) : null}
            </Stack>
          )}
        </Section>

        <Card padding="none" style={styles.manage}>
          <ListRow title="Edit details" icon="create-outline" onPress={onEdit} testID="garment-manage-edit" />
          <Divider inset={50} />
          <ListRow
            title={garment.imageRef === null ? 'Add a photo' : 'Replace photo'}
            icon="camera-outline"
            disabled={photoBusy}
            onPress={() => setSourceSheetOpen(true)}
            testID="garment-photo-replace"
          />
          {garment.imageRef !== null ? (
            <>
              <Divider inset={50} />
              <ListRow
                title="Remove photo"
                icon="image-outline"
                chevron={false}
                disabled={photoBusy}
                onPress={() => void removePhoto()}
                testID="garment-photo-remove"
              />
            </>
          ) : null}
          <Divider inset={50} />
          <ListRow
            title="Delete piece"
            icon="trash-outline"
            destructive
            onPress={() => void remove()}
            testID="garment-delete"
          />
        </Card>
      </Stack>

      <PhotoSourceSheet
        visible={sourceSheetOpen}
        onClose={() => setSourceSheetOpen(false)}
        onSelect={(choice) => {
          // The picker must open from this tap: close the sheet and pick in the same handler.
          setSourceSheetOpen(false);
          if (choice !== 'none') void photos.pick(choice).then(applyPicked);
        }}
        title={garment.imageRef === null ? 'Add a photo' : 'Replace photo'}
        description="The photo is stored on this device."
        testID="garment-photo-sheet"
      />
    </Screen>
  );
}

// ---------------------------------------------------------------------------------------------
// Editing
// ---------------------------------------------------------------------------------------------

interface GarmentEditorProps {
  garment: Garment;
  /** Called when editing ends, saved or not. */
  onDone: () => void;
}

function GarmentEditor({ garment, onDone }: GarmentEditorProps) {
  const toast = useToast();
  const confirm = useConfirm();
  const form = useGarmentForm(() => garmentFormFromGarment(garment));

  const cancel = async (): Promise<void> => {
    if (form.isDirty) {
      const discard = await confirm({
        title: 'Discard your changes?',
        message: `${garment.name} stays as it was.`,
        confirmLabel: 'Discard',
        cancelLabel: 'Keep editing',
        destructive: true,
      });
      if (!discard) return;
    }
    onDone();
  };

  const save = (): void => {
    const result = form.validate();
    if (!result.ok) {
      toast.show({ message: 'Fix what is marked in the form.', tone: 'danger' });
      return;
    }
    try {
      useWardrobeStore.getState().updateGarment(garment.id, { ...result.attributes, ...result.extras });
    } catch (error) {
      toast.show({
        message: isStoreValidationError(error) ? error.message : 'The changes could not be saved. Try again.',
        tone: 'danger',
      });
      return;
    }
    haptic('success', useProfileStore.getState().settings.haptics);
    toast.show({ message: 'Changes saved', tone: 'success' });
    onDone();
  };

  return (
    <Screen
      scroll
      header={
        <ScreenHeader
          title="Edit piece"
          subtitle={garment.name}
          size="compact"
          onBack={() => void cancel()}
          closes
          backLabel="Cancel"
          testID="garment-edit-header"
        />
      }
      footer={<Button label="Save changes" fullWidth onPress={save} testID="garment-edit-save" />}
      testID="garment-edit-screen"
    >
      <GarmentForm {...form.props} detailsOpen testID="garment-edit-form" />
    </Screen>
  );
}
