/**
 * Streams one string value out of a JSON document while the document is still being written.
 *
 * The stylist chat reply arrives as JSON (`{"reply": "...", "outfits": [...]}`) in arbitrary
 * chunks. `createReplyExtractor` follows the JSON as it streams and hands the decoded text of the
 * root object's `reply` string to a callback as soon as each piece is complete, so the user can
 * read the answer while the outfit cards are still being generated.
 *
 * It is a scanner, not a parser: it tracks nesting, strings and escapes, which is all that is
 * needed to find one root-level key. It does not validate the document (the finished document is
 * parsed and validated separately) and it never throws on malformed input.
 */

const SIMPLE_ESCAPES: Readonly<Record<string, string>> = {
  '"': '"',
  '\\': '\\',
  '/': '/',
  b: '\b',
  f: '\f',
  n: '\n',
  r: '\r',
  t: '\t',
};

const isHighSurrogate = (text: string, index: number): boolean => {
  const code = text.charCodeAt(index);
  return code >= 0xd800 && code <= 0xdbff;
};

/** Options for {@link createReplyExtractor}. */
export interface ReplyExtractorOptions {
  /** Root-level key whose string value is streamed. Default `reply`. */
  readonly key?: string;
  /** Stop emitting after this many UTF-16 units. Default: no limit. */
  readonly maxLength?: number;
}

/** Feed it the document in order, in chunks of any size. */
export interface ReplyExtractor {
  push(chunk: string): void;
}

/**
 * Create an extractor that calls `onText` with decoded pieces of the target string, in order.
 * Leading whitespace of the value is skipped, a surrogate pair is never split across two calls, and
 * nothing is emitted for other keys, nested objects or text after the value has closed.
 */
export function createReplyExtractor(
  onText: (text: string) => void,
  options: ReplyExtractorOptions = {},
): ReplyExtractor {
  const targetKey = options.key ?? 'reply';
  const maxLength = options.maxLength ?? Number.POSITIVE_INFINITY;

  let depth = 0;
  let inString = false;
  let role: 'key' | 'target' | 'other' = 'other';
  let escape: 'none' | 'char' | 'unicode' = 'none';
  let unicodeDigits = '';
  /** At depth 1: the next string is a key (true) or a value (false). */
  let expectingKey = false;
  /** At depth 1: a colon has been seen and its value has not started yet. */
  let valuePending = false;
  let keyBuffer = '';
  let currentKey: string | null = null;
  let done = false;
  let started = false;
  let emitted = 0;
  /** A high surrogate held back until its other half arrives. */
  let carry = '';
  let out = '';

  const append = (text: string): void => {
    if (role === 'target') out += text;
    else if (role === 'key' && keyBuffer.length < 64) keyBuffer += text;
  };

  const flush = (): void => {
    let text = carry + out;
    carry = '';
    out = '';
    if (text === '') return;
    if (!done && isHighSurrogate(text, text.length - 1)) {
      carry = text.slice(-1);
      text = text.slice(0, -1);
    }
    if (!started) {
      text = text.replace(/^\s+/, '');
      if (text === '') return;
      started = true;
    }
    const room = maxLength - emitted;
    if (room <= 0) return;
    if (text.length > room) {
      text = text.slice(0, room);
      if (isHighSurrogate(text, text.length - 1)) text = text.slice(0, -1);
    }
    if (text === '') return;
    emitted += text.length;
    onText(text);
  };

  const scanString = (char: string): void => {
    if (escape === 'char') {
      escape = 'none';
      if (char === 'u') {
        escape = 'unicode';
        unicodeDigits = '';
      } else {
        append(SIMPLE_ESCAPES[char] ?? char);
      }
      return;
    }
    if (escape === 'unicode') {
      unicodeDigits += char;
      if (unicodeDigits.length === 4) {
        escape = 'none';
        if (/^[0-9a-fA-F]{4}$/.test(unicodeDigits))
          append(String.fromCharCode(Number.parseInt(unicodeDigits, 16)));
      }
      return;
    }
    if (char === '\\') {
      escape = 'char';
      return;
    }
    if (char === '"') {
      inString = false;
      if (role === 'key') currentKey = keyBuffer;
      else if (role === 'target') done = true;
      return;
    }
    append(char);
  };

  const scanStructure = (char: string): void => {
    switch (char) {
      case '"':
        inString = true;
        if (depth === 1 && expectingKey) {
          role = 'key';
          keyBuffer = '';
        } else if (depth === 1 && valuePending && currentKey === targetKey) {
          role = 'target';
        } else {
          role = 'other';
        }
        valuePending = false;
        return;
      case '{':
      case '[':
        depth += 1;
        expectingKey = depth === 1 && char === '{';
        valuePending = false;
        return;
      case '}':
      case ']':
        depth -= 1;
        return;
      case ':':
        if (depth === 1) {
          expectingKey = false;
          valuePending = true;
        }
        return;
      case ',':
        if (depth === 1) {
          expectingKey = true;
          valuePending = false;
          currentKey = null;
        }
        return;
      default:
        // Whitespace, or part of a number or literal: a non-string value has started.
        if (depth === 1 && valuePending && !/\s/.test(char)) valuePending = false;
    }
  };

  return {
    push(chunk) {
      if (done) return;
      for (let index = 0; index < chunk.length && !done; index += 1) {
        const char = chunk.charAt(index);
        if (inString) scanString(char);
        else scanStructure(char);
      }
      flush();
    },
  };
}
