import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';

import { diagnoseWardrobe } from '@/engine';
import {
  categoryLabel,
  garmentStateLabel,
  itemLimitLabel,
  pressOpacity,
  subcategoryLabel,
  useAddPiece,
  useEntitlements,
  useOutfitContext,
  useSampleWardrobe,
} from '@/features/common';
import type { PressState } from '@/features/common';
import { routes } from '@/routes';
import { DEMO_GARMENTS } from '@/shared/demo';
import type { Garment } from '@/shared/domain';
import type { Category } from '@/shared/taxonomy';
import { selectWearCounts, useWardrobeStore } from '@/state';
import { createThemedStyles, HIT_TARGET, MAX_CONTENT_WIDTH } from '@/theme';
import {
  Button,
  Card,
  ChipGroup,
  Divider,
  EmptyState,
  GarmentTile,
  Icon,
  IconButton,
  ListRow,
  ProgressBar,
  Row,
  SearchField,
  Stack,
  Text,
  wearCountPhrase,
} from '@/ui';
import type { ChipOption } from '@/ui';

import { selectedGarments } from './bulkActions';
import { colorFamiliesIn } from './colorFamily';
import { pieceGrid } from './gridLayout';
import { useGridWidth } from './hooks';
import {
  clearPieceFilters,
  furtherFilterCount,
  isFiltering,
  PIECE_SCOPE_LABELS,
  PIECE_SORT_LABELS,
  pieceCaptionKind,
  pieceCountLabel,
  selectPieces,
} from './pieceFilters';
import type { PieceFilters } from './pieceFilters';
import { PieceFilterSheet, PieceSortSheet } from './PieceFilterSheet';
import { SelectionBar } from './SelectionBar';
import { useBulkActions } from './useBulkActions';

/** Props for {@link PiecesView}. */
export interface PiecesViewProps {
  filters: PieceFilters;
  onFiltersChange: (filters: PieceFilters) => void;
  /** The ids being acted on, or `null` when the grid is not in select mode. */
  selection: ReadonlySet<string> | null;
  onSelectionChange: (selection: ReadonlySet<string> | null) => void;
}

type CategoryFilter = Category | 'all';

/** The dashed tile that ends a small wardrobe's grid. */
const ADD_TILE = { id: '__add', addTile: true } as const;
type GridItem = Garment | typeof ADD_TILE;
const isAddTile = (item: GridItem): item is typeof ADD_TILE => 'addTile' in item;

/** Up to this many pieces the grid ends with the "add" tile and the footer offers a next step. */
const SMALL_WARDROBE = 11;

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    root: { flex: 1 },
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
    cell: { flexGrow: 0, flexShrink: 0 },
    header: { gap: theme.spacing.md },
    searchRow: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm },
    search: { flex: 1, minWidth: 0 },
    filterButton: { width: HIT_TARGET, height: HIT_TARGET },
    filterBadge: {
      position: 'absolute',
      top: -3,
      right: -3,
      minWidth: 20,
      height: 20,
      paddingHorizontal: 5,
      borderRadius: 10,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 2,
      borderColor: theme.colors.bg,
      backgroundColor: theme.colors.accent,
      pointerEvents: 'none',
    },
    filterBadgeLabel: { letterSpacing: 0 },
    addTile: { gap: theme.spacing.sm },
    addTileFrame: {
      aspectRatio: 1,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: theme.radius.md,
      borderWidth: 1.5,
      borderStyle: 'dashed',
      borderColor: theme.colors.textFaint,
    },
    tip: { flexDirection: 'row', alignItems: 'flex-start', gap: theme.spacing.sm },
    tipIcon: { paddingTop: 1 },
    summary: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: theme.spacing.sm,
      minHeight: 36,
    },
    summaryStart: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: theme.spacing.xs,
      flexShrink: 1,
      minWidth: 0,
    },
    count: { flexShrink: 1 },
    limit: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: theme.spacing.md,
      minHeight: HIT_TARGET,
      // The line is a caption; its touch target is not. Pull it into the gaps around it.
      marginTop: -theme.spacing.md,
      marginBottom: -theme.spacing.sm,
    },
    limitBar: { width: 56 },
    limitText: { flex: 1, minWidth: 0 },
    limitLink: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.xxs },
    startCard: { paddingVertical: theme.spacing.xs },
    emptyWrap: { flexGrow: 1, justifyContent: 'center', gap: theme.spacing.lg },
    emptyIntro: { alignItems: 'center', gap: theme.spacing.sm, paddingHorizontal: theme.spacing.lg },
    medallion: {
      width: 64,
      height: 64,
      borderRadius: 32,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: theme.spacing.xs,
      backgroundColor: theme.colors.surfaceAlt,
    },
    footer: { gap: theme.spacing.lg, paddingTop: theme.spacing.sm },
    footnote: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm, minHeight: HIT_TARGET },
    footnoteText: { flex: 1, minWidth: 0 },
    offer: { alignItems: 'flex-start', gap: theme.spacing.sm },
    nextStep: { gap: theme.spacing.md },
    nextStepText: { gap: theme.spacing.xxs },
  }),
);

