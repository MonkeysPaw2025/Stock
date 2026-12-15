import { Pressable, StyleSheet, View } from 'react-native';
import type { ReactNode } from 'react';

import { createThemedStyles, HIT_TARGET } from '@/theme';

import { Icon } from '../Icon';
import type { IconName } from '../Icon';
import { pressFeedback, stateProps } from '../internal/a11y';
import type { InteractionState } from '../internal/a11y';
import { Text } from '../Text';

/** Props for {@link ListRow}. */
export interface ListRowProps {
  title: string;
  subtitle?: string;
  /** Leading icon. */
  icon?: IconName;
  /** Current value at the trailing edge, for example "Metric" on a units row. */
  value?: string;
  /** Trailing chevron. Defaults to `true` when the row is pressable and not destructive. */
  chevron?: boolean;
  /** Red title and icon, for delete and sign-out style rows. */
  destructive?: boolean;
  /** Custom trailing content, shown before the chevron: a `Badge`, a `Spinner`. */
  trailing?: ReactNode;
  onPress?: () => void;
  disabled?: boolean;
  /** Read by screen readers instead of "title, subtitle, value". */
  accessibilityLabel?: string;
  testID?: string;
}

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    root: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: theme.spacing.md,
      minHeight: HIT_TARGET + 8,
      paddingVertical: theme.spacing.sm + 2,
      paddingHorizontal: theme.spacing.lg,
    },
    text: { flex: 1, minWidth: 0, gap: theme.spacing.xxs },
    // The trailing side keeps its natural width up to half the row; the title wraps around it.
    trailing: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm, flexShrink: 0, maxWidth: '50%' },
    value: { flexShrink: 1 },
  }),
);

/**
 * One row of a settings-style list: icon, title, subtitle, value and chevron. Group rows in a
 * `Card padding="none"` with `Divider`s between them. Pressable when `onPress` is given.
 */
export function ListRow({
  title,
  subtitle,
  icon,
  value,
  chevron,
  destructive = false,
  trailing,
  onPress,
  disabled = false,
  accessibilityLabel,
  testID,
}: ListRowProps) {
  const styles = useStyles();
  const showChevron = chevron ?? (onPress !== undefined && !destructive);
  const tone = destructive ? 'danger' : 'default';
  const label = accessibilityLabel ?? [title, subtitle, value].filter(Boolean).join(', ');

  const content = (
    <>
      {icon ? <Icon name={icon} size={22} tone={destructive ? 'danger' : 'muted'} /> : null}
      <View style={styles.text}>
        <Text variant="bodyStrong" tone={tone}>
          {title}
        </Text>
        {subtitle ? (
          <Text variant="caption" tone="muted">
            {subtitle}
          </Text>
        ) : null}
      </View>
      {value !== undefined || trailing || showChevron ? (
        <View style={styles.trailing}>
          {value !== undefined ? (
            <Text variant="body" tone="muted" numberOfLines={1} style={styles.value}>
              {value}
            </Text>
          ) : null}
          {trailing}
          {showChevron ? <Icon name="chevron-forward" size={18} tone="faint" /> : null}
        </View>
      ) : null}
    </>
  );

  if (onPress === undefined) {
    return (
      <View style={styles.root} testID={testID}>
        {content}
      </View>
    );
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      {...stateProps({ disabled })}
      disabled={disabled}
      onPress={onPress}
      style={(state: InteractionState) => [styles.root, { opacity: pressFeedback(state, disabled) }]}
      testID={testID}
    >
      {content}
    </Pressable>
  );
}
