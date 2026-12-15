import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';

import { useTheme } from '@/theme';
import type { Theme } from '@/theme';

import { Icon } from '../Icon';
import type { IconName } from '../Icon';
import { CHROME_FONT_SCALE, FILL, pressFeedback, stateProps } from '../internal/a11y';
import type { InteractionState } from '../internal/a11y';
import { targetPadding } from '../internal/target';
import { Text } from '../Text';

/** Visual weight of a button. One `primary` per screen; `inverse` is the solid ink block for hero actions. */
export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'inverse';
/** Height of a button: 36, 48 or 56 pt. */
export type ButtonSize = 'sm' | 'md' | 'lg';

/** Props for {@link Button}. */
export interface ButtonProps {
  label: string;
  onPress?: () => void;
  /** Defaults to `primary`. */
  variant?: ButtonVariant;
  /** Defaults to `md` (48 pt tall). `sm` is 36 pt with an enlarged touch target. */
  size?: ButtonSize;
  /** Leading icon. */
  icon?: IconName;
  /** Trailing icon, for "continue" style actions. */
  trailingIcon?: IconName;
  /** Replaces the content with a spinner and ignores presses. The button keeps its width. */
  loading?: boolean;
  disabled?: boolean;
  /** Stretch to the parent's width. Without it the button takes the width its parent's alignment gives it: hug it with a `Row` or `Stack align="start"`. */
  fullWidth?: boolean;
  /** Read by screen readers instead of the label. */
  accessibilityLabel?: string;
  accessibilityHint?: string;
  /** Layout overrides only (`flex`, `alignSelf`, horizontal margins). Colours and padding come from the variant and size. */
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

interface Palette {
  background: string;
  foreground: string;
  border: string | null;
}

function paletteFor(theme: Theme, variant: ButtonVariant): Palette {
  const { colors } = theme;
  switch (variant) {
    case 'primary':
      return { background: colors.accent, foreground: colors.onAccent, border: null };
    case 'secondary':
      return { background: colors.surface, foreground: colors.text, border: colors.border };
    case 'ghost':
      return { background: 'transparent', foreground: colors.text, border: null };
    case 'danger':
      return { background: colors.dangerSoft, foreground: colors.danger, border: null };
    case 'inverse':
      return { background: colors.inverse, foreground: colors.onInverse, border: null };
  }
}

const SIZES = {
  sm: { height: 36, padding: 14, icon: 16, text: 'label', radius: 'md' },
  md: { height: 48, padding: 20, icon: 18, text: 'bodyStrong', radius: 'lg' },
  lg: { height: 56, padding: 24, icon: 20, text: 'bodyStrong', radius: 'lg' },
} as const;

/**
 * The kit's button. Themed by variant, at least 44 pt to touch in every size, announces its
 * busy and disabled states, and grows taller rather than clipping when the label wraps or the
 * system font is large.
 */
export function Button({
  label,
  onPress,
  variant = 'primary',
  size = 'md',
  icon,
  trailingIcon,
  loading = false,
  disabled = false,
  fullWidth = false,
  accessibilityLabel,
  accessibilityHint,
  style,
  testID,
}: ButtonProps) {
  const theme = useTheme();
  const palette = paletteFor(theme, variant);
  const metrics = SIZES[size];
  const inactive = disabled || loading;
  const radius = theme.radius[metrics.radius];
  // A small button is shorter than a touch target: the pressable is padded out to full size and
  // pulled back by the same margin, so only the area that takes presses grows.
  const reach = targetPadding(metrics.height);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint}
      {...stateProps({ disabled: inactive, busy: loading })}
      disabled={inactive}
      onPress={onPress}
      style={[
        styles.target,
        { paddingVertical: reach, marginVertical: -reach, borderRadius: radius + reach },
        fullWidth && styles.fullWidth,
        style,
      ]}
      testID={testID}
    >
      {(state: InteractionState) => (
        <View
          style={[
            styles.face,
            {
              minHeight: metrics.height,
              paddingHorizontal: metrics.padding,
              borderRadius: radius,
              backgroundColor:
                variant === 'ghost' && (state.pressed || state.hovered)
                  ? theme.colors.surfaceAlt
                  : palette.background,
              borderColor: palette.border ?? 'transparent',
              opacity: pressFeedback(state, disabled),
            },
          ]}
        >
          <View style={[styles.content, { gap: theme.spacing.sm, opacity: loading ? 0 : 1 }]}>
            {icon ? <Icon name={icon} size={metrics.icon} color={palette.foreground} /> : null}
            <Text
              variant={metrics.text}
              align="center"
              maxFontSizeMultiplier={CHROME_FONT_SCALE}
              style={[styles.label, { color: palette.foreground }]}
            >
              {label}
            </Text>
            {trailingIcon ? <Icon name={trailingIcon} size={metrics.icon} color={palette.foreground} /> : null}
          </View>
          {loading ? (
            <View style={styles.spinner}>
              {/* The button itself announces "busy"; a nameless progress bar inside it adds nothing. */}
              <ActivityIndicator size="small" color={palette.foreground} aria-hidden importantForAccessibility="no" />
            </View>
          ) : null}
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  target: { justifyContent: 'center' },
  face: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: 8,
  },
  fullWidth: { alignSelf: 'stretch' },
  content: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  label: { flexShrink: 1 },
  spinner: { ...FILL, alignItems: 'center', justifyContent: 'center' },
});
