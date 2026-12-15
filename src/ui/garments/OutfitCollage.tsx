import { StyleSheet, View } from 'react-native';

import { useTheme } from '@/theme';
import type { Theme } from '@/theme';

import { Badge } from '../feedback/Badge';
import { Icon } from '../Icon';
import { layoutCollage, MAX_COLLAGE_ITEMS } from './collageLayout';
import { GarmentImage } from './GarmentImage';
import type { GarmentVisual } from './GarmentImage';
import { outfitPiecesLabel } from './garmentLabel';

/** A piece of an outfit as the collage draws it. A whole `Garment` fits. */
export type CollageGarment = GarmentVisual & { name?: string | null };

/** Props for {@link OutfitCollage}. */
export interface OutfitCollageProps {
  /**
   * The outfit's pieces, in any order. Up to eight are drawn. With more than eight, seven are
   * drawn and a "+3" marker takes the eighth place.
   */
  garments: readonly CollageGarment[];
  /** Width in points. The collage needs an explicit size so it can lay itself out. */
  width: number;
  /** Height in points. Defaults to the width. */
  height?: number;
  /** `tile` draws the recessed, rounded backdrop; `bare` leaves the background to the parent. Defaults to `tile`. */
  variant?: 'tile' | 'bare';
  /** Corner radius of the backdrop. Defaults to `lg`. */
  radius?: keyof Theme['radius'];
  /** Read by screen readers instead of the list of pieces. */
  accessibilityLabel?: string;
  testID?: string;
}

/**
 * An outfit as a tidy flat-lay: outer layers and tops in the upper area, bottoms beside or
 * below, shoes at the bottom, accessories small at the side. It takes an explicit size, so the
 * same component is a 64 pt thumbnail in a list and a hero on the outfit screen.
 */
export function OutfitCollage({
  garments,
  width,
  height = width,
  variant = 'tile',
  radius = 'lg',
  accessibilityLabel,
  testID,
}: OutfitCollageProps) {
  const theme = useTheme();
  const placements = layoutCollage(
    garments.map((garment) => garment.subcategory),
    width,
    height,
  );
  // With more pieces than the collage holds, the last place (the least important piece, by
  // paint order) goes to the "+N" marker, so the marker never sits on top of a garment.
  const overflowing = garments.length > MAX_COLLAGE_ITEMS && placements.length > 1;
  const moreSlot = overflowing ? placements[placements.length - 1] : undefined;
  const drawn = moreSlot ? placements.slice(0, -1) : placements;
  const hidden = garments.length - drawn.length;

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={accessibilityLabel ?? outfitPiecesLabel(garments)}
      style={[
        styles.root,
        { width, height },
        variant === 'tile' && { backgroundColor: theme.colors.surfaceAlt, borderRadius: theme.radius[radius] },
      ]}
      testID={testID}
    >
      {placements.length === 0 ? (
        <View style={styles.empty}>
          <Icon name="shirt-outline" size={Math.max(16, Math.min(width, height) * 0.3)} tone="faint" />
        </View>
      ) : null}
      {drawn.map((placement) => {
        const garment = garments[placement.index];
        if (garment === undefined) return null;
        return (
          <View key={placement.index} style={[styles.piece, { left: placement.x, top: placement.y }]}>
            <GarmentImage garment={garment} size={placement.size} variant="bare" />
          </View>
        );
      })}
      {moreSlot ? (
        <View
          style={[
            styles.piece,
            styles.more,
            { left: moreSlot.x, top: moreSlot.y, width: moreSlot.size, height: moreSlot.size },
          ]}
        >
          <Badge label={`+${hidden}`} size="sm" tone="inverse" accessibilityLabel={`${hidden} more`} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { overflow: 'hidden' },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  piece: { position: 'absolute' },
  more: { alignItems: 'center', justifyContent: 'center' },
});
