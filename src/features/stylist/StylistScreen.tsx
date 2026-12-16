import { useNavigation } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import type { ScrollEvent, ScrollViewInstance } from 'react-native';

import { weatherPhrase } from '@/engine';
import {
  AiConsentSheet,
  useAddPiece,
  useAiGate,
  useDayWeather,
  useRouteParams,
  useSampleWardrobe,
} from '@/features/common';
import type { OutfitSuggestion } from '@/features/common';
import { useChatStore, useWardrobeStore } from '@/state';
import { createThemedStyles, MAX_CONTENT_WIDTH } from '@/theme';
import { Chip, IconButton, Screen, ScreenHeader, useConfirm, useToast } from '@/ui';

import { ChatIntro } from './ChatIntro';
import { canRetryReply, followUpPrompts, introLine, starterPrompts } from './chatLogic';
import { StylistReply, UserMessage } from './ChatMessages';
import { Composer } from './Composer';
import { OnDeviceNotice } from './OnDeviceNotice';
import { OutfitPeekSheet } from './OutfitPeekSheet';
import { ToolsRow } from './ToolsRow';
import { useStylistChat } from './useStylistChat';

/** Closer to the end than this and the view counts as being at the end. */
const FOLLOW_DISTANCE = 72;
/** Further from the end than this and a button offers the way back. Less is a flick of the thumb. */
const JUMP_DISTANCE = 240;
/** Room left above the question when the view is brought to it. */
const QUESTION_MARGIN = 8;

/** The one thing this screen asks of its navigation object: dropping the `prompt` param. */
interface PromptParamNavigation {
  setParams: (params: { prompt: string | undefined }) => void;
}

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    scroll: { flex: 1 },
    scrollContent: { flexGrow: 1 },
    column: {
      width: '100%',
      maxWidth: MAX_CONTENT_WIDTH,
      alignSelf: 'center',
      gap: theme.spacing.xl,
      paddingHorizontal: theme.spacing.lg,
      paddingTop: theme.spacing.sm,
      paddingBottom: theme.spacing.xl,
    },
    messages: { gap: theme.spacing.xl },
    followUps: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm },
    // At the trailing edge of the column, where it covers the least of what is being read.
    jump: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: theme.spacing.md,
      alignItems: 'center',
      pointerEvents: 'box-none',
    },
    jumpColumn: {
      width: '100%',
      maxWidth: MAX_CONTENT_WIDTH,
      alignItems: 'flex-end',
      paddingHorizontal: theme.spacing.md,
      pointerEvents: 'box-none',
    },
  }),
);

/**
 * The Stylist tab: a conversation about what to wear, with the tools (outfit check, battle,
 * purchase advice) one tap away above it.
 *
 * The AI stylist answers, streamed, when the server can be used. When it cannot, the stylist on
 * this device answers instead, each of its replies says so, and one note explains what the AI
 * stylist would add and how to get it. Nothing is ever shown as the AI's that the AI did not write.
 */
