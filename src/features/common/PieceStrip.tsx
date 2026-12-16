import { ScrollView, StyleSheet, View } from 'react-native';

import type { Garment } from '@/shared/domain';
import { createThemedStyles, useTheme } from '@/theme';
import type { SpacingKey } from '@/theme';
import { GarmentTile } from '@/ui';

import { subcategoryLabel } from './format';

/** Props for {@link PieceStrip}. */
export interface PieceStripProps {
  garments: readonly Garment[];
  /** Opens a piece. Without it the tiles are not pressable. */
  onOpen?: (garment: Garment) => void;
  /** The parent's horizontal padding, so the strip can run to the screen edge. */
  bleed?: SpacingKey;
  /** Each tile gets `${testID}-${garment.id}`. */
  testID: string;
}

const TILE_WIDTH = 104;

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    scroll: { flexGrow: 0 },
    content: { gap: theme.spacing.md },
    cell: { width: TILE_WIDTH },
  }),
);

/** A row of wardrobe pieces that scrolls sideways: what a new piece pairs with, or would duplicate. */
export function PieceStrip({ garments, onOpen, bleed, testID }: PieceStripProps) {
  const styles = useStyles();
  const theme = useTheme();
  const edge = bleed ? theme.spacing[bleed] : 0;

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={[styles.scroll, { marginHorizontal: -edge }]}
      contentContainerStyle={[styles.content, { paddingHorizontal: edge }]}
      testID={testID}
    >
      {garments.map((garment) => (
        <View key={garment.id} style={styles.cell}>
          <GarmentTile
            garment={garment}
            caption={subcategoryLabel(garment.subcategory)}
            onPress={onOpen ? () => onOpen(garment) : undefined}
            accessibilityHint={onOpen ? 'Opens the piece' : undefined}
            testID={`${testID}-${garment.id}`}
          />
        </View>
      ))}
    </ScrollView>
  );
}
