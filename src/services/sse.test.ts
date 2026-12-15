import { describe, expect, it } from 'vitest';

import { createSseParser } from './sse';
import type { SseFrame } from './sse';

/** Feeds `text` in pieces of `size` characters and returns every frame, including the flush. */
function parseInPieces(text: string, size: number): SseFrame[] {
  const parser = createSseParser();
  const frames: SseFrame[] = [];
  for (let offset = 0; offset < text.length; offset += size)
    frames.push(...parser.push(text.slice(offset, offset + size)));
  frames.push(...parser.flush());
  return frames;
}

const STREAM =
  'event: delta\ndata: {"type":"delta","text":"Try the "}\n\n' +
  'event: delta\ndata: {"type":"delta","text":"navy blazer."}\n\n' +
  ': keep-alive\n\n' +
  'event: done\ndata: {"type":"done","response":{"reply":"Try the navy blazer.","outfits":[]}}\n\n';

const EXPECTED: SseFrame[] = [
  { event: 'delta', data: '{"type":"delta","text":"Try the "}' },
  { event: 'delta', data: '{"type":"delta","text":"navy blazer."}' },
  { event: 'done', data: '{"type":"done","response":{"reply":"Try the navy blazer.","outfits":[]}}' },
];

describe('createSseParser', () => {
  it('parses several frames delivered in one chunk', () => {
    const parser = createSseParser();
    expect(parser.push(STREAM)).toEqual(EXPECTED);
    expect(parser.flush()).toEqual([]);
  });

  it('gives the same frames however the stream is split', () => {
    for (const size of [1, 2, 3, 5, 7, 16, 64, 1000]) {
      expect(parseInPieces(STREAM, size), `chunk size ${size}`).toEqual(EXPECTED);
    }
  });

  it('holds a frame back until its blank line arrives', () => {
    const parser = createSseParser();
    expect(parser.push('event: delta\ndata: {"a"')).toEqual([]);
    expect(parser.push(':1}\n')).toEqual([]);
    expect(parser.push('\n')).toEqual([{ event: 'delta', data: '{"a":1}' }]);
  });

  it('handles CRLF and bare CR line endings, including a CRLF split across chunks', () => {
    const crlf = STREAM.replace(/\n/g, '\r\n');
    for (const size of [1, 2, 3, 11]) expect(parseInPieces(crlf, size), `crlf ${size}`).toEqual(EXPECTED);
    const cr = STREAM.replace(/\n/g, '\r');
    for (const size of [1, 4, 9]) expect(parseInPieces(cr, size), `cr ${size}`).toEqual(EXPECTED);

    const parser = createSseParser();
    expect(parser.push('data: one\r')).toEqual([]);
    expect(parser.push('\n\r')).toEqual([]);
    expect(parser.push('\ndata: two\r\n\r\n')).toEqual([
      { event: 'message', data: 'one' },
      { event: 'message', data: 'two' },
    ]);
  });

  it('joins multiple data lines and strips only one leading space', () => {
    const parser = createSseParser();
    expect(parser.push('data: first\ndata:  second\ndata:third\n\n')).toEqual([
      { event: 'message', data: 'first\n second\nthird' },
    ]);
  });

  it('ignores comments, unknown fields, a leading BOM, and events with no data', () => {
    const parser = createSseParser();
    const frames = parser.push('﻿: hello\nid: 7\nretry: 1000\nevent: ping\n\nevent: delta\ndata: x\n\n');
    expect(frames).toEqual([{ event: 'delta', data: 'x' }]);
  });

  it('does not leak an event name from a data-less event into the next one', () => {
    const parser = createSseParser();
    expect(parser.push('event: ping\n\ndata: y\n\n')).toEqual([{ event: 'message', data: 'y' }]);
  });

  it('treats a line without a colon as a field with an empty value', () => {
    const parser = createSseParser();
    expect(parser.push('data\n\n')).toEqual([{ event: 'message', data: '' }]);
  });

  it('delivers a final frame that was not terminated when the stream ends', () => {
    const parser = createSseParser();
    expect(parser.push('event: error\ndata: {"type":"error"}')).toEqual([]);
    expect(parser.flush()).toEqual([{ event: 'error', data: '{"type":"error"}' }]);
    expect(parser.flush()).toEqual([]);
  });

  it('keeps colons inside the value', () => {
    const parser = createSseParser();
    expect(parser.push('data: {"url":"https://example.com/a:b"}\n\n')).toEqual([
      { event: 'message', data: '{"url":"https://example.com/a:b"}' },
    ]);
  });
});
