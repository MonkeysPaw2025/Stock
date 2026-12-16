import { describe, expect, it } from 'vitest';

import { GarmentAttributesSchema } from '@/shared/domain';

import { CONSENT_FOOTNOTE, CONSENT_KEPT, CONSENT_SENT } from './consentCopy';

describe('the consent wording', () => {
  const sent = CONSENT_SENT.map((item) => `${item.title}. ${item.body}`).join(' ');

  it('lists what is sent and names what never is', () => {
    expect(CONSENT_SENT.length).toBeGreaterThanOrEqual(4);
    expect(sent).toMatch(/Photos you pick/);
    expect(sent).toMatch(/without the name of the place/);
    for (const kept of ['prices', 'brands', 'notes', 'your name', 'your location']) {
      expect(CONSENT_KEPT).toContain(kept);
    }
    expect(CONSENT_FOOTNOTE).toMatch(/never in the background/);
  });

  it('names every attribute of a piece that goes into a request', () => {
    // `toGarmentSummaries` sends the attributes of a piece. Each one must be in the list, under
    // the word a person would use for it.
    const words: Record<string, string> = {
      name: 'name',
      category: 'type',
      subcategory: 'type',
      colors: 'colours',
      pattern: 'pattern',
      material: 'material',
      fit: 'fit',
      formality: 'formality',
      warmth: 'warmth',
      seasons: 'seasons',
      waterproof: 'waterproof',
    };
    for (const key of Object.keys(GarmentAttributesSchema.shape)) {
      expect(words[key], `no wording for the attribute "${key}"`).toBeDefined();
      expect(sent).toContain(words[key] ?? key);
    }
  });
});
