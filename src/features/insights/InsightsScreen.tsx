import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { formatDaysAgo } from '@/engine';
import {
  formatPrice,
  garmentSubtitle,
  useAddPiece,
  useGoBack,
  useSampleWardrobe,
  useToday,
  wearSummary,
} from '@/features/common';
import { routes } from '@/routes';
import { haptic } from '@/services';
import type { Garment } from '@/shared/domain';
import { useProfileStore, useWardrobeStore } from '@/state';
import { createThemedStyles } from '@/theme';
import {
  Button,
  Card,
  Divider,
  EmptyState,
  Icon,
  IconButton,
  ProgressBar,
  Row,
  Screen,
  ScreenHeader,
  Text,
  useToast,
} from '@/ui';
import type { IconName } from '@/ui';

import { Finding, Needs } from './Finding';
import {
  buildInsightsView,
  colorTitle,
  costDetail,
  idleLabel,
  perWearLabel,
  PREVIEW_ROWS,
} from './insightsLogic';
import type { CostPiece, GapFinding, IdlePiece } from './insightsLogic';
import { PieceRow } from './PieceRow';
import { CategoryBars, ColorBand } from './Splits';

const ROW_INSET = 80;

const GAP_ICONS: Record<GapFinding['kind'], IconName> = {
  missing: 'add-circle-outline',
  weather: 'rainy-outline',
  range: 'swap-horizontal-outline',
  balance: 'git-compare-outline',
  colour: 'color-palette-outline',
};

const FACT_ICONS: Record<'wears' | 'value' | 'archived', IconName> = {
  wears: 'calendar-outline',
  value: 'pricetag-outline',
  archived: 'archive-outline',
};

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    content: { gap: theme.spacing.xxxl, paddingTop: theme.spacing.xs },
    hero: { gap: theme.spacing.lg },
    heroHead: { gap: theme.spacing.sm },
    facts: { gap: theme.spacing.sm },
    fact: { flexDirection: 'row', alignItems: 'flex-start', gap: theme.spacing.sm },
    factText: { flex: 1, minWidth: 0 },
    start: { alignSelf: 'flex-start' },
    more: {
      alignItems: 'flex-start',
      paddingHorizontal: theme.spacing.sm,
      paddingVertical: theme.spacing.xs,
    },
    note: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: theme.spacing.sm,
      padding: theme.spacing.md,
      borderRadius: theme.radius.md,
      backgroundColor: theme.colors.surfaceAlt,
    },
    noteText: { flex: 1, minWidth: 0 },
    sub: {
      paddingHorizontal: theme.spacing.lg,
      paddingTop: theme.spacing.md,
      paddingBottom: theme.spacing.xs,
    },
    gap: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: theme.spacing.md,
      paddingVertical: theme.spacing.md,
      paddingHorizontal: theme.spacing.lg,
    },
    gapText: { flex: 1, minWidth: 0 },
    emptyWrap: { flex: 1, justifyContent: 'center' },
  }),
);

/**
 * Insights: what the wardrobe and the wear history say, as findings with something to do about
 * each one. A piece that comes up can be opened, put into an outfit or archived from its row.
 * Bars and swatches are drawn here; there is no chart library. A finding with too little behind
 * it says what it needs instead of showing zeros.
 */
