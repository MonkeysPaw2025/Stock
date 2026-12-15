import { describe, expect, it } from 'vitest';

import { COLOR_SEASONS, SUBCATEGORIES } from '../../src/shared/taxonomy';
import { AI_TASKS, OUTPUT_FORMATS } from './schemas';

/** Keywords structured outputs do not support. A schema that uses one is rejected or silently loosened. */
const UNSUPPORTED = [
  'minimum',
  'maximum',
  'exclusiveMinimum',
  'exclusiveMaximum',
  'multipleOf',
  'minLength',
  'maxLength',
  'pattern',
  'maxItems',
  'uniqueItems',
  'minProperties',
  'maxProperties',
  'patternProperties',
  'if',
  'not',
];

type Node = Record<string, unknown>;

/**
 * Every schema object reachable from `root`, including `$defs`. `properties` and `$defs` are maps
 * from names to schemas, not schemas themselves: a property called "pattern" is not the keyword.
 */
function nodes(root: unknown): Node[] {
  const found: Node[] = [];
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    if (typeof value !== 'object' || value === null) return;
    found.push(value as Node);
    for (const [key, child] of Object.entries(value)) {
      if (key === 'enum' || key === 'required') continue;
      if (key === 'properties' || key === '$defs') Object.values(child as Node).forEach(visit);
      else visit(child);
    }
  };
  visit(root);
  return found;
}

describe('OUTPUT_FORMATS', () => {
  it('has a json_schema format for every task', () => {
    for (const task of AI_TASKS) {
      expect(OUTPUT_FORMATS[task].type).toBe('json_schema');
      expect(OUTPUT_FORMATS[task].schema.type).toBe('object');
    }
  });

  it('carries only the wire fields, so nothing unexpected is serialised into a request', () => {
    for (const task of AI_TASKS) {
      expect(Object.keys(OUTPUT_FORMATS[task]).sort()).toEqual(['schema', 'type']);
      expect(() => JSON.stringify(OUTPUT_FORMATS[task])).not.toThrow();
    }
  });

  it.each(AI_TASKS)('%s stays inside the structured-output subset of JSON Schema', (task) => {
    for (const node of nodes(OUTPUT_FORMATS[task].schema)) {
      for (const keyword of UNSUPPORTED) expect(node, `${task} uses ${keyword}`).not.toHaveProperty(keyword);
      if ('minItems' in node) expect([0, 1]).toContain(node.minItems);

      if (node.type === 'object') {
        // Every object is closed and every property is required: optional properties are limited
        // in number by the API, and a missing key is harder to normalise than a null.
        expect(node.additionalProperties).toBe(false);
        const properties = Object.keys((node.properties ?? {}) as Node);
        expect([...((node.required ?? []) as string[])].sort()).toEqual([...properties].sort());
      }
    }
  });

  it('is not recursive: no definition refers back to itself', () => {
    for (const task of AI_TASKS) {
      const defs = (OUTPUT_FORMATS[task].schema.$defs ?? {}) as Record<string, unknown>;
      for (const [name, definition] of Object.entries(defs)) {
        expect(JSON.stringify(definition)).not.toContain(`#/$defs/${name}"`);
      }
    }
  });

  it('constrains closed vocabularies with enums taken from the taxonomy', () => {
    const enums = (task: (typeof AI_TASKS)[number]): unknown[][] =>
      nodes(OUTPUT_FORMATS[task].schema).flatMap((node) =>
        Array.isArray(node.enum) ? [node.enum as unknown[]] : [],
      );

    expect(enums('analyzeGarments')).toContainEqual([...SUBCATEGORIES]);
    expect(enums('adviseShop')).toContainEqual([...SUBCATEGORIES]);
    expect(enums('analyzeColor')).toContainEqual([...COLOR_SEASONS]);
    expect(enums('checkOutfit')).toContainEqual(['yes', 'almost', 'no']);
  });

  it('puts the reply first in the chat schema, so its text can stream before the cards', () => {
    expect(Object.keys(OUTPUT_FORMATS.chat.schema.properties as Node)).toEqual(['reply', 'outfits']);
  });

  it('asks for pixel boxes, not normalised ones', () => {
    const text = JSON.stringify(OUTPUT_FORMATS.analyzeGarments.schema);
    for (const key of ['"left"', '"top"', '"right"', '"bottom"']) expect(text).toContain(key);
    expect(text).toContain('pixels');
  });
});
