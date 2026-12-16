import { StyleSheet, View } from 'react-native';

import { createThemedStyles } from '@/theme';
import { Button, Icon, Text } from '@/ui';
import type { IconName } from '@/ui';

import type { AiUnavailableReason } from './aiAvailability';
import { AiConsentSheet } from './AiConsentSheet';
import type { AiGate } from './useAi';

/** Props for {@link AiNotice}. */
export interface AiNoticeProps {
  /** The screen's gate, from `useAiGate()`. */
  gate: AiGate;
  /**
   * `card` (default) is a quiet panel with a title, one sentence and the fix. `inline` is a
   * single line with the title and the fix, for tight places such as under a button.
   */
  variant?: 'card' | 'inline';
  /**
   * What the app does instead, appended to the sentence: "Showing outfits picked on this
   * device." Leave it out when there is no fallback.
   */
  fallback?: string;
  /** Render the consent sheet for this gate. Defaults to `true`. Turn it off when the screen renders it itself. */
  hostConsentSheet?: boolean;
  testID?: string;
}

const ICONS: Record<AiUnavailableReason, IconName> = {
  no_server: 'cloud-offline-outline',
  unreachable: 'cloud-offline-outline',
  no_model: 'construct-outline',
  not_pro: 'sparkles-outline',
  no_consent: 'shield-checkmark-outline',
};

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    card: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: theme.spacing.md,
      padding: theme.spacing.md + 2,
      borderRadius: theme.radius.md,
      backgroundColor: theme.colors.surfaceAlt,
    },
    icon: { paddingTop: 1 },
    body: { flex: 1, minWidth: 0, gap: theme.spacing.sm },
    text: { gap: theme.spacing.xxs },
    inline: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm, minHeight: 44 },
    inlineText: { flex: 1, minWidth: 0 },
  }),
);

/**
 * Says why the AI features are not in use and offers the one action that fixes it: open the
 * settings, see Pro, review and allow, or try the connection again. Renders nothing when AI is
 * ready.
 *
 * It also hosts the consent sheet of the gate it is given, so a screen that renders one
 * `AiNotice` needs nothing else for `gate.request(...)` to work. Render it once per gate.
 */
export function AiNotice({
  gate,
  variant = 'card',
  fallback,
  hostConsentSheet = true,
  testID = 'ai-notice',
}: AiNoticeProps) {
  const styles = useStyles();
  const { notice } = gate;
  const sheet = hostConsentSheet ? <AiConsentSheet {...gate.consentSheet} /> : null;

  if (notice === null) return sheet;

  const action = (
    <Button
      label={notice.fixLabel}
      variant="secondary"
      size="sm"
      loading={gate.checking}
      onPress={gate.fix}
      testID={`${testID}-fix`}
    />
  );

  if (variant === 'inline') {
    return (
      <>
        <View role="status" style={styles.inline} testID={testID}>
          <Icon name={ICONS[notice.reason]} size={18} tone="muted" />
          <Text variant="caption" tone="muted" style={styles.inlineText} testID={`${testID}-title`}>
            {notice.title}
          </Text>
          {action}
        </View>
        {sheet}
      </>
    );
  }

  return (
    <>
      <View role="status" style={styles.card} testID={testID}>
        <View style={styles.icon}>
          <Icon name={ICONS[notice.reason]} size={20} tone="muted" />
        </View>
        <View style={styles.body}>
          <View style={styles.text}>
            <Text variant="bodyStrong" testID={`${testID}-title`}>
              {notice.title}
            </Text>
            <Text variant="caption" tone="muted">
              {fallback ? `${notice.message} ${fallback}` : notice.message}
            </Text>
          </View>
          <View style={START}>{action}</View>
        </View>
      </View>
      {sheet}
    </>
  );
}

const START = { alignSelf: 'flex-start' } as const;
