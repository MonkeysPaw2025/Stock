import { StyleSheet, View } from 'react-native';

import { useProfileStore } from '@/state';
import { createThemedStyles } from '@/theme';
import { Button, Icon, Row, Sheet, Stack, Text } from '@/ui';

import { CONSENT_FOOTNOTE, CONSENT_KEPT, CONSENT_SENT } from './consentCopy';

/** Props for {@link AiConsentSheet}. */
export interface AiConsentSheetProps {
  visible: boolean;
  /** Asked for by the close button, the scrim and Escape. Set `visible` to `false`. Leaves the stored answer as it is. */
  onClose: () => void;
  /** Called after the user agreed and `settings.aiConsent` was set to `true`. Close the sheet here. */
  onAccept?: () => void;
  /** Called after the user said no and `settings.aiConsent` was set to `false`. Defaults to `onClose`. */
  onDecline?: () => void;
  testID?: string;
}

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    item: { flexDirection: 'row', alignItems: 'flex-start', gap: theme.spacing.md },
    itemIcon: {
      width: 36,
      height: 36,
      borderRadius: theme.radius.sm,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.colors.surfaceAlt,
    },
    itemText: { flex: 1, minWidth: 0, gap: theme.spacing.xxs },
    kept: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: theme.spacing.md,
      padding: theme.spacing.md,
      borderRadius: theme.radius.md,
      backgroundColor: theme.colors.surfaceAlt,
    },
    keptText: { flex: 1, minWidth: 0, gap: theme.spacing.xxs },
    grow: { flex: 1, minWidth: 0 },
  }),
);

/**
 * Asks, once and in plain words, whether photos and wardrobe details may be sent to the AI
 * server, and records the answer in `settings.aiConsent`. Lists exactly what is sent and what
 * never is.
 *
 * "Allow" stores `true` and calls `onAccept`; "Not now" stores `false` and calls `onDecline`
 * (or `onClose`). Closing the sheet any other way changes nothing. Nothing is sent by this
 * sheet itself.
 */
export function AiConsentSheet({
  visible,
  onClose,
  onAccept,
  onDecline,
  testID = 'ai-consent-sheet',
}: AiConsentSheetProps) {
  const styles = useStyles();

  const accept = (): void => {
    useProfileStore.getState().updateSettings({ aiConsent: true });
    if (onAccept) onAccept();
    else onClose();
  };
  const decline = (): void => {
    useProfileStore.getState().updateSettings({ aiConsent: false });
    if (onDecline) onDecline();
    else onClose();
  };

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Send to the AI server?"
      description="The AI features need this. Everything else works without it."
      footer={
        <Row gap="sm">
          <Button
            label="Not now"
            variant="secondary"
            onPress={decline}
            style={styles.grow}
            testID="ai-consent-decline"
          />
          <Button label="Allow" onPress={accept} style={styles.grow} testID="ai-consent-allow" />
        </Row>
      }
      testID={testID}
    >
      <Stack gap="xl">
        <Stack gap="lg">
          <Text variant="overline" tone="muted">
            What is sent
          </Text>
          {CONSENT_SENT.map((item) => (
            <View key={item.title} style={styles.item}>
              <View style={styles.itemIcon}>
                <Icon name={item.icon} size={18} tone="muted" />
              </View>
              <View style={styles.itemText}>
                <Text variant="bodyStrong">{item.title}</Text>
                <Text variant="caption" tone="muted">
                  {item.body}
                </Text>
              </View>
            </View>
          ))}
        </Stack>
        <View style={styles.kept}>
          <Icon name="lock-closed-outline" size={18} tone="muted" />
          <View style={styles.keptText}>
            <Text variant="bodyStrong">What stays on this device</Text>
            <Text variant="caption" tone="muted">
              {CONSENT_KEPT}
            </Text>
          </View>
        </View>
        <Text variant="caption" tone="muted">
          {`${CONSENT_FOOTNOTE} You can turn this off at any time in Settings.`}
        </Text>
      </Stack>
    </Sheet>
  );
}
