import { memo, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import { useOutfitContext } from '@/features/common';
import type { OutfitSuggestion } from '@/features/common';
import { useProfileStore, useWardrobeStore } from '@/state';
import type { ChatMessage } from '@/state';
import { createThemedStyles } from '@/theme';
import { Button, Icon, Spinner, Text } from '@/ui';
import type { IconName } from '@/ui';

import { ChatOutfitCard } from './ChatOutfitCard';
import { replyBlocks, replyEndingText, replyOutfits } from './chatLogic';
import type { ReplyEnding } from './chatLogic';

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    question: {
      alignSelf: 'flex-end',
      maxWidth: '86%',
      paddingVertical: theme.spacing.sm + 2,
      paddingHorizontal: theme.spacing.lg,
      borderRadius: theme.radius.lg,
      borderBottomRightRadius: theme.radius.sm - 2,
      backgroundColor: theme.colors.surfaceAlt,
    },
    reply: { alignSelf: 'stretch', gap: theme.spacing.sm },
    source: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.xs + 2, minHeight: 18 },
    text: { gap: theme.spacing.sm },
    item: { flexDirection: 'row', alignItems: 'flex-start', gap: theme.spacing.sm },
    marker: { minWidth: 20, fontVariant: ['tabular-nums'] },
    itemText: { flex: 1, minWidth: 0 },
    outfits: { gap: theme.spacing.sm, paddingTop: theme.spacing.xs },
    ending: {
      gap: theme.spacing.sm,
      padding: theme.spacing.md,
      borderRadius: theme.radius.md,
      backgroundColor: theme.colors.surfaceAlt,
    },
    endingText: { flexDirection: 'row', alignItems: 'flex-start', gap: theme.spacing.sm },
    endingWords: { flex: 1, minWidth: 0 },
    endingIcon: { paddingTop: 1 },
    endingActions: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm },
  }),
);

/** Props for {@link UserMessage}. */
export interface UserMessageProps {
  message: ChatMessage;
}

/** What the user asked: a quiet bubble at the trailing edge. */
export const UserMessage = memo(function UserMessage({ message }: UserMessageProps) {
  const styles = useStyles();
  return (
    <View style={styles.question} testID="stylist-question">
      <Text variant="body" selectable accessibilityLabel={`You asked: ${message.text}`}>
        {message.text}
      </Text>
    </View>
  );
});

/** Props for {@link StylistReply}. */
export interface StylistReplyProps {
  message: ChatMessage;
  /** Why the reply ended early, when this session knows. */
  ending: ReplyEnding | null;
  /** The reply can be asked for again (it is the last message and it did not finish). */
  canRetry: boolean;
  onRetry: (id: string) => void;
  /** Answer the same question with the on-device stylist instead. */
  onAnswerOnDevice: (id: string) => void;
  onOpenOutfit: (outfit: OutfitSuggestion) => void;
}

const SOURCES: Record<ChatMessage['source'], { label: string; icon: IconName }> = {
  ai: { label: 'AI stylist', icon: 'sparkles-outline' },
  local: { label: 'On this device', icon: 'phone-portrait-outline' },
};

/**
 * One reply: who wrote it (the AI stylist, or the stylist on this device), the text, the
 * outfits it proposes as cards, and, when it did not finish, what happened and what can be done.
 */
export const StylistReply = memo(function StylistReply({
  message,
  ending,
  canRetry,
  onRetry,
  onAnswerOnDevice,
  onOpenOutfit,
}: StylistReplyProps) {
  const styles = useStyles();
  const garments = useWardrobeStore((state) => state.garments);
  const profile = useProfileStore((state) => state.profile);
  const context = useOutfitContext();
  const outfits = useMemo(
    () => (message.status === 'done' ? replyOutfits(message, garments, context, profile) : []),
    [message, garments, context, profile],
  );

  const blocks = useMemo(() => replyBlocks(message.text), [message.text]);

  // The same ids on every reply: a script takes the last one, or the nth, and looks inside it.
  const base = 'stylist-reply';
  const source = SOURCES[message.source];
  const streaming = message.status === 'streaming';
  const failed = message.status === 'error';
  const hasText = message.text.trim().length > 0;
  const shownEnding: ReplyEnding | null = failed ? (ending ?? INTERRUPTED) : null;
  const retryable = shownEnding !== null && (shownEnding.kind !== 'failed' || shownEnding.retryable);
  const stopped = shownEnding?.kind === 'stopped';

  return (
    <View style={styles.reply} testID={base}>
      <View style={styles.source}>
        <Icon name={source.icon} size={13} tone="muted" />
        <Text variant="overline" tone="muted" testID={`${base}-source`}>
          {source.label}
        </Text>
        {streaming && hasText ? <Spinner size="small" label="Writing" /> : null}
      </View>

      {hasText ? (
        <View style={styles.text} testID={`${base}-text`}>
          {blocks.map((block, index) =>
            block.kind === 'item' ? (
              // A reply is fixed text and lines may repeat, so the position is the stable key.
              <View key={index} style={styles.item}>
                <Text variant="body" tone="muted" style={styles.marker}>
                  {block.marker}
                </Text>
                <Text variant="body" selectable style={styles.itemText}>
                  {block.text}
                </Text>
              </View>
            ) : (
              <Text key={index} variant="body" selectable>
                {block.text}
              </Text>
            ),
          )}
        </View>
      ) : streaming ? (
        <View style={styles.source} testID={`${base}-thinking`}>
          <Spinner size="small" label="Thinking" />
          <Text variant="body" tone="muted">
            Thinking
          </Text>
        </View>
      ) : null}

      {outfits.length > 0 ? (
        <View style={styles.outfits}>
          {outfits.map((outfit, index) => (
            <ChatOutfitCard
              key={outfit.key}
              outfit={outfit}
              onOpen={onOpenOutfit}
              testID={`${base}-outfit-${index}`}
            />
          ))}
        </View>
      ) : null}

      {shownEnding ? (
        <View
          style={styles.ending}
          // Only a failure of this session is news. A stop was the user's own doing, and a reply
          // found cut short when the conversation is opened should not interrupt.
          role={shownEnding.kind === 'failed' ? 'alert' : undefined}
          testID={`${base}-ending`}
        >
          <View style={styles.endingText}>
            <View style={styles.endingIcon}>
              <Icon
                name={stopped ? 'stop-circle-outline' : 'alert-circle-outline'}
                size={18}
                tone={stopped ? 'muted' : 'danger'}
              />
            </View>
            <Text variant="caption" style={styles.endingWords} testID={`${base}-ending-text`}>
              {replyEndingText(shownEnding, hasText)}
            </Text>
          </View>
          {canRetry ? (
            <View style={styles.endingActions}>
              {retryable ? (
                <Button
                  label="Try again"
                  icon="refresh"
                  size="sm"
                  variant="secondary"
                  onPress={() => onRetry(message.id)}
                  testID={`${base}-retry`}
                />
              ) : null}
              {message.source === 'ai' ? (
                <Button
                  label="Answer on this device"
                  size="sm"
                  variant="ghost"
                  onPress={() => onAnswerOnDevice(message.id)}
                  testID={`${base}-on-device`}
                />
              ) : null}
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
});

const INTERRUPTED: ReplyEnding = { kind: 'interrupted' };
