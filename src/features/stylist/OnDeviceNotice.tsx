import { StyleSheet, View } from 'react-native';

import type { AiGate } from '@/features/common';
import { createThemedStyles } from '@/theme';
import { Button, Icon, IconButton, Text } from '@/ui';

import { onDeviceNoticeText } from './chatLogic';

/** Props for {@link OnDeviceNotice}. */
export interface OnDeviceNoticeProps {
  /** The screen's AI gate. Nothing is shown when the AI stylist is in use. */
  gate: AiGate;
  /** Puts the note away until the tab is opened afresh. */
  onDismiss: () => void;
  testID?: string;
}

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    root: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: theme.spacing.md,
      paddingVertical: theme.spacing.md,
      paddingLeft: theme.spacing.md + 2,
      paddingRight: theme.spacing.xs,
      borderRadius: theme.radius.md,
      backgroundColor: theme.colors.surfaceAlt,
    },
    icon: { paddingTop: 1 },
    body: { flex: 1, minWidth: 0, gap: theme.spacing.sm },
    action: { alignSelf: 'flex-start' },
    close: { marginTop: -theme.spacing.xs },
  }),
);

/**
 * The one note that says the on-device stylist is answering, what the AI stylist would add, and
 * the action that gets it: see Pro, review and allow, open the settings, or try the connection
 * again. It can be put away; every on-device reply stays marked either way.
 */
export function OnDeviceNotice({ gate, onDismiss, testID = 'stylist-notice' }: OnDeviceNoticeProps) {
  const styles = useStyles();
  const { notice } = gate;
  if (notice === null) return null;

  return (
    <View role="status" style={styles.root} testID={testID}>
      <View style={styles.icon}>
        <Icon name="phone-portrait-outline" size={18} tone="muted" />
      </View>
      <View style={styles.body}>
        <Text variant="caption" tone="muted" testID={`${testID}-text`}>
          {onDeviceNoticeText(notice.reason)}
        </Text>
        <View style={styles.action}>
          <Button
            label={notice.fixLabel}
            variant="secondary"
            size="sm"
            loading={gate.checking}
            onPress={gate.fix}
            testID={`${testID}-fix`}
          />
        </View>
      </View>
      <IconButton
        icon="close"
        size="sm"
        tone="muted"
        accessibilityLabel="Hide this note"
        onPress={onDismiss}
        style={styles.close}
        testID={`${testID}-dismiss`}
      />
    </View>
  );
}
