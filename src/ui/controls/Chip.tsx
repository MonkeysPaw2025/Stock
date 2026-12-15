import { Pressable, StyleSheet, View } from 'react-native';

import { useTheme } from '@/theme';

import { glyphPalette } from '../garments/glyphColor';
import { Icon } from '../Icon';
import type { IconName } from '../Icon';
import { CHROME_FONT_SCALE, pressFeedback, spaceKeyProps, stateProps } from '../internal/a11y';
import type { InteractionState } from '../internal/a11y';
import { targetPadding } from '../internal/target';
import { Text } from '../Text';

/** Props for {@link Chip}. */
export interface ChipProps {
  label: string;
  /** Selected chips are tinted with the accent. Defaults to `false`. */
  selected?: boolean;
  /** Makes the chip a control. Without it the chip is a static tag. */
  onPress?: () => void;
  /** Leading icon. Ignored when `color` is given. */
  icon?: IconName;
  /** Leading colour dot: a garment colour as `#RRGGBB`. */
  color?: string;
  /** `md` (36 pt, the default) for filters and pickers, `sm` (28 pt) for dense read-only tags. */
  size?: 'sm' | 'md';
  disabled?: boolean;
  /**
   * How the chip is announced. `ChipGroup` sets `radio` or `checkbox`; a lone toggle chip is a
   * `checkbox`; a chip that just does something is a `button`. Defaults to `checkbox` when
   * `selected` is given and `button` otherwise.
   */
  role?: 'button' | 'checkbox' | 'radio';
  accessibilityLabel?: string;
  testID?: string;
}

const SIZES = {
  sm: { height: 28, padding: 10, text: 'caption', icon: 14, dot: 10 },
  md: { height: 36, padding: 14, text: 'label', icon: 16, dot: 12 },
} as const;

/**
 * A pill for filters, multi-select options and tags, with an optional leading icon or colour
 * dot. Selection is shown by tint and border and announced through the chip's role.
 */
export function Chip({
  label,
  selected,
  onPress,
  icon,
  color,
  size = 'md',
  disabled = false,
  role,
  accessibilityLabel,
  testID,
}: ChipProps) {
  const theme = useTheme();
  const metrics = SIZES[size];
  const isSelected = selected === true;
  const background = isSelected ? theme.colors.accentSoft : theme.colors.surface;
  const border = isSelected ? theme.colors.accent : theme.colors.border;
  const resolvedRole = role ?? (selected === undefined ? 'button' : 'checkbox');
  // Padded out to a full touch target and pulled back by the same margin (see `targetPadding`).
  const reach = targetPadding(metrics.height);

  const content = (
    <>
      {color !== undefined ? (
        <View
          style={[
            styles.dot,
            {
              width: metrics.dot,
              height: metrics.dot,
              borderRadius: metrics.dot / 2,
              backgroundColor: color,
              borderColor: glyphPalette(color, background).outline,
            },
          ]}
        />
      ) : icon ? (
        <Icon name={icon} size={metrics.icon} tone={isSelected ? 'accent' : 'muted'} />
      ) : null}
      <Text variant={metrics.text} maxFontSizeMultiplier={CHROME_FONT_SCALE} style={styles.label}>
        {label}
      </Text>
    </>
  );

  const frame = [
    styles.root,
    {
      minHeight: metrics.height,
      paddingHorizontal: metrics.padding,
      gap: theme.spacing.xs + 2,
      borderRadius: theme.radius.pill,
      backgroundColor: background,
      borderColor: border,
    },
  ];

  if (onPress === undefined) {
    return (
      <View
        style={[frame, styles.contained]}
        testID={testID}
        accessible
        accessibilityLabel={accessibilityLabel ?? label}
      >
        {content}
      </View>
    );
  }

  return (
    <Pressable
      accessibilityRole={resolvedRole}
      accessibilityLabel={accessibilityLabel ?? label}
      // Checkboxes and radios are "checked"; "selected" belongs to tabs and would be announced twice.
      {...stateProps(resolvedRole === 'button' ? { disabled } : { disabled, checked: isSelected })}
      {...(resolvedRole === 'button' ? null : spaceKeyProps(onPress, disabled))}
      disabled={disabled}
      onPress={onPress}
      style={[
        styles.contained,
        { paddingVertical: reach, marginVertical: -reach, borderRadius: theme.radius.pill },
      ]}
      testID={testID}
    >
      {(state: InteractionState) => (
        <View style={[frame, { opacity: pressFeedback(state, disabled) }]}>{content}</View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    paddingVertical: 4,
  },
  // A chip never grows wider than the row it sits in: a long label (or a large font setting)
  // wraps inside the pill instead of running off the edge of the screen.
  contained: { maxWidth: '100%' },
  dot: { borderWidth: 1 },
  label: { flexShrink: 1 },
});
