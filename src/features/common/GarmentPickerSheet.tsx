import { useMemo, useState } from 'react';
import { FlatList, StyleSheet, useWindowDimensions, View } from 'react-native';

import { SLOT_LABELS } from '@/engine';
import type { Slot } from '@/engine';
import type { Garment } from '@/shared/domain';
import { CATEGORY_LABELS } from '@/shared/taxonomy';
import type { Category } from '@/shared/taxonomy';
import { useWardrobeStore } from '@/state';
import { createThemedStyles, MAX_CONTENT_WIDTH, useTheme } from '@/theme';
import { Button, ChipGroup, EmptyState, GarmentTile, SearchField, Sheet } from '@/ui';
import type { ChipOption } from '@/ui';

import { formatPieceCount, garmentStateLabel, lowerFirst, subcategoryLabel } from './format';
import { categoryCounts, filterGarments, sortForPicker, toggleSelection } from './garmentFilter';

/** Props for {@link GarmentPickerSheet}. */
export interface GarmentPickerSheetProps {
  visible: boolean;
  /** Set `visible` to `false`. Closing without confirming changes nothing. */
  onClose: () => void;
  /**
   * Called with the chosen ids. With `multiple`, when the footer button is pressed (possibly
   * with an empty list); otherwise as soon as a piece is tapped. Close the sheet here.
   */
  onSubmit: (itemIds: string[]) => void;
  /** Choose several pieces. Defaults to `false`: one tap picks and submits. */
  multiple?: boolean;
  /** With `multiple`: the pieces already chosen when the sheet opens. */
  selectedIds?: readonly string[];
  /** With `multiple`: most pieces that can be chosen. */
  max?: number;
  /** Offer only pieces worn in these outfit slots, for example `['shoes']` when swapping shoes. */
  slots?: readonly Slot[];
  /** Pieces to leave out, by id (for example the piece being replaced). */
  excludeIds?: readonly string[];
  /** Whether pieces in the laundry or archived can be chosen. Defaults to `true`; they are marked either way. */
  allowUnavailable?: boolean;
  /** Sheet title. Defaults to "Choose a piece" or "Choose pieces". */
  title?: string;
  /** Offered in the empty state when the wardrobe has nothing to choose from. */
  onAddGarment?: () => void;
  testID?: string;
}

/** Three tiles across on a phone, four once the sheet is as wide as it gets. */
const columnsFor = (panelWidth: number): number => (panelWidth >= 520 ? 4 : 3);
const GAP = 12;
const SHEET_PADDING = 20;
/** Height of one grid row: a square picture, the gap to the text, and two lines of label plus a caption. */
const TEXT_HEIGHT = 8 + 38 + 2 + 18;

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    controls: { gap: theme.spacing.md, paddingBottom: theme.spacing.md },
    row: { gap: GAP },
    listContent: { gap: theme.spacing.lg, paddingBottom: theme.spacing.sm },
    cell: { flexGrow: 0, flexShrink: 0 },
    empty: { flex: 1, justifyContent: 'center' },
  }),
);

type CategoryFilter = Category | 'all';

/**
 * A sheet for choosing garments from the wardrobe: a search field, a category filter and a grid
 * of tiles. One tap picks in single mode; in `multiple` mode tiles toggle and a footer button
 * confirms.
 *
 * Pieces in the laundry and archived pieces are shown after the wearable ones and say what they
 * are, so the user knows why an outfit built from them will not be suggested. With `slots` only
 * pieces for those outfit slots are listed and the category filter is hidden.
 */
