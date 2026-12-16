import { Image } from 'expo-image';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { pressOpacity, spaceKey } from '@/features/common';
import type { GarmentFormValue, PressState } from '@/features/common';
import { createThemedStyles, useTheme } from '@/theme';
import { GarmentImage, Icon, Text } from '@/ui';

/** Props for {@link TemporaryPicture}. */
export interface TemporaryPictureProps {
  /** A temporary image (a picked photo, a crop, a cutout). Never a stored `imageRef`. */
  uri: string;
  /** Edge of the square tile, in points. */
  size: number;
  /**
   * `contain` shows the whole picture on the tile, the way a saved piece is drawn. `cover` fills
   * the tile, for a small thumbnail of a photo that has not been read yet.
   */
  fit?: 'contain' | 'cover';
  /** Names the picture for screen readers. Without it the picture is decorative. */
  accessibilityLabel?: string;
  testID?: string;
}

/** Breathing room around a picture that is shown whole, as a share of the tile. */
const INSET = 0.06;

/**
 * A picture that is not in the wardrobe yet, on the same recessed tile a saved piece gets. If it
 * cannot be shown (a damaged file), a quiet placeholder stands in.
 */
export function TemporaryPicture({
  uri,
  size,
  fit = 'contain',
  accessibilityLabel,
  testID,
}: TemporaryPictureProps) {
  const theme = useTheme();
  const [failedUri, setFailedUri] = useState<string | null>(null);
  const inset = fit === 'contain' ? Math.round(size * INSET) : 0;
  const labelled = accessibilityLabel !== undefined;

  return (
    <View
      accessible={labelled}
      accessibilityRole={labelled ? 'image' : undefined}
      accessibilityLabel={accessibilityLabel}
      style={[
        styles.tile,
        {
          width: size,
          height: size,
          borderRadius: theme.radius.md,
          backgroundColor: theme.colors.surfaceAlt,
        },
      ]}
      testID={testID}
    >
      {failedUri === uri ? (
        <Icon name="image-outline" size={Math.min(28, Math.round(size / 3))} tone="faint" />
      ) : (
        <Image
          source={{ uri }}
          contentFit={fit}
          transition={120}
          accessible={false}
          onError={() => setFailedUri(uri)}
          style={{ width: size - inset * 2, height: size - inset * 2 }}
        />
      )}
    </View>
  );
}

/** Props for {@link DraftPicture}. */
export interface DraftPictureProps {
  /** The draft's picture, or `null` for a piece without a photo. */
  uri: string | null;
  /** The draft's form. Without a photo, the drawing follows its type, colours and pattern. */
  form: Pick<GarmentFormValue, 'subcategory' | 'colors' | 'pattern'>;
  size: number;
  testID?: string;
}

/** A draft's picture: its photo, or the drawing the piece will get, updated as the form changes. */
export function DraftPicture({ uri, form, size, testID }: DraftPictureProps) {
  if (uri !== null) return <TemporaryPicture uri={uri} size={size} testID={testID} />;
  return (
    <GarmentImage
      garment={{ imageRef: null, subcategory: form.subcategory, colors: form.colors, pattern: form.pattern }}
      size={size}
      testID={testID}
    />
  );
}

const useChooserStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    row: { flexDirection: 'row', gap: theme.spacing.md },
    option: { flex: 1, gap: theme.spacing.sm },
    frame: {
      alignItems: 'center',
      justifyContent: 'center',
      aspectRatio: 1,
      borderRadius: theme.radius.md,
      borderWidth: 2,
      borderColor: 'transparent',
      backgroundColor: theme.colors.surfaceAlt,
      overflow: 'hidden',
    },
    frameSelected: { borderColor: theme.colors.accent },
    image: { width: '88%', height: '88%' },
    label: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.xs + 2 },
    disc: {
      width: 20,
      height: 20,
      borderRadius: 10,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1.5,
      borderColor: theme.colors.textMuted,
    },
    discSelected: { borderColor: theme.colors.accent, backgroundColor: theme.colors.accent },
  }),
);

/** Props for {@link CutoutChooser}. */
export interface CutoutChooserProps {
  originalUri: string;
  cutoutUri: string;
  /** Whether the cutout is the one that will be saved. */
  useCutout: boolean;
  onChange: (useCutout: boolean) => void;
  /** Prefix of the two options' testIDs: `${testID}-original`, `${testID}-cutout`. */
  testID: string;
}

/**
 * The photo before and after its background was removed, side by side, as a choice of two. The
 * original is always one of them.
 */
export function CutoutChooser({ originalUri, cutoutUri, useCutout, onChange, testID }: CutoutChooserProps) {
  const styles = useChooserStyles();
  const options = [
    { key: 'original', label: 'Original', uri: originalUri, selected: !useCutout, value: false },
    { key: 'cutout', label: 'Background removed', uri: cutoutUri, selected: useCutout, value: true },
  ] as const;

  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel="Picture to save"
      style={styles.row}
      testID={testID}
    >
      {options.map((option) => (
        <Pressable
          key={option.key}
          accessibilityRole="radio"
          accessibilityLabel={option.label}
          accessibilityState={{ checked: option.selected }}
          aria-checked={option.selected}
          {...spaceKey(() => onChange(option.value))}
          onPress={() => onChange(option.value)}
          style={(state: PressState) => [styles.option, { opacity: pressOpacity(state) }]}
          testID={`${testID}-${option.key}`}
        >
          <View style={[styles.frame, option.selected && styles.frameSelected]}>
            <Image
              source={{ uri: option.uri }}
              contentFit="contain"
              accessible={false}
              style={styles.image}
            />
          </View>
          <View style={styles.label}>
            <View style={[styles.disc, option.selected && styles.discSelected]}>
              {option.selected ? <Icon name="checkmark" size={13} tone="onAccent" /> : null}
            </View>
            <Text variant="label" tone={option.selected ? 'default' : 'muted'}>
              {option.label}
            </Text>
          </View>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  tile: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
});
