import { StyleSheet, View } from 'react-native';
import type { ReactNode } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';

import { useTheme } from '@/theme';
import type { SpacingKey } from '@/theme';

type Align = 'start' | 'center' | 'end' | 'stretch' | 'baseline';
type Justify = 'start' | 'center' | 'end' | 'between';

const ALIGN: Record<Align, ViewStyle['alignItems']> = {
  start: 'flex-start',
  center: 'center',
  end: 'flex-end',
  stretch: 'stretch',
  baseline: 'baseline',
};

const JUSTIFY: Record<Justify, ViewStyle['justifyContent']> = {
  start: 'flex-start',
  center: 'center',
  end: 'flex-end',
  between: 'space-between',
};

/** Props for {@link Row}. */
export interface RowProps {
  children?: ReactNode;
  /** Space between children, from the spacing scale. Defaults to `sm`. */
  gap?: SpacingKey;
  /** Cross-axis alignment. Defaults to `center`. */
  align?: Align;
  justify?: Justify;
  /** Let children flow onto further lines. */
  wrap?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/** Lays children out in a horizontal line with a gap from the spacing scale. */
export function Row({ children, gap = 'sm', align = 'center', justify = 'start', wrap = false, style, testID }: RowProps) {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.row,
        {
          gap: theme.spacing[gap],
          alignItems: ALIGN[align],
          justifyContent: JUSTIFY[justify],
          flexWrap: wrap ? 'wrap' : 'nowrap',
        },
        style,
      ]}
      testID={testID}
    >
      {children}
    </View>
  );
}

/** Props for {@link Stack}. */
export interface StackProps {
  children?: ReactNode;
  /** Space between children, from the spacing scale. Defaults to `md`. */
  gap?: SpacingKey;
  /** Cross-axis alignment. Defaults to `stretch`. */
  align?: Align;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/** Stacks children vertically with a gap from the spacing scale. */
export function Stack({ children, gap = 'md', align = 'stretch', style, testID }: StackProps) {
  const theme = useTheme();
  return (
    <View style={[{ gap: theme.spacing[gap], alignItems: ALIGN[align] }, style]} testID={testID}>
      {children}
    </View>
  );
}

/** Props for {@link Divider}. */
export interface DividerProps {
  /** Draw a vertical rule (for use inside a `Row`) instead of a horizontal one. */
  vertical?: boolean;
  /** Indent at the leading edge, so a rule lines up with text after an icon. */
  inset?: SpacingKey | number;
  /** Space on both sides of the rule along the stacking axis. Defaults to `none`. */
  spacing?: SpacingKey;
  testID?: string;
}

/** A hairline rule in the theme's border colour. Hidden from screen readers. */
export function Divider({ vertical = false, inset = 0, spacing = 'none', testID }: DividerProps) {
  const theme = useTheme();
  const start = typeof inset === 'number' ? inset : theme.spacing[inset];
  const around = theme.spacing[spacing];
  return (
    <View
      aria-hidden
      importantForAccessibility="no"
      style={[
        { backgroundColor: theme.colors.border },
        vertical
          ? { width: StyleSheet.hairlineWidth, alignSelf: 'stretch', marginHorizontal: around, marginTop: start }
          : { height: StyleSheet.hairlineWidth, alignSelf: 'stretch', marginVertical: around, marginLeft: start },
      ]}
      testID={testID}
    />
  );
}

/** Props for {@link Spacer}. */
export interface SpacerProps {
  /** A fixed gap from the spacing scale. Leave it out for a spacer that takes all free room. */
  size?: SpacingKey;
  testID?: string;
}

/**
 * Empty space. With a `size` it is a fixed square of that size (so it works in rows and stacks);
 * without one it grows to push its siblings apart.
 */
export function Spacer({ size, testID }: SpacerProps) {
  const theme = useTheme();
  if (size === undefined) return <View style={styles.grow} testID={testID} />;
  const edge = theme.spacing[size];
  return <View style={{ width: edge, height: edge }} testID={testID} />;
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row' },
  grow: { flex: 1 },
});
