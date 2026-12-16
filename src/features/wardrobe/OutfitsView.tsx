import { useRouter } from 'expo-router';
import { useMemo } from 'react';
import { FlatList, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';

import { diagnoseWardrobe } from '@/engine';
import {
  ConnectedOutfitCard,
  MIN_SAVED_OUTFIT_ITEMS,
  occasionLabel,
  useAddPiece,
  useOutfitContext,
  useSampleWardrobe,
} from '@/features/common';
import { routes } from '@/routes';
import { selectActiveGarments, useWardrobeStore } from '@/state';
import { createThemedStyles, MAX_CONTENT_WIDTH } from '@/theme';
import { Button, Chip, Divider, EmptyState, Text } from '@/ui';

import { outfitGrid } from './gridLayout';
import { useGridWidth } from './hooks';
import {
  DEFAULT_OUTFIT_FILTERS,
  filterOutfits,
  isFilteringOutfits,
  occasionsIn,
  outfitCountLabel,
  reconcileOutfitFilters,
} from './outfitFilters';
import type { OutfitFilters } from './outfitFilters';

/** The width from which "Get outfit ideas" and "Build by hand" fit side by side with their icons. */
const MAKER_ICONS_FROM_WIDTH = 420;

/** Narrower than this, the two buttons go one above the other so neither label wraps. */
const MAKERS_SIDE_BY_SIDE_FROM_WIDTH = 320;

/** Props for {@link OutfitsView}. */
export interface OutfitsViewProps {
  filters: OutfitFilters;
  onFiltersChange: (filters: OutfitFilters) => void;
}

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    list: { flex: 1 },
    content: {
      flexGrow: 1,
      width: '100%',
      maxWidth: MAX_CONTENT_WIDTH,
      alignSelf: 'center',
      paddingHorizontal: theme.spacing.lg,
      paddingTop: theme.spacing.xs,
      paddingBottom: theme.spacing.xxxl,
      gap: theme.spacing.lg,
    },
    centered: { justifyContent: 'center' },
    header: { gap: theme.spacing.md },
    makers: { flexDirection: 'row', gap: theme.spacing.sm },
    makersStacked: { gap: theme.spacing.sm },
    maker: { flex: 1 },
    chips: { flexGrow: 0, marginHorizontal: -theme.spacing.lg },
    chipsContent: {
      alignItems: 'center',
      gap: theme.spacing.sm,
      paddingHorizontal: theme.spacing.lg,
      paddingVertical: theme.spacing.xs,
    },
    // Wide: the favourites chip keeps its place and the occasions wrap beside it.
    chipsWrapped: { flexDirection: 'row', alignItems: 'flex-start', gap: theme.spacing.sm },
    chipDivider: { height: 36, flexDirection: 'row', paddingVertical: theme.spacing.sm },
    chipsRow: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm },
    chipsRowWrapped: { flex: 1, minWidth: 0, flexWrap: 'wrap' },
    summary: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.xs, minHeight: 36 },
    cell: { flexGrow: 0, flexShrink: 0 },
  }),
);

/**
 * The outfits view: the two ways to make an outfit, saved outfits as a two-column lookbook, and
 * filters by favourites and occasion. Only occasions that a saved outfit has are offered.
 */
