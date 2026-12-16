import { Pressable, StyleSheet, View } from 'react-native';
import type { ReactNode } from 'react';

import { garmentStateLabel, garmentSubtitle, pressOpacity } from '@/features/common';
import type { PressState } from '@/features/common';
import type { Garment } from '@/shared/domain';
import { createThemedStyles, HIT_TARGET } from '@/theme';
import { GarmentImage, Icon, Text } from '@/ui';

/** Props for {@link PieceRow}. */
export interface PieceRowProps {
  garment: Garment;
  /** The quiet line under the name. Defaults to the type and colour, with the state when it is unavailable. */
  subtitle?: string;
  /** Makes the picture and text one button. */
  onPress?: () => void;
  /** Read instead of the name and subtitle. */
  accessibilityLabel?: string;
  accessibilityHint?: string;
  /** Content at the trailing edge, outside the button: a score, a small button. */
  trailing?: ReactNode;
  /** Show a chevron after the text. Defaults to `false`. */
  chevron?: boolean;
  /** Edge of the picture in points. Defaults to 52. */
  size?: number;
  testID?: string;
}

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    root: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md, minHeight: HIT_TARGET },
    main: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md },
    text: { flex: 1, minWidth: 0, gap: theme.spacing.xxs },
    trailing: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm },
  }),
);

/**
 * One piece as a row: its picture, its name and a quiet line, with room for something at the
 * trailing edge. Says so when the piece is in the laundry or archived.
 */
export function PieceRow({
  garment,
  subtitle,
  onPress,
  accessibilityLabel,
  accessibilityHint,
  trailing,
  chevron = false,
  size = 52,
  testID,
}: PieceRowProps) {
  const styles = useStyles();
  const state = garmentStateLabel(garment);
  const line = subtitle ?? (state ? `${garmentSubtitle(garment)} · ${state}` : garmentSubtitle(garment));

  const content = (
    <>
      <GarmentImage garment={garment} size={size} radius="sm" dimmed={state !== null} />
      <View style={styles.text}>
        <Text variant="bodyStrong" numberOfLines={1}>
          {garment.name}
        </Text>
        <Text variant="caption" tone="muted" numberOfLines={1}>
          {line}
        </Text>
      </View>
      {chevron ? <Icon name="chevron-forward" size={18} tone="faint" /> : null}
    </>
  );

  return (
    <View style={styles.root}>
      {onPress ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={accessibilityLabel ?? `${garment.name}, ${line}`}
          accessibilityHint={accessibilityHint}
          onPress={onPress}
          style={(press: PressState) => [styles.main, { opacity: pressOpacity(press) }]}
          testID={testID}
        >
          {content}
        </Pressable>
      ) : (
        <View style={styles.main} testID={testID}>
          {content}
        </View>
      )}
      {trailing ? <View style={styles.trailing}>{trailing}</View> : null}
    </View>
  );
}
