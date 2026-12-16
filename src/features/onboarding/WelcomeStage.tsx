import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { APP_NAME, APP_TAGLINE } from '@/config';
import { DEMO_GARMENTS } from '@/shared/demo';
import { createThemedStyles } from '@/theme';
import { Icon, OutfitCollage, Text } from '@/ui';
import type { CollageGarment, IconName } from '@/ui';

/** The outfit drawn on the welcome: sample pieces, so the first thing on screen is what the app is about. */
const HERO_PIECES = [
  'Olive field jacket',
  'White crew tee',
  'Light wash jeans',
  'White leather sneakers',
  'Navy cap',
];

const HERO: readonly CollageGarment[] = HERO_PIECES.flatMap((name) => {
  const piece = DEMO_GARMENTS.find((garment) => garment.name === name);
  return piece ? [{ ...piece, imageRef: null }] : [];
});

const HERO_HEIGHT = 216;

/** The tagline with each of its sentences on a line of its own, so it never breaks mid-sentence. */
const TAGLINE_LINES = APP_TAGLINE.replace(/\. +/g, '.\n');

const POINTS: readonly { icon: IconName; text: string }[] = [
  { icon: 'shirt-outline', text: 'Add your clothes once, from a photo or a few taps.' },
  { icon: 'partly-sunny-outline', text: 'Get outfits picked for the weather and your day.' },
  { icon: 'calendar-outline', text: 'Plan the week and see what you really wear.' },
];

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    root: { flex: 1, justifyContent: 'center', gap: theme.spacing.xxl, paddingVertical: theme.spacing.lg },
    hero: { minHeight: HERO_HEIGHT },
    titles: { gap: theme.spacing.sm },
    points: { gap: theme.spacing.lg },
    point: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md },
    pointIcon: {
      width: 40,
      height: 40,
      borderRadius: theme.radius.md,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.colors.surfaceAlt,
    },
    pointText: { flex: 1, minWidth: 0 },
  }),
);

/** The first screen: the name, what the app does in three lines, and an outfit to look at. */
export function WelcomeStage() {
  const styles = useStyles();
  const [width, setWidth] = useState(0);

  return (
    <View style={styles.root} testID="onboarding-welcome">
      <View
        style={styles.hero}
        onLayout={(event) => {
          const next = Math.round(event.nativeEvent.layout.width);
          if (next !== width) setWidth(next);
        }}
      >
        {width > 0 ? (
          <OutfitCollage
            garments={HERO}
            width={width}
            height={HERO_HEIGHT}
            accessibilityLabel="A sample outfit: jacket, tee, jeans, sneakers and a cap"
          />
        ) : null}
      </View>
      <View style={styles.titles}>
        <Text variant="overline" tone="accent">
          {APP_NAME}
        </Text>
        <Text variant="display" accessibilityRole="header" testID="onboarding-welcome-title">
          {TAGLINE_LINES}
        </Text>
      </View>
      <View style={styles.points}>
        {POINTS.map((point) => (
          <View key={point.text} style={styles.point}>
            <View style={styles.pointIcon}>
              <Icon name={point.icon} size={20} tone="muted" />
            </View>
            <Text variant="body" style={styles.pointText}>
              {point.text}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}
