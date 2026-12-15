import { describe, expect, it } from 'vitest';

import { createReplyExtractor, type ReplyExtractorOptions } from './replyStream';

/** Feed `document` in the given chunks and return what was emitted. */
function extract(
  chunks: readonly string[],
  options?: ReplyExtractorOptions,
): { pieces: string[]; text: string } {
  const pieces: string[] = [];
  const extractor = createReplyExtractor((text) => pieces.push(text), options);
  for (const chunk of chunks) extractor.push(chunk);
  return { pieces, text: pieces.join('') };
}

/** Split `text` into chunks of `size` UTF-16 units. */
const chunked = (text: string, size: number): string[] =>
  Array.from({ length: Math.ceil(text.length / size) }, (_, index) =>
    text.slice(index * size, (index + 1) * size),
  );

const REPLY =
  'Wear the "navy" blazer.\nIt works with:\t- jeans \\ chinos\n- loafers 👞 très élégant — ok/fine';
const DOCUMENT = JSON.stringify({
  reply: REPLY,
  outfits: [{ name: 'Smart "casual"', itemIds: ['a', 'b'], rationale: 'A "reply": inside a nested string.' }],
});

describe('createReplyExtractor', () => {
  it('emits the decoded reply when the document arrives whole', () => {
    expect(extract([DOCUMENT]).text).toBe(REPLY);
  });

  it('gives the same text for every way of cutting the document into two chunks', () => {
    for (let cut = 0; cut <= DOCUMENT.length; cut += 1) {
      expect(extract([DOCUMENT.slice(0, cut), DOCUMENT.slice(cut)]).text).toBe(REPLY);
    }
  });

  it('gives the same text for every chunk size, down to one character at a time', () => {
    for (const size of [1, 2, 3, 5, 7, 11]) {
      expect(extract(chunked(DOCUMENT, size)).text).toBe(REPLY);
    }
  });

  it('decodes escapes that the encoder chose to write as \\u sequences, including surrogate pairs', () => {
    const escaped = '{"reply":"caf\\u00e9 \\ud83d\\udc5e \\u0041\\/B","outfits":[]}';
    for (const size of [1, 2, 3, 4, 6, 100]) {
      expect(extract(chunked(escaped, size)).text).toBe('café 👞 A/B');
    }
  });

  it('never hands out half of a surrogate pair', () => {
    const { pieces } = extract(chunked(JSON.stringify({ reply: 'a👞b👞c' }), 1));
    for (const piece of pieces) {
      expect(piece.isWellFormed()).toBe(true);
    }
    expect(pieces.join('')).toBe('a👞b👞c');
  });

  it('streams incrementally: text is available before the document is complete', () => {
    const pieces: string[] = [];
    const extractor = createReplyExtractor((text) => pieces.push(text));
    extractor.push('{"reply":"Start with ');
    expect(pieces.join('')).toBe('Start with ');
    extractor.push('the tee."');
    expect(pieces.join('')).toBe('Start with the tee.');
    extractor.push(',"outfits":[{"name":"x","itemIds":[],"rationale":"y"}]}');
    expect(pieces.join('')).toBe('Start with the tee.');
  });

  it('finds the reply whatever the key order', () => {
    const document = JSON.stringify({
      outfits: [{ name: 'n', itemIds: ['reply'], rationale: 'r' }],
      note: 'x',
      reply: 'Last key.',
    });
    expect(extract(chunked(document, 3)).text).toBe('Last key.');
  });

  it('ignores a "reply" key that is not at the root, and "reply" appearing as a value', () => {
    const document = JSON.stringify({
      meta: { reply: 'nested' },
      list: ['reply', { reply: 'deeper' }],
      other: 'reply',
      reply: 'root',
    });
    expect(extract(chunked(document, 2)).text).toBe('root');
  });

  it('emits nothing when the root reply is not a string', () => {
    expect(extract(['{"reply":null,"outfits":[]}']).text).toBe('');
    expect(extract(['{"reply":42,"x":"y"}']).text).toBe('');
    expect(extract(['{"reply":["a"],"x":"y"}']).text).toBe('');
    expect(extract(['{"reply":{"reply":"inner"}}']).text).toBe('');
  });

  it('tolerates whitespace between tokens', () => {
    expect(extract(chunked('{\n  "reply" :\n  "Spaced out." ,\n  "outfits" : [ ]\n}', 4)).text).toBe(
      'Spaced out.',
    );
  });

  it('skips leading whitespace of the value and stops at the length limit', () => {
    expect(extract(chunked(JSON.stringify({ reply: ' \n  Hello there' }), 2)).text).toBe('Hello there');
    expect(extract(chunked(JSON.stringify({ reply: 'abcdefghij' }), 3), { maxLength: 4 }).text).toBe('abcd');
    // A limit that falls inside a surrogate pair drops the whole pair.
    expect(extract([JSON.stringify({ reply: 'ab👞' })], { maxLength: 3 }).text).toBe('ab');
  });

  it('can follow another key', () => {
    expect(extract([JSON.stringify({ reply: 'no', summary: 'yes' })], { key: 'summary' }).text).toBe('yes');
  });

  it('never throws on malformed input', () => {
    for (const garbage of [
      '',
      '}}}]]]',
      '"reply":"x"',
      '{"reply":"unterminated \\',
      '{"reply":"bad \\uZZZZ escape"}',
      '[["reply","x"]]',
    ]) {
      expect(() => extract(chunked(garbage, 2))).not.toThrow();
    }
    expect(extract(['{"reply":"bad \\uZZZZ escape"}']).text).toBe('bad  escape');
  });

  it('agrees with JSON.parse on documents with awkward content', () => {
    const replies = [
      '',
      '"',
      '\\',
      '\\"',
      '{"reply":"fake"}',
      ' line ',
      'tab\there',
      '\u0000control',
      '}]{[:,',
    ];
    for (const reply of replies) {
      const document = JSON.stringify({ a: { b: [1, 'x', null] }, reply, z: true });
      expect(extract(chunked(document, 1)).text).toBe(reply.replace(/^\s+/, ''));
    }
  });
});
