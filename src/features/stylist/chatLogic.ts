/**
 * The stylist conversation's rules, free of React: what to send, what to suggest, which replies
 * can be retried, and what to do with a reply the app was closed in the middle of.
 */
import { detectStylistIntent, LOCAL_STYLIST_PROMPTS, toGarmentSummaries, toProfileSummary } from '@/engine';
import type { StylistIntent } from '@/engine';
import type { AiUnavailableReason } from '@/features/common/aiAvailability';
import { weatherForRequest } from '@/features/common/context';
import { toSuggestions } from '@/features/common/suggestions';
import type { OutfitSuggestion } from '@/features/common/suggestions';
import type { StylistChatRequest } from '@/shared/api';
import type { DayKey, Garment, OutfitContext, StyleProfile, Weather, WearLog } from '@/shared/domain';
import { toChatTurns } from '@/state/chatLogic';
import type { ChatMessage } from '@/state/types';

// ---------------------------------------------------------------------------------------------
// Requests
// ---------------------------------------------------------------------------------------------

/** What {@link buildChatRequest} reads. */
export interface ChatRequestInput {
  /** The stored conversation, oldest first, with the user's new message already appended. */
  messages: readonly Pick<ChatMessage, 'role' | 'text' | 'status'>[];
  garments: readonly Garment[];
  wearLogs: readonly WearLog[];
  profile: StyleProfile | null;
  /** Today's weather as the session holds it, place name included. */
  weather: Weather | null;
  today: DayKey;
}

/**
 * The request for `api.stylistChat`, or `null` when the conversation holds nothing to answer.
 * Wardrobe pieces go as summaries (no photos, prices, brands or notes) and the forecast goes
 * without the name of the place, as the consent sheet promises.
 */
export function buildChatRequest(input: ChatRequestInput): Omit<StylistChatRequest, 'stream'> | null {
  const messages = toChatTurns(input.messages);
  if (messages.length === 0) return null;
  return {
    messages,
    garments: toGarmentSummaries(input.garments, input.wearLogs, input.today),
    profile: input.profile ? toProfileSummary(input.profile) : null,
    weather: weatherForRequest(input.weather),
    date: input.today,
  };
}

// ---------------------------------------------------------------------------------------------
// Replies that did not finish
// ---------------------------------------------------------------------------------------------

/**
 * Messages still marked `streaming` that nothing is writing any more: the app was closed, or the
 * screen went away, while a reply was arriving. They are turned into `error` so they offer a
 * retry instead of looking busy forever.
 *
 * @param activeId The message a live call is writing to right now, or `null`.
 */
export function interruptedMessageIds(
  messages: readonly Pick<ChatMessage, 'id' | 'status'>[],
  activeId: string | null,
): string[] {
  return messages
    .filter((message) => message.status === 'streaming' && message.id !== activeId)
    .map((message) => message.id);
}

/**
 * Whether a failed reply can be asked for again: only the last message of the conversation,
 * since a retry answers the user's latest message.
 */
export function canRetryReply(
  messages: readonly Pick<ChatMessage, 'id' | 'role' | 'status'>[],
  id: string,
): boolean {
  const last = messages[messages.length - 1];
  return last !== undefined && last.id === id && last.role === 'assistant' && last.status === 'error';
}

/** Why a reply stopped, when this session knows. A reloaded conversation only knows that it did. */
export type ReplyEnding =
  { kind: 'stopped' } | { kind: 'failed'; message: string; retryable: boolean } | { kind: 'interrupted' };

/** The words under a reply that did not finish. */
export function replyEndingText(ending: ReplyEnding, hasText: boolean): string {
  switch (ending.kind) {
    case 'stopped':
      return hasText ? 'Stopped before it finished.' : 'Stopped before anything was written.';
    case 'failed':
      return ending.message;
    case 'interrupted':
      return hasText ? 'This reply was cut short.' : 'This reply never arrived.';
  }
}

// ---------------------------------------------------------------------------------------------
// Outfit cards in a reply
// ---------------------------------------------------------------------------------------------

/**
 * The outfit cards of a stored message that can still be shown: every piece is still in the
 * wardrobe and there are at least two. A card that fails is dropped, never repaired, so nothing
 * the app invented is shown under the stylist's name.
 */
