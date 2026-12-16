import { Pressable, StyleSheet, View } from 'react-native';

import { PRO_GATES_AI } from '@/config';
import { BILLING_NOTE, pressOpacity, useEntitlements } from '@/features/common';
import type { PressState } from '@/features/common';
import { api } from '@/services';
import { createThemedStyles, HIT_TARGET } from '@/theme';
import { Badge, Button, Icon, ProgressBar, Text } from '@/ui';

import { monogram } from './profileLogic';

/** Props for {@link AccountCard}. */
export interface AccountCardProps {
  name: string | null;
  /** One quiet line under the name: how the user dresses, in a few words. */
  tagline: string;
  onEditName: () => void;
}

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    card: {
      borderRadius: theme.radius.lg,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.colors.border,
      backgroundColor: theme.colors.surface,
    },
    identity: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: theme.spacing.md,
      minHeight: HIT_TARGET,
      padding: theme.spacing.lg,
    },
    mark: {
      width: 56,
      height: 56,
      borderRadius: 28,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.colors.surfaceAlt,
    },
    markLetter: { ...theme.typography.title, color: theme.colors.text },
    who: { flex: 1, minWidth: 0, gap: theme.spacing.xxs },
    rule: { height: StyleSheet.hairlineWidth, backgroundColor: theme.colors.border },
    plan: { gap: theme.spacing.md, padding: theme.spacing.lg },
    planHead: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm },
    planTitle: { flex: 1, minWidth: 0 },
    planText: { gap: theme.spacing.xxs },
    actions: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md },
    grow: { flex: 1, minWidth: 0 },
    start: { alignSelf: 'flex-start' },
  }),
);

/**
 * Who the app thinks you are and what plan you are on, as one card: the name (tap to change
 * it), then the plan. On the free plan that is the room left for your own pieces and the way to
 * Pro; with Pro, what it gives you here and the way to manage it. Wherever the paywall is
 * offered the card says how purchases work in this build.
 */
export function AccountCard({ name, tagline, onEditName }: AccountCardProps) {
  const styles = useStyles();
  const { isPro, items, billing, openPaywall } = useEntitlements();
  const initial = monogram(name);
  const serverFeatures = api.configured && PRO_GATES_AI;
  const full = items.limit !== null && !items.canAdd;

  return (
    <View style={styles.card} testID="profile-account">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={name ? `Your name: ${name}. Change it` : 'Add your name'}
        onPress={onEditName}
        style={(state: PressState) => [styles.identity, { opacity: pressOpacity(state) }]}
        testID="profile-name-row"
      >
        <View style={styles.mark}>
          {initial ? (
            <Text style={styles.markLetter} allowFontScaling={false}>
              {initial}
            </Text>
          ) : (
            <Icon name="person-outline" size={24} tone="muted" />
          )}
        </View>
        <View style={styles.who}>
          <Text variant="heading" tone={name ? 'default' : 'muted'} numberOfLines={2} testID="profile-name">
            {name ?? 'Add your name'}
          </Text>
          <Text variant="caption" tone="muted" numberOfLines={2} testID="profile-tagline">
            {tagline}
          </Text>
        </View>
        <Icon name="create-outline" size={20} tone="faint" />
      </Pressable>

      <View style={styles.rule} />

      {isPro ? (
        <View style={styles.plan} testID="profile-plan">
          <View style={styles.planHead}>
            <Text variant="subheading" style={styles.planTitle} testID="profile-plan-name">
              Pro
            </Text>
            <Badge label="On for this device" tone="success" icon="checkmark-circle" size="sm" />
          </View>
          <View style={styles.actions}>
            <Text variant="caption" tone="muted" style={styles.grow} testID="profile-plan-detail">
              {serverFeatures
                ? 'No limit on pieces, and the features that use the AI server.'
                : 'No limit on the pieces you add.'}
            </Text>
            <Button
              label="Manage"
              variant="secondary"
              size="sm"
              onPress={() => openPaywall('general')}
              accessibilityLabel="Manage your plan"
              testID="profile-plan-manage"
            />
          </View>
        </View>
      ) : (
        <View style={styles.plan} testID="profile-plan">
          <View style={styles.planHead}>
            <Text variant="subheading" style={styles.planTitle} testID="profile-plan-name">
              Free plan
            </Text>
            {items.limit !== null ? (
              <Text variant="label" tone={full ? 'danger' : 'muted'} testID="profile-plan-usage">
                {`${Math.min(items.used, items.limit)} of ${items.limit} pieces`}
              </Text>
            ) : null}
          </View>
          {items.limit !== null ? (
            <ProgressBar
              value={items.used}
              max={items.limit}
              tone={full ? 'danger' : 'neutral'}
              accessibilityLabel="Free pieces used"
              testID="profile-plan-bar"
            />
          ) : null}
          <View style={styles.planText}>
            <Text variant="caption" tone="muted" testID="profile-plan-detail">
              {items.limit === null
                ? 'This build has no limit on pieces.'
                : full
                  ? 'Your free wardrobe is full. Pro takes the limit away.'
                  : `Room for ${items.remaining === 1 ? '1 more piece' : `${items.remaining ?? 0} more pieces`} of your own. Sample pieces do not count.`}
            </Text>
          </View>
          <View style={styles.start}>
            <Button
              label="See what Pro adds"
              variant={full ? 'primary' : 'secondary'}
              size="sm"
              onPress={() => openPaywall(full ? 'item_limit' : 'general')}
              testID="profile-plan-upgrade"
            />
          </View>
          <Text variant="caption" tone="muted" testID="profile-billing-note">
            {BILLING_NOTE[billing]}
          </Text>
        </View>
      )}
    </View>
  );
}
