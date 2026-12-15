import { Pressable, StyleSheet, View } from 'react-native';
import type { ReactNode } from 'react';

import { createThemedStyles, HIT_TARGET, useTheme } from '@/theme';
import type { SpacingKey } from '@/theme';

import { Icon } from '../Icon';
import { CHROME_FONT_SCALE, pressFeedback } from '../internal/a11y';
import type { InteractionState } from '../internal/a11y';
import { Text } from '../Text';

/** The link at the trailing edge of a section title. */
export interface SectionAction {
  label: string;
  onPress: () => void;
  /** Read by screen readers instead of the label, for example "See all outfits". */
  accessibilityLabel?: string;
  testID?: string;
}

/** Props for {@link Section}. */
export interface SectionProps {
  title?: string;
  /** One line under the title. */
  description?: string;
  action?: SectionAction;
  children?: ReactNode;
  /** Space between the section's children. Defaults to `md`. */
  gap?: SpacingKey;
  testID?: string;
}

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    header: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md, minHeight: 28 },
    titles: { flex: 1, minWidth: 0, gap: theme.spacing.xxs },
    action: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: theme.spacing.xxs,
      minHeight: HIT_TARGET,
      minWidth: HIT_TARGET,
      justifyContent: 'flex-end',
      // The label is small; the target is not. Pull it up so the row height stays the title's.
      marginVertical: -theme.spacing.sm,
      paddingLeft: theme.spacing.sm,
    },
  }),
);

/**
 * A titled group of content with an optional "see all" style link. Sections are separated by
 * the gap of whatever stacks them (a `Stack gap="xxl"` reads well).
 */
export function Section({ title, description, action, children, gap = 'md', testID }: SectionProps) {
  const styles = useStyles();
  const theme = useTheme();
  const hasHeader = title !== undefined || action !== undefined;

  return (
    <View style={{ gap: theme.spacing[gap] }} testID={testID}>
      {hasHeader ? (
        <View style={styles.header}>
          <View style={styles.titles}>
            {title ? (
              <Text variant="heading" accessibilityRole="header" aria-level={2}>
                {title}
              </Text>
            ) : null}
            {description ? (
              <Text variant="caption" tone="muted">
                {description}
              </Text>
            ) : null}
          </View>
          {action ? (
            <Pressable
              accessibilityRole="link"
              accessibilityLabel={action.accessibilityLabel}
              onPress={action.onPress}
              style={(state: InteractionState) => [styles.action, { opacity: pressFeedback(state) }]}
              testID={action.testID}
            >
              <Text variant="label" maxFontSizeMultiplier={CHROME_FONT_SCALE}>
                {action.label}
              </Text>
              <Icon name="chevron-forward" size={14} tone="accent" />
            </Pressable>
          ) : null}
        </View>
      ) : null}
      {children}
    </View>
  );
}
