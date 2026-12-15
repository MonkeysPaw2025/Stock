import type { WeatherCondition } from '@/shared/domain';

import { Icon } from '../Icon';
import type { IconName } from '../Icon';
import type { Tone } from '../internal/tones';
import { weatherDescription, weatherGlyphName } from './weatherGlyph';

/** Props for {@link WeatherIcon}. */
export interface WeatherIconProps {
  condition: WeatherCondition;
  /** Clear and partly cloudy skies show a moon at night. */
  isDay: boolean;
  /** Edge length in points. Defaults to 24. */
  size?: number;
  /** Defaults to `default`. */
  tone?: Tone;
  /** Hide the icon from screen readers, when the condition is already written next to it. */
  decorative?: boolean;
  testID?: string;
}

/** The glyph for a weather condition, named for screen readers ("Partly cloudy, night"). */
export function WeatherIcon({ condition, isDay, size = 24, tone = 'default', decorative = false, testID }: WeatherIconProps) {
  // The annotation checks the pure mapping's names against the icon set at compile time.
  const name: IconName = weatherGlyphName(condition, isDay);
  return (
    <Icon
      name={name}
      size={size}
      tone={tone}
      accessibilityLabel={decorative ? undefined : weatherDescription(condition, isDay)}
      testID={testID}
    />
  );
}