export function replyOutfits(
  message: Pick<ChatMessage, 'outfits' | 'source'>,
  garments: readonly Garment[],
  context: OutfitContext,
  profile: StyleProfile | null,
): OutfitSuggestion[] {
  if (message.outfits.length === 0) return [];
  return toSuggestions(message.outfits, {
    garments,
    context,
    profile,
    source: message.source === 'ai' ? 'ai' : 'engine',
  }).suggestions;
}

// ---------------------------------------------------------------------------------------------
// Reply text
// ---------------------------------------------------------------------------------------------

/** One block of a reply: a paragraph, or one entry of a numbered or bulleted list. */
export type ReplyBlock = { kind: 'paragraph'; text: string } | { kind: 'item'; marker: string; text: string };

/**
 * A reply's plain text as blocks, so lists read as lists. Each line is a block. A line that
 * starts with a number ("2. ") or a dash or bullet becomes a list entry with its marker set
 * apart. Nothing else is interpreted: the words are shown exactly as they were written.
 */
export function replyBlocks(text: string): ReplyBlock[] {
  const blocks: ReplyBlock[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.length === 0) continue;
    const numbered = /^(\d{1,2})[.)]\s+(\S.*)$/.exec(line);
    if (numbered?.[1] && numbered[2]) {
      blocks.push({ kind: 'item', marker: `${numbered[1]}.`, text: numbered[2] });
      continue;
    }
    const bulleted = /^[-*\u2022]\s+(\S.*)$/.exec(line);
    if (bulleted?.[1]) {
      blocks.push({ kind: 'item', marker: '\u2022', text: bulleted[1] });
      continue;
    }
    blocks.push({ kind: 'paragraph', text: line });
  }
  return blocks;
}

// ---------------------------------------------------------------------------------------------
// Suggested prompts
// ---------------------------------------------------------------------------------------------

/** Most prompts offered at once. */
export const MAX_STARTER_PROMPTS = 5;
export const MAX_FOLLOW_UPS = 3;

const AI_STARTERS: readonly string[] = [
  'What should I wear today?',
  'Put together something for dinner out',
  'What should I wear to work tomorrow?',
  'What is my wardrobe missing?',
  'Pack for 5 days',
];

const GENERIC_PIECE_PROMPT = 'How do I style my favourite jacket?';

const lowerFirst = (text: string): string =>
  text.length > 0 ? text.charAt(0).toLowerCase() + text.slice(1) : text;

/**
 * The piece a "how do I style my ..." prompt names: a favourite first, then the newest piece.
 * Pieces that cannot be worn right now are passed over. `null` when there is nothing to name.
 */
export function pieceToAskAbout(garments: readonly Garment[]): Garment | null {
  const wearable = garments.filter((garment) => !garment.archived && !garment.inLaundry);
  if (wearable.length === 0) return null;
  const byNewest = [...wearable].sort(
    (a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id),
  );
  return byNewest.find((garment) => garment.favorite) ?? byNewest[0] ?? null;
}

const piecePrompt = (garments: readonly Garment[]): string | null => {
  const piece = pieceToAskAbout(garments);
  // A long or unusual name makes a clumsy question; the generic wording is kept for those.
  return piece && piece.name.length <= 28 ? `How do I style my ${lowerFirst(piece.name)}?` : null;
};

/** What the prompt helpers read. */
export interface PromptInput {
  garments: readonly Garment[];
  /** Whether replies will come from the AI server. The on-device stylist only gets prompts it understands. */
  aiReady: boolean;
}

/**
 * Prompts for an empty conversation. The on-device stylist is offered only what it can answer;
 * the AI stylist gets a wider mix. One prompt names a real piece from the wardrobe.
 */
export function starterPrompts({ garments, aiReady }: PromptInput): string[] {
  const named = piecePrompt(garments);
  const base = aiReady ? [...AI_STARTERS] : [...LOCAL_STYLIST_PROMPTS];
  const generic = base.indexOf(GENERIC_PIECE_PROMPT);
  if (generic >= 0) {
    if (named) base[generic] = named;
  } else if (named) {
    base.splice(2, 0, named);
  }
  return base.slice(0, MAX_STARTER_PROMPTS);
}

