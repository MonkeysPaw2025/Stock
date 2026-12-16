import { StyleSheet, View } from 'react-native';

import { createThemedStyles } from '@/theme';
import { Icon, Text } from '@/ui';

/** Props for {@link SourceNote}. */
export interface SourceNoteProps {
  /** Who produced what follows: the AI server, or the rules on this device. */
  source: 'ai' | 'device';
  /** Replaces the default words ("From the AI stylist", "Scored on this device"). */
  label?: string;
  testID?: string;
}

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    root: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.xs + 2, minHeight: 18 },
  }),
);

/**
 * The line above a result that says where it came from. Every result on the stylist's tools
 * carries one, so an answer from the device is never read as the AI stylist's, or the reverse.
 */
export function SourceNote({ source, label, testID }: SourceNoteProps) {
  const styles = useStyles();
  const words = label ?? (source === 'ai' ? 'From the AI stylist' : 'Scored on this device');
  return (
    <View style={styles.root}>
      <Icon name={source === 'ai' ? 'sparkles-outline' : 'phone-portrait-outline'} size={13} tone="muted" />
      <Text variant="overline" tone="muted" testID={testID}>
        {words}
      </Text>
    </View>
  );
}
