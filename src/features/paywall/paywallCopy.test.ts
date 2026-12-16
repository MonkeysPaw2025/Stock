import { describe, expect, it } from 'vitest';

import {
  FREE_KEEPS,
  paywallHeadline,
  proActiveHeadline,
  proBenefits,
  proLiftsLimit,
  proUnlocksAi,
} from './paywallCopy';
import type { PaywallFacts } from './paywallCopy';

const full: PaywallFacts = {
  reason: 'general',
  freeLimit: 10,
  used: 4,
  aiConfigured: true,
  proGatesAi: true,
};

/** Every configuration a build can have. */
const CONFIGURATIONS = [0, 10].flatMap((freeLimit) =>
  [true, false].flatMap((aiConfigured) =>
    [true, false].map((proGatesAi) => ({ freeLimit, aiConfigured, proGatesAi })),
  ),
);

describe('proBenefits', () => {
  it('lists the limit and the AI features in a full build', () => {
    expect(proBenefits(full).map((benefit) => benefit.id)).toEqual([
      'unlimited',
      'photo',
      'stylist',
      'opinion',
    ]);
  });

  it('names the actual free limit', () => {
    expect(proBenefits({ ...full, freeLimit: 25 })[0]?.body).toContain('25 of your own pieces');
  });

  it('promises no AI where there is no server', () => {
    expect(proBenefits({ ...full, aiConfigured: false }).map((benefit) => benefit.id)).toEqual(['unlimited']);
  });

  it('promises no AI where AI does not need Pro', () => {
    expect(proBenefits({ ...full, proGatesAi: false }).map((benefit) => benefit.id)).toEqual(['unlimited']);
  });

  it('does not sell "unlimited" where there is no limit', () => {
    expect(proBenefits({ ...full, freeLimit: 0 }).map((benefit) => benefit.id)).not.toContain('unlimited');
    expect(proBenefits({ freeLimit: 0, aiConfigured: false, proGatesAi: true })).toEqual([]);
  });

  it('agrees with the two predicates in every configuration', () => {
    for (const config of CONFIGURATIONS) {
      const ids = proBenefits(config).map((benefit) => benefit.id);
      expect(ids.includes('unlimited')).toBe(proLiftsLimit(config));
      expect(ids.includes('stylist')).toBe(proUnlocksAi(config));
    }
  });
});

describe('paywallHeadline', () => {
  it('says the wardrobe is full when it is', () => {
    const headline = paywallHeadline({ ...full, reason: 'item_limit', used: 10 });
    expect(headline.title).toBe('Your free wardrobe is full');
    expect(headline.body).toContain('10 of 10 free pieces');
  });

  it('never reports more pieces than the limit', () => {
    expect(paywallHeadline({ ...full, reason: 'item_limit', used: 14 }).body).toContain('10 of 10');
  });

  it('shows the count when there is still room', () => {
    const headline = paywallHeadline({ ...full, reason: 'item_limit', used: 7 });
    expect(headline.title).toBe('Room for every piece');
    expect(headline.body).toBe('7 of 10 free pieces used. Pro has no limit.');
  });

  it('explains why AI is paid for when the user came for AI', () => {
    const headline = paywallHeadline({ ...full, reason: 'ai' });
    expect(headline.title).toBe('The AI features are part of Pro');
    expect(headline.body).toContain('stays free');
  });

  it('does not sell AI in a build without a server', () => {
    const headline = paywallHeadline({ ...full, reason: 'ai', aiConfigured: false });
    expect(headline.title).toBe('No AI in this build');
    expect(headline.body).toContain('removes the piece limit');
    expect(paywallHeadline({ ...full, reason: 'ai', aiConfigured: false, freeLimit: 0 }).body).not.toContain(
      'limit',
    );
  });

  it('does not sell AI where AI is free', () => {
    expect(paywallHeadline({ ...full, reason: 'ai', proGatesAi: false }).title).toBe(
      'AI is already included',
    );
  });

  it('falls back to the general headline when the limit reason does not apply', () => {
    expect(paywallHeadline({ ...full, reason: 'item_limit', freeLimit: 0 })).toEqual(
      paywallHeadline({ ...full, reason: 'general', freeLimit: 0 }),
    );
  });

  it('describes what Pro is in general, for every configuration', () => {
    expect(paywallHeadline(full).body).toBe('Unlimited pieces, and the features that use the AI server.');
    expect(paywallHeadline({ ...full, aiConfigured: false }).body).toContain('Unlimited pieces.');
    expect(paywallHeadline({ ...full, freeLimit: 0 }).body).toBe('The features that use the AI server.');
    expect(paywallHeadline({ ...full, freeLimit: 0, proGatesAi: false }).body).toContain('nothing to unlock');
  });

  it('never mentions AI features as a benefit when Pro does not unlock them', () => {
    for (const config of CONFIGURATIONS) {
      if (proUnlocksAi(config)) continue;
      const general = paywallHeadline({ ...config, reason: 'general', used: 0 });
      expect(general.body).not.toMatch(/AI/);
    }
  });

  it('writes short, plain copy: no exclamation marks anywhere', () => {
    const reasons = ['item_limit', 'ai', 'general'] as const;
    for (const config of CONFIGURATIONS) {
      for (const reason of reasons) {
        for (const used of [0, 10]) {
          const headline = paywallHeadline({ ...config, reason, used });
          expect(`${headline.title} ${headline.body}`).not.toContain('!');
          expect(headline.title.length).toBeLessThanOrEqual(40);
        }
      }
      for (const benefit of proBenefits(config))
        expect(`${benefit.title} ${benefit.body}`).not.toContain('!');
    }
    expect(FREE_KEEPS).not.toContain('!');
  });
});

describe('proActiveHeadline', () => {
  it('names what is on', () => {
    expect(proActiveHeadline(full).body).toBe('Unlimited pieces and the AI features are on for this device.');
    expect(proActiveHeadline({ ...full, aiConfigured: false }).body).toBe(
      'Unlimited pieces are on for this device.',
    );
    expect(proActiveHeadline({ ...full, freeLimit: 0 }).body).toBe('The AI features are on for this device.');
    expect(proActiveHeadline({ freeLimit: 0, aiConfigured: false, proGatesAi: false }).body).toBe(
      'Pro is on for this device.',
    );
  });
});
