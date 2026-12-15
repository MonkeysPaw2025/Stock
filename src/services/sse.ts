/**
 * Incremental parser for `text/event-stream` (server-sent events) bodies.
 *
 * Network chunks do not line up with event boundaries: one chunk can hold several events, and an
 * event, a line, or even a CRLF pair can be split across two chunks. Feed decoded text to `push`
 * as it arrives and it returns the events completed so far; call `flush` when the stream ends.
 *
 * Follows the WHATWG event stream format: lines end with LF, CRLF or CR; `event:` names the
 * event; `data:` lines accumulate and are joined with a newline; lines starting with `:` are
 * comments; a blank line dispatches. `id:` and `retry:` are accepted and ignored.
 */

/** One dispatched server-sent event. */
export interface SseFrame {
  /** The `event:` field, or `message` when the event has none. */
  event: string;
  /** All `data:` lines joined with `\n`. */
  data: string;
}

/** Stateful parser for one stream. Create a new one per response. */
export interface SseParser {
  /** Adds decoded text and returns the events it completed, in order. */
  push(chunk: string): SseFrame[];
  /**
   * Signals the end of the stream. Returns a final event if the stream stopped after its last
   * `data:` line without the closing blank line, which some proxies do.
   */
  flush(): SseFrame[];
}

const LF = 10;
const CR = 13;
const BOM = '﻿';

export function createSseParser(): SseParser {
  let buffer = '';
  /** Index in `buffer` up to which no line terminator was found. */
  let scanned = 0;
  let started = false;
  let eventName = '';
  let dataLines: string[] = [];

  const dispatch = (frames: SseFrame[]): void => {
    if (dataLines.length > 0) frames.push({ event: eventName || 'message', data: dataLines.join('\n') });
    eventName = '';
    dataLines = [];
  };

  const handleLine = (line: string, frames: SseFrame[]): void => {
    if (line === '') {
      dispatch(frames);
      return;
    }
    if (line.startsWith(':')) return;
    const colon = line.indexOf(':');
    const field = colon === -1 ? line : line.slice(0, colon);
    let value = colon === -1 ? '' : line.slice(colon + 1);
    if (value.startsWith(' ')) value = value.slice(1);
    if (field === 'event') eventName = value;
    else if (field === 'data') dataLines.push(value);
  };

  /** Removes and returns the next complete line, or `null` when more input is needed. */
  const takeLine = (atEnd: boolean): string | null => {
    for (let index = scanned; index < buffer.length; index += 1) {
      const code = buffer.charCodeAt(index);
      if (code !== LF && code !== CR) continue;
      let next = index + 1;
      if (code === CR) {
        // A CR at the very end may be the first half of a CRLF that the next chunk completes.
        if (next === buffer.length && !atEnd) {
          scanned = index;
          return null;
        }
        if (buffer.charCodeAt(next) === LF) next += 1;
      }
      const line = buffer.slice(0, index);
      buffer = buffer.slice(next);
      scanned = 0;
      return line;
    }
    scanned = buffer.length;
    return null;
  };

  const drain = (atEnd: boolean): SseFrame[] => {
    const frames: SseFrame[] = [];
    for (let line = takeLine(atEnd); line !== null; line = takeLine(atEnd)) handleLine(line, frames);
    return frames;
  };

  return {
    push(chunk) {
      if (chunk.length === 0) return [];
      let text = chunk;
      if (!started) {
        started = true;
        if (text.startsWith(BOM)) text = text.slice(1);
      }
      buffer += text;
      return drain(false);
    },
    flush() {
      const frames = drain(true);
      if (buffer.length > 0) {
        handleLine(buffer, frames);
        buffer = '';
        scanned = 0;
      }
      dispatch(frames);
      return frames;
    },
  };
}
