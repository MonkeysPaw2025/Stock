import { StyleSheet, View } from 'react-native';

import { createThemedStyles } from '@/theme';
import { Icon, Text } from '@/ui';
import type { IconName } from '@/ui';

/** Props for {@link FeatureLead}. */
export interface FeatureLeadProps {
  icon: IconName;
  /** What the feature does, in a few words. */
  title: string;
  /** One or two sentences on what comes back. */
  body: string;
  testID?: string;
}

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    root: { flexDirection: 'row', alignItems: 'flex-start', gap: theme.spacing.md },
    medallion: {
      width: 44,
      height: 44,
      borderRadius: 22,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.colors.surfaceAlt,
    },
    text: { flex: 1, minWidth: 0, gap: theme.spacing.xxs },
  }),
);

/**
 * What an AI feature is and what it gives back, for when it cannot be used right now. It goes
 * above the notice that says why, so the screen reads: what this is, what is missing, what
 * works instead.
 */
export function FeatureLead({ icon, title, body, testID }: FeatureLeadProps) {
  const styles = useStyles();
  return (
    <View style={styles.root} testID={testID}>
      <View style={styles.medallion}>
        <Icon name={icon} size={20} tone="muted" />
      </View>
      <View style={styles.text}>
        <Text variant="subheading" accessibilityRole="header" aria-level={2}>
          {title}
        </Text>
        <Text variant="body" tone="muted">
          {body}
        </Text>
      </View>
    </View>
  );
}
