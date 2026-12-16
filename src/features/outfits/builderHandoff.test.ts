import { afterEach, describe, expect, it } from 'vitest';

import { clearBuilderDraft, peekBuilderDraft, resolveBuilderDraft, setBuilderDraft } from './builderHandoff';
import type { BuilderDraft } from './builderHandoff';

const handedOver: BuilderDraft = {
  itemIds: ['g-tee', 'g-jeans', 'g-sneakers'],
  name: 'Easy Saturday',
  occasion: 'everyday',
  source: 'ai',
  rationale: 'Relaxed and warm enough.',
};

afterEach(() => clearBuilderDraft());

describe('the builder handoff', () => {
  it('keeps the draft until it is cleared', () => {
    expect(peekBuilderDraft()).toBeNull();
    setBuilderDraft(handedOver);
    expect(peekBuilderDraft()).toBe(handedOver);
    expect(peekBuilderDraft()).toBe(handedOver);
    clearBuilderDraft();
    expect(peekBuilderDraft()).toBeNull();
  });
});

describe('resolveBuilderDraft', () => {
  it('starts empty when the link names no pieces, whatever was left behind', () => {
    expect(resolveBuilderDraft([], null)).toBeNull();
    expect(resolveBuilderDraft([], handedOver)).toBeNull();
  });

  it('uses the details left for the same pieces, in any order', () => {
    expect(resolveBuilderDraft(['g-sneakers', 'g-tee', 'g-jeans'], handedOver)).toBe(handedOver);
  });

  it('falls back to the pieces alone after a reload, or when the details are about other pieces', () => {
    const fromLink = {
      itemIds: ['g-tee', 'g-jeans'],
      name: '',
      occasion: null,
      source: 'manual',
      rationale: null,
    };
    expect(resolveBuilderDraft(['g-tee', 'g-jeans'], null)).toEqual(fromLink);
    expect(resolveBuilderDraft(['g-tee', 'g-jeans'], handedOver)).toEqual(fromLink);
  });
});
