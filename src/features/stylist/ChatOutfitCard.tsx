import { Pressable, StyleSheet, View } from 'react-native';

import { formatList, lowerFirst, OutfitActionBar, pressOpacity } from '@/features/common';
import type { OutfitSuggestion, PressState } from '@/features/common';
import { useOutfitGarments } from '@/state';
import { createThemedStyles } from '@/theme';
import { Icon, OutfitCollage, Text } from '@/ui';

/** Props for {@link ChatOutfitCard}. */
export interface ChatOutfitCardProps {
  /** A reply's outfit, already checked against the wardrobe. */
  outfit: OutfitSuggestion;
  /** Opens the outfit in detail. */
  onOpen: (outfit: OutfitSuggestion) => void;
  testID: string;
}

const THUMBNAIL = 84;

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    card: {
      borderRadius: theme.radius.lg,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.colors.border,
      backgroundColor: theme.colors.surface,
      overflow: 'hidden',
    },
    top: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md, padding: theme.spacing.sm },
    text: { flex: 1, minWidth: 0, gap: theme.spacing.xxs },
    chevron: { paddingRight: theme.spacing.xs },
    footer: {
      paddingHorizontal: theme.spacing.md,
      paddingVertical: theme.spacing.md,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: theme.colors.border,
    },
  }),
);

/**
 * An outfit inside a stylist reply: a small flat lay, the name and what it is made of, and the
 * outfit actions (wear today, plan, save) directly under it. The top part opens the outfit.
 *
 * It shows no score: a reply can be about any day or occasion, and a number for today would
 * read as the stylist's verdict on something else.
 */
export function ChatOutfitCard({ outfit, onOpen, testID }: ChatOutfitCardProps) {
  const styles = useStyles();
  const garments = useOutfitGarments(outfit);
  const pieces = formatList(
    garments.map((garment, index) => (index === 0 ? garment.name : lowerFirst(garment.name))),
  );

  return (
    <View style={styles.card} testID={testID}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${outfit.name}: ${pieces}. Opens the outfit.`}
        onPress={() => onOpen(outfit)}
        style={(state: PressState) => [styles.top, { opacity: pressOpacity(state) }]}
        testID={`${testID}-open`}
      >
        <OutfitCollage garments={garments} width={THUMBNAIL} radius="md" />
        <View style={styles.text}>
          <Text variant="bodyStrong" numberOfLines={2} testID={`${testID}-name`}>
            {outfit.name}
          </Text>
          <Text variant="caption" tone="muted" numberOfLines={3}>
            {pieces}
          </Text>
        </View>
        <View style={styles.chevron}>
          <Icon name="chevron-forward" size={18} tone="faint" />
        </View>
      </Pressable>
      <View style={styles.footer}>
        <OutfitActionBar outfit={outfit} quiet testID={`${testID}-actions`} />
      </View>
    </View>
  );
}
