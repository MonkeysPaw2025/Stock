import { useEffect, useState } from 'react';
import { Animated } from 'react-native';
import type { DimensionValue, StyleProp, ViewStyle } from 'react-native';

import { useTheme } from '@/theme';
import type { Theme } from '@/theme';

import { USE_NATIVE_DRIVER } from '../internal/a11y';
import { useReducedMotion } from '../internal/useReducedMotion';

/** Props for {@link Skeleton}. */
export interface SkeletonProps {
  /** Defaults to the parent's width. */
  width?: DimensionValue;
  /** Defaults to 16, one line of body text. */
  height?: DimensionValue;
  /** Corner radius: a key of the theme's radius scale or points. Defaults to `sm`. */
  radius?: keyof Theme['radius'] | number;
  /** Keep the block square whatever its width, for image tiles. */
  square?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * A placeholder block for content that is loading. It pulses gently, or sits still when the
 * system asks for reduced motion. Hidden from screen readers: announce loading once, with a
 * `Spinner` label or a live region, not per block.
 */
export function Skeleton({ width = '100%', height = 16, radius = 'sm', square = false, style, testID }: SkeletonProps) {
  const theme = useTheme();
  const reducedMotion = useReducedMotion();
  const [pulse] = useState(() => new Animated.Value(1));

  useEffect(() => {
    if (reducedMotion) {
      pulse.setValue(1);
      return undefined;
    }
    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 0.5, duration: 800, useNativeDriver: USE_NATIVE_DRIVER }),
        Animated.timing(pulse, { toValue: 1, duration: 800, useNativeDriver: USE_NATIVE_DRIVER }),
      ]),
    );
    animation.start();
    return () => animation.stop();
  }, [pulse, reducedMotion]);

  return (
    <Animated.View
      aria-hidden
      importantForAccessibility="no-hide-descendants"
      style={[
        {
          width,
          height: square ? undefined : height,
          aspectRatio: square ? 1 : undefined,
          borderRadius: typeof radius === 'number' ? radius : theme.radius[radius],
          backgroundColor: theme.colors.surfaceAlt,
          opacity: pulse,
        },
        style,
      ]}
      testID={testID}
    />
  );
}
