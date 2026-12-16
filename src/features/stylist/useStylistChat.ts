/**
 * The stylist conversation as one hook: the stored messages, sending, stopping, retrying and
 * clearing.
 *
 * Who answers is decided per message. When the AI server can be used (configured, reachable,
 * included in the plan, and the user has agreed to send wardrobe details) the reply is streamed
 * from it. Otherwise the on-device stylist answers at once. Each reply is stored with its
 * source, so the screen can always say which one spoke.
 */
import { useEffect, useRef, useState } from 'react';

import { localStylistReply, toAiOutfits } from '@/engine';
import { getAiAvailability, getToday, useApiCall, useDayWeather } from '@/features/common';
import { api, haptic } from '@/services';
import type { StylistChatRequest, StylistChatResponse } from '@/shared/api';
import { MAX_CHAT_TURN_LENGTH } from '@/shared/api';
import { useChatStore, useProfileStore, useWardrobeStore } from '@/state';
import type { ChatMessage } from '@/state';

import { buildChatRequest, canRetryReply, interruptedMessageIds } from './chatLogic';
import type { ReplyEnding } from './chatLogic';

interface ChatRun {
  /** The stored reply the call writes into. */
  messageId: string;
  request: Omit<StylistChatRequest, 'stream'>;
}

/** What {@link useStylistChat} returns. */
export interface StylistChat {
  /** The stored conversation, oldest first. */
  messages: readonly ChatMessage[];
  /** The reply being written right now, or `null`. */
  activeId: string | null;
  /** True while a reply is arriving. Nothing new can be sent until it ends or is stopped. */
  busy: boolean;
  /** Why replies of this session ended early, by message id. A reply loaded from storage has none. */
  endings: Readonly<Record<string, ReplyEnding>>;
  /** Adds the user's message and answers it. Returns `false` when there was nothing to send or a reply is still arriving. */
  send: (text: string) => boolean;
  /** Stops the reply that is arriving. What was written so far stays, marked as stopped. */
  stop: () => void;
  /** Answers the user's last message again, replacing the failed reply `id`. `onDevice` skips the server. */
  retry: (id: string, options?: { onDevice?: boolean }) => void;
  /** Deletes the conversation. Ask the user first. */
  clear: () => void;
}

const ON_DEVICE_FAILURE: ReplyEnding = {
  kind: 'failed',
  message: 'The stylist on this device could not answer that. Try asking another way.',
  retryable: false,
};

/** State and actions of the stylist conversation. See the file comment for who answers. */
export function useStylistChat(): StylistChat {
  const messages = useChatStore((state) => state.messages);
  const weather = useDayWeather();
  const [activeId, setActiveId] = useState<string | null>(null);
  const [endings, setEndings] = useState<Record<string, ReplyEnding>>({});
  /** The reply a live call is writing, with the text received so far. */
  const active = useRef<{ id: string; text: string } | null>(null);

  const finish = (id: string, ending: ReplyEnding | null): void => {
    if (active.current?.id === id) active.current = null;
    setActiveId((current) => (current === id ? null : current));
    if (ending !== null) setEndings((current) => ({ ...current, [id]: ending }));
  };

  const call = useApiCall<ChatRun, StylistChatResponse>(
    (run, { signal }) =>
      api.stylistChat(run.request, {
        signal,
        onDelta: (delta) => {
          const writing = active.current;
          if (writing === null || writing.id !== run.messageId) return;
          writing.text += delta;
          useChatStore.getState().updateMessage(run.messageId, { text: writing.text });
        },
      }),
    {
      onSuccess: (response, run) => {
        // The streamed text was a preview; the resolved reply is the one to keep.
        useChatStore
          .getState()
          .updateMessage(run.messageId, { text: response.reply, outfits: response.outfits, status: 'done' });
        finish(run.messageId, null);
      },
      onError: (failure, run) => {
        useChatStore.getState().updateMessage(run.messageId, { status: 'error' });
        finish(run.messageId, { kind: 'failed', message: failure.message, retryable: failure.retryable });
      },
    },
  );

  // A reply left `streaming` with nothing writing to it (the screen went away mid-reply) would
  // look busy forever. It becomes a failed reply that can be asked for again.
  useEffect(() => {
    const store = useChatStore.getState();
    for (const id of interruptedMessageIds(store.messages, active.current?.id ?? null)) {
      store.updateMessage(id, { status: 'error' });
    }
    return () => {
      // The call is aborted on unmount; what it was writing must not stay marked as arriving.
      const writing = active.current;
      active.current = null;
      if (writing !== null) useChatStore.getState().updateMessage(writing.id, { status: 'error' });
    };
  }, []);

  /** Answers the conversation's last user message: from the server when it can be used, else on the device. */
  const answer = (onDevice: boolean): void => {
    const store = useChatStore.getState();
    const wardrobe = useWardrobeStore.getState();
    const { profile, settings } = useProfileStore.getState();
    const today = getToday();

    if (!onDevice && getAiAvailability().status === 'ready') {
      const request = buildChatRequest({
        messages: store.messages,
        garments: wardrobe.garments,
        wearLogs: wardrobe.wearLogs,
        profile,
        weather,
        today,
      });
      if (request === null) return;
      const reply = store.append({ role: 'assistant', text: '', source: 'ai', status: 'streaming' });
      active.current = { id: reply.id, text: '' };
      setActiveId(reply.id);
      void call.run({ messageId: reply.id, request });
      return;
    }

    const question = [...store.messages].reverse().find((message) => message.role === 'user');
    if (!question) return;
    try {
      const reply = localStylistReply({
        message: question.text,
        garments: wardrobe.garments,
        profile,
        weather,
        wearLogs: wardrobe.wearLogs,
        today,
        units: settings.units,
      });
      store.append({
        role: 'assistant',
        text: reply.reply,
        outfits: toAiOutfits(reply.outfits),
        source: 'local',
        status: 'done',
      });
    } catch {
      const failed = store.append({ role: 'assistant', text: '', source: 'local', status: 'error' });
      setEndings((current) => ({ ...current, [failed.id]: ON_DEVICE_FAILURE }));
    }
  };

  const send = (text: string): boolean => {
    const trimmed = text.trim().slice(0, MAX_CHAT_TURN_LENGTH);
    if (trimmed.length === 0 || active.current !== null) return false;
    useChatStore.getState().append({ role: 'user', text: trimmed });
    haptic('light', useProfileStore.getState().settings.haptics);
    answer(false);
    return true;
  };

  const stop = (): void => {
    const writing = active.current;
    if (writing === null) return;
    call.cancel();
    useChatStore.getState().updateMessage(writing.id, { status: 'error' });
    finish(writing.id, { kind: 'stopped' });
  };

  const retry = (id: string, options: { onDevice?: boolean } = {}): void => {
    const store = useChatStore.getState();
    if (active.current !== null || !canRetryReply(store.messages, id)) return;
    store.removeMessage(id);
    setEndings((current) => {
      if (!(id in current)) return current;
      const next = { ...current };
      delete next[id];
      return next;
    });
    answer(options.onDevice === true);
  };

  const clear = (): void => {
    call.reset();
    active.current = null;
    setActiveId(null);
    setEndings({});
    useChatStore.getState().clear();
  };

  return { messages, activeId, busy: activeId !== null, endings, send, stop, retry, clear };
}
