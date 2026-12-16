import { describe, expect, it } from 'vitest';

import {
  detectStylistIntent,
  generateOutfits,
  LOCAL_STYLIST_PROMPTS,
  localStylistReply,
  toAiOutfits,
} from '@/engine';
import {
  byName,
  demoWardrobe,
  FIXTURE_TODAY,
  makeContext,
  makeProfile,
  makeWeather,
} from '@/engine/testFixtures';
import { AI_UNAVAILABLE_REASONS } from '@/features/common/aiAvailability';
import { StylistChatRequestSchema } from '@/shared/api';
import type { ChatMessage } from '@/state/types';

import {
  buildChatRequest,
  canRetryReply,
  followUpPrompts,
  interruptedMessageIds,
  introLine,
  MAX_FOLLOW_UPS,
  MAX_STARTER_PROMPTS,
  onDeviceNoticeText,
  pieceToAskAbout,
  replyBlocks,
  replyEndingText,
  replyOutfits,
  starterPrompts,
} from './chatLogic';

const wardrobe = demoWardrobe();
const profile = makeProfile();
const context = makeContext('everyday', null);

let counter = 0;
const message = (
  role: ChatMessage['role'],
  text: string,
  overrides: Partial<ChatMessage> = {},
): ChatMessage => {
  counter += 1;
  return {
    id: `m-${counter}`,
    role,
    text,
    outfits: [],
    source: role === 'user' ? 'local' : 'ai',
    createdAt: '2026-12-15T08:00:00.000Z',
    status: 'done',
    ...overrides,
  };
};

describe('buildChatRequest', () => {
  it('sends the conversation up to the last question, summaries of the wardrobe and no place name', () => {
    const request = buildChatRequest({
      messages: [
        message('user', 'What should I wear today?'),
        message('assistant', 'Jeans and a tee.'),
        message('user', 'And tomorrow?'),
        message('assistant', '', { status: 'streaming' }),
      ],
      garments: wardrobe,
      wearLogs: [],
      profile,
      weather: makeWeather(12, { locationName: 'Lisbon' }),
      today: FIXTURE_TODAY,
    });
    expect(request).not.toBeNull();
    expect(request?.messages.map((turn) => turn.text)).toEqual([
      'What should I wear today?',
      'Jeans and a tee.',
      'And tomorrow?',
    ]);
    expect(request?.weather?.locationName).toBeNull();
    expect(request?.date).toBe(FIXTURE_TODAY);
    expect(request?.garments).toHaveLength(wardrobe.length);
    expect(request?.garments[0]).not.toHaveProperty('imageRef');
    expect(request?.garments[0]).not.toHaveProperty('notes');
    expect(StylistChatRequestSchema.safeParse(request).success).toBe(true);
  });

  it('leaves a failed reply out, so a retry asks the same question again', () => {
    const request = buildChatRequest({
      messages: [
        message('user', 'Pack for 3 days'),
        message('assistant', 'Three tops and', { status: 'error' }),
      ],
      garments: wardrobe,
      wearLogs: [],
      profile,
      weather: null,
      today: FIXTURE_TODAY,
    });
    expect(request?.messages).toEqual([{ role: 'user', text: 'Pack for 3 days' }]);
    expect(request?.weather).toBeNull();
  });

  it('is null when there is no question to answer', () => {
    const input = { garments: wardrobe, wearLogs: [], profile, weather: null, today: FIXTURE_TODAY };
    expect(buildChatRequest({ ...input, messages: [] })).toBeNull();
    expect(buildChatRequest({ ...input, messages: [message('assistant', 'Hello.')] })).toBeNull();
    expect(buildChatRequest({ ...input, messages: [message('user', '   ')] })).toBeNull();
  });

  it('sends no profile when there is none', () => {
    const request = buildChatRequest({
      messages: [message('user', 'Hi')],
      garments: [],
      wearLogs: [],
      profile: null,
      weather: null,
      today: FIXTURE_TODAY,
    });
    expect(request?.profile).toBeNull();
    expect(request?.garments).toEqual([]);
  });
});

