import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { createThemedStyles, HIT_TARGET } from '@/theme';
import { Badge, Icon, Text } from '@/ui';
import type { IconName } from '@/ui';

import { checkedProps, pressOpacity, spaceKey } from './pressable';
import type { PressState } from './pressable';

/** Props for {@link ChoiceCard}. */
export interface ChoiceCardProps {
  title: string;
  /** One line under the title saying what choosing it means. */
  description?: string;
  icon?: IconName;
  /** Drawn in place of the icon: a small picture that says more than an icon would. */
  leading?: ReactNode;
  selected: boolean;
  onPress: () => void;
  /** A small tag beside the title, for example "Placeholder". */
  badge?: string;
  /** A short value at the trailing edge, for example a price. */
  detail?: string;
  /** Content shown inside the card under the text: what the choice needs once it is made. */
  children?: ReactNode;
  disabled?: boolean;
  testID?: string;
}

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    card: {
      borderRadius: theme.radius.lg,
      borderWidth: 1,
      borderColor: theme.colors.border,
      backgroundColor: theme.colors.surface,
    },
    cardSelected: { borderColor: theme.colors.accent },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: theme.spacing.md,
      minHeight: HIT_TARGET + 20,
      paddingVertical: theme.spacing.md,
      paddingHorizontal: theme.spacing.lg,
    },
    medallion: {
      width: 40,
      height: 40,
      borderRadius: theme.radius.md,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.colors.surfaceAlt,
    },
    medallionSelected: { backgroundColor: theme.colors.accentSoft },
    text: { flex: 1, minWidth: 0, gap: theme.spacing.xxs },
    titleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
      columnGap: theme.spacing.sm,
      rowGap: theme.spacing.xxs,
    },
    title: { flexShrink: 1 },
    detail: { flexShrink: 0, maxWidth: '40%' },
    radio: {
      width: 22,
      height: 22,
      borderRadius: 11,
      borderWidth: 2,
      borderColor: theme.colors.textFaint,
      alignItems: 'center',
      justifyContent: 'center',
    },
    radioSelected: { borderColor: theme.colors.accent },
    radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: theme.colors.accent },
    extra: { paddingHorizontal: theme.spacing.lg, paddingBottom: theme.spacing.lg },
  }),
);

/**
 * One option of a short either-or list, as a card: an icon, a title, a line of explanation and
 * a radio mark. Selection is shown by the accent border and announced as a radio. Wrap a set of
 * them in a `View` with `accessibilityRole="radiogroup"`.
 *
 * `children` are drawn inside the card, outside the pressable row, so they can hold their own
 * controls (a search field, a result list).
 */
export function ChoiceCard({
  title,
  description,
  icon,
  leading,
  selected,
  onPress,
  badge,
  detail,
  children,
  disabled = false,
  testID,
}: ChoiceCardProps) {
  const styles = useStyles();

  return (
    <View style={[styles.card, selected && styles.cardSelected]}>
      <Pressable
        accessibilityRole="radio"
        accessibilityLabel={[title, badge, detail, description].filter(Boolean).join(', ')}
        {...checkedProps(selected, disabled)}
        {...spaceKey(onPress, disabled)}
        disabled={disabled}
        onPress={onPress}
        style={(state: PressState) => [styles.row, { opacity: pressOpacity(state, disabled) }]}
        testID={testID}
      >
        {leading ? (
          <View style={styles.medallion}>{leading}</View>
        ) : icon ? (
          <View style={[styles.medallion, selected && styles.medallionSelected]}>
            <Icon name={icon} size={20} tone={selected ? 'accent' : 'muted'} />
          </View>
        ) : null}
        <View style={styles.text}>
          <View style={styles.titleRow}>
            <Text variant="bodyStrong" style={styles.title}>
              {title}
            </Text>
            {badge ? <Badge label={badge} size="sm" /> : null}
          </View>
          {description ? (
            <Text variant="caption" tone="muted">
              {description}
            </Text>
          ) : null}
        </View>
        {detail ? (
          <Text variant="label" tone="muted" align="right" style={styles.detail}>
            {detail}
          </Text>
        ) : null}
        <View style={[styles.radio, selected && styles.radioSelected]}>
          {selected ? <View style={styles.radioDot} /> : null}
        </View>
      </Pressable>
      {children ? <View style={styles.extra}>{children}</View> : null}
    </View>
  );
}
