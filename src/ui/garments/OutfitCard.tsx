import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { ReactNode } from 'react';

import type { OutfitScore, OutfitVerdict } from '@/shared/domain';
import { OCCASION_INFO } from '@/shared/taxonomy';
import type { Occasion } from '@/shared/taxonomy';
import { createThemedStyles, useTheme } from '@/theme';

import { clampScore, VERDICT_LABELS } from '../data/scoreBand';
import { ScoreRing } from '../data/ScoreRing';
import { Badge } from '../feedback/Badge';
import type { BadgeTone } from '../feedback/Badge';
import { Icon } from '../Icon';
import { pressFeedback } from '../internal/a11y';
import type { InteractionState } from '../internal/a11y';
import { Text } from '../Text';
import { outfitPiecesLabel } from './garmentLabel';
import { OutfitCollage } from './OutfitCollage';
import type { CollageGarment } from './OutfitCollage';

/** Props for {@link OutfitCard}. */
export interface OutfitCardProps {
  /** The outfit's name. */
  name: string;
  /** The outfit's garments, resolved from their ids by the caller. */
  garments: readonly CollageGarment[];
  occasion?: Occasion | null;
  /** The engine's score. An `OutfitScore` fits. Leave it out to show no score. */
  score?: Pick<OutfitScore, 'total' | 'verdict'> | null;
  /** Show the score as a ring with the number, or as a verdict chip ("Great"). Defaults to `ring`. */
  scoreDisplay?: 'ring' | 'verdict';
  /** One or two sentences on why the pieces work together. */
  rationale?: string | null;
  /** Shows a heart beside the name. */
  favorite?: boolean;
  /** A small line above the name: "Today's pick", "Planned for Friday". */
  eyebrow?: string;
  /** `stacked` has a wide collage on top; `compact` is a row with a thumbnail. Defaults to `stacked`. */
  layout?: 'stacked' | 'compact';
  /** Makes the collage and text one button. The footer stays separate, so its buttons still work. */
  onPress?: () => void;
  /** Action slots under the card's content: buttons, usually in a `Row`. Only in the `stacked` layout. */
  footer?: ReactNode;
  testID?: string;
}

const VERDICT_TONES: Record<OutfitVerdict, BadgeTone> = {
  great: 'success',
  good: 'neutral',
  fair: 'warning',
  off: 'danger',
};

/** Height of the stacked collage as a share of the card's width, and its limits in points. */
const COLLAGE_RATIO = 0.74;
const COLLAGE_MIN = 180;
const COLLAGE_MAX = 340;
const THUMBNAIL = 92;

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    card: {
      borderRadius: theme.radius.lg,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.colors.border,
      backgroundColor: theme.colors.surface,
      overflow: 'hidden',
    },
    collage: { padding: theme.spacing.sm, paddingBottom: 0 },
    placeholder: { aspectRatio: 1 / COLLAGE_RATIO, borderRadius: theme.radius.md, backgroundColor: theme.colors.surfaceAlt },
    body: { padding: theme.spacing.lg, gap: theme.spacing.md },
    header: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md },
    titles: { flex: 1, minWidth: 0, gap: theme.spacing.xxs },
    nameRow: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.xs + 2 },
    name: { flexShrink: 1 },
    footer: {
      paddingHorizontal: theme.spacing.lg,
      paddingVertical: theme.spacing.md,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: theme.colors.border,
    },
    compact: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md, padding: theme.spacing.sm },
    compactText: { flex: 1, minWidth: 0, gap: theme.spacing.xs },
    compactScore: { paddingRight: theme.spacing.sm },
  }),
);

/**
 * An outfit at a glance: the flat-lay collage, the name and occasion, the score as a ring or a
 * verdict chip, the rationale, and a footer for actions. Takes the garments themselves, never
 * ids, so it works for saved outfits and for freshly generated ones alike.
 */
export function OutfitCard({
  name,
  garments,
  occasion,
  score,
  scoreDisplay = 'ring',
  rationale,
  favorite = false,
  eyebrow,
  layout = 'stacked',
  onPress,
  footer,
  testID,
}: OutfitCardProps) {
  const styles = useStyles();
  const theme = useTheme();
  const [cardWidth, setCardWidth] = useState(0);

  const occasionLabel = occasion ? OCCASION_INFO[occasion].label : null;
  const spoken = [
    name,
    occasionLabel,
    score ? `score ${clampScore(score.total)}, ${VERDICT_LABELS[score.verdict].toLowerCase()}` : null,
    outfitPiecesLabel(garments),
  ]
    .filter(Boolean)
    .join(', ');

  const scoreMark = score ? (
    scoreDisplay === 'ring' ? (
      <ScoreRing score={score.total} verdict={score.verdict} size={layout === 'stacked' ? 52 : 44} />
    ) : (
      <Badge label={VERDICT_LABELS[score.verdict]} tone={VERDICT_TONES[score.verdict]} />
    )
  ) : null;

  const titles = (
    <View style={layout === 'stacked' ? styles.titles : styles.compactText}>
      {eyebrow ? (
        <Text variant="overline" tone="muted" numberOfLines={1}>
          {eyebrow}
        </Text>
      ) : null}
      <View style={styles.nameRow}>
        <Text variant={layout === 'stacked' ? 'subheading' : 'bodyStrong'} numberOfLines={2} style={styles.name}>
          {name}
        </Text>
        {favorite ? <Icon name="heart" size={15} tone="accent" accessibilityLabel="Favorite" /> : null}
      </View>
      {occasionLabel ? (
        <Text variant="caption" tone="muted" numberOfLines={1}>
          {occasionLabel}
        </Text>
      ) : null}
      {layout === 'compact' && scoreDisplay === 'verdict' ? scoreMark : null}
    </View>
  );

  const content =
    layout === 'compact' ? (
      <View style={styles.compact}>
        <OutfitCollage garments={garments} width={THUMBNAIL} radius="md" />
        {titles}
        {scoreDisplay === 'ring' && scoreMark ? <View style={styles.compactScore}>{scoreMark}</View> : null}
      </View>
    ) : (
      <>
        <View style={styles.collage}>
          {cardWidth > 0 ? (
            <OutfitCollage
              garments={garments}
              // The measured width includes the card's hairline border on both sides.
              width={cardWidth - theme.spacing.sm * 2 - StyleSheet.hairlineWidth * 2}
              height={Math.min(COLLAGE_MAX, Math.max(COLLAGE_MIN, Math.round(cardWidth * COLLAGE_RATIO)))}
              radius="md"
            />
          ) : (
            <View style={styles.placeholder} />
          )}
        </View>
        <View style={styles.body}>
          <View style={styles.header}>
            {titles}
            {scoreMark}
          </View>
          {rationale ? (
            <Text variant="body" tone="muted">
              {rationale}
            </Text>
          ) : null}
        </View>
      </>
    );

  return (
    <View
      style={styles.card}
      onLayout={(event) => {
        const next = Math.round(event.nativeEvent.layout.width);
        if (next !== cardWidth) setCardWidth(next);
      }}
      testID={testID}
    >
      {onPress ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={spoken}
          onPress={onPress}
          style={(state: InteractionState) => ({ opacity: pressFeedback(state) })}
          testID={testID ? `${testID}-open` : undefined}
        >
          {content}
        </Pressable>
      ) : (
        content
      )}
      {footer && layout === 'stacked' ? <View style={styles.footer}>{footer}</View> : null}
    </View>
  );
}
