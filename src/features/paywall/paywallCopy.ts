/**
 * What the paywall says: the headline for the reason the user arrived, and what Pro adds in
 * this particular build. Pure.
 *
 * The list is built from the build's configuration rather than written once, so it never
 * promises something the build cannot deliver: no AI benefits where there is no AI server or
 * where AI is not part of Pro, and no "unlimited" where there is no limit.
 */
import type { PaywallReason } from '@/features/common/routeParams';

/** The facts the copy depends on. */
export interface PaywallFacts {
  reason: PaywallReason;
  /** `FREE_ITEM_LIMIT`: most own pieces on the free plan. `0` means the build has no limit. */
  freeLimit: number;
  /** Own pieces added so far (sample pieces are not counted). */
  used: number;
  /** `api.configured`: whether this build has an AI server at all. */
  aiConfigured: boolean;
  /** `PRO_GATES_AI`: whether the AI features need Pro. */
  proGatesAi: boolean;
}

/** One thing Pro adds. `icon` is an Ionicons name. */
export interface ProBenefit {
  id: 'unlimited' | 'photo' | 'stylist' | 'opinion';
  icon: 'infinite-outline' | 'camera-outline' | 'sparkles-outline' | 'scan-outline';
  title: string;
  body: string;
}

/** Whether Pro lifts a piece limit in this build. */
export function proLiftsLimit(facts: Pick<PaywallFacts, 'freeLimit'>): boolean {
  return Number.isFinite(facts.freeLimit) && facts.freeLimit > 0;
}

/** Whether Pro is what unlocks the AI features in this build. */
export function proUnlocksAi(facts: Pick<PaywallFacts, 'aiConfigured' | 'proGatesAi'>): boolean {
  return facts.aiConfigured && facts.proGatesAi;
}

/** What Pro adds in this build, most tangible first. Empty when the build gives everything away. */
export function proBenefits(
  facts: Pick<PaywallFacts, 'freeLimit' | 'aiConfigured' | 'proGatesAi'>,
): ProBenefit[] {
  const benefits: ProBenefit[] = [];
  if (proLiftsLimit(facts)) {
    benefits.push({
      id: 'unlimited',
      icon: 'infinite-outline',
      title: 'Unlimited pieces',
      body: `The free plan holds ${facts.freeLimit} of your own pieces. Sample pieces never count.`,
    });
  }
  if (proUnlocksAi(facts)) {
    benefits.push(
      {
        id: 'photo',
        icon: 'camera-outline',
        title: 'Pieces from a photo',
        body: 'The AI reads the type, colours and material off a photo, so adding a piece takes seconds.',
      },
      {
        id: 'stylist',
        icon: 'sparkles-outline',
        title: 'The AI stylist',
        body: 'Ask in your own words, or get its take on today, built from your own wardrobe.',
      },
      {
        id: 'opinion',
        icon: 'scan-outline',
        title: 'A second opinion from a photo',
        body: 'Outfit checks, two outfits head to head, shopping advice and colour analysis.',
      },
    );
  }
  return benefits;
}

/** The headline and the sentence under it. */
export interface PaywallHeadline {
  title: string;
  body: string;
}

const piecesUsed = (used: number, limit: number): string =>
  `${Math.min(Math.max(0, Math.floor(used)), limit)} of ${limit}`;

/**
 * The headline for the reason the user arrived. A reason that does not apply in this build (the
 * AI reason where Pro does not unlock AI, the limit reason where there is no limit) is answered
 * honestly rather than with the generic pitch.
 */
export function paywallHeadline(facts: PaywallFacts): PaywallHeadline {
  const limit = proLiftsLimit(facts);
  const ai = proUnlocksAi(facts);

  if (facts.reason === 'item_limit' && limit) {
    return facts.used >= facts.freeLimit
      ? {
          title: 'Your free wardrobe is full',
          body: `You have added ${piecesUsed(facts.used, facts.freeLimit)} free pieces. Pro has no limit, and nothing you have added goes away either way.`,
        }
      : {
          title: 'Room for every piece',
          body: `${piecesUsed(facts.used, facts.freeLimit)} free pieces used. Pro has no limit.`,
        };
  }

  if (facts.reason === 'ai') {
    if (ai) {
      return {
        title: 'The AI features are part of Pro',
        body: 'They run on a server, which is why they are not free. Everything picked on this device stays free.',
      };
    }
    if (!facts.aiConfigured) {
      return {
        title: 'No AI in this build',
        body: limit
          ? 'This copy of the app has no AI server, so Pro cannot add AI features here. It still removes the piece limit.'
          : 'This copy of the app has no AI server, so Pro cannot add AI features here.',
      };
    }
    return {
      title: 'AI is already included',
      body: limit
        ? 'In this build the AI features do not need Pro. Pro removes the piece limit.'
        : 'In this build the AI features do not need Pro.',
    };
  }

  if (limit && ai)
    return { title: 'Stock Pro', body: 'Unlimited pieces, and the features that use the AI server.' };
  if (limit) return { title: 'Stock Pro', body: 'Unlimited pieces. Everything else is already yours.' };
  if (ai) return { title: 'Stock Pro', body: 'The features that use the AI server.' };
  return { title: 'Stock Pro', body: 'This build already includes everything. There is nothing to unlock.' };
}

/** The headline once the user has Pro. */
export function proActiveHeadline(
  facts: Pick<PaywallFacts, 'freeLimit' | 'aiConfigured' | 'proGatesAi'>,
): PaywallHeadline {
  const limit = proLiftsLimit(facts);
  const ai = proUnlocksAi(facts);
  return {
    title: 'You have Pro',
    body:
      limit && ai
        ? 'Unlimited pieces and the AI features are on for this device.'
        : limit
          ? 'Unlimited pieces are on for this device.'
          : ai
            ? 'The AI features are on for this device.'
            : 'Pro is on for this device.',
  };
}

/** What the free plan keeps, in one sentence. Shown so the offer is not mistaken for a wall. */
export const FREE_KEEPS =
  'Free keeps everything this device does on its own: daily picks, the planner, insights and the colour quiz, online or off.';
