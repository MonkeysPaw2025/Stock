import { StyleSheet, View } from 'react-native';

import { PieceStrip } from '@/features/common';
import type { ColorAnalysis, ColorProfile, Garment } from '@/shared/domain';
import { COLOR_SEASON_LABELS } from '@/shared/taxonomy';
import { createThemedStyles } from '@/theme';
import { Button, Chip, Icon, ProgressBar, Section, Text } from '@/ui';

import {
  seasonMeaning,
  sourceLabel,
  traitLabels,
  wardrobeAgainstPalette,
  wardrobeFitSentence,
} from './colorLogic';
import { PaletteBand, SwatchGrid } from './Swatches';

/** Props for {@link ResultView}. */
export interface ResultViewProps {
  analysis: ColorAnalysis;
  source: ColorProfile['source'];
  /** Whether this result is the one stored on the profile, and when it was done ("3 days ago"). */
  saved: { when: string | null } | null;
  /** The whole wardrobe. Archived pieces are left out of the comparison. */
  garments: readonly Garment[];
  onOpenPiece: (garment: Garment) => void;
  onAddPiece: () => void;
}

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    root: { gap: theme.spacing.xxxl },
    hero: {
      borderRadius: theme.radius.lg,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.colors.border,
      backgroundColor: theme.colors.surface,
      overflow: 'hidden',
    },
    heroBody: { gap: theme.spacing.md, padding: theme.spacing.lg },
    heroHead: { gap: theme.spacing.xs },
    traits: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm },
    source: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.xs + 2 },
    sourceText: { flex: 1, minWidth: 0 },
    wardrobe: {
      gap: theme.spacing.md,
      padding: theme.spacing.lg,
      borderRadius: theme.radius.lg,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.colors.border,
      backgroundColor: theme.colors.surface,
    },
    group: { gap: theme.spacing.sm },
    empty: {
      gap: theme.spacing.md,
      alignItems: 'flex-start',
      padding: theme.spacing.lg,
      borderRadius: theme.radius.lg,
      backgroundColor: theme.colors.surfaceAlt,
    },
    emptyText: { gap: theme.spacing.xxs },
  }),
);

/**
 * A colour analysis laid out to be used: the season and what it means, the palette and the
 * colours to avoid as named chips, and how the user's own wardrobe sits against it. The same
 * view shows a fresh result and the one saved on the profile; it always says where the result
 * came from, so a quiz answer is never read as the AI stylist's or the reverse.
 */
export function ResultView({ analysis, source, saved, garments, onOpenPiece, onAddPiece }: ResultViewProps) {
  const styles = useStyles();
  const fit = wardrobeAgainstPalette(garments, analysis);

  return (
    <View style={styles.root} testID="color-result">
      <View style={styles.hero}>
        <PaletteBand colors={analysis.palette} height={64} shape="block" testID="color-result-band" />
        <View style={styles.heroBody}>
          <View style={styles.heroHead}>
            <Text variant="overline" tone="muted" testID="color-result-status">
              {saved ? 'Your colour season' : 'Your colour season, not saved yet'}
            </Text>
            <Text variant="display" accessibilityRole="header" aria-level={2} testID="color-result-season">
              {COLOR_SEASON_LABELS[analysis.season]}
            </Text>
          </View>
          <View style={styles.traits} testID="color-result-traits">
            {traitLabels(analysis).map((trait) => (
              <Chip key={trait} label={trait} size="sm" />
            ))}
          </View>
          <Text variant="body" testID="color-result-meaning">
            {seasonMeaning(analysis)}
          </Text>
          <View style={styles.source}>
            <Icon
              name={source === 'ai' ? 'sparkles-outline' : 'phone-portrait-outline'}
              size={14}
              tone="muted"
            />
            <Text variant="caption" tone="muted" style={styles.sourceText} testID="color-result-source">
              {[sourceLabel(source), saved?.when ?? null].filter(Boolean).join(' · ')}
            </Text>
          </View>
        </View>
      </View>

      <Section
        title="Your palette"
        description="Best near your face: tops, collars, scarves."
        testID="color-palette"
      >
        <SwatchGrid
          colors={analysis.palette}
          accessibilityLabel="Your palette"
          testID="color-palette-swatch"
        />
      </Section>

      {analysis.avoid.length > 0 ? (
        <Section
          title="Keep away from your face"
          description="These work against your colouring. Below the waist they do no harm."
          testID="color-avoid"
        >
          <SwatchGrid
            colors={analysis.avoid}
            kind="avoid"
            accessibilityLabel="Colours to avoid"
            testID="color-avoid-swatch"
          />
        </Section>
      ) : null}

      <Section title="Your wardrobe against it" testID="color-wardrobe">
        {fit.total === 0 ? (
          <View style={styles.empty} testID="color-wardrobe-empty">
            <View style={styles.emptyText}>
              <Text variant="bodyStrong">No pieces to compare yet</Text>
              <Text variant="caption" tone="muted">
                Add what you own and this shows which pieces already sit in your palette and which fight it.
              </Text>
            </View>
            <Button
              label="Add a piece"
              variant="secondary"
              size="sm"
              icon="add"
              onPress={onAddPiece}
              testID="color-wardrobe-add"
            />
          </View>
        ) : (
          <View style={styles.wardrobe}>
            <View style={styles.group}>
              <Text variant="subheading" testID="color-wardrobe-summary">
                {wardrobeFitSentence(fit)}
              </Text>
              <ProgressBar
                value={fit.matchCount}
                max={fit.total}
                tone="neutral"
                accessibilityLabel="Share of your pieces that sit in the palette"
                testID="color-wardrobe-bar"
              />
              <Text variant="caption" tone="muted">
                Judged by each piece&apos;s main colour.
              </Text>
            </View>
            {fit.matches.length > 0 ? (
              <View style={styles.group} testID="color-matches">
                <Text variant="overline" tone="muted">
                  Best matches
                </Text>
                <PieceStrip
                  garments={fit.matches.map((entry) => entry.garment)}
                  onOpen={onOpenPiece}
                  bleed="lg"
                  testID="color-match"
                />
              </View>
            ) : null}
            {fit.clashCount > 0 ? (
              <View style={styles.group} testID="color-clashes">
                <Text variant="overline" tone="muted">
                  Likely clashes
                </Text>
                <PieceStrip
                  garments={fit.clashes.map((entry) => entry.garment)}
                  onOpen={onOpenPiece}
                  bleed="lg"
                  testID="color-clash"
                />
                <Text variant="caption" tone="muted">
                  {`${fit.clashCount === 1 ? 'One piece sits' : `${fit.clashCount} of your pieces sit`} on a colour to avoid. Wear ${fit.clashCount === 1 ? 'it' : 'them'} away from your face, or with something from your palette on top.`}
                </Text>
              </View>
            ) : (
              <Text variant="caption" tone="muted" testID="color-no-clashes">
                Nothing you own sits on a colour to avoid.
              </Text>
            )}
          </View>
        )}
      </Section>
    </View>
  );
}
