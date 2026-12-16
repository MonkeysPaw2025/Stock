import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { pressOpacity } from '@/features/common';
import type { PressState } from '@/features/common';
import type { Garment } from '@/shared/domain';
import { createThemedStyles, HIT_TARGET } from '@/theme';
import { GarmentImage, Text } from '@/ui';

/** Props for {@link PieceRow}. */
export interface PieceRowProps {
  garment: Garment;
  /** The line under the name: what was found about this piece. */
  detail: string;
  /** A figure at the trailing edge, for example "9×" or "12.50 a wear". */
  value?: string;
  /** Draws a thin bar under the text, filled to this share (0 to 1). */
  bar?: number;
  /** Opens the piece. */
  onOpen: () => void;
  /** Buttons after the row's own press area: what can be done about the finding. */
  actions?: ReactNode;
  testID?: string;
}

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    root: { flexDirection: 'row', alignItems: 'center', paddingRight: theme.spacing.sm },
    main: {
      flex: 1,
      minWidth: 0,
      flexDirection: 'row',
      alignItems: 'center',
      gap: theme.spacing.md,
      minHeight: HIT_TARGET + 20,
      paddingVertical: theme.spacing.sm + 2,
      paddingLeft: theme.spacing.lg,
      paddingRight: theme.spacing.sm,
    },
    text: { flex: 1, minWidth: 0, gap: theme.spacing.xxs },
    track: {
      height: 4,
      borderRadius: 2,
      marginTop: theme.spacing.xs,
      backgroundColor: theme.colors.surfaceAlt,
      overflow: 'hidden',
    },
    fill: { height: 4, borderRadius: 2, backgroundColor: theme.colors.text },
    value: { flexShrink: 0, fontVariant: ['tabular-nums'] },
    actions: { flexDirection: 'row', alignItems: 'center' },
  }),
);

/**
 * One piece in a finding: its picture, its name, what was found, and what can be done about
 * it. Pressing the row opens the piece; the actions beside it are separate buttons.
 */
export function PieceRow({ garment, detail, value, bar, onOpen, actions, testID }: PieceRowProps) {
  const styles = useStyles();
  const share = bar === undefined ? null : Math.min(1, Math.max(0, bar));
  return (
    <View style={styles.root} testID={testID}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[garment.name, detail, value].filter(Boolean).join(', ')}
        accessibilityHint="Opens the piece"
        onPress={onOpen}
        style={(state: PressState) => [styles.main, { opacity: pressOpacity(state) }]}
        testID={testID ? `${testID}-open` : undefined}
      >
        <GarmentImage garment={garment} size={52} radius="md" dimmed={garment.inLaundry} />
        <View style={styles.text}>
          <Text variant="bodyStrong" numberOfLines={2}>
            {garment.name}
          </Text>
          <Text variant="caption" tone="muted" numberOfLines={2}>
            {detail}
          </Text>
          {share !== null ? (
            <View style={styles.track}>
              <View style={[styles.fill, { width: `${Math.round(share * 100)}%` }]} />
            </View>
          ) : null}
        </View>
        {value ? (
          <Text variant="label" style={styles.value}>
            {value}
          </Text>
        ) : null}
      </Pressable>
      {actions ? <View style={styles.actions}>{actions}</View> : null}
    </View>
  );
}
