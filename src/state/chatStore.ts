/**
 * The chat store: the stylist conversation, capped at the most recent messages. Persisted.
 *
 * This store only holds messages. Deciding what to send, calling the API or the local stylist and
 * feeding the reply in is the job of the feature that owns the chat screen.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

import { SCHEMA_VERSION } from '@/shared/domain';

import { newId } from '@/services/ids';

import { validated } from './errors';
import { CHAT_MIGRATIONS, runMigrations } from './migrations';
import {
  createPersistStorage,
  discardRecoveryCopies,
  reportDropped,
  STORAGE_KEYS,
  trackHydration,
} from './persistence';
import { salvageChat } from './salvage';
import { ChatMessageSchema, MAX_CHAT_MESSAGE_LENGTH, MAX_CHAT_MESSAGES } from './types';
import type { ChatData, ChatMessage, ChatMessagePatch, NewChatMessageInput } from './types';

/** A streamed reply updates the store many times a second; save at most this often. */
const CHAT_WRITE_DELAY_MS = 400;

/** Actions of the chat store. */
export interface ChatActions {
  /**
   * Adds a message at the end and returns it. Text longer than `MAX_CHAT_MESSAGE_LENGTH` is cut,
   * and the oldest messages fall off once there are more than `MAX_CHAT_MESSAGES`.
   */
  append: (input: NewChatMessageInput) => ChatMessage;
  /**
   * Changes a message, typically to grow `text` while a reply streams in and to set the final
   * `status` and `outfits`.
   *
   * @returns The message after the change, or `null` when the id is unknown.
   */
  updateMessage: (id: string, patch: ChatMessagePatch) => ChatMessage | null;
  /** Deletes one message. */
  removeMessage: (id: string) => boolean;
  /** Deletes the whole conversation, including any copy set aside while loading damaged storage. */
  clear: () => void;
}

/** State and actions of the chat store. */
export type ChatState = ChatData & ChatActions;

const clip = (text: string): string =>
  text.length > MAX_CHAT_MESSAGE_LENGTH ? text.slice(0, MAX_CHAT_MESSAGE_LENGTH) : text;

/** `useChatStore(selector)` in components, `useChatStore.getState()` elsewhere. */
export const useChatStore = create<ChatState>()(
  persist<ChatState, [], [], ChatData>(
    (set, get) => ({
      messages: [],

      append: (input) => {
        const message = validated(
          ChatMessageSchema,
          {
            id: newId(),
            role: input.role,
            text: clip(input.text),
            outfits: input.outfits ?? [],
            source: input.source ?? 'local',
            createdAt: new Date().toISOString(),
            status: input.status ?? 'done',
          },
          'message',
        );
        set({ messages: [...get().messages, message].slice(-MAX_CHAT_MESSAGES) });
        return message;
      },
      updateMessage: (id, patch) => {
        const existing = get().messages.find((message) => message.id === id);
        if (!existing) return null;
        const next: ChatMessage = {
          ...existing,
          text: patch.text === undefined ? existing.text : clip(patch.text),
          outfits: patch.outfits ?? existing.outfits,
          source: patch.source ?? existing.source,
          status: patch.status ?? existing.status,
        };
        // Reply text arrives many times a second; validate only the parts a caller can get wrong.
        const message =
          patch.outfits || patch.source || patch.status
            ? validated(ChatMessageSchema, next, 'message')
            : next;
        set({ messages: get().messages.map((candidate) => (candidate.id === id ? message : candidate)) });
        return message;
      },
      removeMessage: (id) => {
        const messages = get().messages;
        if (!messages.some((message) => message.id === id)) return false;
        set({ messages: messages.filter((message) => message.id !== id) });
        return true;
      },
      clear: () => {
        // Deleting the conversation deletes every stored copy of it, set-aside ones included.
        void discardRecoveryCopies('chat');
        const { messages } = get();
        // Always goes through `set`, even when the list is already empty: the write it triggers
        // is what replaces a stored conversation that could not be loaded. The array keeps its
        // identity in that case, so nothing re-renders.
        set({ messages: messages.length > 0 ? [] : messages });
      },
    }),
    {
      name: STORAGE_KEYS.chat,
      version: SCHEMA_VERSION,
      storage: createPersistStorage<ChatData>('chat', { writeDelayMs: CHAT_WRITE_DELAY_MS }),
      partialize: (state): ChatData => ({ messages: state.messages }),
      migrate: (persisted, version) => {
        // Hands the upgraded blob on untyped: `merge` below is what validates it.
        const migrated: unknown = runMigrations(persisted, version, CHAT_MIGRATIONS);
        return migrated as ChatData;
      },
      merge: (persisted, current) => {
        const salvaged = salvageChat(persisted);
        reportDropped('chat', salvaged.dropped);
        return { ...current, ...salvaged.data };
      },
      onRehydrateStorage: trackHydration('chat'),
    },
  ),
);
