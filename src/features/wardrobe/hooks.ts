/**
 * The width a grid has to work with, shared by the wardrobe's two views.
 */
import { useState } from 'react';
import { useWindowDimensions } from 'react-native';
import type { LayoutChangeEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MAX_CONTENT_WIDTH, useTheme } from '@/theme';

/**
 * The width a grid can fill: the measured width of its container once it has been laid out, and
 * until then an estimate from the window (the content column is capped at `MAX_CONTENT_WIDTH`
 * and padded on both sides), so the first frame already has the right number of columns.
 */
export function useGridWidth(): { width: number; onLayout: (event: LayoutChangeEvent) => void } {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const [measured, setMeasured] = useState<number | null>(null);
  const estimate =
    Math.min(windowWidth - insets.left - insets.right, MAX_CONTENT_WIDTH) - theme.spacing.lg * 2;

  return {
    width: Math.max(0, measured ?? estimate),
    onLayout: (event) => {
      const next = Math.floor(event.nativeEvent.layout.width);
      if (next > 0 && next !== measured) setMeasured(next);
    },
  };
}
