/**
 * The chat store's pure rules: turning the stored conversation into what the server accepts.
 */
import { MAX_CHAT_TURN_LENGTH, MAX_CHAT_TURNS } from '@/shared/api';
import type { ChatTurn } from '@/shared/api';

import type { ChatMessage } from './types';

/** Cuts text to the wire limit without leaving half of a surrogate pair (an emoji) at the end. */
function clipTurnText(text: string): string {
  if (text.length <= MAX_CHAT_TURN_LENGTH) return text;
  const last = text.charCodeAt(MAX_CHAT_TURN_LENGTH - 1);
  const splitsPair = last >= 0xd800 && last <= 0xdbff;
  return text.slice(0, splitsPair ? MAX_CHAT_TURN_LENGTH - 1 : MAX_CHAT_TURN_LENGTH).trimEnd();
}

/**
 * The stored conversation as `StylistChatRequest.messages` accepts it. Stored messages are looser
 * than the wire contract (longer text, more of them, replies that failed or are still arriving),
 * so always build the request through this rather than mapping the store by hand:
 *
 * - messages that are still `streaming`, ended in `error`, or have no text are left out;
 * - text is trimmed and cut to `MAX_CHAT_TURN_LENGTH` (a stored reply can be longer than a turn
 *   may be);
 * - anything after the last user message is dropped, because the request must end with the
 *   message the user wants answered;
 * - only the most recent `MAX_CHAT_TURNS` turns are kept.
 *
 * Call it after appending the user's new message. An empty result means there is nothing to
 * answer: do not call the API. Two user turns in a row (a retry after a failed reply) are fine.
 *
 * @param messages Oldest first, as in the chat store.
 */
export function toChatTurns(messages: readonly Pick<ChatMessage, 'role' | 'text' | 'status'>[]): ChatTurn[] {
  const turns: ChatTurn[] = [];
  for (const message of messages) {
    if (message.status !== 'done') continue;
    const text = clipTurnText(message.text.trim());
    if (text.length > 0) turns.push({ role: message.role, text });
  }
  let end = turns.length;
  while (end > 0 && turns[end - 1]?.role !== 'user') end -= 1;
  return turns.slice(Math.max(0, end - MAX_CHAT_TURNS), end);
}
