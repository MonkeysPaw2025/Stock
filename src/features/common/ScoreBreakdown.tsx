import { StyleSheet, View } from 'react-native';

import type { OutfitScore } from '@/shared/domain';
import { createThemedStyles } from '@/theme';
import { ScoreBar, ScoreRing, Text, VERDICT_LABELS } from '@/ui';

/** Props for {@link ScoreBreakdown}. */
export interface ScoreBreakdownProps {
  /** The engine's score: `scoreOutfit(...)`, or `suggestion.score`. */
  score: OutfitScore;
  /** A line above the verdict, for example the outfit's name. */
  title?: string;
  /** Show the engine's notes under the bars. Defaults to `true`. */
  showNotes?: boolean;
  /** Most notes shown. Defaults to 4. */
  maxNotes?: number;
  testID?: string;
}

const VERDICT_SUMMARY: Record<OutfitScore['verdict'], string> = {
  great: 'This works well as it is.',
  good: 'A solid outfit with a little room to improve.',
  fair: 'Wearable, with a weak spot or two.',
  off: 'Something here is fighting the rest.',
};

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    root: { gap: theme.spacing.lg },
    top: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.lg },
    summary: { flex: 1, minWidth: 0, gap: theme.spacing.xxs },
    bars: { gap: theme.spacing.md },
    notes: { gap: theme.spacing.sm },
    note: { flexDirection: 'row', alignItems: 'flex-start', gap: theme.spacing.sm },
    bullet: {
      width: 5,
      height: 5,
      borderRadius: 2.5,
      // Centres the dot on the first line of caption text (18 pt line).
      marginTop: 6.5,
      backgroundColor: theme.colors.textFaint,
    },
    noteText: { flex: 1, minWidth: 0 },
  }),
);

/**
 * How an outfit scored and why: the total as a ring with its verdict, the four parts the total
 * is made of (colour, formality, weather, cohesion), and the engine's notes.
 *
 * The score is always the on-device engine's, for outfits from the server too, so the number
 * means the same thing everywhere.
 */
export function ScoreBreakdown({
  score,
  title,
  showNotes = true,
  maxNotes = 4,
  testID = 'score-breakdown',
}: ScoreBreakdownProps) {
  const styles = useStyles();
  const notes = showNotes ? score.notes.slice(0, Math.max(0, maxNotes)) : [];

  return (
    <View style={styles.root} testID={testID}>
      <View style={styles.top}>
        <ScoreRing score={score.total} verdict={score.verdict} size={84} testID={`${testID}-ring`} />
        <View style={styles.summary}>
          {title ? (
            <Text variant="caption" tone="muted" numberOfLines={1}>
              {title}
            </Text>
          ) : null}
          <Text variant="heading" testID={`${testID}-verdict`}>
            {VERDICT_LABELS[score.verdict]}
          </Text>
          <Text variant="caption" tone="muted">
            {VERDICT_SUMMARY[score.verdict]}
          </Text>
        </View>
      </View>
      <View style={styles.bars}>
        <ScoreBar label="Colour" value={score.color} />
        <ScoreBar label="Formality" value={score.formality} />
        <ScoreBar label="Weather" value={score.weather} />
        <ScoreBar label="Cohesion" value={score.cohesion} />
      </View>
      {notes.length > 0 ? (
        <View style={styles.notes} testID={`${testID}-notes`}>
          {notes.map((note, index) => (
            // Notes are fixed for a score and may repeat, so the position is the stable key.
            <View key={`${index}-${note}`} style={styles.note}>
              <View style={styles.bullet} />
              <Text variant="caption" tone="muted" style={styles.noteText}>
                {note}
              </Text>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}
