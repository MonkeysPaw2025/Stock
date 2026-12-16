import { StyleSheet, View } from 'react-native';

import { occasionLabel, SourceNote } from '@/features/common';
import { CHECK_CATEGORY_LABELS } from '@/shared/api';
import type { OutfitCheckResponse } from '@/shared/api';
import type { Occasion } from '@/shared/taxonomy';
import { createThemedStyles } from '@/theme';
import { Badge, Card, Icon, ScoreBar, ScoreRing, Text } from '@/ui';

import { CHECK_VERDICTS, orderedCategories, usableLines } from './checkLogic';

/** Props for {@link PhotoCheckResult}. */
export interface PhotoCheckResultProps {
  result: OutfitCheckResponse;
  /** The occasion the photo was checked for. */
  occasion: Occasion | null;
  testID?: string;
}

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    root: { gap: theme.spacing.lg },
    hero: { gap: theme.spacing.lg },
    top: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.lg },
    summary: { flex: 1, minWidth: 0, gap: theme.spacing.sm, alignItems: 'flex-start' },
    group: { gap: theme.spacing.md },
    line: { flexDirection: 'row', alignItems: 'flex-start', gap: theme.spacing.md },
    lineText: { flex: 1, minWidth: 0 },
    number: {
      width: 24,
      height: 24,
      borderRadius: 12,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.colors.surfaceAlt,
    },
    mark: { width: 24, alignItems: 'center', paddingTop: 2 },
    category: { gap: theme.spacing.xs + 2 },
  }),
);

/**
 * The AI stylist's answer to "is this outfit good?": the score, the verdict in plain words and
 * the headline first, then what to change (most useful first), what already works, and the
 * score of each category with its comment. Nothing here comes from the on-device engine.
 */
export function PhotoCheckResult({ result, occasion, testID = 'check-ai-result' }: PhotoCheckResultProps) {
  const styles = useStyles();
  const verdict = CHECK_VERDICTS[result.verdict];
  const score = Math.round(result.score);
  const changes = usableLines(result.suggestions);
  const strengths = usableLines(result.strengths);
  const categories = orderedCategories(result.categories);

  return (
    <View style={styles.root} testID={testID}>
      <Card padding="lg">
        <View style={styles.hero}>
          <SourceNote
            source="ai"
            label={
              occasion
                ? `From the AI stylist · for ${occasionLabel(occasion).toLowerCase()}`
                : 'From the AI stylist'
            }
            testID={`${testID}-source`}
          />
          <View style={styles.top}>
            <ScoreRing
              score={score}
              size={92}
              accessibilityLabel={`The AI stylist's score: ${score} out of 100`}
              testID={`${testID}-score`}
            />
            <View style={styles.summary}>
              <Badge label={verdict.label} tone={verdict.tone} testID={`${testID}-verdict`} />
              <Text variant="heading" testID={`${testID}-headline`}>
                {result.headline}
              </Text>
            </View>
          </View>
        </View>
      </Card>

      {changes.length > 0 ? (
        <Card padding="lg" testID={`${testID}-changes`}>
          <View style={styles.group}>
            <Text variant="subheading" accessibilityRole="header" aria-level={2}>
              {changes.length === 1 ? 'One thing to change' : 'What to change'}
            </Text>
            {changes.map((change, index) => (
              <View key={change} style={styles.line}>
                <View style={styles.number}>
                  <Text variant="caption" tone="muted">
                    {index + 1}
                  </Text>
                </View>
                <Text variant={index === 0 ? 'bodyStrong' : 'body'} style={styles.lineText}>
                  {change}
                </Text>
              </View>
            ))}
          </View>
        </Card>
      ) : null}

      {strengths.length > 0 ? (
        <Card padding="lg" testID={`${testID}-strengths`}>
          <View style={styles.group}>
            <Text variant="subheading" accessibilityRole="header" aria-level={2}>
              What works
            </Text>
            {strengths.map((strength) => (
              <View key={strength} style={styles.line}>
                <View style={styles.mark}>
                  <Icon name="checkmark" size={18} tone="success" />
                </View>
                <Text variant="body" style={styles.lineText}>
                  {strength}
                </Text>
              </View>
            ))}
          </View>
        </Card>
      ) : null}

      <Card padding="lg" testID={`${testID}-categories`}>
        <View style={styles.group}>
          <Text variant="subheading" accessibilityRole="header" aria-level={2}>
            Category by category
          </Text>
          {categories.map((category) => (
            <View key={category.key} style={styles.category} testID={`${testID}-category-${category.key}`}>
              <ScoreBar label={CHECK_CATEGORY_LABELS[category.key]} value={Math.round(category.score)} />
              <Text variant="caption" tone="muted">
                {category.comment}
              </Text>
            </View>
          ))}
        </View>
      </Card>
    </View>
  );
}
