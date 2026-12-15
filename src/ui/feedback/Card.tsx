import { Pressable, StyleSheet, View } from 'react-native';
import type { ReactNode } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';

import { useTheme } from '@/theme';
import type { SpacingKey } from '@/theme';

import { pressFeedback } from '../internal/a11y';
import type { InteractionState } from '../internal/a11y';

/** Props for {@link Card}. */
export interface CardProps {
  children?: ReactNode;
  /** `surface` is the raised white card, `recessed` a quiet inset panel, `outline` a bordered box with no fill. Defaults to `surface`. */
  variant?: 'surface' | 'recessed' | 'outline';
  /** Inner padding from the spacing scale. Defaults to `lg`. Use `none` for lists of rows and for media that runs to the edge. */
  padding?: SpacingKey;
  /** Makes the whole card a button. Do not put other buttons inside a pressable card. */
  onPress?: () => void;
  /** Required with `onPress`: what the card opens or does. */
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * A rounded container with a hairline border. Content is clipped to the corners, so images and
 * row highlights can run to the edge.
 */
export function Card({ children, variant = 'surface', padding = 'lg', onPress, accessibilityLabel, style, testID }: CardProps) {
  const theme = useTheme();
  const frame: ViewStyle = {
    padding: theme.spacing[padding],
    borderRadius: theme.radius.lg,
    backgroundColor:
      variant === 'surface' ? theme.colors.surface : variant === 'recessed' ? theme.colors.surfaceAlt : 'transparent',
    borderColor: variant === 'recessed' ? 'transparent' : theme.colors.border,
  };

  if (onPress === undefined) {
    return (
      <View style={[styles.root, frame, style]} testID={testID}>
        {children}
      </View>
    );
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      style={(state: InteractionState) => [styles.root, frame, { opacity: pressFeedback(state) }, style]}
      testID={testID}
    >
      {children}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
});
