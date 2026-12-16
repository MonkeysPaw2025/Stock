import { Link } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { routes } from '@/routes';
import { createThemedStyles, HIT_TARGET, MAX_CONTENT_WIDTH } from '@/theme';

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    screen: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.colors.bg,
      paddingHorizontal: theme.spacing.xxl,
    },
    body: { width: '100%', maxWidth: MAX_CONTENT_WIDTH, alignItems: 'center', gap: theme.spacing.md },
    title: { ...theme.typography.title, color: theme.colors.text, textAlign: 'center' },
    text: { ...theme.typography.body, color: theme.colors.textMuted, textAlign: 'center' },
    link: {
      minHeight: HIT_TARGET + 4,
      minWidth: 160,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: theme.spacing.md,
      paddingHorizontal: theme.spacing.xxl,
      borderRadius: theme.radius.lg,
      // The one action on the screen, so it carries the accent like every other screen's.
      backgroundColor: theme.colors.accent,
    },
    linkLabel: { ...theme.typography.bodyStrong, color: theme.colors.onAccent },
    linkLabelPressed: { opacity: 0.7 },
  }),
);

export default function NotFoundScreen() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();

  return (
    <View
      style={[styles.screen, { paddingTop: insets.top, paddingBottom: insets.bottom }]}
      testID="not-found-screen"
    >
      <View style={styles.body}>
        <Text accessibilityRole="header" style={styles.title}>
          Nothing here
        </Text>
        <Text style={styles.text}>This page does not exist, or it has moved.</Text>
        {/* `Link asChild` merges its props into the child and only understands a flat style object:
            a style array throws and a style function is dropped. Press feedback goes on the label. */}
        <Link href={routes.today()} replace asChild>
          <Pressable accessibilityRole="link" style={styles.link} testID="not-found-home">
            {({ pressed }) => (
              <Text style={[styles.linkLabel, pressed && styles.linkLabelPressed]}>Back to Today</Text>
            )}
          </Pressable>
        </Link>
      </View>
    </View>
  );
}
