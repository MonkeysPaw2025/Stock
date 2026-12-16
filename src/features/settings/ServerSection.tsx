import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { API_BASE_URL, PRO_GATES_AI } from '@/config';
import { CONSENT_FOOTNOTE, CONSENT_KEPT, CONSENT_SENT, lowerFirst, useEntitlements } from '@/features/common';
import { useProfileStore, useSessionStore } from '@/state';
import { createThemedStyles } from '@/theme';
import {
  Badge,
  Button,
  Card,
  Divider,
  Icon,
  ListRow,
  Section,
  Spinner,
  Text,
  ToggleRow,
  useToast,
} from '@/ui';
import type { BadgeTone } from '@/ui';

import { describeServer, serverHost } from './settingsLogic';
import type { ServerDescription } from './settingsLogic';

const BADGE_TONES: Record<ServerDescription['tone'], BadgeTone> = {
  neutral: 'neutral',
  success: 'success',
  warning: 'warning',
  danger: 'danger',
};

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    status: { gap: theme.spacing.md, padding: theme.spacing.lg },
    statusHead: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm },
    statusTitle: { flex: 1, minWidth: 0 },
    statusFoot: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md },
    host: { flex: 1, minWidth: 0 },
    row: { paddingHorizontal: theme.spacing.lg },
    sent: { gap: theme.spacing.md },
    item: { flexDirection: 'row', alignItems: 'flex-start', gap: theme.spacing.sm },
    itemText: { flex: 1, minWidth: 0 },
    dot: { paddingTop: 3 },
  }),
);

/**
 * The AI stylist's server: whether this build has one, whether it is answering and has a model
 * (with a way to check again), whether the plan includes it, and the consent switch with the
 * exact list of what is sent once it is on. In a build without a server there is nothing to
 * consent to, and the section says that instead of offering a switch.
 */
export function ServerSection() {
  const styles = useStyles();
  const toast = useToast();
  const apiStatus = useSessionStore((state) => state.apiStatus);
  const consent = useProfileStore((state) => state.settings.aiConsent);
  const { isPro, openPaywall } = useEntitlements();
  const [checking, setChecking] = useState(false);

  const configured = apiStatus !== 'unconfigured';
  // While a check runs, say so rather than showing the answer that is being replaced.
  const shown = describeServer(checking ? 'unknown' : apiStatus);
  const host = serverHost(API_BASE_URL);

  const check = (): void => {
    if (checking) return;
    setChecking(true);
    void useSessionStore
      .getState()
      .checkApi()
      .then(() => {
        const after = describeServer(useSessionStore.getState().apiStatus);
        toast.show({
          message: `AI server: ${after.state.toLowerCase()}`,
          tone: after.tone === 'success' ? 'success' : after.tone === 'danger' ? 'danger' : 'neutral',
        });
      })
      .finally(() => setChecking(false));
  };

  return (
    <Section
      title="AI stylist server"
      description="Photo tagging, outfit checks, the AI stylist and colours from a photo run on a server. Everything else runs on this device."
      testID="settings-ai"
    >
      <Card padding="none">
        <View style={styles.status} testID="settings-server-status">
          <View style={styles.statusHead}>
            <Text variant="bodyStrong" style={styles.statusTitle}>
              Server
            </Text>
            {checking || apiStatus === 'unknown' ? <Spinner label="Checking the server" /> : null}
            <Badge
              label={shown.state}
              tone={BADGE_TONES[shown.tone]}
              size="sm"
              testID="settings-server-state"
            />
          </View>
          <Text variant="caption" tone="muted" testID="settings-server-message">
            {shown.message}
          </Text>
          {configured ? (
            <View style={styles.statusFoot}>
              <Text
                variant="caption"
                tone="faint"
                numberOfLines={1}
                style={styles.host}
                testID="settings-server-host"
              >
                {host}
              </Text>
              <Button
                label="Check again"
                variant="secondary"
                size="sm"
                icon="refresh"
                loading={checking}
                onPress={check}
                testID="settings-server-check"
              />
            </View>
          ) : null}
        </View>

        {configured && PRO_GATES_AI ? (
          <>
            <Divider inset="lg" />
            <ListRow
              title="Your plan"
              subtitle={isPro ? 'Pro includes the AI features.' : 'The AI features are part of Pro.'}
              icon="sparkles-outline"
              value={isPro ? 'Included' : 'See Pro'}
              onPress={() => openPaywall('ai')}
              testID="settings-ai-plan"
            />
          </>
        ) : null}

        <Divider inset="lg" />
        <View style={styles.row}>
          <ToggleRow
            label="Allow sending to the AI server"
            description={
              !configured
                ? 'Nothing can be sent from this build.'
                : consent
                  ? 'On. The AI features may send what is listed below.'
                  : 'Off. Nothing leaves this device.'
            }
            icon="shield-checkmark-outline"
            value={configured && consent}
            disabled={!configured}
            onValueChange={(next) => useProfileStore.getState().updateSettings({ aiConsent: next })}
            testID="settings-consent-toggle"
          />
        </View>
      </Card>

      {configured ? (
        <Card variant="recessed" testID="settings-consent-details">
          <View style={styles.sent}>
            <Text variant="overline" tone="muted">
              {consent ? 'What is sent' : 'What would be sent'}
            </Text>
            {CONSENT_SENT.map((item) => (
              <View key={item.title} style={styles.item}>
                <View style={styles.dot}>
                  <Icon name="ellipse" size={6} tone="muted" />
                </View>
                <Text variant="caption" style={styles.itemText}>
                  {`${item.title}. ${item.body}`}
                </Text>
              </View>
            ))}
            <View style={styles.item}>
              <Icon name="lock-closed-outline" size={14} tone="muted" />
              <Text variant="caption" tone="muted" style={styles.itemText}>
                {`Never sent: ${lowerFirst(CONSENT_KEPT)}`}
              </Text>
            </View>
            <Text variant="caption" tone="muted">
              {CONSENT_FOOTNOTE}
            </Text>
          </View>
        </Card>
      ) : null}
    </Section>
  );
}
