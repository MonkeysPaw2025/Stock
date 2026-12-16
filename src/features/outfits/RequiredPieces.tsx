import { Pressable, StyleSheet, View } from 'react-native';

import { availabilityNote, pressOpacity } from '@/features/common';
import type { PressState } from '@/features/common';
import type { Garment } from '@/shared/domain';
import { createThemedStyles, HIT_TARGET } from '@/theme';
import { Button, GarmentImage, Icon, Text } from '@/ui';

/** Props for {@link RequiredPieces}. */
export interface RequiredPiecesProps {
  /** The pieces every outfit must contain, in the order they were chosen. */
  garments: readonly Garment[];
  /** Most pieces that can be required. */
  max: number;
  onRemove: (id: string) => void;
  /** Opens the picker. */
  onChoose: () => void;
}

const PILL_HEIGHT = 44;

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    root: { gap: theme.spacing.sm },
    header: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md, minHeight: 36 },
    titles: { flex: 1, minWidth: 0, gap: theme.spacing.xxs },
    pills: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm },
    pill: {
      flexDirection: 'row',
      alignItems: 'center',
      maxWidth: '100%',
      height: PILL_HEIGHT,
      paddingLeft: theme.spacing.xs,
      borderRadius: theme.radius.pill,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.colors.border,
      backgroundColor: theme.colors.surface,
    },
    pillPicture: { borderRadius: 18, overflow: 'hidden' },
    pillName: { flexShrink: 1, paddingLeft: theme.spacing.sm },
    remove: { width: HIT_TARGET, height: PILL_HEIGHT, alignItems: 'center', justifyContent: 'center' },
  }),
);

/**
 * The pieces every outfit must contain ("style this piece"): each as a pill that can be taken
 * out, and a button that opens the picker. A required piece is used even when it is in the
 * laundry, because the request is explicit, and the section says so.
 */
export function RequiredPieces({ garments, max, onRemove, onChoose }: RequiredPiecesProps) {
  const styles = useStyles();
  const note = availabilityNote(garments);

  return (
    <View style={styles.root} testID="generate-required">
      <View style={styles.header}>
        <View style={styles.titles}>
          <Text variant="label">Built around</Text>
          {garments.length === 0 ? (
            <Text variant="caption" tone="muted">
              Optional. Pick a piece and every outfit will include it.
            </Text>
          ) : null}
        </View>
        <Button
          label={garments.length === 0 ? 'Choose' : garments.length >= max ? 'Change' : 'Add'}
          variant="secondary"
          size="sm"
          icon={garments.length === 0 || garments.length < max ? 'add' : undefined}
          accessibilityLabel="Choose the pieces every outfit must include"
          onPress={onChoose}
          testID="generate-required-choose"
        />
      </View>
      {garments.length > 0 ? (
        <View style={styles.pills}>
          {garments.map((garment) => (
            <View key={garment.id} style={styles.pill} testID={`generate-required-${garment.id}`}>
              <View style={styles.pillPicture}>
                <GarmentImage garment={garment} size={36} radius="pill" />
              </View>
              <Text variant="label" numberOfLines={1} style={styles.pillName}>
                {garment.name}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Remove ${garment.name}`}
                onPress={() => onRemove(garment.id)}
                style={(press: PressState) => [styles.remove, { opacity: pressOpacity(press) }]}
                testID={`generate-required-remove-${garment.id}`}
              >
                <Icon name="close" size={18} tone="muted" />
              </Pressable>
            </View>
          ))}
        </View>
      ) : null}
      {note ? (
        <Text variant="caption" tone="muted" testID="generate-required-note">
          {`${note} Used anyway, because you asked.`}
        </Text>
      ) : null}
    </View>
  );
}