export function StylistScreen() {
  const styles = useStyles();
  const confirm = useConfirm();
  const toast = useToast();
  const params = useRouteParams('stylist');
  const ai = useAiGate();
  const chat = useStylistChat();
  const addPiece = useAddPiece();
  const sample = useSampleWardrobe();
  const garments = useWardrobeStore((state) => state.garments);
  const weather = useDayWeather();

  const [draft, setDraft] = useState('');
  const [noticeHidden, setNoticeHidden] = useState(false);
  const [peek, setPeek] = useState<{ outfit: OutfitSuggestion | null; open: boolean }>({
    outfit: null,
    open: false,
  });
  const [awayFromEnd, setAwayFromEnd] = useState(false);
  const scrollRef = useRef<ScrollViewInstance>(null);
  /**
   * What the view holds on to as the conversation grows: its `end` (an opened conversation, or
   * one the user scrolled to the bottom of), the latest `question` (after sending, so the answer
   * is read from its start), or nothing.
   */
  const stick = useRef<'end' | 'question' | 'none'>(chat.messages.length > 0 ? 'end' : 'none');
  /** Geometry of the scroll view, kept from its events. */
  const geometry = useRef({ viewport: 0, content: 0, offset: 0, listTop: 0 });
  /** Where each message starts inside the list. */
  const tops = useRef(new Map<string, number>());

  const noteDistance = (): void => {
    const { viewport, content, offset } = geometry.current;
    const away = chat.messages.length > 0 && content - viewport - offset >= JUMP_DISTANCE;
    if (away !== awayFromEnd) setAwayFromEnd(away);
  };

  /** Moves the view to what it is holding on to. Called whenever the layout changes. */
  const steer = (): void => {
    const view = scrollRef.current;
    if (view === null) return;
    if (stick.current === 'end') {
      view.scrollToEnd({ animated: false });
    } else if (stick.current === 'question') {
      const question = [...useChatStore.getState().messages]
        .reverse()
        .find((message) => message.role === 'user');
      const top = question ? tops.current.get(question.id) : undefined;
      if (top !== undefined) {
        const target = Math.max(0, geometry.current.listTop + top - QUESTION_MARGIN);
        view.scrollTo({ y: target, animated: false });
        // Once there is enough below the question to bring it to the top, the view is left
        // alone: the reply grows downwards and is read at the reader's own pace.
        if (geometry.current.content - geometry.current.viewport >= target) stick.current = 'none';
      }
    }
    noteDistance();
  };

  const ask = (text: string): boolean => {
    if (!chat.send(text)) return false;
    stick.current = 'question';
    return true;
  };

  // Replies are memoised: while one streams in, the others must not render again with every
  // word. Their handlers therefore keep one identity and reach the current chat through a ref.
  const chatRef = useRef(chat);
  useEffect(() => {
    chatRef.current = chat;
  });
  const retryReply = useCallback((id: string) => chatRef.current.retry(id), []);
  const answerOnDevice = useCallback((id: string) => chatRef.current.retry(id, { onDevice: true }), []);
  const openOutfit = useCallback((outfit: OutfitSuggestion) => setPeek({ outfit, open: true }), []);

  const sendDraft = (): void => {
    if (ask(draft)) setDraft('');
  };

  // A link into the tab can carry a question (`routes.stylist('...')`). It is asked once, then
  // taken out of the address so a reload does not ask it again. While a reply is still arriving
  // it waits its turn.
  const prompt = params.prompt?.trim() ?? '';
  const asked = useRef<string | null>(null);
  // The screen's own navigation object: the global router is not ready yet when a link opens the app here.
  const navigation = useNavigation<PromptParamNavigation>();
  const busy = chat.busy;
  useEffect(() => {
    if (prompt.length === 0) {
      asked.current = null;
      return;
    }
    if (busy || asked.current === prompt) return;
    asked.current = prompt;
    ask(prompt);
    navigation.setParams({ prompt: undefined });
    // Only a new question in the address, or the end of a reply, should run this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prompt, busy]);

  const handleScroll = (event: ScrollEvent): void => {
    const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
    geometry.current.offset = contentOffset.y;
    geometry.current.content = contentSize.height;
    geometry.current.viewport = layoutMeasurement.height;
    const atEnd = contentSize.height - layoutMeasurement.height - contentOffset.y < FOLLOW_DISTANCE;
    // Scrolling to the bottom means "keep me there"; scrolling away means "leave me here".
    if (stick.current !== 'question') stick.current = atEnd ? 'end' : 'none';
    noteDistance();
  };

  const clearConversation = async (): Promise<void> => {
    const agreed = await confirm({
      title: 'Clear the conversation?',
      message: 'Every message is removed from this device. Outfits you saved from it stay.',
      confirmLabel: 'Clear',
      destructive: true,
    });
    if (!agreed) return;
    chat.clear();
    stick.current = 'none';
    tops.current.clear();
    toast.show('Conversation cleared');
  };

  const wearable = garments.filter((garment) => !garment.archived);
  const empty = chat.messages.length === 0;
  const prompts = wearable.length > 0 ? starterPrompts({ garments, aiReady: ai.ready }) : [];
  const followUps = empty || chat.busy ? [] : followUpPrompts(chat.messages, { garments, aiReady: ai.ready });
  const hasSamples = garments.some((garment) => garment.source === 'demo');

  return (
    <>
      <Screen
        edges={['top']}
        // The scroll view spans the window so its scrollbar sits at the window edge on wide web;
        // the column inside it is what is capped and centred.
        fill
        header={
          <View>
            <ScreenHeader
              title="Stylist"
              right={
                empty ? undefined : (
                  <IconButton
                    icon="trash-outline"
                    accessibilityLabel="Clear the conversation"
                    onPress={() => void clearConversation()}
                    testID="stylist-clear"
                  />
                )
              }
              testID="stylist-header"
            />
            <ToolsRow />
          </View>
        }
        footer={
          <Composer
            value={draft}
            onChangeText={setDraft}
            onSend={sendDraft}
            onStop={chat.stop}
            busy={chat.busy}
            placeholder={ai.ready ? 'Ask the AI stylist' : 'Ask the stylist'}
          />
        }
        testID="stylist-screen"
      >
        <ScrollView
          ref={scrollRef}
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          onScroll={handleScroll}
          scrollEventThrottle={32}
          onContentSizeChange={(_width, height) => {
            geometry.current.content = height;
            steer();
          }}
          onLayout={(event) => {
            geometry.current.viewport = event.nativeEvent.layout.height;
            steer();
          }}
          testID="stylist-scroll"
        >
          <View style={styles.column}>
            {empty ? (
              <ChatIntro
                line={introLine(wearable.length, weatherPhrase(weather))}
                prompts={prompts}
                onPrompt={(text) => void ask(text)}
                onAddPiece={wearable.length === 0 ? addPiece : null}
                onLoadSamples={wearable.length === 0 && !hasSamples ? sample.load : null}
              />
            ) : (
              <View
                style={styles.messages}
                role="log"
                aria-busy={chat.busy}
                onLayout={(event) => {
                  geometry.current.listTop = event.nativeEvent.layout.y;
                }}
                testID="stylist-messages"
              >
                {chat.messages.map((message) => (
                  <View
                    key={message.id}
                    onLayout={(event) => {
                      tops.current.set(message.id, event.nativeEvent.layout.y);
                      if (stick.current === 'question') steer();
                    }}
                  >
                    {message.role === 'user' ? (
                      <UserMessage message={message} />
                    ) : (
                      <StylistReply
                        message={message}
                        ending={chat.endings[message.id] ?? null}
                        canRetry={!chat.busy && canRetryReply(chat.messages, message.id)}
                        onRetry={retryReply}
                        onAnswerOnDevice={answerOnDevice}
                        onOpenOutfit={openOutfit}
                      />
                    )}
                  </View>
                ))}
              </View>
            )}

            {followUps.length > 0 ? (
              <View style={styles.followUps} testID="stylist-followups">
                {followUps.map((text, index) => (
                  <Chip
                    key={text}
                    label={text}
                    onPress={() => void ask(text)}
                    testID={`stylist-followup-${index}`}
                  />
                ))}
              </View>
            ) : null}

            {noticeHidden ? null : <OnDeviceNotice gate={ai} onDismiss={() => setNoticeHidden(true)} />}
          </View>
        </ScrollView>

        {awayFromEnd && !empty ? (
          <View style={styles.jump}>
            <View style={styles.jumpColumn}>
              <IconButton
                icon="arrow-down"
                variant="outline"
                accessibilityLabel="Go to the latest message"
                onPress={() => {
                  stick.current = 'end';
                  scrollRef.current?.scrollToEnd({ animated: true });
                }}
                testID="stylist-jump"
              />
            </View>
          </View>
        ) : null}
      </Screen>

      <OutfitPeekSheet
        visible={peek.open}
        onClose={() => setPeek((current) => ({ ...current, open: false }))}
        outfit={peek.outfit}
      />
      {/* The note above offers "Review and allow"; this is the sheet it opens. */}
      <AiConsentSheet {...ai.consentSheet} />
    </>
  );
}