export function OutfitsView({ filters: requested, onFiltersChange }: OutfitsViewProps) {
  const styles = useStyles();
  const router = useRouter();
  const addPiece = useAddPiece();
  const sample = useSampleWardrobe();
  const context = useOutfitContext();
  const grid = useGridWidth();
  const { width: windowWidth } = useWindowDimensions();
  // A phone swipes one row of chips; a wide window shows them all.
  const wide = windowWidth > MAX_CONTENT_WIDTH;
  // Side by side on a phone, the two labels only fit on one line without their icons.
  const makerIcons = grid.width >= MAKER_ICONS_FROM_WIDTH;
  // And on the narrowest phones not even then: one above the other.
  const makersStacked = grid.width < MAKERS_SIDE_BY_SIDE_FROM_WIDTH;

  const outfits = useWardrobeStore((state) => state.outfits);
  const garments = useWardrobeStore((state) => state.garments);
  const activeCount = useWardrobeStore((state) => selectActiveGarments(state.garments).length);

  // An occasion whose last outfit has gone is no longer a chip, so it must not keep filtering.
  const filters = reconcileOutfitFilters(requested, outfits);
  const shown = useMemo(() => filterOutfits(outfits, filters), [outfits, filters]);
  const occasions = useMemo(() => occasionsIn(outfits), [outfits]);
  const diagnosis = useMemo(() => diagnoseWardrobe(garments, context), [garments, context]);
  const metrics = outfitGrid(grid.width);

  const generate = (): void => router.push(routes.outfitGenerate());
  const build = (): void => router.push(routes.outfitBuilder());

  // ----- Nothing saved yet ----------------------------------------------------------------------

  if (outfits.length === 0) {
    const canBuild = activeCount >= MIN_SAVED_OUTFIT_ITEMS;
    return (
      <ScrollView style={styles.list} contentContainerStyle={[styles.content, styles.centered]}>
        {canBuild ? (
          <EmptyState
            icon="albums-outline"
            title="No saved outfits yet"
            body={
              diagnosis.canGenerate
                ? 'Get a few ideas for the weather and the day, or build one piece by piece. The ones you save collect here.'
                : `${diagnosis.missing[0] ?? 'Add a top and a bottom'} to have outfits picked for you. You can already build one by hand.`
            }
            action={
              diagnosis.canGenerate
                ? {
                    label: 'Get outfit ideas',
                    icon: 'sparkles-outline',
                    onPress: generate,
                    testID: 'wardrobe-outfit-generate',
                  }
                : {
                    label: 'Build by hand',
                    icon: 'hand-left-outline',
                    onPress: build,
                    testID: 'wardrobe-outfit-build',
                  }
            }
            secondaryAction={
              diagnosis.canGenerate
                ? { label: 'Build by hand', onPress: build, testID: 'wardrobe-outfit-build' }
                : { label: 'Add a piece', onPress: () => addPiece(), testID: 'wardrobe-outfits-add-piece' }
            }
            testID="wardrobe-outfits-empty"
          />
        ) : (
          <EmptyState
            icon="shirt-outline"
            title="Outfits start with pieces"
            body="Add a top, a bottom and a pair of shoes, and outfits can be put together from them."
            action={{
              label: 'Add a piece',
              icon: 'add',
              onPress: () => addPiece(),
              testID: 'wardrobe-outfits-add-piece',
            }}
            secondaryAction={
              sample.count === 0
                ? {
                    label: 'Try the sample wardrobe',
                    onPress: sample.load,
                    testID: 'wardrobe-outfits-sample',
                  }
                : undefined
            }
            testID="wardrobe-outfits-empty"
          />
        )}
      </ScrollView>
    );
  }

  // ----- The lookbook ---------------------------------------------------------------------------

  const filtering = isFilteringOutfits(filters);
  const hasFavorites = outfits.some((outfit) => outfit.favorite);
  const showChips = hasFavorites || occasions.length > 0 || filtering;

  const filterChips = (
    <>
      <Chip
        label="Favourites"
        icon={filters.favoritesOnly ? 'heart' : 'heart-outline'}
        selected={filters.favoritesOnly}
        role="checkbox"
        onPress={() => onFiltersChange({ ...filters, favoritesOnly: !filters.favoritesOnly })}
        testID="wardrobe-outfit-favorites"
      />
      {occasions.length > 0 ? (
        <View style={styles.chipDivider}>
          <Divider vertical />
        </View>
      ) : null}
      {occasions.length > 0 ? (
        <View
          accessibilityRole="radiogroup"
          accessibilityLabel="Occasion"
          style={[styles.chipsRow, wide && styles.chipsRowWrapped]}
        >
          <Chip
            label="Any occasion"
            selected={filters.occasion === null}
            role="radio"
            onPress={() => onFiltersChange({ ...filters, occasion: null })}
            testID="wardrobe-outfit-occasion-all"
          />
          {occasions.map((occasion) => (
            <Chip
              key={occasion}
              label={occasionLabel(occasion)}
              selected={filters.occasion === occasion}
              role="radio"
              onPress={() => onFiltersChange({ ...filters, occasion })}
              testID={`wardrobe-outfit-occasion-${occasion}`}
            />
          ))}
        </View>
      ) : null}
    </>
  );

  const header = (
    <View style={styles.header} onLayout={grid.onLayout}>
      <View style={makersStacked ? styles.makersStacked : styles.makers}>
        <Button
          label="Get outfit ideas"
          icon={makerIcons ? 'sparkles-outline' : undefined}
          onPress={generate}
          fullWidth={makersStacked}
          style={makersStacked ? undefined : styles.maker}
          testID="wardrobe-outfit-generate"
        />
        <Button
          label="Build by hand"
          icon={makerIcons ? 'hand-left-outline' : undefined}
          variant="secondary"
          accessibilityLabel="Build an outfit by hand"
          onPress={build}
          fullWidth={makersStacked}
          style={makersStacked ? undefined : styles.maker}
          testID="wardrobe-outfit-build"
        />
      </View>

      {showChips ? (
        wide ? (
          <View style={styles.chipsWrapped} testID="wardrobe-outfit-filters">
            {filterChips}
          </View>
        ) : (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.chips}
            contentContainerStyle={styles.chipsContent}
            keyboardShouldPersistTaps="handled"
            testID="wardrobe-outfit-filters"
          >
            {filterChips}
          </ScrollView>
        )
      ) : null}

      <View style={styles.summary}>
        <Text variant="label" tone="muted" testID="wardrobe-outfit-count">
          {outfitCountLabel(shown.length, outfits.length)}
        </Text>
        {filtering ? (
          <Button
            label="Clear"
            variant="ghost"
            size="sm"
            accessibilityLabel="Clear outfit filters"
            onPress={() => onFiltersChange(DEFAULT_OUTFIT_FILTERS)}
            testID="wardrobe-outfit-clear"
          />
        ) : null}
      </View>
    </View>
  );

  return (
    <FlatList
      // A list cannot change its column count in place, so each count gets its own list.
      key={metrics.columns}
      data={shown}
      keyExtractor={(outfit) => outfit.id}
      numColumns={metrics.columns}
      columnWrapperStyle={metrics.columns > 1 ? { gap: metrics.gap } : undefined}
      style={styles.list}
      contentContainerStyle={styles.content}
      ListHeaderComponent={header}
      ListEmptyComponent={
        <EmptyState
          icon="funnel-outline"
          title="No outfits match"
          body="Nothing saved fits these filters."
          action={{
            label: 'Clear filters',
            onPress: () => onFiltersChange(DEFAULT_OUTFIT_FILTERS),
            testID: 'wardrobe-outfits-no-match-clear',
          }}
          compact
          testID="wardrobe-outfits-no-match"
        />
      }
      keyboardShouldPersistTaps="handled"
      initialNumToRender={6}
      windowSize={7}
      renderItem={({ item }) => (
        <View style={[styles.cell, { width: metrics.cellWidth }]}>
          <ConnectedOutfitCard
            name={item.name}
            itemIds={item.itemIds}
            occasion={item.occasion}
            favorite={item.favorite}
            onPress={() => router.push(routes.outfit(item.id))}
            testID={`wardrobe-outfit-${item.id}`}
          />
        </View>
      )}
      testID="wardrobe-outfits"
    />
  );
}
