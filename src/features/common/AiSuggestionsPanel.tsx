import { StyleSheet, View } from 'react-native';

import { createThemedStyles } from '@/theme';
import { Banner, Button, Icon, Spinner, Text } from '@/ui';

import { AiNotice } from './AiNotice';
import { pluralize } from './format';
import type { AiGate } from './useAi';
import { SERVER_ASK_BLOCK_MESSAGES } from './useOutfitSuggestions';
import type { OutfitSuggestions } from './useOutfitSuggestions';

/** Props for {@link AiSuggestionsPanel}. */
export interface AiSuggestionsPanelProps {
  /** The screen's gate. The consent sheet is rendered by the screen, not here. */
  gate: AiGate;
  /** The server half of the screen's suggestions (`useOutfitSuggestions().server`). */
  server: OutfitSuggestions['server'];
  /**
   * Draw nothing in a build without a server, instead of the line that says so. For a screen
   * where the device's outfits are the whole answer and the AI is an extra. Defaults to `false`.
   */
  quietWithoutServer?: boolean;
  /**
   * Prefix of the test ids. The idle panel carries it as is; the other states add `-running`,
   * `-error`, `-done`, `-notice` and `-blocked`, and the controls `-ask`, `-cancel`, `-retry`
   * and `-dismiss`.
   */
  testID: string;
}

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    panel: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: theme.spacing.md,
      minHeight: 64,
      paddingVertical: theme.spacing.md,
      paddingHorizontal: theme.spacing.lg,
      borderRadius: theme.radius.md,
      backgroundColor: theme.colors.surfaceAlt,
    },
    text: { flex: 1, minWidth: 0, gap: theme.spacing.xxs },
    blocked: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: theme.spacing.sm,
      paddingHorizontal: theme.spacing.xs,
    },
    blockedText: { flex: 1, minWidth: 0 },
  }),
);

/** The line under the title and the button, by what stands between the user and the server. */
const ASK = {
  ready: {
    caption: 'Sends the details of your pieces and the forecast to the AI server.',
    label: 'Ask',
    spoken: 'Ask the AI stylist for outfits',
  },
  no_consent: {
    caption: 'It needs the details of your pieces. You are asked before anything is sent.',
    label: 'Ask',
    spoken: 'Ask the AI stylist for outfits',
  },
  not_pro: {
    caption: 'Part of Pro. The outfits above are made on this device and stay free.',
    label: 'See Pro',
    spoken: 'See what Pro adds',
  },
} as const;

/**
 * The AI stylist's outfits for the same day and occasion, as an explicit action under the ones
 * picked on the device. Nothing is sent until the user asks, and what the device picked stays on
 * screen until the server has answered with outfits that match the wardrobe.
 *
 * - No server in this build, server down, or no model: one line that says so with its fix.
 * - Not Pro, or no consent yet: the button leads through what is missing.
 * - Asking: a spinner and "Cancel".
 * - Failed: the reason, the device's outfits untouched, and "Try again" when that can help.
 * - Answered: whose outfits these are, how they are scored, and the way back.
 */
export function AiSuggestionsPanel({
  gate,
  server,
  quietWithoutServer = false,
  testID,
}: AiSuggestionsPanelProps) {
  const styles = useStyles();

  if (server.status === 'running') {
    return (
      <View role="status" style={styles.panel} testID={`${testID}-running`}>
        <Spinner label="Asking the AI stylist" />
        <View style={styles.text}>
          <Text variant="label">Asking the AI stylist</Text>
          <Text variant="caption" tone="muted">
            The outfits above stay until it answers.
          </Text>
        </View>
        <Button
          label="Cancel"
          variant="ghost"
          size="sm"
          onPress={server.cancel}
          testID={`${testID}-cancel`}
        />
      </View>
    );
  }

  if (server.status === 'failed' && server.error) {
    return (
      <Banner
        tone="danger"
        title="The AI stylist could not answer"
        message={`${server.error.message} The outfits picked on this device are still here.`}
        action={
          server.error.retryable
            ? { label: 'Try again', onPress: () => gate.request(server.retry), testID: `${testID}-retry` }
            : undefined
        }
        onDismiss={server.dismiss}
        testID={`${testID}-error`}
      />
    );
  }

  if (server.status === 'done') {
    return (
      <View style={styles.panel} testID={`${testID}-done`}>
        <Icon name="sparkles" size={20} tone="accent" />
        <View style={styles.text}>
          <Text variant="label">From the AI stylist</Text>
          <Text variant="caption" tone="muted" testID={`${testID}-done-note`}>
            {server.droppedCount > 0
              ? `${pluralize(server.droppedCount, 'suggestion')} left out for not matching your wardrobe. Scores are worked out on this device.`
              : 'Scores are worked out on this device, the same way as for its own picks.'}
          </Text>
        </View>
        <Button
          label="Device picks"
          variant="secondary"
          size="sm"
          accessibilityLabel="Back to the outfits picked on this device"
          onPress={server.dismiss}
          testID={`${testID}-dismiss`}
        />
      </View>
    );
  }

  if (gate.reason === 'no_server' && quietWithoutServer) return null;

  if (gate.reason === 'no_server' || gate.reason === 'unreachable' || gate.reason === 'no_model') {
    return <AiNotice gate={gate} variant="inline" hostConsentSheet={false} testID={`${testID}-notice`} />;
  }

  if (server.blocked !== null) {
    return (
      <View style={styles.blocked} testID={`${testID}-blocked`}>
        <Icon name="information-circle-outline" size={18} tone="muted" />
        <Text variant="caption" tone="muted" style={styles.blockedText}>
          {SERVER_ASK_BLOCK_MESSAGES[server.blocked]}
        </Text>
      </View>
    );
  }

  const ask = ASK[gate.reason ?? 'ready'];

  return (
    <View style={styles.panel} testID={testID}>
      <Icon name="sparkles-outline" size={20} tone="muted" />
      <View style={styles.text}>
        <Text variant="label">Ask the AI stylist</Text>
        <Text variant="caption" tone="muted" testID={`${testID}-caption`}>
          {ask.caption}
        </Text>
      </View>
      <Button
        label={ask.label}
        variant="secondary"
        size="sm"
        accessibilityLabel={ask.spoken}
        onPress={() => gate.request(server.ask)}
        testID={`${testID}-ask`}
      />
    </View>
  );
}
