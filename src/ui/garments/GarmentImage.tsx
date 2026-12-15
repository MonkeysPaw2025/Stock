import { Image } from 'expo-image';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import type { Garment } from '@/shared/domain';
import { useImageUri } from '@/services/images';
import { useTheme } from '@/theme';
import type { Theme } from '@/theme';

import { GarmentGlyph } from './GarmentGlyph';

/**
 * The parts of a garment needed to draw it. A whole `Garment` fits, and so does a
 * `GarmentAttributes` with `imageRef: null` added.
 */
export type GarmentVisual = Pick<Garment, 'imageRef' | 'subcategory' | 'colors' | 'pattern'>;

/** Props for {@link GarmentImage}. */
export interface GarmentImageProps {
  garment: GarmentVisual;
  /** Edge length of the square, in points. Leave it out to fill the parent's width. */
  size?: number;
  /** `tile` sits on a recessed, rounded tile; `bare` has no background, for collages. Defaults to `tile`. */
  variant?: 'tile' | 'bare';
  /** Corner radius of the tile. Defaults to `md`. */
  radius?: keyof Theme['radius'];
  /** For `bare`: the colour behind the image, so the glyph outline suits it. Defaults to the recessed surface. */
  background?: string;
  /**
   * Wash the picture out, for a piece that is not available right now (in the laundry). A photo
   * fades as a whole; a glyph fades its fill and keeps its outline, so it stays recognisable.
   */
  dimmed?: boolean;
  /** Names the image for screen readers. Without it the image is decorative (a tile names itself). */
  accessibilityLabel?: string;
  testID?: string;
}

const FALLBACK_COLOR = '#8A8D91';
/** How much of a dimmed photo is left. */
const DIMMED_PHOTO_OPACITY = 0.5;
/** Breathing room inside a tile, as a share of its edge. */
const TILE_INSET = 0.09;

/**
 * A garment's picture: its photo when it has one (resolved through the image service and
 * fitted inside the tile, never cropped), otherwise its glyph. The glyph also stands in while
 * the photo is being resolved and if it fails to load.
 */
export function GarmentImage({
  garment,
  size,
  variant = 'tile',
  radius = 'md',
  background,
  dimmed = false,
  accessibilityLabel,
  testID,
}: GarmentImageProps) {
  const theme = useTheme();
  const uri = useImageUri(garment.imageRef);
  const [failedUri, setFailedUri] = useState<string | null>(null);
  const [measured, setMeasured] = useState(0);

  const edge = size ?? measured;
  const isTile = variant === 'tile';
  const surface = background ?? theme.colors.surfaceAlt;
  const inset = isTile ? Math.round(edge * TILE_INSET) : 0;
  const showPhoto = uri !== null && uri !== failedUri;
  const labelled = accessibilityLabel !== undefined;

  return (
    <View
      accessible={labelled}
      accessibilityRole={labelled ? 'image' : undefined}
      accessibilityLabel={accessibilityLabel}
      onLayout={
        size === undefined
          ? (event) => {
              const next = Math.round(event.nativeEvent.layout.width);
              if (next !== measured) setMeasured(next);
            }
          : undefined
      }
      style={[
        styles.root,
        size === undefined ? styles.fluid : { width: size, height: size },
        isTile && { backgroundColor: surface, borderRadius: theme.radius[radius] },
      ]}
      testID={testID}
    >
      {edge > 0 ? (
        showPhoto ? (
          <Image
            source={{ uri }}
            contentFit="contain"
            transition={120}
            accessible={false}
            onError={() => setFailedUri(uri)}
            style={{ width: edge - inset * 2, height: edge - inset * 2, opacity: dimmed ? DIMMED_PHOTO_OPACITY : 1 }}
          />
        ) : (
          <GarmentGlyph
            subcategory={garment.subcategory}
            color={garment.colors[0]?.hex ?? FALLBACK_COLOR}
            secondaryColor={garment.colors[1]?.hex}
            pattern={garment.pattern}
            size={edge - inset * 2}
            background={surface}
            dimmed={dimmed}
          />
        )
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  fluid: { width: '100%', aspectRatio: 1 },
});