describe('replies that did not finish', () => {
  it('finds replies still marked as arriving that nothing is writing', () => {
    const messages = [
      message('user', 'Hi'),
      message('assistant', 'Half a', { id: 'stuck', status: 'streaming' }),
      message('user', 'Hello?'),
      message('assistant', '', { id: 'live', status: 'streaming' }),
    ];
    expect(interruptedMessageIds(messages, 'live')).toEqual(['stuck']);
    expect(interruptedMessageIds(messages, null)).toEqual(['stuck', 'live']);
    expect(interruptedMessageIds([message('assistant', 'Done.')], null)).toEqual([]);
  });

  it('only lets the last message be retried, and only when it is a failed reply', () => {
    const failed = message('assistant', '', { id: 'failed', status: 'error' });
    const earlier = [
      message('user', 'One'),
      failed,
      message('user', 'Two'),
      message('assistant', 'Fine.', { id: 'ok' }),
    ];
    expect(canRetryReply([message('user', 'One'), failed], 'failed')).toBe(true);
    expect(canRetryReply(earlier, 'failed')).toBe(false);
    expect(canRetryReply(earlier, 'ok')).toBe(false);
    expect(canRetryReply([], 'failed')).toBe(false);
    expect(canRetryReply([message('user', 'One', { id: 'q', status: 'error' })], 'q')).toBe(false);
  });

  it('says what happened in words that fit whether anything was written', () => {
    expect(replyEndingText({ kind: 'stopped' }, true)).toBe('Stopped before it finished.');
    expect(replyEndingText({ kind: 'stopped' }, false)).toBe('Stopped before anything was written.');
    expect(replyEndingText({ kind: 'interrupted' }, true)).toBe('This reply was cut short.');
    expect(replyEndingText({ kind: 'interrupted' }, false)).toBe('This reply never arrived.');
    expect(replyEndingText({ kind: 'failed', message: 'The server is busy.', retryable: true }, false)).toBe(
      'The server is busy.',
    );
  });
});

describe('replyOutfits', () => {
  const [first, second] = toAiOutfits(generateOutfits({ garments: wardrobe, context, count: 2 }));
  if (!first || !second) throw new Error('the demo wardrobe makes at least two outfits');

  it('turns stored cards into suggestions that keep the reply source', () => {
    const ai = replyOutfits({ outfits: [first, second], source: 'ai' }, wardrobe, context, profile);
    expect(ai.map((outfit) => outfit.name)).toEqual([first.name, second.name]);
    expect(ai.every((outfit) => outfit.source === 'ai')).toBe(true);
    const local = replyOutfits({ outfits: [first], source: 'local' }, wardrobe, context, profile);
    expect(local[0]?.source).toBe('engine');
  });

  it('drops a card whose piece has left the wardrobe, and never repairs it', () => {
    const gone = first.itemIds[0];
    const remaining = wardrobe.filter((garment) => garment.id !== gone);
    const shown = replyOutfits({ outfits: [first, second], source: 'ai' }, remaining, context, profile);
    expect(shown.some((outfit) => outfit.name === first.name)).toBe(false);
    for (const outfit of shown) expect(outfit.itemIds).not.toContain(gone);
  });

  it('is empty for a reply without cards', () => {
    expect(replyOutfits({ outfits: [], source: 'ai' }, wardrobe, context, profile)).toEqual([]);
  });
});