export function GarmentPickerSheet({
  visible,
  onClose,
  onSubmit,
  multiple = false,
  selectedIds,
  max,
  slots,
  excludeIds,
  allowUnavailable = true,
  title,
  onAddGarment,
  testID = 'garment-picker',
}: GarmentPickerSheetProps) {
  const styles = useStyles();
  const theme = useTheme();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const garments = useWardrobeStore((state) => state.garments);

  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<CategoryFilter>('all');
  const [selection, setSelection] = useState<string[]>([]);
  // Each opening starts clean: the search is cleared and the selection is the caller's again.
  const [wasVisible, setWasVisible] = useState(false);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) {
      setQuery('');
      setCategory('all');
      setSelection([...(selectedIds ?? [])]);
    }
  }

  const pool = useMemo(
    () => sortForPicker(filterGarments(garments, { slots: slots ?? null, excludeIds })),
    [garments, slots, excludeIds],
  );
  const shown = useMemo(
    () => filterGarments(pool, { query, category: category === 'all' ? null : category }),
    [pool, query, category],
  );

  const categories = categoryCounts(pool);
  const categoryOptions: ChipOption<CategoryFilter>[] = [
    { value: 'all', label: 'All', testID: `${testID}-category-all` },
    ...categories.map(({ category: id }) => ({
      value: id,
      label: CATEGORY_LABELS[id].plural,
      testID: `${testID}-category-${id}`,
    })),
  ];
  const showCategories = (slots === undefined || slots.length === 0) && categories.length > 1;

  const panelWidth = Math.min(windowWidth, MAX_CONTENT_WIDTH);
  const columns = columnsFor(panelWidth);
  // The panel's hairline border comes off the width too; without it the last tile of a row is clipped.
  const contentWidth = panelWidth - SHEET_PADDING * 2 - 2;
  const cellWidth = Math.floor((contentWidth - GAP * (columns - 1)) / columns);
  const rowHeight = cellWidth + TEXT_HEIGHT;
  // Enough for two and a half rows where there is room, never more than the window can hold
  // beside the sheet's header, controls and footer.
  const listHeight = Math.max(rowHeight, Math.min(Math.round(rowHeight * 2.6), windowHeight - 360));

  const press = (garment: Garment): void => {
    if (!multiple) {
      onSubmit([garment.id]);
      return;
    }
    setSelection((current) => toggleSelection(current, garment.id, max));
  };

  const full = multiple && max !== undefined && selection.length >= max && max > 1;
  const slotNoun = slots && slots.length === 1 && slots[0] ? lowerFirst(SLOT_LABELS[slots[0]]) : null;
  const resolvedTitle =
    title ?? (multiple ? 'Choose pieces' : slotNoun ? `Choose ${slotNoun}` : 'Choose a piece');

  const empty =
    pool.length === 0 ? (
      <EmptyState
        icon="shirt-outline"
        title={slotNoun ? `Nothing for this slot yet` : 'Your wardrobe is empty'}
        body={
          slotNoun
            ? 'Add a piece of this kind to your wardrobe and it will show up here.'
            : 'Add a few pieces and they will show up here.'
        }
        action={
          onAddGarment
            ? { label: 'Add a piece', icon: 'add', onPress: onAddGarment, testID: `${testID}-add` }
            : undefined
        }
        compact
        testID={`${testID}-empty`}
      />
    ) : (
      <EmptyState
        icon="search-outline"
        title="Nothing matches"
        body="Try another word, or clear the filters."
        action={{
          label: 'Clear filters',
          onPress: () => {
            setQuery('');
            setCategory('all');
          },
          testID: `${testID}-clear`,
        }}
        compact
        testID={`${testID}-no-match`}
      />
    );

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={resolvedTitle}
      description={
        multiple
          ? max !== undefined
            ? `${selection.length} of ${max} chosen`
            : `${formatPieceCount(selection.length)} chosen`
          : undefined
      }
      scroll={false}
      footer={
        multiple ? (
          <Button
            label={selection.length === 0 ? 'Use none' : `Use ${formatPieceCount(selection.length)}`}
            fullWidth
            onPress={() => onSubmit(selection)}
            testID={`${testID}-confirm`}
          />
        ) : undefined
      }
      testID={testID}
    >
      {pool.length > 0 ? (
        <View style={styles.controls}>
          <SearchField
            value={query}
            onChangeText={setQuery}
            placeholder="Search by name, colour or type"
            testID={`${testID}-search`}
          />
          {showCategories ? (
            <ChipGroup
              options={categoryOptions}
              value={category}
              onChange={(next) => setCategory(next ?? 'all')}
              layout="scroll"
              bleed="xl"
              accessibilityLabel="Category"
              testID={`${testID}-categories`}
            />
          ) : null}
        </View>
      ) : null}
      <View style={{ height: listHeight }}>
        {shown.length === 0 ? (
          <View style={styles.empty}>{empty}</View>
        ) : (
          <FlatList
            // A list cannot change its column count in place, so each count gets its own list.
            key={columns}
            data={shown}
            keyExtractor={(garment) => garment.id}
            numColumns={columns}
            columnWrapperStyle={styles.row}
            contentContainerStyle={[styles.listContent, { paddingTop: theme.spacing.xs }]}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            initialNumToRender={12}
            renderItem={({ item }) => {
              const selected = multiple && selection.includes(item.id);
              const state = garmentStateLabel(item);
              const unavailable = state !== null;
              return (
                <View style={[styles.cell, { width: cellWidth }]}>
                  <GarmentTile
                    garment={item}
                    caption={state ?? subcategoryLabel(item.subcategory)}
                    selectable={multiple}
                    selected={selected}
                    disabled={(unavailable && !allowUnavailable) || (full && !selected)}
                    onPress={() => press(item)}
                    testID={`${testID}-item-${item.id}`}
                  />
                </View>
              );
            }}
            testID={`${testID}-list`}
          />
        )}
      </View>
    </Sheet>
  );
}
