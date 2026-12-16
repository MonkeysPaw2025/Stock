import { Pressable, StyleSheet, View } from 'react-native';

import { formatList, garmentStateLabel, pressOpacity } from '@/features/common';
import type { PressState } from '@/features/common';
import type { Garment } from '@/shared/domain';
import { createThemedStyles, HIT_TARGET } from '@/theme';
import { Badge, GarmentImage, Icon, IconButton, Text } from '@/ui';

import type { BuilderRow } from './outfitLogic';

/** Props for {@link BuilderRowView}. */
export interface BuilderRowViewProps {
  row: BuilderRow;
  /** The row's pieces, in display order. */
  garments: readonly Garment[];
  /** Replaces the usual prompt of an empty row, for example when a one-piece makes it unnecessary. */
  emptyHint?: string;
  /** Opens the picker for the row. */
  onPress: () => void;
  /** Takes the row's pieces out. */
  onClear: () => void;
}

const THUMB = 44;
const MAX_THUMBS = 3;

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    root: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: theme.spacing.xs,
      paddingLeft: theme.spacing.lg,
      paddingRight: theme.spacing.sm,
    },
    main: {
      flex: 1,
      minWidth: 0,
      flexDirection: 'row',
      alignItems: 'center',
      gap: theme.spacing.md,
      minHeight: 68,
      paddingVertical: theme.spacing.md,
    },
    text: { flex: 1, minWidth: 0, gap: theme.spacing.xxs },
    thumbs: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.xs },
    add: {
      width: THUMB,
      height: THUMB,
      borderRadius: theme.radius.sm,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
      borderStyle: 'dashed',
      borderColor: theme.colors.border,
    },
    trailing: { width: HIT_TARGET, alignItems: 'center' },
  }),
);

/**
 * One row of the builder: what it is for, the pieces in it, and a tap that opens the picker
 * filtered to it. A filled row can be emptied with the button at its end.
 */
export function BuilderRowView({ row, garments, emptyHint, onPress, onClear }: BuilderRowViewProps) {
  const styles = useStyles();
  const filled = garments.length > 0;
  const names = formatList(garments.map((garment) => garment.name));
  const states = [
    ...new Set(garments.map((garment) => garmentStateLabel(garment)).filter((state) => state !== null)),
  ];
  const caption = filled ? names : (emptyHint ?? row.prompt);
  const shownThumbs = garments.slice(0, MAX_THUMBS);
  const hidden = garments.length - shownThumbs.length;

  return (
    <View style={styles.root} testID={`builder-row-${row.id}`}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={filled ? `${row.label}: ${names}` : `${row.label}: empty`}
        accessibilityHint={filled ? 'Opens the picker to change it' : 'Opens the picker'}
        onPress={onPress}
        style={(press: PressState) => [styles.main, { opacity: pressOpacity(press) }]}
        testID={`builder-row-${row.id}-open`}
      >
        <View style={styles.text}>
          <Text variant="bodyStrong">{row.label}</Text>
          <Text variant="caption" tone="muted" numberOfLines={2} testID={`builder-row-${row.id}-caption`}>
            {caption}
          </Text>
          {states.length > 0 ? (
            <Badge label={states.join(' · ')} tone="warning" size="sm" icon="alert-circle" />
          ) : null}
        </View>
        <View style={styles.thumbs}>
          {filled ? (
            <>
              {shownThumbs.map((garment) => (
                <GarmentImage
                  key={garment.id}
                  garment={garment}
                  size={THUMB}
                  radius="sm"
                  dimmed={garmentStateLabel(garment) !== null}
                />
              ))}
              {hidden > 0 ? (
                <Badge label={`+${hidden}`} size="sm" accessibilityLabel={`${hidden} more`} />
              ) : null}
            </>
          ) : (
            <View style={styles.add}>
              <Icon name="add" size={20} tone="muted" />
            </View>
          )}
        </View>
      </Pressable>
      <View style={styles.trailing}>
        {filled ? (
          <IconButton
            icon="close"
            size="sm"
            tone="muted"
            accessibilityLabel={
              garments.length === 1 ? `Remove ${names}` : `Clear ${row.label.toLowerCase()}`
            }
            onPress={onClear}
            testID={`builder-row-${row.id}-clear`}
          />
        ) : (
          <Icon name="chevron-forward" size={18} tone="faint" />
        )}
      </View>
    </View>
  );
}
