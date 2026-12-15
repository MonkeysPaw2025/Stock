import { useEffect, useState } from 'react';
import { Animated, Pressable, StyleSheet, View } from 'react-native';

import { createThemedStyles, HIT_TARGET, useTheme } from '@/theme';

import { Icon } from '../Icon';
import type { IconName } from '../Icon';
import { pressFeedback, spaceKeyProps, stateProps, USE_NATIVE_DRIVER } from '../internal/a11y';
import type { InteractionState } from '../internal/a11y';
import { useReducedMotion } from '../internal/useReducedMotion';
import { Text } from '../Text';

/** Props for {@link ToggleRow}. */
export interface ToggleRowProps {
  label: string;
  /** A sentence under the label saying what the setting does. */
  description?: string;
  value: boolean;
  onValueChange: (value: boolean) => void;
  icon?: IconName;
  disabled?: boolean;
  testID?: string;
}

const TRACK_WIDTH = 50;
const TRACK_HEIGHT = 30;
const THUMB = 22;
const THUMB_INSET = (TRACK_HEIGHT - THUMB) / 2;
const THUMB_TRAVEL = TRACK_WIDTH - THUMB - THUMB_INSET * 2;

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    root: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: theme.spacing.md,
      minHeight: HIT_TARGET + 8,
      paddingVertical: theme.spacing.sm + 2,
    },
    text: { flex: 1, minWidth: 0, gap: theme.spacing.xxs },
    track: {
      width: TRACK_WIDTH,
      height: TRACK_HEIGHT,
      borderRadius: TRACK_HEIGHT / 2,
      borderWidth: 1,
      justifyContent: 'center',
    },
    thumb: {
      width: THUMB,
      height: THUMB,
      borderRadius: THUMB / 2,
      marginLeft: THUMB_INSET - 1,
    },
  }),
);

/**
 * A settings row with a switch: label, optional description and icon. The whole row is the
 * touch target and is announced as a switch with its on or off state.
 */
export function ToggleRow({ label, description, value, onValueChange, icon, disabled = false, testID }: ToggleRowProps) {
  const styles = useStyles();
  const theme = useTheme();
  const reducedMotion = useReducedMotion();
  const [position] = useState(() => new Animated.Value(value ? 1 : 0));

  useEffect(() => {
    const animation = Animated.timing(position, {
      toValue: value ? 1 : 0,
      duration: reducedMotion ? 0 : 140,
      useNativeDriver: USE_NATIVE_DRIVER,
    });
    animation.start();
    return () => animation.stop();
  }, [position, reducedMotion, value]);

  const toggle = (): void => onValueChange(!value);

  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityHint={description}
      {...stateProps({ checked: value, disabled })}
      {...spaceKeyProps(toggle, disabled)}
      disabled={disabled}
      onPress={toggle}
      style={(state: InteractionState) => [styles.root, { opacity: pressFeedback(state, disabled) }]}
      testID={testID}
    >
      {icon ? <Icon name={icon} size={22} tone="muted" /> : null}
      <View style={styles.text}>
        <Text variant="bodyStrong">{label}</Text>
        {description ? (
          <Text variant="caption" tone="muted">
            {description}
          </Text>
        ) : null}
      </View>
      <View
        style={[
          styles.track,
          {
            backgroundColor: value ? theme.colors.accent : theme.colors.surfaceAlt,
            borderColor: value ? theme.colors.accent : theme.colors.border,
          },
        ]}
      >
        <Animated.View
          style={[
            styles.thumb,
            {
              backgroundColor: value ? theme.colors.onAccent : theme.colors.textMuted,
              transform: [
                { translateX: position.interpolate({ inputRange: [0, 1], outputRange: [0, THUMB_TRAVEL] }) },
              ],
            },
          ]}
        />
      </View>
    </Pressable>
  );
}