/**
 * The pieces view: search, category chips, the further filters and the order, a count, the free
 * plan's quiet indicator, and a virtualised grid. A long press (or the select button in the
 * screen header) starts acting on several pieces at once.
 */
export function PiecesView({ filters, onFiltersChange, selection, onSelectionChange }: PiecesViewProps) {
  const styles = useStyles();
  const router = useRouter();
  const addPiece = useAddPiece();
  const sample = useSampleWardrobe();
  const entitlements = useEntitlements();
  const context = useOutfitContext();
  const grid = useGridWidth();
  const bulk = useBulkActions();
  const { width: windowWidth } = useWindowDimensions();
  // On a phone the category chips are one row that runs to the screen edge and scrolls. A wide
  // window has no edge to run to and nobody swipes there, so the chips wrap and all stay in view.
  const wide = windowWidth > MAX_CONTENT_WIDTH;

  const garments = useWardrobeStore((state) => state.garments);
  const wearCounts = useWardrobeStore((state) => selectWearCounts(state.wearLogs));

  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const [sortSheetOpen, setSortSheetOpen] = useState(false);

  const pieces = useMemo(() => selectPieces(garments, filters, wearCounts), [garments, filters, wearCounts]);
  const families = useMemo(() => colorFamiliesIn(garments), [garments]);
  const diagnosis = useMemo(() => diagnoseWardrobe(garments, context), [garments, context]);

  const metrics = pieceGrid(grid.width);
  const selecting = selection !== null;
  const filtering = isFiltering(filters);
  const further = furtherFilterCount(filters);
  const captionKind = pieceCaptionKind(filters.sort);

  // ----- Nothing in the wardrobe at all ---------------------------------------------------------

  if (garments.length === 0) {
    return (
      <ScrollView
        style={styles.list}
        contentContainerStyle={[styles.content, styles.emptyWrap]}
        testID="wardrobe-empty"
      >
        <View style={styles.emptyIntro}>
          <View style={styles.medallion}>
            <Icon name="shirt-outline" size={28} tone="muted" />
          </View>
          <Text variant="heading" align="center" accessibilityRole="header" aria-level={2}>
            Start your wardrobe
          </Text>
          <Text variant="body" tone="muted" align="center">
            Add what you wear most. Three or four pieces are enough for the first outfits.
          </Text>
        </View>
        <Card padding="none" style={styles.startCard}>
          <ListRow
            title="Take a photo"
            subtitle="Use the camera now"
            icon="camera-outline"
            onPress={() => addPiece('camera')}
            testID="wardrobe-empty-camera"
          />
          <Divider inset={50} />
          <ListRow
            title="Choose from library"
            subtitle="Several photos at once"
            icon="images-outline"
            onPress={() => addPiece('library')}
            testID="wardrobe-empty-library"
          />
          <Divider inset={50} />
          <ListRow
            title="Add without a photo"
            subtitle="Describe a piece by hand"
            icon="create-outline"
            onPress={() => addPiece('manual')}
            testID="wardrobe-empty-manual"
          />
        </Card>
        <Stack gap="xs" align="center">
          <Button
            label="Try the sample wardrobe"
            variant="secondary"
            onPress={sample.load}
            testID="wardrobe-empty-sample"
          />
          <Text variant="caption" tone="muted" align="center">
            32 ready-made pieces to explore with. They never count towards the free plan.
          </Text>
        </Stack>
      </ScrollView>
    );
  }

  // ----- The grid -------------------------------------------------------------------------------

  const categoryOptions: ChipOption<CategoryFilter>[] = [
    { value: 'all', label: `All ${pieces.allCategoriesCount}`, testID: 'wardrobe-category-all' },
    ...pieces.categories.map(({ category, count }) => ({
      value: category,
      label: `${categoryLabel(category, true)} ${count}`,
      testID: `wardrobe-category-${category}`,
    })),
  ];
  // The chosen category stays on show even when the other filters have emptied it.
  if (filters.category !== null && !pieces.categories.some((entry) => entry.category === filters.category)) {
    categoryOptions.push({
      value: filters.category,
      label: `${categoryLabel(filters.category, true)} 0`,
      testID: `wardrobe-category-${filters.category}`,
    });
  }

  const limitLabel = itemLimitLabel(entitlements.items);
  const limitReached = entitlements.items.limit !== null && !entitlements.items.canAdd;

  const toggle = (garment: Garment): void => {
    if (selection === null) return;
    const next = new Set(selection);
    if (next.has(garment.id)) next.delete(garment.id);
    else next.add(garment.id);
    onSelectionChange(next);
  };

  const header = (
    <View style={styles.header} onLayout={grid.onLayout}>
      <View style={styles.searchRow}>
        <View style={styles.search}>
          <SearchField
            value={filters.query}
            onChangeText={(query) => onFiltersChange({ ...filters, query })}
            placeholder="Name, colour or type"
            accessibilityLabel="Search pieces"
            testID="wardrobe-search"
          />
        </View>
        <View style={styles.filterButton}>
          <IconButton
            icon="options-outline"
            variant="filled"
            tone={further > 0 ? 'accent' : 'default'}
            accessibilityLabel={further > 0 ? `Filters, ${further} on` : 'Filters'}
            onPress={() => setFilterSheetOpen(true)}
            testID="wardrobe-filter-open"
          />
          {further > 0 ? (
            <View style={styles.filterBadge} testID="wardrobe-filter-count">
              <Text
                variant="overline"
                tone="onAccent"
                allowFontScaling={false}
                style={styles.filterBadgeLabel}
              >
                {further}
              </Text>
            </View>
          ) : null}
        </View>
      </View>

      <ChipGroup
        options={categoryOptions}
        value={filters.category ?? 'all'}
        onChange={(next) =>
          onFiltersChange({ ...filters, category: next === null || next === 'all' ? null : next })
        }
        layout={wide ? 'wrap' : 'scroll'}
        bleed={wide ? undefined : 'lg'}
        accessibilityLabel="Category"
        testID="wardrobe-categories"
      />

      <View style={styles.summary}>
        <View style={styles.summaryStart}>
          <Text variant="label" tone="muted" numberOfLines={1} style={styles.count} testID="wardrobe-count">
            {filters.scope === 'wardrobe'
              ? pieceCountLabel(pieces.shown.length, pieces.scopeTotal)
              : `${PIECE_SCOPE_LABELS[filters.scope]}: ${pieces.shown.length}`}
          </Text>
          {filtering ? (
            <Button
              label="Clear"
              variant="ghost"
              size="sm"
              accessibilityLabel="Clear search and filters"
              onPress={() => onFiltersChange(clearPieceFilters(filters))}
              testID="wardrobe-clear-filters"
            />
          ) : null}
        </View>
        <Button
          label={PIECE_SORT_LABELS[filters.sort]}
          icon="swap-vertical"
          variant="ghost"
          size="sm"
          accessibilityLabel={`Sort: ${PIECE_SORT_LABELS[filters.sort]}`}
          onPress={() => setSortSheetOpen(true)}
          testID="wardrobe-sort-open"
        />
      </View>

      {limitLabel !== null ? (
        <Pressable
          accessibilityRole="link"
          accessibilityLabel={`${limitLabel}. See Pro`}
          onPress={() => entitlements.openPaywall('item_limit')}
          style={(state: PressState) => [styles.limit, { opacity: pressOpacity(state) }]}
          testID="wardrobe-limit"
        >
          <View style={styles.limitBar}>
            <ProgressBar
              value={entitlements.items.used}
              max={entitlements.items.limit ?? 1}
              tone={limitReached ? 'accent' : 'neutral'}
              height={4}
              accessibilityLabel="Free pieces used"
            />
          </View>
          <Text
            variant="caption"
            tone="muted"
            numberOfLines={1}
            style={styles.limitText}
            testID="wardrobe-limit-label"
          >
            {limitLabel}
          </Text>
          <View style={styles.limitLink}>
            <Text variant="label" tone={limitReached ? 'accent' : 'default'}>
              See Pro
            </Text>
            <Icon name="chevron-forward" size={14} tone={limitReached ? 'accent' : 'muted'} />
          </View>
        </Pressable>
      ) : null}
    </View>
  );

  const empty = (
    <EmptyState
      icon={filtering ? 'search-outline' : 'archive-outline'}
      title={filtering ? 'Nothing matches' : 'Nothing in rotation'}
      body={
        pieces.archivedMatches > 0
          ? `${pieces.archivedMatches} archived ${pieces.archivedMatches === 1 ? 'piece fits' : 'pieces fit'}. Archived pieces are kept out of this view.`
          : filtering
            ? filters.query.trim().length > 0
              ? 'Try another word, or clear the filters.'
              : 'No piece fits these filters.'
            : 'Every piece is archived.'
      }
      action={
        pieces.archivedMatches > 0
          ? {
              label: 'Show archived',
              onPress: () => onFiltersChange({ ...filters, scope: 'archived' }),
              testID: 'wardrobe-show-archived',
            }
          : filtering
            ? {
                label: 'Clear filters',
                onPress: () => onFiltersChange(clearPieceFilters(filters)),
                testID: 'wardrobe-no-match-clear',
              }
            : undefined
      }
      secondaryAction={
        pieces.archivedMatches > 0 && filtering
          ? {
              label: 'Clear filters',
              onPress: () => onFiltersChange(clearPieceFilters(filters)),
              testID: 'wardrobe-no-match-clear',
            }
          : undefined
      }
      compact
      testID="wardrobe-no-match"
    />
  );

  // A wardrobe that still fits on one screen gets an "add" tile after its last piece and, below
  // the grid, whatever would help it most.
  const small = pieces.scopeTotal <= SMALL_WARDROBE;
  const showAddTile = small && !filtering && !selecting && filters.scope === 'wardrobe';
  const tip = diagnosis.hints.find((hint) => hint.startsWith('Add '));
  const items: GridItem[] = showAddTile ? [...pieces.shown, ADD_TILE] : pieces.shown;

  // What comes after the grid: the next step for a wardrobe that cannot make an outfit yet, and
  // the way in and out of the sample pieces. Only under the whole wardrobe, never under a search.
  const footer =
    filtering || selecting ? null : (
      <View style={styles.footer}>
        {!diagnosis.canGenerate && diagnosis.missing[0] ? (
          <Card variant="recessed" testID="wardrobe-next-step">
            <View style={styles.nextStep}>
              <View style={styles.nextStepText}>
                <Text variant="bodyStrong">Not enough for an outfit yet</Text>
                <Text variant="caption" tone="muted">
                  {`${diagnosis.missing[0]}.`}
                </Text>
              </View>
              <Row gap="sm" wrap>
                <Button
                  label="Add a piece"
                  size="sm"
                  variant="secondary"
                  icon="add"
                  onPress={() => addPiece()}
                  testID="wardrobe-next-step-add"
                />
                {sample.count === 0 ? (
                  <Button
                    label="Try the sample wardrobe"
                    size="sm"
                    variant="ghost"
                    onPress={sample.load}
                    testID="wardrobe-next-step-sample"
                  />
                ) : null}
              </Row>
            </View>
          </Card>
        ) : null}
        {diagnosis.canGenerate && small && tip ? (
          <View style={styles.tip} testID="wardrobe-tip">
            <View style={styles.tipIcon}>
              <Icon name="bulb-outline" size={16} tone="muted" />
            </View>
            <Text variant="caption" tone="muted" style={styles.footnoteText}>
              {`${tip}.`}
            </Text>
          </View>
        ) : null}
        {sample.count === 0 && small && diagnosis.canGenerate ? (
          <View style={styles.offer} testID="wardrobe-sample-offer">
            <Text variant="caption" tone="muted">
              {`Curious how a full wardrobe works? The sample wardrobe adds ${DEMO_GARMENTS.length} pieces. They never count towards the free plan.`}
            </Text>
            <Button
              label="Try the sample wardrobe"
              variant="secondary"
              size="sm"
              onPress={sample.load}
              testID="wardrobe-sample-add"
            />
          </View>
        ) : null}
        {sample.count > 0 ? (
          <View style={styles.footnote} testID="wardrobe-sample-note">
            <Text variant="caption" tone="muted" style={styles.footnoteText}>
              {`${sample.count} of these are sample pieces. They do not count towards the free plan.`}
            </Text>
            <Button
              label="Remove"
              variant="ghost"
              size="sm"
              accessibilityLabel="Remove the sample pieces"
              onPress={() => void sample.remove()}
              testID="wardrobe-sample-remove"
            />
          </View>
        ) : null}
      </View>
    );

  const selected = selection === null ? [] : selectedGarments(garments, selection);
  const allSelected = pieces.shown.length > 0 && pieces.shown.every((garment) => selection?.has(garment.id));

  return (
    <View style={styles.root}>
      <FlatList
        // A list cannot change its column count in place, so each count gets its own list.
        key={metrics.columns}
        data={items}
        keyExtractor={(item) => item.id}
        numColumns={metrics.columns}
        columnWrapperStyle={metrics.columns > 1 ? { gap: metrics.gap } : undefined}
        style={styles.list}
        contentContainerStyle={styles.content}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        ListFooterComponent={footer ?? undefined}
        keyboardShouldPersistTaps="handled"
        initialNumToRender={metrics.columns * 6}
        windowSize={7}
        renderItem={({ item }) => {
          if (isAddTile(item)) {
            return (
              <View style={[styles.cell, { width: metrics.cellWidth }]}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Add a piece"
                  onPress={() => addPiece()}
                  style={(state: PressState) => [styles.addTile, { opacity: pressOpacity(state) }]}
                  testID="wardrobe-add-tile"
                >
                  <View style={styles.addTileFrame}>
                    <Icon name="add" size={26} tone="muted" />
                  </View>
                  <Text variant="label" tone="muted">
                    Add a piece
                  </Text>
                </Pressable>
              </View>
            );
          }
          const state = garmentStateLabel(item);
          const caption =
            captionKind === 'wear' && state === null
              ? wearCountPhrase(wearCounts.get(item.id) ?? 0)
              : (state ?? subcategoryLabel(item.subcategory));
          return (
            <View style={[styles.cell, { width: metrics.cellWidth }]}>
              <GarmentTile
                garment={item}
                caption={caption}
                selectable={selecting}
                selected={selection?.has(item.id) ?? false}
                accessibilityHint={
                  selecting ? undefined : 'Opens the piece. Press and hold to select several.'
                }
                onPress={() => {
                  if (selecting) toggle(item);
                  else router.push(routes.garment(item.id));
                }}
                onLongPress={() => {
                  if (!selecting) onSelectionChange(new Set([item.id]));
                }}
                testID={`wardrobe-piece-${item.id}`}
              />
            </View>
          );
        }}
        testID="wardrobe-grid"
      />

      {selecting ? (
        <SelectionBar
          selected={selected}
          allSelected={allSelected}
          onSelectAll={() => onSelectionChange(new Set(pieces.shown.map((garment) => garment.id)))}
          onSelectNone={() => onSelectionChange(new Set())}
          onLaundry={() => {
            if (bulk.toggleLaundry(selected)) onSelectionChange(null);
          }}
          onArchive={() => {
            if (bulk.toggleArchived(selected)) onSelectionChange(null);
          }}
          onDelete={() => {
            void bulk.remove(selected).then((done) => {
              if (done) onSelectionChange(null);
            });
          }}
        />
      ) : null}

      <PieceFilterSheet
        visible={filterSheetOpen}
        onClose={() => setFilterSheetOpen(false)}
        filters={filters}
        onChange={onFiltersChange}
        colorFamilies={families}
        resultCount={pieces.shown.length}
      />
      <PieceSortSheet
        visible={sortSheetOpen}
        onClose={() => setSortSheetOpen(false)}
        value={filters.sort}
        onChange={(sort) => {
          setSortSheetOpen(false);
          onFiltersChange({ ...filters, sort });
        }}
      />
    </View>
  );
}
