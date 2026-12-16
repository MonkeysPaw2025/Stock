import { Image } from 'expo-image';
import { StyleSheet, View } from 'react-native';

import { createThemedStyles } from '@/theme';
import { Badge, Button, Icon, Spinner, Text } from '@/ui';
import type { IconName } from '@/ui';

import { PhotoProblemNotice, PhotoSourceSheet } from './PhotoSourceSheet';
import type { PhotoUpload } from './usePhotoUpload';

/** Props for {@link PhotoSlot}. */
export interface PhotoSlotProps {
  /** The slot's photo state, from `usePhotoUpload()`. */
  upload: PhotoUpload;
  /** What the photo should show, in the empty frame: "A photo of what you are wearing". */
  title: string;
  /** One more line under the title. Left out in the `compact` size. */
  hint?: string;
  /** What the photo is, for screen readers: "Your outfit". */
  photoLabel: string;
  /** Height of the frame in points. */
  height: number;
  /** A small tag in the corner, for example "A". */
  tag?: string;
  /** A second tag beside it, for the photo that won. */
  winnerTag?: string | null;
  /** Covers the photo with a spinner and these words while the server works on it. */
  workingLabel?: string | null;
  /** Hide the change button (while the server works, or once a result is on screen). */
  locked?: boolean;
  /** Tighter empty state for a half-width slot. */
  compact?: boolean;
  /** Icon of the empty frame. */
  icon?: IconName;
  /** Title and one line for the "camera or library" sheet. */
  sheetTitle?: string;
  sheetDescription?: string;
  /** Called after a new photo has been taken in. */
  onChanged?: () => void;
  /**
   * Draw the frame. Defaults to `true`. With `false` only the "camera or library" sheet and the
   * problem notice are rendered, for a screen that shows the photo some other way but still
   * lets the user replace it (`upload.ask()`).
   */
  frame?: boolean;
  testID: string;
}

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    root: { gap: theme.spacing.sm },
    frame: {
      borderRadius: theme.radius.lg,
      overflow: 'hidden',
      backgroundColor: theme.colors.surfaceAlt,
      alignItems: 'center',
      justifyContent: 'center',
    },
    empty: {
      borderWidth: 1,
      borderStyle: 'dashed',
      borderColor: theme.colors.border,
      backgroundColor: theme.colors.surface,
      padding: theme.spacing.lg,
      gap: theme.spacing.md,
    },
    emptyCompact: { padding: theme.spacing.md, gap: theme.spacing.sm },
    medallion: {
      width: 48,
      height: 48,
      borderRadius: 24,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.colors.surfaceAlt,
    },
    words: { alignItems: 'center', gap: theme.spacing.xxs, maxWidth: 300 },
    image: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
    // At the foot of the frame: the top of an outfit photo is somebody's face.
    tags: {
      position: 'absolute',
      bottom: theme.spacing.sm,
      left: theme.spacing.sm,
      flexDirection: 'row',
      gap: theme.spacing.xs,
    },
    change: { position: 'absolute', right: theme.spacing.sm, bottom: theme.spacing.sm },
    working: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      alignItems: 'center',
      justifyContent: 'center',
      padding: theme.spacing.md,
      backgroundColor: theme.colors.scrim,
    },
    workingPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: theme.spacing.sm,
      maxWidth: '100%',
      paddingVertical: theme.spacing.sm,
      paddingHorizontal: theme.spacing.md,
      borderRadius: theme.radius.pill,
      backgroundColor: theme.colors.surface,
    },
    workingText: { flexShrink: 1 },
  }),
);

/**
 * A frame for one photo that goes to the AI server. Empty, it says what the photo should show
 * and offers to add one. Filled, it shows the whole photo (never cropped: the feet and the
 * collar matter) with a way to change it. It brings its own "camera or library" sheet and shows
 * what went wrong when a photo could not be taken or read, with the fix.
 */
export function PhotoSlot({
  upload,
  title,
  hint,
  photoLabel,
  height,
  tag,
  winnerTag = null,
  workingLabel = null,
  locked = false,
  compact = false,
  icon = 'camera-outline',
  sheetTitle,
  sheetDescription,
  onChanged,
  frame = true,
  testID,
}: PhotoSlotProps) {
  const styles = useStyles();
  const { photo } = upload;
  const preparing = upload.busy && upload.picker.status === 'processing';

  const tags =
    tag || winnerTag ? (
      <View style={styles.tags}>
        {tag ? <Badge label={tag} tone="inverse" size="sm" /> : null}
        {winnerTag ? (
          <Badge
            label={winnerTag}
            tone="accent"
            icon="trophy-outline"
            size="sm"
            testID={`${testID}-winner`}
          />
        ) : null}
      </View>
    ) : null;

  return (
    <View style={styles.root}>
      {!frame ? null : photo ? (
        <View style={[styles.frame, { height }]} testID={testID}>
          <Image
            source={{ uri: photo.uri }}
            contentFit="contain"
            transition={120}
            accessibilityLabel={photoLabel}
            style={styles.image}
            testID={`${testID}-image`}
          />
          {tags}
          {workingLabel ? (
            <View style={styles.working} accessibilityLiveRegion="polite" testID={`${testID}-working`}>
              <View style={styles.workingPill}>
                <Spinner size="small" label={workingLabel} />
                <Text variant="label" style={styles.workingText}>
                  {workingLabel}
                </Text>
              </View>
            </View>
          ) : locked ? null : (
            <View style={styles.change}>
              <Button
                label="Change"
                size="sm"
                variant="inverse"
                icon={compact ? undefined : 'camera-outline'}
                accessibilityLabel={`Change the photo: ${photoLabel}`}
                loading={upload.busy}
                onPress={upload.ask}
                testID={`${testID}-change`}
              />
            </View>
          )}
        </View>
      ) : (
        <View
          style={[styles.frame, styles.empty, compact && styles.emptyCompact, { height }]}
          testID={testID}
        >
          {tags}
          {preparing ? (
            <Spinner size="large" label="Getting the photo ready" />
          ) : (
            <>
              <View style={styles.medallion}>
                <Icon name={icon} size={22} tone="muted" />
              </View>
              <View style={styles.words}>
                <Text variant={compact ? 'label' : 'bodyStrong'} align="center">
                  {title}
                </Text>
                {hint && !compact ? (
                  <Text variant="caption" tone="muted" align="center">
                    {hint}
                  </Text>
                ) : null}
              </View>
              <Button
                label={compact ? 'Add photo' : 'Add a photo'}
                size={compact ? 'sm' : 'md'}
                variant={compact ? 'secondary' : 'primary'}
                icon="add"
                accessibilityLabel={`Add a photo: ${photoLabel}`}
                loading={upload.busy}
                onPress={upload.ask}
                testID={`${testID}-add`}
              />
            </>
          )}
        </View>
      )}

      <PhotoProblemNotice
        photos={upload.picker}
        onResolved={({ photos, chooseAnother }) => {
          if (chooseAnother) upload.ask();
          else void upload.accept(photos).then((taken) => (taken ? onChanged?.() : undefined));
        }}
        testID={`${testID}-problem`}
      />

      <PhotoSourceSheet
        visible={upload.asking}
        onClose={upload.dismissAsk}
        onSelect={(choice) => {
          // The sheet closes first and the picker opens in the same tap: a file picker needs one.
          upload.dismissAsk();
          if (choice === 'none') return;
          void upload.choose(choice).then((taken) => (taken ? onChanged?.() : undefined));
        }}
        title={sheetTitle}
        description={sheetDescription}
        testID={`${testID}-source`}
      />
    </View>
  );
}
