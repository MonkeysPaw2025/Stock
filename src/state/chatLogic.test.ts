import { describe, expect, it } from 'vitest';

import { MAX_CHAT_TURN_LENGTH, MAX_CHAT_TURNS, StylistChatRequestSchema } from '@/shared/api';

import { toChatTurns } from './chatLogic';
import { MAX_CHAT_MESSAGE_LENGTH, MAX_CHAT_MESSAGES } from './types';
import type { ChatMessage } from './types';

type Stored = Pick<ChatMessage, 'role' | 'text' | 'status'>;

const user = (text: string, status: Stored['status'] = 'done'): Stored => ({ role: 'user', text, status });
const assistant = (text: string, status: Stored['status'] = 'done'): Stored => ({
  role: 'assistant',
  text,
  status,
});

/** The request a feature would send: whatever the turns are, the schema must accept them. */
const asRequest = (messages: unknown) => ({
  messages,
  garments: [],
  profile: null,
  weather: null,
  date: '2026-12-15',
});

describe('toChatTurns', () => {
  it('keeps finished messages in order', () => {
    expect(
      toChatTurns([user('What should I wear?'), assistant('A navy blazer.'), user('And shoes?')]),
    ).toEqual([
      { role: 'user', text: 'What should I wear?' },
      { role: 'assistant', text: 'A navy blazer.' },
      { role: 'user', text: 'And shoes?' },
    ]);
  });

  it('leaves out replies that failed or are still arriving, and blank messages', () => {
    const turns = toChatTurns([
      user('First question'),
      assistant('Half a rep', 'error'),
      user('   '),
      assistant('', 'done'),
      user('First question again'),
      assistant('Thinking', 'streaming'),
    ]);
    expect(turns).toEqual([
      { role: 'user', text: 'First question' },
      { role: 'user', text: 'First question again' },
    ]);
  });

  it('ends with the last user message, dropping replies after it', () => {
    expect(toChatTurns([user('Hello'), assistant('Hi'), assistant('Anything else?')])).toEqual([
      { role: 'user', text: 'Hello' },
    ]);
    expect(toChatTurns([assistant('Welcome')])).toEqual([]);
    expect(toChatTurns([])).toEqual([]);
  });

  it('cuts text to the turn limit, which is shorter than what the store keeps', () => {
    expect(MAX_CHAT_MESSAGE_LENGTH).toBeGreaterThan(MAX_CHAT_TURN_LENGTH);
    const long = 'x'.repeat(MAX_CHAT_MESSAGE_LENGTH);
    const turns = toChatTurns([user('Question'), assistant(long), user(`  ${long}  `)]);
    expect(turns.map((turn) => turn.text.length)).toEqual([8, MAX_CHAT_TURN_LENGTH, MAX_CHAT_TURN_LENGTH]);
  });

  it('does not cut an emoji in half', () => {
    const text = `${'x'.repeat(MAX_CHAT_TURN_LENGTH - 1)}\u{1F9E5} and more`;
    const [turn] = toChatTurns([user(text)]);
    expect(turn?.text).toBe('x'.repeat(MAX_CHAT_TURN_LENGTH - 1));
    const whole = `${'x'.repeat(MAX_CHAT_TURN_LENGTH - 2)}\u{1F9E5} and more`;
    expect(toChatTurns([user(whole)])[0]?.text).toBe(`${'x'.repeat(MAX_CHAT_TURN_LENGTH - 2)}\u{1F9E5}`);
  });

  it('keeps only the most recent turns of a long conversation', () => {
    const history: Stored[] = [];
    for (let index = 0; index < MAX_CHAT_MESSAGES / 2; index += 1) {
      history.push(user(`question ${index}`), assistant(`answer ${index}`));
    }
    history.push(user('latest question'));
    const turns = toChatTurns(history);
    expect(turns).toHaveLength(MAX_CHAT_TURNS);
    expect(turns[turns.length - 1]).toEqual({ role: 'user', text: 'latest question' });
    expect(turns[0]).toEqual({ role: 'assistant', text: `answer ${MAX_CHAT_MESSAGES / 2 - 20}` });
  });

  it('always produces messages the request schema accepts', () => {
    const fullStore: Stored[] = [];
    for (let index = 0; index < MAX_CHAT_MESSAGES; index += 1) {
      const text = index % 7 === 0 ? '' : `${index} `.repeat(index % 5 === 0 ? MAX_CHAT_MESSAGE_LENGTH : 3);
      const status: Stored['status'] = index % 11 === 0 ? 'error' : 'done';
      fullStore.push(
        index % 2 === 0 ? user(text, status) : assistant(text.slice(0, MAX_CHAT_MESSAGE_LENGTH)),
      );
    }
    fullStore.push(user('What now?'));
    const parsed = StylistChatRequestSchema.safeParse(asRequest(toChatTurns(fullStore)));
    expect(parsed.success).toBe(true);
    // Mapping the store by hand, which is what this function exists to prevent, is rejected.
    const naive = fullStore.map(({ role, text }) => ({ role, text }));
    expect(StylistChatRequestSchema.safeParse(asRequest(naive)).success).toBe(false);
  });
});
