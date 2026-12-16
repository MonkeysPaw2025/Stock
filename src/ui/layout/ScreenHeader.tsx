import { StyleSheet, View } from 'react-native';
import type { ReactNode } from 'react';

import { createThemedStyles, HIT_TARGET } from '@/theme';

import { IconButton } from '../controls/IconButton';
import { Text } from '../Text';

/** Props for {@link ScreenHeader}. */
export interface ScreenHeaderProps {
  title: string;
  subtitle?: string;
  /** Shows a back button and calls this when it is pressed. */
  onBack?: () => void;
  /**
   * Makes the back button a close button: a cross in place of the chevron, announced as "Close".
   * For a screen that opens over another as a task of its own (the add flow, the paywall, a
   * tool) rather than a step deeper into the same place. Defaults to `false`.
   */
  closes?: boolean;
  /** Screen reader label of the back button. Defaults to "Back", or "Close" with `closes`. */
  backLabel?: string;
  /** Actions at the trailing edge: one or two `IconButton`s, or a small `Button`. */
  right?: ReactNode;
  /** `large` is the tab-screen title; `compact` is for pushed and modal screens. Defaults to `large`. */
  size?: 'large' | 'compact';
  /** Drop the header's own horizontal padding, for use inside already padded content. */
  flush?: boolean;
  testID?: string;
}

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    root: { paddingTop: theme.spacing.sm, paddingBottom: theme.spacing.md, gap: theme.spacing.xs },
    padded: { paddingHorizontal: theme.spacing.lg },
    bar: { flexDirection: 'row', alignItems: 'center', minHeight: HIT_TARGET, gap: theme.spacing.sm },
    // Pulls the back chevron out so its glyph, not its touch target, lines up with the title.
    back: { marginLeft: -theme.spacing.sm },
    grow: { flex: 1, minWidth: 0 },
    actions: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.xs },
    titleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: theme.spacing.md },
    titleActions: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.xs, minHeight: 38 },
  }),
);

/**
 * The title block at the top of a screen: a heavy title, an optional subtitle, an optional back
 * button and trailing actions. Put it in `Screen`'s `header` slot.
 *
 * With a back button the actions share the back button's row and the title sits below; without
 * one the actions sit beside the title.
 */
export function ScreenHeader({
  title,
  subtitle,
  onBack,
  closes = false,
  backLabel = closes ? 'Close' : 'Back',
  right,
  size = 'large',
  flush = false,
  testID,
}: ScreenHeaderProps) {
  const styles = useStyles();
  const hasBar = onBack !== undefined;
  const titleVariant = size === 'large' ? 'display' : 'title';

  return (
    <View style={[styles.root, !flush && styles.padded]} testID={testID}>
      {hasBar ? (
        <View style={styles.bar}>
          <View style={styles.back}>
            <IconButton
              icon={closes ? 'close' : 'chevron-back'}
              accessibilityLabel={backLabel}
              onPress={onBack}
              testID={testID ? `${testID}-back` : 'header-back'}
            />
          </View>
          <View style={styles.grow} />
          {right ? <View style={styles.actions}>{right}</View> : null}
        </View>
      ) : null}
      <View style={styles.titleRow}>
        <View style={styles.grow}>
          <Text variant={titleVariant} accessibilityRole="header" testID={testID ? `${testID}-title` : undefined}>
            {title}
          </Text>
        </View>
        {!hasBar && right ? <View style={styles.titleActions}>{right}</View> : null}
      </View>
      {subtitle ? (
        <Text variant="body" tone="muted">
          {subtitle}
        </Text>
      ) : null}
    </View>
  );
}
