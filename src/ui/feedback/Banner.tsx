import { Pressable, StyleSheet, View } from 'react-native';

import { createThemedStyles, HIT_TARGET, useTheme } from '@/theme';

import { IconButton } from '../controls/IconButton';
import { Icon } from '../Icon';
import type { IconName } from '../Icon';
import { CHROME_FONT_SCALE, pressFeedback } from '../internal/a11y';
import type { InteractionState } from '../internal/a11y';
import { statusColors } from '../internal/tones';
import type { StatusTone } from '../internal/tones';
import { Text } from '../Text';

/** What a {@link Banner} is telling the user. */
export type BannerTone = 'info' | 'success' | 'warning' | 'danger';

/** Props for {@link Banner}. */
export interface BannerProps {
  /** Defaults to `info`. */
  tone?: BannerTone;
  title?: string;
  message: string;
  /** Overrides the tone's default icon. */
  icon?: IconName;
  /** One follow-up, such as "Retry" or "Open settings". */
  action?: { label: string; onPress: () => void; testID?: string };
  /** Shows a close button and calls this when it is pressed. */
  onDismiss?: () => void;
  testID?: string;
}

const TONES: Record<BannerTone, { status: StatusTone; icon: IconName }> = {
  info: { status: 'neutral', icon: 'information-circle' },
  success: { status: 'success', icon: 'checkmark-circle' },
  warning: { status: 'warning', icon: 'alert-circle' },
  danger: { status: 'danger', icon: 'warning' },
};

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    root: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: theme.spacing.md,
      padding: theme.spacing.md + 2,
      borderRadius: theme.radius.md,
    },
    // Centres the 20 pt icon on the first line of text: the title's line is taller than the message's.
    iconWithTitle: { paddingTop: 1 },
    iconWithMessage: { marginTop: -0.5 },
    body: { flex: 1, minWidth: 0, gap: theme.spacing.xxs },
    action: {
      flexDirection: 'row',
      alignItems: 'center',
      alignSelf: 'flex-start',
      gap: theme.spacing.xxs,
      minHeight: HIT_TARGET,
      minWidth: HIT_TARGET,
      // The label is small; the target is not. Keep the banner compact.
      marginBottom: -theme.spacing.md,
      marginTop: -theme.spacing.xs,
    },
    actionLabel: { textDecorationLine: 'underline' },
    // On top of the small icon button's own compact margin, to tuck it into the corner.
    dismiss: { margin: -theme.spacing.md },
  }),
);

/**
 * An inline message tied to the content around it: a tinted panel with an icon, text and an
 * optional action. `info` is a quiet neutral panel; the other tones are tinted. Warnings and
 * errors are announced immediately, the rest politely.
 */
export function Banner({ tone = 'info', title, message, icon, action, onDismiss, testID }: BannerProps) {
  const styles = useStyles();
  const theme = useTheme();
  const config = TONES[tone];
  const palette = statusColors(theme, config.status);
  const urgent = tone === 'warning' || tone === 'danger';

  return (
    <View
      accessibilityRole={urgent ? 'alert' : undefined}
      role={urgent ? 'alert' : 'status'}
      accessibilityLiveRegion={urgent ? 'assertive' : 'polite'}
      style={[styles.root, { backgroundColor: palette.soft }]}
      testID={testID}
    >
      <View style={title ? styles.iconWithTitle : styles.iconWithMessage}>
        <Icon name={icon ?? config.icon} size={20} color={palette.strong} />
      </View>
      <View style={styles.body}>
        {title ? <Text variant="bodyStrong">{title}</Text> : null}
        <Text variant={title ? 'caption' : 'label'}>{message}</Text>
        {action ? (
          <Pressable
            accessibilityRole="button"
            onPress={action.onPress}
            style={(state: InteractionState) => [styles.action, { opacity: pressFeedback(state) }]}
            testID={action.testID}
          >
            <Text variant="label" maxFontSizeMultiplier={CHROME_FONT_SCALE} style={styles.actionLabel}>
              {action.label}
            </Text>
          </Pressable>
        ) : null}
      </View>
      {onDismiss ? (
        <IconButton
          icon="close"
          size="sm"
          accessibilityLabel="Dismiss"
          onPress={onDismiss}
          style={styles.dismiss}
          testID={testID ? `${testID}-dismiss` : undefined}
        />
      ) : null}
    </View>
  );
}