describe('replyBlocks', () => {
  it('turns numbered and bulleted lines into list entries and leaves the rest as paragraphs', () => {
    const text = [
      'Three options for work today.',
      '1. Office blue: Navy blazer, Light blue oxford shirt.',
      '2) Cold morning: Camel coat.',
      '',
      '- Add a belt',
      '\u2022 Roll the sleeves',
      'About the first: it suits the day.',
    ].join('\n');
    expect(replyBlocks(text)).toEqual([
      { kind: 'paragraph', text: 'Three options for work today.' },
      { kind: 'item', marker: '1.', text: 'Office blue: Navy blazer, Light blue oxford shirt.' },
      { kind: 'item', marker: '2.', text: 'Cold morning: Camel coat.' },
      { kind: 'item', marker: '\u2022', text: 'Add a belt' },
      { kind: 'item', marker: '\u2022', text: 'Roll the sleeves' },
      { kind: 'paragraph', text: 'About the first: it suits the day.' },
    ]);
  });

  it('does not mistake a sentence that starts with a number, or a price, for a list', () => {
    expect(replyBlocks('3 options suit today.')).toEqual([
      { kind: 'paragraph', text: '3 options suit today.' },
    ]);
    expect(replyBlocks('18.50 is a fair price.')).toEqual([
      { kind: 'paragraph', text: '18.50 is a fair price.' },
    ]);
    expect(replyBlocks('-5 outside, so layer up.')).toEqual([
      { kind: 'paragraph', text: '-5 outside, so layer up.' },
    ]);
  });

  it('keeps every word of the on-device stylist reply', () => {
    const reply = localStylistReply({
      message: 'What should I wear today?',
      garments: wardrobe,
      profile,
      weather: null,
      wearLogs: [],
      today: FIXTURE_TODAY,
    }).reply;
    const blocks = replyBlocks(reply);
    expect(blocks.some((block) => block.kind === 'item' && block.marker === '1.')).toBe(true);
    const words = (value: string): string[] => value.split(/\s+/).filter(Boolean);
    const shown = blocks.flatMap((block) =>
      block.kind === 'item' ? [block.marker, ...words(block.text)] : words(block.text),
    );
    expect(shown).toEqual(words(reply));
  });

  it('is empty for no text', () => {
    expect(replyBlocks('')).toEqual([]);
    expect(replyBlocks('  \n ')).toEqual([]);
  });
});

describe('starterPrompts', () => {
  it('offers the on-device stylist only questions it understands', () => {
    const prompts = starterPrompts({ garments: wardrobe, aiReady: false });
    expect(prompts.length).toBeGreaterThan(2);
    expect(prompts.length).toBeLessThanOrEqual(MAX_STARTER_PROMPTS);
    for (const prompt of prompts) expect(detectStylistIntent(prompt, wardrobe)).not.toBe('unknown');
  });

  it('names a real piece instead of "my favourite jacket"', () => {
    const favourite = { ...byName(wardrobe, 'Navy blazer'), favorite: true };
    const garments = wardrobe.map((garment) =>
      garment.id === favourite.id ? favourite : { ...garment, favorite: false },
    );
    for (const aiReady of [true, false]) {
      const prompts = starterPrompts({ garments, aiReady });
      expect(prompts).toContain('How do I style my navy blazer?');
      expect(prompts).not.toContain('How do I style my favourite jacket?');
    }
    // The on-device stylist builds outfits around the named piece.
    const reply = localStylistReply({
      message: 'How do I style my navy blazer?',
      garments,
      profile,
      weather: null,
      wearLogs: [],
      today: FIXTURE_TODAY,
    });
    expect(reply.outfits.length).toBeGreaterThan(0);
    for (const outfit of reply.outfits) expect(outfit.itemIds).toContain(favourite.id);
  });

  it('keeps the generic wording when there is no piece to name', () => {
    expect(starterPrompts({ garments: [], aiReady: false })).toEqual(
      LOCAL_STYLIST_PROMPTS.slice(0, MAX_STARTER_PROMPTS),
    );
    expect(pieceToAskAbout([])).toBeNull();
    const unavailable = wardrobe.slice(0, 2).map((garment) => ({ ...garment, inLaundry: true }));
    expect(pieceToAskAbout(unavailable)).toBeNull();
  });

  it('has no repeats', () => {
    for (const aiReady of [true, false]) {
      const prompts = starterPrompts({ garments: wardrobe, aiReady });
      expect(new Set(prompts).size).toBe(prompts.length);
    }
  });
});

