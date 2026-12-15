import { StyleSheet, View } from 'react-native';

import { useTheme } from '@/theme';

import { Icon } from '../Icon';
import type { IconName } from '../Icon';
import { CHROME_FONT_SCALE } from '../internal/a11y';
import { statusColors } from '../internal/tones';
import type { StatusTone } from '../internal/tones';
import { Text } from '../Text';

/** Colour role of a {@link Badge}. `inverse` is the solid ink block, for the one badge that must stand out. */
export type BadgeTone = StatusTone | 'inverse';

/** Props for {@link Badge}. */
export interface BadgeProps {
  label: string;
  /** Defaults to `neutral`. */
  tone?: BadgeTone;
  icon?: IconName;
  /** `sm` (20 pt) sits on tiles and in rows; `md` (26 pt) stands alone. Defaults to `md`. */
  size?: 'sm' | 'md';
  /** Read by screen readers instead of the label. */
  accessibilityLabel?: string;
  testID?: string;
}

const SIZES = {
  sm: { height: 20, padding: 7, icon: 11, text: 'overline' },
  md: { height: 26, padding: 10, icon: 13, text: 'caption' },
} as const;

/**
 * A small, non-interactive status label: a verdict, "In laundry", a count. Tinted background,
 * primary text colour (so it meets AA on every tone) and an optional icon in the tone's colour.
 */
export function Badge({ label, tone = 'neutral', icon, size = 'md', accessibilityLabel, testID }: BadgeProps) {
  const theme = useTheme();
  const metrics = SIZES[size];
  const inverse = tone === 'inverse';
  const palette = inverse
    ? { strong: theme.colors.onInverse, soft: theme.colors.inverse }
    : statusColors(theme, tone);
  const iconColor = tone === 'neutral' ? theme.colors.textMuted : palette.strong;

  return (
    // The slot takes whatever alignment the parent gives it (centred in a `Row`, full width in a
    // `Stack`); the pill inside always hugs its label. An `alignSelf` on the pill itself would
    // override a row's cross-axis alignment and leave small badges hanging from the top.
    <View style={styles.slot}>
      <View
        accessible
        accessibilityLabel={accessibilityLabel ?? label}
        style={[
          styles.pill,
          {
            minHeight: metrics.height,
            paddingHorizontal: metrics.padding,
            gap: theme.spacing.xs,
            borderRadius: theme.radius.pill,
            backgroundColor: palette.soft,
          },
        ]}
        testID={testID}
      >
        {icon ? <Icon name={icon} size={metrics.icon} color={iconColor} /> : null}
        <Text
          variant={metrics.text}
          tone={inverse ? 'onInverse' : 'default'}
          numberOfLines={1}
          maxFontSizeMultiplier={CHROME_FONT_SCALE}
          style={[styles.label, size === 'md' ? styles.mediumLabel : null]}
        >
          {label}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  slot: { flexDirection: 'row', alignItems: 'center', minWidth: 0 },
  pill: { flexDirection: 'row', alignItems: 'center', flexShrink: 1, minWidth: 0, paddingVertical: 2 },
  label: { flexShrink: 1 },
  mediumLabel: { fontWeight: '600' },
});
