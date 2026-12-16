import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { GarmentPickerSheet, useAddPiece } from '@/features/common';
import { routes } from '@/routes';
import { createThemedStyles } from '@/theme';
import { Card, Icon, Section, Text } from '@/ui';
import type { IconName } from '@/ui';

interface Shortcut {
  id: 'style' | 'check' | 'stylist' | 'shop';
  icon: IconName;
  title: string;
  caption: string;
}

const SHORTCUTS: readonly (readonly [Shortcut, Shortcut])[] = [
  [
    { id: 'style', icon: 'shirt-outline', title: 'Style one piece', caption: 'Outfits built around it' },
    {
      id: 'check',
      icon: 'scan-outline',
      title: 'Check an outfit',
      caption: 'A second look before you leave',
    },
  ],
  [
    {
      id: 'stylist',
      icon: 'chatbubble-ellipses-outline',
      title: 'Ask the stylist',
      caption: 'In your own words',
    },
    {
      id: 'shop',
      icon: 'pricetag-outline',
      title: 'Should I buy this',
      caption: 'See what it goes with first',
    },
  ],
];

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    grid: { gap: theme.spacing.md },
    row: { flexDirection: 'row', alignItems: 'stretch', gap: theme.spacing.md },
    tile: { flex: 1, minWidth: 0 },
    tileBody: { gap: theme.spacing.md },
    medallion: {
      width: 36,
      height: 36,
      borderRadius: theme.radius.md,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.colors.surfaceAlt,
    },
    text: { gap: theme.spacing.xxs },
  }),
);

/**
 * Short ways into the rest of the app: style one piece, check an outfit, ask the stylist, and
 * shopping advice. "Style one piece" asks which piece first, then opens the generator with it.
 */
export function Shortcuts() {
  const styles = useStyles();
  const router = useRouter();
  const addPiece = useAddPiece();
  const [pickerOpen, setPickerOpen] = useState(false);

  const open = (id: Shortcut['id']): void => {
    switch (id) {
      case 'style':
        setPickerOpen(true);
        return;
      case 'check':
        router.push(routes.outfitCheck());
        return;
      case 'stylist':
        router.push(routes.stylist());
        return;
      case 'shop':
        router.push(routes.shop());
        return;
    }
  };

  return (
    <View>
      <Section title="More to do" testID="today-shortcuts">
        <View style={styles.grid}>
          {SHORTCUTS.map((pair) => (
            <View key={pair[0].id} style={styles.row}>
              {pair.map((shortcut) => (
                <Card
                  key={shortcut.id}
                  onPress={() => open(shortcut.id)}
                  accessibilityLabel={`${shortcut.title}. ${shortcut.caption}`}
                  style={styles.tile}
                  testID={`today-shortcut-${shortcut.id}`}
                >
                  <View style={styles.tileBody}>
                    <View style={styles.medallion}>
                      <Icon name={shortcut.icon} size={18} tone="muted" />
                    </View>
                    <View style={styles.text}>
                      <Text variant="bodyStrong">{shortcut.title}</Text>
                      <Text variant="caption" tone="muted">
                        {shortcut.caption}
                      </Text>
                    </View>
                  </View>
                </Card>
              ))}
            </View>
          ))}
        </View>
      </Section>
      <GarmentPickerSheet
        visible={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onSubmit={(itemIds) => {
          setPickerOpen(false);
          const id = itemIds[0];
          if (id) router.push(routes.outfitGenerate({ mustInclude: id }));
        }}
        title="Which piece?"
        onAddGarment={() => {
          setPickerOpen(false);
          addPiece();
        }}
        testID="today-style-picker"
      />
    </View>
  );
}