describe('followUpPrompts', () => {
  const asked = [message('user', 'What should I wear today?'), message('assistant', 'Three options.')];

  it('offers nothing until the latest reply has arrived', () => {
    expect(followUpPrompts([], { garments: wardrobe, aiReady: true })).toEqual([]);
    expect(followUpPrompts([message('user', 'Hi')], { garments: wardrobe, aiReady: true })).toEqual([]);
    expect(
      followUpPrompts([message('user', 'Hi'), message('assistant', 'He', { status: 'streaming' })], {
        garments: wardrobe,
        aiReady: true,
      }),
    ).toEqual([]);
    expect(
      followUpPrompts([message('user', 'Hi'), message('assistant', '', { status: 'error' })], {
        garments: wardrobe,
        aiReady: true,
      }),
    ).toEqual([]);
  });

  it('gives the AI stylist follow-ups that lean on the conversation', () => {
    const prompts = followUpPrompts(asked, { garments: wardrobe, aiReady: true });
    expect(prompts).toHaveLength(MAX_FOLLOW_UPS);
    expect(prompts).toContain('Something warmer');
  });

  it('gives the on-device stylist only follow-ups that stand on their own', () => {
    const prompts = followUpPrompts(asked, { garments: wardrobe, aiReady: false });
    expect(prompts).toHaveLength(MAX_FOLLOW_UPS);
    for (const prompt of prompts) expect(detectStylistIntent(prompt, wardrobe)).not.toBe('unknown');
  });

  it('never repeats a question that was already asked', () => {
    const conversation = [
      message('user', 'what should i wear to work tomorrow'),
      message('assistant', 'A shirt.'),
      message('user', 'What should I wear today?'),
      message('assistant', 'Three options.'),
    ];
    const prompts = followUpPrompts(conversation, { garments: wardrobe, aiReady: false });
    expect(prompts).not.toContain('What should I wear to work tomorrow?');
    expect(prompts).not.toContain('What should I wear today?');
    expect(new Set(prompts).size).toBe(prompts.length);
  });

  it('offers the starters again, with the real piece named, after a greeting', () => {
    const hello = [message('user', 'hello there'), message('assistant', 'Hi.')];
    const prompts = followUpPrompts(hello, { garments: wardrobe, aiReady: false });
    expect(prompts).toEqual(starterPrompts({ garments: wardrobe, aiReady: false }).slice(0, MAX_FOLLOW_UPS));
    expect(prompts).not.toContain('How do I style my favourite jacket?');
  });

  it('follows the kind of question', () => {
    const packing = [message('user', 'Pack for 5 days'), message('assistant', 'A list.')];
    expect(followUpPrompts(packing, { garments: wardrobe, aiReady: true })[0]).toBe('What if it rains?');
    const gaps = [message('user', 'What is my wardrobe missing?'), message('assistant', 'Shoes.')];
    expect(followUpPrompts(gaps, { garments: wardrobe, aiReady: false })[0]).toBe('What do I wear most?');
  });
});

describe('words', () => {
  it('explains the on-device stylist for every reason the AI stylist is not in use', () => {
    for (const reason of AI_UNAVAILABLE_REASONS) {
      const text = onDeviceNoticeText(reason);
      expect(text).toMatch(/on this device/);
      expect(text).not.toMatch(/!/);
    }
    expect(onDeviceNoticeText('not_pro')).toMatch(/part of Pro/);
    expect(onDeviceNoticeText('no_consent')).toMatch(/once you allow/);
    expect(onDeviceNoticeText('no_server')).toMatch(/no AI server/);
    expect(onDeviceNoticeText('unreachable')).toMatch(/not answering/);
  });

  it('says what the stylist works from', () => {
    expect(introLine(32, 'mild and clear')).toBe(
      "Ask in your own words. The stylist knows your 32 pieces, today's weather (mild and clear) and your style.",
    );
    expect(introLine(1, null)).toBe('Ask in your own words. The stylist knows your 1 piece and your style.');
    expect(introLine(0, 'mild and clear')).toMatch(/Add a few pieces/);
  });
});
