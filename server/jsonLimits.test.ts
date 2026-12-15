import { describe, expect, it } from 'vitest';

import { MAX_GARMENTS_PER_REQUEST, MAX_CHAT_TURNS } from '../src/shared/api';
import { DEFAULT_JSON_SHAPE_LIMITS, jsonShapeProblem } from './jsonLimits';
import { garment } from './testSupport';

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);

describe('jsonShapeProblem', () => {
  it('accepts ordinary documents', () => {
    for (const text of ['{}', '[]', '"text"', '12', 'null', '{"a":[1,2,{"b":null}],"c":"d"}', '']) {
      expect(jsonShapeProblem(bytes(text)), text).toBeNull();
    }
  });

  it('accepts the largest request the contract allows, with a wide margin', () => {
    const request = {
      messages: Array.from({ length: MAX_CHAT_TURNS }, () => ({ role: 'user', text: 'x'.repeat(4000) })),
      garments: Array.from({ length: MAX_GARMENTS_PER_REQUEST }, (_, index) => ({
        ...garment(`id-${index}`, 'tshirt'),
        colors: [
          { hex: '#111111', name: 'Black' },
          { hex: '#FAFAFA', name: 'White' },
          { hex: '#C62828', name: 'Red' },
        ],
        seasons: ['spring', 'summer', 'autumn', 'winter'],
      })),
      avoidItemSets: Array.from({ length: 20 }, () =>
        Array.from({ length: 10 }, (_, index) => `id-${index}`),
      ),
    };
    const body = bytes(JSON.stringify(request));
    expect(jsonShapeProblem(body)).toBeNull();
    // Ten times fewer tokens than the limit would still pass: the default is not a tight fit.
    expect(jsonShapeProblem(body, { ...DEFAULT_JSON_SHAPE_LIMITS, maxTokens: 20_000 })).toBeNull();
  });

  it('reports nesting beyond the limit, for arrays and objects alike', () => {
    const limits = { maxDepth: 4, maxTokens: 1000 };
    expect(jsonShapeProblem(bytes('[[[[1]]]]'), limits)).toBeNull();
    expect(jsonShapeProblem(bytes('[[[[[1]]]]]'), limits)).toBe('too_deep');
    expect(jsonShapeProblem(bytes('{"a":{"a":{"a":{"a":{"a":1}}}}}'), limits)).toBe('too_deep');
    // Depth is nesting, not the number of containers: siblings do not add up.
    expect(jsonShapeProblem(bytes('[[1],[2],[3],[4],[5],[6]]'), limits)).toBeNull();
    // An unclosed run of brackets is caught too: nothing has to be well-formed for the limit to apply.
    expect(jsonShapeProblem(bytes('['.repeat(100)), limits)).toBe('too_deep');
  });

  it('reports too many values, however they are arranged', () => {
    const limits = { maxDepth: 8, maxTokens: 10 };
    expect(jsonShapeProblem(bytes('[1,2,3,4,5,6,7,8,9,10]'), limits)).toBeNull();
    expect(jsonShapeProblem(bytes('[1,2,3,4,5,6,7,8,9,10,11]'), limits)).toBe('too_many_values');
    expect(jsonShapeProblem(bytes('[{},{},{},{},{},{}]'), limits)).toBe('too_many_values');
    expect(
      jsonShapeProblem(bytes('{"a":1,"a":1,"a":1,"a":1,"a":1,"a":1,"a":1,"a":1,"a":1,"a":1,"a":1}'), limits),
    ).toBe('too_many_values');
  });

  it('does not count anything inside strings, whatever they contain', () => {
    const limits = { maxDepth: 2, maxTokens: 4 };
    const tricky = [
      '[[[[{{{{,,,,,,,,',
      'quote \\" then [[[[ and ,,,,,,',
      'ends with a backslash \\\\',
      '\\\\\\" still inside [[[[,,,,,,',
      '',
    ];
    for (const content of tricky) {
      const text = `{"k":"${content}","n":[1,2]}`;
      // Sanity: the fixture is real JSON, so the scanner and the parser must agree on it.
      expect(() => JSON.parse(text) as unknown, text).not.toThrow();
      expect(jsonShapeProblem(bytes(text), limits), text).toBeNull();
    }
    // Structure after a tricky string is still counted.
    expect(jsonShapeProblem(bytes('{"k":"\\\\","n":[[[1]]]}'), limits)).toBe('too_deep');
    expect(jsonShapeProblem(bytes('{"k":"a\\"b","n":[1,2,3,4,5,6]}'), limits)).toBe('too_many_values');
  });

  it('leaves malformed documents to the parser', () => {
    for (const text of ['{"unterminated', '"\\', ']]]]', '{oops', 'nul']) {
      expect(jsonShapeProblem(bytes(text)), text).toBeNull();
    }
  });

  it('scans a body that is mostly one long string quickly', () => {
    const body = bytes(`{"image":{"base64":"${'A'.repeat(16_000_000)}","mediaType":"image/jpeg"}}`);
    const startedAt = performance.now();
    expect(jsonShapeProblem(body)).toBeNull();
    expect(performance.now() - startedAt).toBeLessThan(500);
  });

  it('stops early on a body built to be expensive to parse', () => {
    const startedAt = performance.now();
    expect(jsonShapeProblem(bytes(`{"image":${'['.repeat(4_000_000)}`))).toBe('too_deep');
    expect(jsonShapeProblem(bytes(`{"messages":[${'{},'.repeat(2_000_000)}{}]}`))).toBe('too_many_values');
    expect(jsonShapeProblem(bytes(`{"garments":[${'0,'.repeat(4_000_000)}0]}`))).toBe('too_many_values');
    expect(performance.now() - startedAt).toBeLessThan(1000);
  });
});
