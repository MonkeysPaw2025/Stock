import type { ReactNode } from 'react';

import type { OutfitScore, OutfitSource } from '@/shared/domain';
import type { Occasion } from '@/shared/taxonomy';
import { useOutfitGarments } from '@/state';
import { OutfitCard } from '@/ui';

import { outfitSourceLabel } from './format';

/** Props for {@link ConnectedOutfitCard}. */
export interface ConnectedOutfitCardProps {
  name: string;
  /** Garment ids. The card looks the garments up itself; ids no longer in the wardrobe are skipped. */
  itemIds: readonly string[];
  occasion?: Occasion | null;
  score?: Pick<OutfitScore, 'total' | 'verdict'> | null;
  scoreDisplay?: 'ring' | 'verdict';
  rationale?: string | null;
  favorite?: boolean;
  /** A small line above the name. When left out and `source` is given, the source's label is shown. */
  eyebrow?: string;
  /** Where the outfit came from. Shown as the eyebrow unless `eyebrow` is given. */
  source?: OutfitSource;
  layout?: 'stacked' | 'compact';
  onPress?: () => void;
  /** Actions under the card (stacked layout only): usually an `OutfitActionBar`. */
  footer?: ReactNode;
  testID?: string;
}

/**
 * `OutfitCard` for callers that hold garment ids rather than garments: a saved outfit, a
 * suggestion, a plan. It reads the garments from the wardrobe store and re-renders when one of
 * them changes (a new photo, a new colour).
 */
export function ConnectedOutfitCard({ itemIds, source, eyebrow, ...card }: ConnectedOutfitCardProps) {
  const garments = useOutfitGarments({ itemIds });
  return (
    <OutfitCard
      {...card}
      garments={garments}
      eyebrow={eyebrow ?? (source ? outfitSourceLabel(source) : undefined)}
    />
  );
}
