import { Pressable, StyleSheet, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';

import { useTheme } from '@/theme';

import { Icon } from '../Icon';
import type { IconName } from '../Icon';
import { pressFeedback, stateProps } from '../internal/a11y';
import type { InteractionState } from '../internal/a11y';
import { targetPadding } from '../internal/target';
import type { Tone } from '../internal/tones';

/** Props for {@link IconButton}. */
export interface IconButtonProps {
  icon: IconName;
  /** Required: an icon alone says nothing to a screen reader. */
  accessibilityLabel: string;
  onPress?: () => void;
  /** `plain` has no background, `filled` sits on a recessed disc, `outline` on a bordered surface disc. Defaults to `plain`. */
  variant?: 'plain' | 'filled' | 'outline';
  /** 36, 44 or 52 pt across. `sm` keeps a 44 pt touch target. Defaults to `md`. */
  size?: 'sm' | 'md' | 'lg';
  /** Icon colour. Defaults to `default`. */
  tone?: Tone;
  /** For toggles (a favourite heart): the on or off state, announced as a pressed (web) or selected (native) button. */
  selected?: boolean;
  disabled?: boolean;
  /** Layout overrides only (`alignSelf`, position). The `sm` size sets its own margin to stay compact. */
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

const SIZES = {
  sm: { box: 36, icon: 18 },
  md: { box: 44, icon: 22 },
  lg: { box: 52, icon: 24 },
} as const;

/** A round, icon-only button with a mandatory screen reader label and a 44 pt touch target. */
export function IconButton({
  icon,
  accessibilityLabel,
  onPress,
  variant = 'plain',
  size = 'md',
  tone = 'default',
  selected,
  disabled = false,
  style,
  testID,
}: IconButtonProps) {
  const theme = useTheme();
  const metrics = SIZES[size];
  // The small size is padded out to a full touch target and pulled back by the same margin.
  const reach = targetPadding(metrics.box);
  const background =
    variant === 'filled' ? theme.colors.surfaceAlt : variant === 'outline' ? theme.colors.surface : 'transparent';

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      {...stateProps(selected === undefined ? { disabled } : { disabled, pressed: selected })}
      disabled={disabled}
      onPress={onPress}
      style={[{ padding: reach, margin: -reach, borderRadius: metrics.box / 2 + reach }, style]}
      testID={testID}
    >
      {(state: InteractionState) => (
        <View
          style={[
            styles.face,
            {
              width: metrics.box,
              height: metrics.box,
              borderRadius: metrics.box / 2,
              backgroundColor:
                variant === 'plain' && (state.pressed || state.hovered) ? theme.colors.surfaceAlt : background,
              borderColor: variant === 'outline' ? theme.colors.border : 'transparent',
              opacity: pressFeedback(state, disabled),
            },
          ]}
        >
          <Icon name={icon} size={metrics.icon} tone={tone} />
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  face: { alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth },
});
