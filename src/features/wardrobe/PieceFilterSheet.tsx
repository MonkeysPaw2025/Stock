import { StyleSheet, View } from 'react-native';

import { formatPieceCount } from '@/features/common';
import { SEASON_LABELS } from '@/shared/taxonomy';
import type { Season } from '@/shared/taxonomy';
import { createThemedStyles } from '@/theme';
import { Button, ChipGroup, Divider, Icon, ListRow, Row, Sheet, Stack, Text } from '@/ui';
import type { ChipOption } from '@/ui';

import { COLOR_FAMILY_INFO } from './colorFamily';
import type { ColorFamily } from './colorFamily';
import {
  clearPieceFilters,
  COLOR_FILTER_ORDER,
  furtherFilterCount,
  PIECE_SCOPE_LABELS,
  PIECE_SCOPES,
  PIECE_SORT_LABELS,
  PIECE_SORTS,
  SEASON_FILTER_ORDER,
} from './pieceFilters';
import type { PieceFilters, PieceScope, PieceSort } from './pieceFilters';

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    group: { gap: theme.spacing.sm },
    footerButton: { flex: 1 },
    reset: { flexGrow: 0 },
    sortList: { marginHorizontal: -theme.spacing.lg },
  }),
);

const SCOPE_OPTIONS: ChipOption<PieceScope>[] = PIECE_SCOPES.map((scope) => ({
  value: scope,
  label: PIECE_SCOPE_LABELS[scope],
  testID: `wardrobe-filter-scope-${scope}`,
}));

const SEASON_OPTIONS: ChipOption<Season>[] = SEASON_FILTER_ORDER.map((season) => ({
  value: season,
  label: SEASON_LABELS[season],
  testID: `wardrobe-filter-season-${season}`,
}));

const SCOPE_HINTS: Record<PieceScope, string> = {
  wardrobe: 'Everything in rotation. Archived pieces stay out of the way.',
  favorites: 'Only the pieces you marked with a heart.',
  laundry: 'Pieces left out of outfits until they are clean.',
  archived: 'Pieces you retired. They keep their history.',
};

/** Props for {@link PieceFilterSheet}. */
export interface PieceFilterSheetProps {
  visible: boolean;
  onClose: () => void;
  filters: PieceFilters;
  /** Called on every change: the grid behind the sheet follows along. */
  onChange: (filters: PieceFilters) => void;
  /** Colour families the wardrobe has. Others are not offered. */
  colorFamilies: readonly ColorFamily[];
  /** How many pieces the current filters leave, for the button that closes the sheet. */
  resultCount: number;
}

/**
 * The further filters of the pieces view: which pieces are in view (all, favourites, laundry,
 * archive), colour family and season. Changes apply at once, so the button at the bottom can say
 * how many pieces are left.
 */
export function PieceFilterSheet({
  visible,
  onClose,
  filters,
  onChange,
  colorFamilies,
  resultCount,
}: PieceFilterSheetProps) {
  const styles = useStyles();
  // A family that was chosen stays offered even if the last piece of that colour has since gone.
  const offered = COLOR_FILTER_ORDER.filter(
    (family) => colorFamilies.includes(family) || filters.colors.includes(family),
  );
  const colorOptions: ChipOption<ColorFamily>[] = offered.map((family) => ({
    value: family,
    label: COLOR_FAMILY_INFO[family].label,
    color: COLOR_FAMILY_INFO[family].swatch,
    testID: `wardrobe-filter-color-${family}`,
  }));
  const active = furtherFilterCount(filters);

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Filter pieces"
      footer={
        <Row gap="md">
          <Button
            label="Reset"
            variant="ghost"
            disabled={active === 0}
            onPress={() =>
              onChange({ ...clearPieceFilters(filters), query: filters.query, category: filters.category })
            }
            style={styles.reset}
            testID="wardrobe-filter-reset"
          />
          <Button
            label={resultCount === 0 ? 'No pieces match' : `Show ${formatPieceCount(resultCount)}`}
            onPress={onClose}
            style={styles.footerButton}
            testID="wardrobe-filter-done"
          />
        </Row>
      }
      testID="wardrobe-filters"
    >
      <Stack gap="xxl">
        <View style={styles.group}>
          <Text variant="label">Show</Text>
          <ChipGroup
            options={SCOPE_OPTIONS}
            value={filters.scope}
            onChange={(scope) => {
              if (scope !== null) onChange({ ...filters, scope });
            }}
            accessibilityLabel="Show"
          />
          <Text variant="caption" tone="muted" testID="wardrobe-filter-scope-hint">
            {SCOPE_HINTS[filters.scope]}
          </Text>
        </View>

        {colorOptions.length > 0 ? (
          <View style={styles.group}>
            <Text variant="label">Colour</Text>
            <ChipGroup
              multiple
              options={colorOptions}
              value={filters.colors}
              onChange={(colors) =>
                onChange({
                  ...filters,
                  colors: COLOR_FILTER_ORDER.filter((family) => colors.includes(family)),
                })
              }
              accessibilityLabel="Colour"
            />
          </View>
        ) : null}

        <View style={styles.group}>
          <Text variant="label">Season</Text>
          <ChipGroup
            multiple
            options={SEASON_OPTIONS}
            value={filters.seasons}
            onChange={(seasons) =>
              onChange({
                ...filters,
                seasons: SEASON_FILTER_ORDER.filter((season) => seasons.includes(season)),
              })
            }
            accessibilityLabel="Season"
          />
        </View>
      </Stack>
    </Sheet>
  );
}

/** Props for {@link PieceSortSheet}. */
export interface PieceSortSheetProps {
  visible: boolean;
  onClose: () => void;
  value: PieceSort;
  /** Called with the chosen order. Close the sheet here. */
  onChange: (sort: PieceSort) => void;
}

const SORT_HINTS: Record<PieceSort, string> = {
  newest: 'What you added last comes first',
  most_worn: 'Your workhorses first',
  least_worn: 'What is waiting for its turn first',
  name: 'A to Z',
};

/** Chooses the order of the pieces grid. One tap picks and closes. */
export function PieceSortSheet({ visible, onClose, value, onChange }: PieceSortSheetProps) {
  const styles = useStyles();
  return (
    <Sheet visible={visible} onClose={onClose} title="Sort pieces" testID="wardrobe-sort">
      <View accessibilityRole="radiogroup" accessibilityLabel="Sort pieces" style={styles.sortList}>
        {PIECE_SORTS.map((sort, index) => (
          <View key={sort}>
            {index > 0 ? <Divider inset="lg" /> : null}
            <ListRow
              title={PIECE_SORT_LABELS[sort]}
              subtitle={SORT_HINTS[sort]}
              chevron={false}
              trailing={sort === value ? <Icon name="checkmark" size={20} tone="accent" /> : undefined}
              accessibilityLabel={`${PIECE_SORT_LABELS[sort]}${sort === value ? ', selected' : ''}`}
              onPress={() => onChange(sort)}
              testID={`wardrobe-sort-${sort}`}
            />
          </View>
        ))}
      </View>
    </Sheet>
  );
}
