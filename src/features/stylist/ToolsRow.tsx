import { useRouter } from 'expo-router';
import { ScrollView, StyleSheet, useWindowDimensions } from 'react-native';

import { routes } from '@/routes';
import { createThemedStyles } from '@/theme';
import { Chip } from '@/ui';

/** Narrower than this and the three chips only fit side by side without their icons. */
const ICONS_FROM_WIDTH = 480;

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    scroll: { flexGrow: 0 },
    content: {
      gap: theme.spacing.sm,
      paddingHorizontal: theme.spacing.lg,
      paddingTop: theme.spacing.xxs,
      paddingBottom: theme.spacing.md,
    },
  }),
);

/**
 * The stylist's tools, one tap from the conversation: check an outfit, compare two, and ask
 * whether something is worth buying. Each opens over the tab and comes back to it.
 */
export function ToolsRow() {
  const styles = useStyles();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const icons = width >= ICONS_FROM_WIDTH;

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.scroll}
      contentContainerStyle={styles.content}
      accessibilityLabel="Stylist tools"
      testID="stylist-tools"
    >
      <Chip
        label="Outfit check"
        icon={icons ? 'scan-outline' : undefined}
        onPress={() => router.push(routes.outfitCheck())}
        testID="stylist-tool-check"
      />
      <Chip
        label="Battle"
        icon={icons ? 'git-compare-outline' : undefined}
        accessibilityLabel="Outfit battle"
        onPress={() => router.push(routes.battle())}
        testID="stylist-tool-battle"
      />
      <Chip
        label="Should I buy this"
        icon={icons ? 'pricetag-outline' : undefined}
        onPress={() => router.push(routes.shop())}
        testID="stylist-tool-shop"
      />
    </ScrollView>
  );
}
