/**
 * Shape limits for request JSON, checked on the raw bytes before `JSON.parse` runs.
 *
 * The body size limit alone does not bound what parsing costs. A body of nothing but `[` nests
 * millions of arrays, and one of `{},{},{},...` allocates millions of objects: 16 MB of either
 * keeps the event loop busy for seconds and takes hundreds of megabytes, for a request that the
 * schema would reject at its first field. Counting brackets and commas first costs one pass over
 * the bytes (string contents are skipped with a native search, so a body that is mostly base64
 * image data is scanned in a few milliseconds) and lets such a body be refused unparsed.
 *
 * This is not a JSON validator. It only has to agree with a real parser on where strings start and
 * end; anything malformed is left for `JSON.parse` to reject.
 */

/** Limits on the shape of a JSON document. */
export interface JsonShapeLimits {
  /** Deepest nesting of arrays and objects. */
  readonly maxDepth: number;
  /** Most containers and separators (`[`, `{`, `,`), which bounds the number of values. */
  readonly maxTokens: number;
}

/**
 * Defaults with a wide margin over the contract. The deepest request is five levels
 * (`garments[].colors[].hex`), and the largest (400 garments, a full chat history, 20 avoided item
 * sets) has under 20 000 containers and separators.
 */
export const DEFAULT_JSON_SHAPE_LIMITS: JsonShapeLimits = { maxDepth: 32, maxTokens: 200_000 };

/** What is wrong with a document's shape. */
export type JsonShapeProblem = 'too_deep' | 'too_many_values';

const QUOTE = 0x22;
const BACKSLASH = 0x5c;
const OPEN_BRACE = 0x7b;
const CLOSE_BRACE = 0x7d;
const OPEN_BRACKET = 0x5b;
const CLOSE_BRACKET = 0x5d;
const COMMA = 0x2c;

/**
 * Check UTF-8 JSON bytes against `limits` without parsing them. Returns the first problem found, or
 * `null` when the document is within limits (or is not well-formed enough to tell, which
 * `JSON.parse` will then report).
 */
export function jsonShapeProblem(
  bytes: Uint8Array,
  limits: JsonShapeLimits = DEFAULT_JSON_SHAPE_LIMITS,
): JsonShapeProblem | null {
  let depth = 0;
  let tokens = 0;
  for (let index = 0; index < bytes.length; index += 1) {
    switch (bytes[index]) {
      case QUOTE: {
        // Jump to the closing quote: the next quote preceded by an even number of backslashes.
        let end = index;
        for (;;) {
          end = bytes.indexOf(QUOTE, end + 1);
          if (end === -1) return null; // Unterminated string: not valid JSON.
          let backslashes = 0;
          while (bytes[end - 1 - backslashes] === BACKSLASH) backslashes += 1;
          if (backslashes % 2 === 0) break;
        }
        index = end;
        break;
      }
      case OPEN_BRACE:
      case OPEN_BRACKET:
        depth += 1;
        if (depth > limits.maxDepth) return 'too_deep';
        tokens += 1;
        if (tokens > limits.maxTokens) return 'too_many_values';
        break;
      case CLOSE_BRACE:
      case CLOSE_BRACKET:
        depth -= 1;
        break;
      case COMMA:
        tokens += 1;
        if (tokens > limits.maxTokens) return 'too_many_values';
        break;
      default:
        break;
    }
  }
  return null;
}
