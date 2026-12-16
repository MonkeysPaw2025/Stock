import { afterEach, describe, expect, it } from 'vitest';

import { setAfterOnboarding, takeAfterOnboarding } from './afterOnboarding';

describe('afterOnboarding', () => {
  afterEach(() => setAfterOnboarding(null));

  it('is empty until something is asked for', () => {
    expect(takeAfterOnboarding()).toBeNull();
  });

  it('hands the wish over once', () => {
    setAfterOnboarding('add_piece');
    expect(takeAfterOnboarding()).toBe('add_piece');
    expect(takeAfterOnboarding()).toBeNull();
  });

  it('can be cleared before it is taken', () => {
    setAfterOnboarding('add_piece');
    setAfterOnboarding(null);
    expect(takeAfterOnboarding()).toBeNull();
  });
});
