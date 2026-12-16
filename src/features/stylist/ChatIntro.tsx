import { Pressable, StyleSheet, View } from 'react-native';

import { pressOpacity } from '@/features/common';
import type { PressState } from '@/features/common';
import { createThemedStyles, HIT_TARGET } from '@/theme';
import { Button, Divider, Icon, Text } from '@/ui';

/** Props for {@link ChatIntro}. */
export interface ChatIntroProps {
  /** One line on what the stylist works from. */
  line: string;
  /** Questions to start with. Empty when the wardrobe has nothing to work from. */
  prompts: readonly string[];
  onPrompt: (prompt: string) => void;
  /** Shown instead of prompts when the wardrobe is empty. */
  onAddPiece: (() => void) | null;
  onLoadSamples: (() => void) | null;
}

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    root: { gap: theme.spacing.xl, paddingTop: theme.spacing.sm },
    words: { gap: theme.spacing.sm },
    prompts: {
      borderRadius: theme.radius.lg,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.colors.border,
      backgroundColor: theme.colors.surface,
      overflow: 'hidden',
    },
    prompt: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: theme.spacing.md,
      minHeight: HIT_TARGET + 8,
      paddingVertical: theme.spacing.md,
      paddingHorizontal: theme.spacing.lg,
    },
    promptText: { flex: 1, minWidth: 0 },
    list: { gap: theme.spacing.sm },
    actions: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm },
  }),
);

/**
 * What an empty conversation shows: what the stylist knows, and questions that start one with
 * a tap. With an empty wardrobe it offers the way to fill it instead, since every answer is
 * built from the user's own pieces.
 */
export function ChatIntro({ line, prompts, onPrompt, onAddPiece, onLoadSamples }: ChatIntroProps) {
  const styles = useStyles();

  return (
    <View style={styles.root} testID="stylist-intro">
      <View style={styles.words}>
        <Text variant="title" accessibilityRole="header" aria-level={2}>
          What are you dressing for?
        </Text>
        <Text variant="body" tone="muted" testID="stylist-intro-line">
          {line}
        </Text>
      </View>

      {prompts.length > 0 ? (
        <View style={styles.list}>
          <Text variant="overline" tone="muted">
            Try asking
          </Text>
          <View style={styles.prompts}>
            {prompts.map((prompt, index) => (
              <View key={prompt}>
                {index > 0 ? <Divider /> : null}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Ask: ${prompt}`}
                  onPress={() => onPrompt(prompt)}
                  style={(state: PressState) => [styles.prompt, { opacity: pressOpacity(state) }]}
                  testID={`stylist-prompt-${index}`}
                >
                  <Text variant="body" style={styles.promptText}>
                    {prompt}
                  </Text>
                  <Icon name="arrow-up" size={16} tone="faint" />
                </Pressable>
              </View>
            ))}
          </View>
        </View>
      ) : (
        <View style={styles.actions}>
          {onAddPiece ? (
            <Button label="Add a piece" icon="add" onPress={onAddPiece} testID="stylist-add-piece" />
          ) : null}
          {onLoadSamples ? (
            <Button
              label="Try the sample wardrobe"
              variant="secondary"
              onPress={onLoadSamples}
              testID="stylist-load-samples"
            />
          ) : null}
        </View>
      )}
    </View>
  );
}
