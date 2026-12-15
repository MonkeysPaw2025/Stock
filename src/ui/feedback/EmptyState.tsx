import { StyleSheet, View } from 'react-native';

import { createThemedStyles } from '@/theme';

import { Button } from '../controls/Button';
import { Icon } from '../Icon';
import type { IconName } from '../Icon';
import { Text } from '../Text';

/** A button under an empty state. */
export interface EmptyStateAction {
  label: string;
  onPress: () => void;
  icon?: IconName;
  testID?: string;
}

/** Props for {@link EmptyState}. */
export interface EmptyStateProps {
  icon?: IconName;
  title: string;
  /** One or two sentences on what belongs here and how to get it. */
  body?: string;
  /** The way out of the empty state. */
  action?: EmptyStateAction;
  /** A quieter alternative, such as "Try the demo wardrobe". */
  secondaryAction?: EmptyStateAction;
  /** Less vertical padding, for use inside a card or a section rather than a whole screen. */
  compact?: boolean;
  testID?: string;
}

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    root: {
      alignItems: 'center',
      alignSelf: 'center',
      width: '100%',
      maxWidth: 360,
      gap: theme.spacing.md,
      paddingVertical: theme.spacing.huge,
      paddingHorizontal: theme.spacing.lg,
    },
    compact: { paddingVertical: theme.spacing.xxl },
    medallion: {
      width: 64,
      height: 64,
      borderRadius: 32,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: theme.spacing.xs,
      backgroundColor: theme.colors.surfaceAlt,
    },
    text: { gap: theme.spacing.xs + 2, alignItems: 'center' },
    actions: { alignItems: 'center', gap: theme.spacing.xs, marginTop: theme.spacing.sm },
  }),
);

/** What a screen or section shows when it has nothing yet: an icon, a title, a line of guidance and the action that fills it. */
export function EmptyState({ icon, title, body, action, secondaryAction, compact = false, testID }: EmptyStateProps) {
  const styles = useStyles();
  return (
    <View style={[styles.root, compact && styles.compact]} testID={testID}>
      {icon ? (
        <View style={styles.medallion}>
          <Icon name={icon} size={28} tone="muted" />
        </View>
      ) : null}
      <View style={styles.text}>
        <Text variant="heading" align="center" accessibilityRole="header" aria-level={2}>
          {title}
        </Text>
        {body ? (
          <Text variant="body" tone="muted" align="center">
            {body}
          </Text>
        ) : null}
      </View>
      {action || secondaryAction ? (
        <View style={styles.actions}>
          {action ? (
            <Button label={action.label} icon={action.icon} onPress={action.onPress} testID={action.testID} />
          ) : null}
          {secondaryAction ? (
            <Button
              label={secondaryAction.label}
              icon={secondaryAction.icon}
              variant="ghost"
              onPress={secondaryAction.onPress}
              testID={secondaryAction.testID}
            />
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