export function InsightsScreen() {
  const styles = useStyles();
  const router = useRouter();
  const toast = useToast();
  const addPiece = useAddPiece();
  const sample = useSampleWardrobe();
  const goBack = useGoBack('insights');
  const today = useToday();
  const garments = useWardrobeStore((state) => state.garments);
  const wearLogs = useWardrobeStore((state) => state.wearLogs);
  const hasColorProfile = useProfileStore((state) => state.profile.colorProfile !== null);
  const [showAllUnworn, setShowAllUnworn] = useState(false);
  const [showAllResting, setShowAllResting] = useState(false);

  const view = buildInsightsView(garments, wearLogs, today);
  const header = (
    <ScreenHeader
      title="Insights"
      subtitle="What your wardrobe and your wear history say."
      size="compact"
      onBack={goBack}
      testID="insights-header"
    />
  );

  if (view.isEmpty) {
    return (
      <Screen header={header} testID="insights-screen">
        <View style={styles.emptyWrap}>
          <EmptyState
            icon="stats-chart-outline"
            title="Nothing to read yet"
            body="Insights come from the pieces you own and what you log as worn. Add a few pieces to start."
            action={{
              label: 'Add a piece',
              icon: 'add',
              onPress: addPiece,
              testID: 'insights-add-piece',
            }}
            secondaryAction={{
              label: 'Try the sample wardrobe',
              onPress: sample.load,
              testID: 'insights-load-sample',
            }}
            testID="insights-empty"
          />
        </View>
      </Screen>
    );
  }

  const open = (garment: Garment): void => router.push(routes.garment(garment.id));
  const style = (garment: Garment): void => router.push(routes.outfitGenerate({ mustInclude: garment.id }));
  const archive = (garment: Garment): void => {
    useWardrobeStore.getState().setGarmentArchived(garment.id, true);
    haptic('light', useProfileStore.getState().settings.haptics);
    toast.show({
      message: `${garment.name} archived`,
      action: {
        label: 'Undo',
        onPress: () => {
          useWardrobeStore.getState().setGarmentArchived(garment.id, false);
        },
      },
    });
  };

  const idleRows = (pieces: readonly IdlePiece<Garment>[], prefix: string) =>
    pieces.map((piece, index) => (
      <View key={piece.garment.id}>
        {index > 0 ? <Divider inset={ROW_INSET} /> : null}
        <PieceRow
          garment={piece.garment}
          detail={
            piece.lastWorn === null && piece.idleDays === null
              ? garmentSubtitle(piece.garment)
              : idleLabel(piece, (day) => formatDaysAgo(day, today))
          }
          onOpen={() => open(piece.garment)}
          actions={
            <>
              <IconButton
                icon="shirt-outline"
                accessibilityLabel={`Outfit ideas with ${piece.garment.name}`}
                onPress={() => style(piece.garment)}
                testID={`${prefix}-style-${piece.garment.id}`}
              />
              <IconButton
                icon="archive-outline"
                accessibilityLabel={`Archive ${piece.garment.name}`}
                onPress={() => archive(piece.garment)}
                testID={`${prefix}-archive-${piece.garment.id}`}
              />
            </>
          }
          testID={`${prefix}-${piece.garment.id}`}
        />
      </View>
    ));

  const costRows = (pieces: readonly CostPiece<Garment>[], prefix: string) =>
    pieces.map((piece, index) => (
      <View key={piece.garment.id}>
        {index > 0 ? <Divider inset={ROW_INSET} /> : null}
        <PieceRow
          garment={piece.garment}
          detail={costDetail(piece)}
          value={perWearLabel(piece.perWear)}
          onOpen={() => open(piece.garment)}
          testID={`${prefix}-${piece.garment.id}`}
        />
      </View>
    ));

  const topWorn = view.mostWorn[0];
  const wornRows = view.mostWorn.slice(0, 5);
  const unworn = showAllUnworn ? view.neverWorn : view.neverWorn.slice(0, PREVIEW_ROWS);
  const resting = showAllResting ? view.resting : view.resting.slice(0, PREVIEW_ROWS);
  const { ranked, unworn: unwornCost, pricedCount } = view.cost;
  const bestValue = ranked.slice(0, 3);
  // Only once the two lists cannot overlap; costliest first.
  const worstValue = ranked.length >= 6 ? ranked.slice(-3).reverse() : [];

  return (
    <Screen scroll header={header} contentStyle={styles.content} testID="insights-screen">
      {/* ---- At a glance ---- */}
      <Card testID="insights-glance">
        <View style={styles.hero}>
          <View style={styles.heroHead}>
            <Text variant="overline" tone="muted">
              At a glance
            </Text>
            <Text variant="title" accessibilityRole="header" aria-level={2} testID="insights-headline">
              {view.headline}
            </Text>
          </View>
          {view.hasWearData ? (
            <ProgressBar
              value={view.wornCount}
              max={view.activeCount}
              tone="neutral"
              height={8}
              accessibilityLabel="Share of your pieces that have been worn"
              testID="insights-worn-bar"
            />
          ) : null}
          {view.facts.length > 0 ? (
            <View style={styles.facts}>
              {view.facts.map((fact) => (
                <View key={fact.id} style={styles.fact} testID={`insights-fact-${fact.id}`}>
                  <Icon name={FACT_ICONS[fact.id]} size={18} tone="muted" />
                  <Text variant="body" tone="muted" style={styles.factText}>
                    {fact.text}
                  </Text>
                </View>
              ))}
            </View>
          ) : null}
        </View>
      </Card>

      {/* ---- Wear ---- */}
      {!view.hasWearData ? (
        <Finding label="What you wear" title="Nothing logged as worn yet" testID="insights-wear-needs">
          <Needs
            icon="checkmark-done-outline"
            title="Log what you wear"
            body="Tap Wear today on an outfit, or log past days in the planner. Most worn, never worn and cost per wear all come from that, and a week or two is enough."
            action={{
              label: 'Go to today',
              onPress: () => router.push(routes.today()),
              testID: 'insights-go-today',
            }}
            testID="insights-wear-needs-card"
          />
        </Finding>
      ) : (
        <>
          {topWorn ? (
            <Finding
              label="Most worn"
              title={`${topWorn.garment.name} does the most work`}
              body={
                wornRows.length > 1
                  ? `${wearSummary(topWorn.count, null, today)}. Your ${wornRows.length} most worn pieces:`
                  : `${wearSummary(topWorn.count, null, today)}.`
              }
              testID="insights-most-worn"
            >
              <Card padding="none">
                {wornRows.map((piece, index) => (
                  <View key={piece.garment.id}>
                    {index > 0 ? <Divider inset={ROW_INSET} /> : null}
                    <PieceRow
                      garment={piece.garment}
                      detail={garmentSubtitle(piece.garment)}
                      value={`${piece.count}×`}
                      bar={piece.fraction}
                      onOpen={() => open(piece.garment)}
                      testID={`insights-worn-${piece.garment.id}`}
                    />
                  </View>
                ))}
              </Card>
            </Finding>
          ) : null}

          {view.neverWorn.length > 0 ? (
            <Finding
              label="Never worn"
              title={
                view.neverWorn.length === 1
                  ? 'One piece has never been worn'
                  : `${view.neverWorn.length} pieces have never been worn`
              }
              body="Give one a first outing this week, or archive what you will not wear."
              testID="insights-never-worn"
            >
              <Card padding="none">
                {idleRows(unworn, 'insights-unworn')}
                {view.neverWorn.length > PREVIEW_ROWS ? (
                  <>
                    <Divider />
                    <View style={styles.more}>
                      <Button
                        label={showAllUnworn ? 'Show fewer' : `Show all ${view.neverWorn.length}`}
                        variant="ghost"
                        size="sm"
                        onPress={() => setShowAllUnworn((current) => !current)}
                        testID="insights-unworn-toggle"
                      />
                    </View>
                  </>
                ) : null}
              </Card>
            </Finding>
          ) : (
            <Finding
              label="Never worn"
              title="Nothing is sitting unworn"
              body="Every piece in rotation has been out at least once."
              testID="insights-never-worn"
            />
          )}

          {view.resting.length > 0 ? (
            <Finding
              label="Not worn lately"
              title={
                view.resting.length === 1
                  ? 'One piece has sat for two months or more'
                  : `${view.resting.length} pieces have sat for two months or more`
              }
              body="Worn before, then left. Bring one back into an outfit, or archive it until its season."
              testID="insights-resting"
            >
              <Card padding="none">
                {idleRows(resting, 'insights-resting')}
                {view.resting.length > PREVIEW_ROWS ? (
                  <>
                    <Divider />
                    <View style={styles.more}>
                      <Button
                        label={showAllResting ? 'Show fewer' : `Show all ${view.resting.length}`}
                        variant="ghost"
                        size="sm"
                        onPress={() => setShowAllResting((current) => !current)}
                        testID="insights-resting-toggle"
                      />
                    </View>
                  </>
                ) : null}
              </Card>
            </Finding>
          ) : null}
        </>
      )}

      {/* ---- Cost per wear ---- */}
      {ranked.length > 0 && bestValue[0] ? (
        <Finding
          label="Cost per wear"
          title={`${bestValue[0].garment.name} is your best value`}
          body={`${perWearLabel(bestValue[0].perWear)} so far. Each wear brings a piece's cost down.`}
          testID="insights-cost"
        >
          <Card padding="none">
            {costRows(bestValue, 'insights-cost-best')}
            {worstValue.length > 0 ? (
              <>
                <Divider />
                <View style={styles.sub}>
                  <Text variant="overline" tone="muted">
                    Costing the most per wear
                  </Text>
                </View>
                {costRows(worstValue, 'insights-cost-worst')}
              </>
            ) : null}
          </Card>
          {unwornCost ? (
            <View style={styles.note} testID="insights-cost-unworn">
              <Icon name="hourglass-outline" size={18} tone="muted" />
              <Text variant="caption" tone="muted" style={styles.noteText}>
                {`${unwornCost.count === 1 ? 'One priced piece has' : `${unwornCost.count} priced pieces have`} never been worn: ${formatPrice(unwornCost.total) ?? '0'} still waiting for a first wear.`}
              </Text>
            </View>
          ) : null}
        </Finding>
      ) : view.hasWearData || pricedCount > 0 ? (
        <Finding label="Cost per wear" title="What each wear costs you" testID="insights-cost">
          {pricedCount === 0 ? (
            <Needs
              icon="pricetag-outline"
              title="No prices yet"
              body="Add what a piece cost on its page. Once it has a price and a wear, this shows what each outing has cost."
              action={{
                label: 'Open the wardrobe',
                onPress: () => router.push(routes.wardrobe('pieces')),
                testID: 'insights-cost-open-wardrobe',
              }}
              testID="insights-cost-needs"
            />
          ) : (
            <Needs
              icon="pricetag-outline"
              title="Priced, not worn yet"
              body={`${pricedCount === 1 ? 'Your priced piece has' : `Your ${pricedCount} priced pieces have`} not been logged as worn. Cost per wear starts with the first wear.`}
              testID="insights-cost-needs"
            />
          )}
        </Finding>
      ) : null}

      {/* ---- What it is made of ---- */}
      <Finding
        label="By kind"
        title={view.categorySentence ?? 'Too few pieces to compare'}
        body={
          view.categorySentence === null
            ? 'With four or more pieces this shows how your wardrobe is split.'
            : undefined
        }
        testID="insights-categories"
      >
        <Card>
          <CategoryBars bars={view.categories} testID="insights-category" />
        </Card>
      </Finding>

      <Finding
        label="By colour"
        title={view.neutralSentence === null ? 'The colours you own' : colorTitle(view.colors)}
        body={
          view.neutralSentence ?? 'With four or more pieces this shows the balance of neutrals and colour.'
        }
        testID="insights-colors"
      >
        <Card>
          <ColorBand segments={view.colors} legend={view.colorLegend} testID="insights-color" />
        </Card>
        <View style={styles.start}>
          <Button
            label={hasColorProfile ? 'See it against your palette' : 'Find the colours that suit you'}
            variant="secondary"
            size="sm"
            trailingIcon="arrow-forward"
            onPress={() => router.push(routes.colorAnalysis())}
            testID="insights-color-analysis"
          />
        </View>
      </Finding>

      {/* ---- Gaps ---- */}
      <Finding
        label="Gaps"
        title={
          view.gaps.length === 0
            ? 'No gaps found'
            : view.gaps.length === 1
              ? 'One gap worth closing'
              : `${view.gaps.length} gaps worth closing`
        }
        body={
          view.gaps.length === 0
            ? 'Tops, bottoms, shoes and layers are covered, for dressy days, relaxed ones and rain.'
            : 'What would make the most difference to what you can put together.'
        }
        testID="insights-gaps"
      >
        {view.gaps.length > 0 ? (
          <Card padding="none">
            {view.gaps.map((gap, index) => (
              <View key={gap.id}>
                {index > 0 ? <Divider inset={50} /> : null}
                <View style={styles.gap} testID={`insights-gap-${gap.id}`}>
                  <Icon name={GAP_ICONS[gap.kind]} size={20} tone="muted" />
                  <Text variant="body" style={styles.gapText}>
                    {`${gap.message}.`}
                  </Text>
                </View>
              </View>
            ))}
          </Card>
        ) : null}
        <Row gap="sm" wrap>
          <Button
            label="Should I buy this"
            variant="secondary"
            size="sm"
            icon="pricetag-outline"
            onPress={() => router.push(routes.shop())}
            accessibilityLabel="Should I buy this: check a piece before buying it"
            testID="insights-gaps-shop"
          />
          <Button
            label="Add a piece"
            variant="secondary"
            size="sm"
            icon="add"
            onPress={() => addPiece()}
            testID="insights-gaps-add"
          />
        </Row>
      </Finding>
    </Screen>
  );
}
