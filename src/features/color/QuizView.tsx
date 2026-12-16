import { Pressable, StyleSheet, View } from 'react-native';

import type { ColorQuizQuestion } from '@/engine';
import { checkedProps, pressOpacity, spaceKey } from '@/features/common';
import type { PressState } from '@/features/common';
import { createThemedStyles, HIT_TARGET } from '@/theme';
import { ProgressBar, Text } from '@/ui';

import type { QuizProgress } from './colorLogic';

/** Props for {@link QuizView}. */
export interface QuizViewProps {
  question: ColorQuizQuestion;
  /** The chosen option of this question, or `null`. */
  answer: string | null;
  progress: QuizProgress;
  onAnswer: (optionId: string) => void;
}

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    root: { gap: theme.spacing.xxl, paddingTop: theme.spacing.xs },
    progress: { gap: theme.spacing.sm },
    ask: { gap: theme.spacing.sm },
    options: { gap: theme.spacing.sm },
    option: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: theme.spacing.md,
      minHeight: HIT_TARGET + 8,
      paddingVertical: theme.spacing.md,
      paddingHorizontal: theme.spacing.lg,
      borderRadius: theme.radius.md,
      borderWidth: 1,
      borderColor: theme.colors.border,
      backgroundColor: theme.colors.surface,
    },
    optionSelected: { borderColor: theme.colors.accent, backgroundColor: theme.colors.accentSoft },
    optionText: { flex: 1, minWidth: 0 },
    radio: {
      width: 22,
      height: 22,
      borderRadius: 11,
      borderWidth: 2,
      borderColor: theme.colors.textFaint,
      alignItems: 'center',
      justifyContent: 'center',
    },
    radioSelected: { borderColor: theme.colors.accent },
    radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: theme.colors.accent },
  }),
);

/**
 * One question of the colour quiz: where you are, the question, a line of help when the
 * question needs it, and the answers as a radio list. Moving on and going back are the footer's
 * job; this view only records the answer.
 */
export function QuizView({ question, answer, progress, onAnswer }: QuizViewProps) {
  const styles = useStyles();

  return (
    <View style={styles.root} testID="color-quiz">
      <View style={styles.progress}>
        <Text variant="overline" tone="muted" testID="color-quiz-progress">
          {progress.label}
        </Text>
        <ProgressBar
          value={progress.step}
          max={progress.total}
          height={4}
          accessibilityLabel="Quiz progress"
          testID="color-quiz-bar"
        />
      </View>
      <View style={styles.ask}>
        <Text variant="title" accessibilityRole="header" aria-level={2} testID="color-quiz-prompt">
          {question.prompt}
        </Text>
        {question.help ? (
          <Text variant="body" tone="muted" testID="color-quiz-help">
            {question.help}
          </Text>
        ) : null}
      </View>
      <View accessibilityRole="radiogroup" accessibilityLabel={question.prompt} style={styles.options}>
        {question.options.map((option) => {
          const selected = option.id === answer;
          return (
            <Pressable
              key={option.id}
              accessibilityRole="radio"
              accessibilityLabel={option.label}
              {...checkedProps(selected)}
              {...spaceKey(() => onAnswer(option.id))}
              onPress={() => onAnswer(option.id)}
              style={(state: PressState) => [
                styles.option,
                selected && styles.optionSelected,
                { opacity: pressOpacity(state) },
              ]}
              testID={`color-quiz-option-${option.id}`}
            >
              <Text variant={selected ? 'bodyStrong' : 'body'} style={styles.optionText}>
                {option.label}
              </Text>
              <View style={[styles.radio, selected && styles.radioSelected]}>
                {selected ? <View style={styles.radioDot} /> : null}
              </View>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
