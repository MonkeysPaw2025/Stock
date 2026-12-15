import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps } from 'react';

import { useTheme } from '@/theme';

import { toneColor } from './internal/tones';
import type { Tone } from './internal/tones';

/** The name of any glyph in the Ionicons set, the only icon set the app uses. */
export type IconName = ComponentProps<typeof Ionicons>['name'];

/** Props for {@link Icon}. */
export interface IconProps {
  name: IconName;
  /** Edge length in points. Defaults to 20. */
  size?: number;
  /** Theme tone. Defaults to `default` (primary text colour). */
  tone?: Tone;
  /** A data colour (a garment colour, for example). Wins over `tone`; never pass a raw UI colour. */
  color?: string;
  /** Give the icon a name when it carries meaning on its own. Without one it is decorative and hidden from screen readers. */
  accessibilityLabel?: string;
  testID?: string;
}

/** A themed Ionicons glyph. Decorative unless it is given an `accessibilityLabel`. */
export function Icon({ name, size = 20, tone = 'default', color, accessibilityLabel, testID }: IconProps) {
  const theme = useTheme();
  const labelled = accessibilityLabel !== undefined;
  return (
    <Ionicons
      name={name}
      size={size}
      color={color ?? toneColor(theme, tone)}
      accessible={labelled}
      accessibilityRole={labelled ? 'image' : undefined}
      accessibilityLabel={accessibilityLabel}
      aria-hidden={labelled ? undefined : true}
      importantForAccessibility={labelled ? 'yes' : 'no'}
      // The icon font has no meaningful size to scale with the text setting.
      allowFontScaling={false}
      testID={testID}
    />
  );
}
