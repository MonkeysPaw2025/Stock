import { StyleSheet, View } from 'react-native';

import type { Garment } from '@/shared/domain';
import { createThemedStyles, MAX_CONTENT_WIDTH } from '@/theme';
import { Button, Text } from '@/ui';

import { bulkAccessibilityLabels, bulkLabels } from './bulkActions';

/** Props for {@link SelectionBar}. */
export interface SelectionBarProps {
  /** The selected garments. */
  selected: readonly Garment[];
  /** Whether every piece in view is selected, which turns "Select all" into "Select none". */
  allSelected: boolean;
  onSelectAll: () => void;
  onSelectNone: () => void;
  onLaundry: () => void;
  onArchive: () => void;
  onDelete: () => void;
}

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    bar: {
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: theme.colors.border,
      backgroundColor: theme.colors.surface,
    },
    inner: {
      width: '100%',
      maxWidth: MAX_CONTENT_WIDTH,
      alignSelf: 'center',
      paddingHorizontal: theme.spacing.lg,
      paddingTop: theme.spacing.sm,
      paddingBottom: theme.spacing.md,
      gap: theme.spacing.sm,
    },
    top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 36 },
    actions: { flexDirection: 'row', gap: theme.spacing.sm },
    action: { flex: 1 },
  }),
);

/**
 * The bar under the grid while pieces are being selected: how many, select all, and the three
 * things that can be done to them. The laundry and archive buttons say what they will do for
 * this selection (send or bring back, archive or restore).
 */
export function SelectionBar({
  selected,
  allSelected,
  onSelectAll,
  onSelectNone,
  onLaundry,
  onArchive,
  onDelete,
}: SelectionBarProps) {
  const styles = useStyles();
  const count = selected.length;
  const labels = bulkLabels(selected);
  const spoken = bulkAccessibilityLabels(selected);
  const none = count === 0;

  return (
    <View style={styles.bar} testID="wardrobe-selection-bar">
      <View style={styles.inner}>
        <View style={styles.top}>
          <Text variant="bodyStrong" accessibilityLiveRegion="polite" testID="wardrobe-selection-count">
            {none ? 'Choose pieces' : `${count} selected`}
          </Text>
          <Button
            label={allSelected ? 'Select none' : 'Select all'}
            variant="ghost"
            size="sm"
            onPress={allSelected ? onSelectNone : onSelectAll}
            testID="wardrobe-select-all"
          />
        </View>
        <View style={styles.actions}>
          <Button
            label={labels.laundry}
            accessibilityLabel={spoken.laundry}
            icon="water-outline"
            variant="secondary"
            size="sm"
            disabled={none}
            onPress={onLaundry}
            style={styles.action}
            testID="wardrobe-bulk-laundry"
          />
          <Button
            label={labels.archive}
            accessibilityLabel={spoken.archive}
            icon="archive-outline"
            variant="secondary"
            size="sm"
            disabled={none}
            onPress={onArchive}
            style={styles.action}
            testID="wardrobe-bulk-archive"
          />
          <Button
            label="Delete"
            icon="trash-outline"
            variant="danger"
            size="sm"
            disabled={none}
            onPress={onDelete}
            style={styles.action}
            testID="wardrobe-bulk-delete"
          />
        </View>
      </View>
    </View>
  );
}
