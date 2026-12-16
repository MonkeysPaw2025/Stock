import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { formatPieceCount, occasionLabel, pressOpacity } from '@/features/common';
import type { PressState } from '@/features/common';
import type { Outfit } from '@/shared/domain';
import { useOutfitGarments } from '@/state';
import { createThemedStyles } from '@/theme';
import { Badge, Icon, OutfitCollage, Text } from '@/ui';

/** Props for {@link OutfitSlot}. */
export interface OutfitSlotProps {
  /** "A" or "B". */
  tag: string;
  /** The outfit in this corner, or `null` while it is empty. */
  outfit: Outfit | null;
  /** This corner won. */
  winner?: boolean;
  /** Opens the chooser for this corner. */
  onPress: () => void;
  testID: string;
}

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    root: { flex: 1, minWidth: 0, gap: theme.spacing.sm },
    frame: {
      aspectRatio: 1,
      borderRadius: theme.radius.lg,
      overflow: 'hidden',
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.colors.surfaceAlt,
    },
    empty: {
      borderWidth: 1,
      borderStyle: 'dashed',
      borderColor: theme.colors.border,
      backgroundColor: theme.colors.surface,
      gap: theme.spacing.sm,
      padding: theme.spacing.md,
    },
    won: { borderWidth: 2, borderColor: theme.colors.accent },
    medallion: {
      width: 44,
      height: 44,
      borderRadius: 22,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.colors.surfaceAlt,
    },
    tags: {
      position: 'absolute',
      top: theme.spacing.sm,
      left: theme.spacing.sm,
      flexDirection: 'row',
      gap: theme.spacing.xs,
    },
    text: { gap: theme.spacing.xxs, minHeight: 42 },
  }),
);

/**
 * One corner of a saved battle. Empty, it asks for an outfit. Filled, it shows the outfit's flat
 * lay and name, and a press changes it. The winner's corner is outlined in the accent.
 */
export function OutfitSlot({ tag, outfit, winner = false, onPress, testID }: OutfitSlotProps) {
  const styles = useStyles();
  const [width, setWidth] = useState(0);
  const garments = useOutfitGarments(outfit);
  const label = outfit
    ? `Outfit ${tag}: ${outfit.name}${winner ? ', the winner' : ''}. Changes the outfit.`
    : `Choose outfit ${tag}`;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={(state: PressState) => [styles.root, { opacity: pressOpacity(state) }]}
      testID={testID}
    >
      <View
        style={[styles.frame, outfit ? null : styles.empty, winner ? styles.won : null]}
        onLayout={(event) => {
          const next = Math.round(event.nativeEvent.layout.width);
          if (next !== width) setWidth(next);
        }}
      >
        {outfit ? (
          width > 0 ? (
            <OutfitCollage garments={garments} width={width} variant="bare" />
          ) : null
        ) : (
          <>
            <View style={styles.medallion}>
              <Icon name="add" size={22} tone="muted" />
            </View>
            <Text variant="label" align="center">
              Choose outfit {tag}
            </Text>
          </>
        )}
        <View style={styles.tags}>
          <Badge label={tag} tone="inverse" size="sm" />
          {winner ? (
            <Badge label="Winner" tone="accent" icon="trophy-outline" size="sm" testID={`${testID}-winner`} />
          ) : null}
        </View>
      </View>
      <View style={styles.text}>
        {outfit ? (
          <>
            <Text variant="bodyStrong" numberOfLines={1} testID={`${testID}-name`}>
              {outfit.name}
            </Text>
            <Text variant="caption" tone="muted" numberOfLines={1}>
              {outfit.occasion ? `${occasionLabel(outfit.occasion)} · ` : ''}
              {formatPieceCount(garments.length)}
            </Text>
          </>
        ) : (
          <Text variant="caption" tone="muted">
            From your saved outfits
          </Text>
        )}
      </View>
    </Pressable>
  );
}
