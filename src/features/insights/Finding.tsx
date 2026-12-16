import { StyleSheet, View } from 'react-native';
import type { ReactNode } from 'react';

import { createThemedStyles } from '@/theme';
import { Button, Icon, Text } from '@/ui';
import type { IconName } from '@/ui';

/** Props for {@link Finding}. */
export interface FindingProps {
  /** What kind of finding this is, in two or three words: "Most worn". */
  label: string;
  /** The finding itself, as a sentence fragment that stands on its own. */
  title: string;
  /** What follows from it: one or two short sentences. */
  body?: string;
  children?: ReactNode;
  testID?: string;
}

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    root: { gap: theme.spacing.md },
    head: { gap: theme.spacing.xs },
    needs: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: theme.spacing.md,
      padding: theme.spacing.lg,
      borderRadius: theme.radius.lg,
      backgroundColor: theme.colors.surfaceAlt,
    },
    needsText: { flex: 1, minWidth: 0, gap: theme.spacing.sm },
    needsWords: { gap: theme.spacing.xxs },
    start: { alignSelf: 'flex-start' },
  }),
);

/**
 * One finding: a small label saying what kind it is, the finding as a heading, what follows
 * from it, and then whatever backs it up (pieces, bars, swatches).
 */
export function Finding({ label, title, body, children, testID }: FindingProps) {
  const styles = useStyles();
  return (
    <View style={styles.root} testID={testID}>
      <View style={styles.head}>
        <Text variant="overline" tone="muted">
          {label}
        </Text>
        <Text
          variant="heading"
          accessibilityRole="header"
          aria-level={2}
          testID={testID ? `${testID}-title` : undefined}
        >
          {title}
        </Text>
        {body ? (
          <Text variant="body" tone="muted" testID={testID ? `${testID}-body` : undefined}>
            {body}
          </Text>
        ) : null}
      </View>
      {children}
    </View>
  );
}

/** Props for {@link Needs}. */
export interface NeedsProps {
  icon: IconName;
  /** What is missing, in a few words. */
  title: string;
  /** What to do about it, and what then appears. */
  body: string;
  action?: { label: string; onPress: () => void; testID?: string };
  testID?: string;
}

/**
 * Stands in for a finding that has nothing behind it yet: says what it needs and offers the way
 * to supply it, instead of a row of zeros.
 */
export function Needs({ icon, title, body, action, testID }: NeedsProps) {
  const styles = useStyles();
  return (
    <View style={styles.needs} testID={testID}>
      <Icon name={icon} size={22} tone="muted" />
      <View style={styles.needsText}>
        <View style={styles.needsWords}>
          <Text variant="bodyStrong">{title}</Text>
          <Text variant="caption" tone="muted">
            {body}
          </Text>
        </View>
        {action ? (
          <View style={styles.start}>
            <Button
              label={action.label}
              variant="secondary"
              size="sm"
              onPress={action.onPress}
              testID={action.testID}
            />
          </View>
        ) : null}
      </View>
    </View>
  );
}
