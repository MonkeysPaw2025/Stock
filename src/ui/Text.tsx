import { Text as NativeText } from 'react-native';
import type { StyleProp, TextProps as NativeTextProps, TextStyle } from 'react-native';

import { useTheme } from '@/theme';
import type { TypographyVariant } from '@/theme';

import { toneColor } from './internal/tones';
import type { Tone } from './internal/tones';

/**
 * Colour roles a piece of text can take. `faint` is for placeholders and disabled copy only: it
 * does not meet AA contrast. There is no `warning` text tone for the same reason; show warnings
 * with a `Banner` or a `Badge`, which keep the text in the primary colour.
 */
export type TextTone = Exclude<Tone, 'warning'>;

/** Props for {@link Text}. Everything React Native's `Text` accepts is passed through. */
export interface TextProps extends Omit<NativeTextProps, 'style'> {
  /** Type style from the theme's ramp. Defaults to `body`. */
  variant?: TypographyVariant;
  /** Colour role. Defaults to `default`. */
  tone?: TextTone;
  align?: 'left' | 'center' | 'right';
  style?: StyleProp<TextStyle>;
}

/**
 * The kit's text primitive: a typography variant and a colour tone, both from the theme.
 *
 * Use `accessibilityRole="header"` on titles yourself; a variant does not imply a role. Text
 * scales with the system font size setting and wraps rather than clips, so avoid fixed heights
 * around it.
 */
export function Text({ variant = 'body', tone = 'default', align, style, ...rest }: TextProps) {
  const theme = useTheme();
  return (
    <NativeText
      {...rest}
      style={[
        theme.typography[variant],
        { color: toneColor(theme, tone) },
        variant === 'overline' ? UPPERCASE : null,
        align ? { textAlign: align } : null,
        style,
      ]}
    />
  );
}

const UPPERCASE: TextStyle = { textTransform: 'uppercase' };