/** Follow-ups the AI stylist can take, because it remembers what was just said. */
const AI_FOLLOW_UPS: Record<StylistIntent, readonly string[]> = {
  outfit: ['Something warmer', 'Make it more dressed up', 'What about tomorrow?', 'Swap the shoes'],
  packing: ['What if it rains?', 'Make it carry-on only', 'What should I wear on the way?'],
  gaps: ['Which of those should I buy first?', 'What do I wear most?', 'What should I wear today?'],
  stats: ['What have I never worn?', 'What is my wardrobe missing?', 'What should I wear today?'],
  // Nothing to follow up on: the starters are offered again (see `followUpPrompts`).
  greeting: [],
  help: [],
  unknown: [],
};

/** Follow-ups that stand on their own, because the on-device stylist answers each message alone. */
const LOCAL_FOLLOW_UPS: Record<StylistIntent, readonly string[]> = {
  outfit: [
    'What should I wear to work tomorrow?',
    'An outfit for dinner tonight',
    'Something casual for the weekend',
    'Pack for 3 days',
  ],
  packing: ['Pack for a week', 'What should I wear today?', 'What is my wardrobe missing?'],
  gaps: ['What do I wear most?', 'What have I never worn?', 'What should I wear today?'],
  stats: ['What have I never worn?', 'What is my wardrobe missing?', 'What should I wear today?'],
  greeting: [],
  help: [],
  unknown: [],
};

const sameQuestion = (a: string, b: string): boolean =>
  a
    .trim()
    .toLowerCase()
    .replace(/[?.!]+$/, '') ===
  b
    .trim()
    .toLowerCase()
    .replace(/[?.!]+$/, '');

/**
 * Prompts to offer under the latest reply, or none while a reply is still arriving or failed.
 * They follow from what was last asked, and never repeat something already asked in this
 * conversation.
 */
export function followUpPrompts(
  messages: readonly Pick<ChatMessage, 'role' | 'text' | 'status'>[],
  { garments, aiReady }: PromptInput,
): string[] {
  const last = messages[messages.length - 1];
  if (!last || last.role !== 'assistant' || last.status !== 'done') return [];
  const asked = messages.filter((message) => message.role === 'user').map((message) => message.text);
  const lastAsked = asked[asked.length - 1] ?? '';
  const intent = detectStylistIntent(lastAsked, [...garments]);
  const pool = [
    ...(aiReady ? AI_FOLLOW_UPS : LOCAL_FOLLOW_UPS)[intent],
    ...starterPrompts({ garments, aiReady }),
  ];

  const picked: string[] = [];
  for (const prompt of pool) {
    if (picked.length >= MAX_FOLLOW_UPS) break;
    if (asked.some((text) => sameQuestion(text, prompt))) continue;
    if (picked.some((text) => sameQuestion(text, prompt))) continue;
    picked.push(prompt);
  }
  return picked;
}

// ---------------------------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------------------------

/**
 * The one notice shown while the on-device stylist is answering: what the AI stylist would add
 * and why it is not in use. The action that fixes it comes from the screen's AI gate.
 */
export function onDeviceNoticeText(reason: AiUnavailableReason): string {
  const here = 'The stylist on this device is answering. It knows a few kinds of question.';
  const adds = 'The AI stylist takes any question and follows the conversation';
  switch (reason) {
    case 'no_server':
      return `${here} ${adds}, but this build has no AI server.`;
    case 'unreachable':
      return 'The AI server is not answering, so the stylist on this device is replying for now.';
    case 'no_model':
      return 'The AI server has no model yet, so the stylist on this device is replying for now.';
    case 'not_pro':
      return `${here} ${adds}, and is part of Pro.`;
    case 'no_consent':
      return `${here} ${adds}, once you allow wardrobe details to be sent.`;
  }
}

/** "32 pieces", "1 piece". */
const pieces = (count: number): string => `${count} ${count === 1 ? 'piece' : 'pieces'}`;

/**
 * One line under the empty conversation's title saying what the stylist works from.
 *
 * @param weatherLine Today's weather in words ("18° and clear"), or `null` when unknown.
 */
export function introLine(pieceCount: number, weatherLine: string | null): string {
  if (pieceCount === 0)
    return 'The stylist works from your wardrobe. Add a few pieces and it has something to pick from.';
  const knows = weatherLine
    ? `your ${pieces(pieceCount)}, today's weather (${weatherLine}) and your style`
    : `your ${pieces(pieceCount)} and your style`;
  return `Ask in your own words. The stylist knows ${knows}.`;
}
