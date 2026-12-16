import { useRouter } from 'expo-router';

import type { WardrobeDiagnosis } from '@/engine';
import { useAddPiece, useSampleWardrobe } from '@/features/common';
import { routes } from '@/routes';
import type { Garment } from '@/shared/domain';
import { Card, EmptyState } from '@/ui';
import type { EmptyStateAction } from '@/ui';

import { asSentence, emptyWardrobeHelp } from './todayLogic';

/** Props for {@link MissingPieces}. */
export interface MissingPiecesProps {
  garments: readonly Garment[];
  /** The engine's diagnosis for today: `missing` is shown word for word. */
  diagnosis: Pick<WardrobeDiagnosis, 'canGenerate' | 'missing'>;
}

/**
 * What Today shows when the wardrobe cannot make an outfit yet: exactly what is missing, in the
 * engine's words, and the quickest ways to fix it. Adding a piece comes first; the sample
 * wardrobe is offered while it is not loaded; and when pieces are in the laundry, the wardrobe
 * is the first stop, because marking one as clean may be all it takes.
 */
export function MissingPieces({ garments, diagnosis }: MissingPiecesProps) {
  const router = useRouter();
  const addPiece = useAddPiece();
  const sample = useSampleWardrobe();
  const help = emptyWardrobeHelp(garments);

  const add: EmptyStateAction = {
    label: help.isEmpty ? 'Add my first piece' : 'Add a piece',
    icon: 'add',
    onPress: addPiece,
    testID: 'today-add-piece',
  };
  const samples: EmptyStateAction = {
    label: 'Try the sample wardrobe',
    onPress: sample.load,
    testID: 'today-load-samples',
  };
  const wardrobe: EmptyStateAction = {
    label: 'Open the wardrobe',
    onPress: () => router.push(routes.wardrobe('pieces')),
    testID: 'today-open-wardrobe',
  };

  const missing = diagnosis.missing.map(asSentence).filter((sentence) => sentence.length > 0);
  // The engine can make an outfit in principle, but found none for this day and occasion.
  const body =
    missing.length > 0
      ? missing.join(' ')
      : 'Nothing fits this occasion yet. Try another one above, or add a piece.';

  const fromLaundry = help.laundryCount > 0;

  return (
    <Card padding="none" testID="today-missing">
      <EmptyState
        compact
        icon="shirt-outline"
        title={help.isEmpty ? 'Your wardrobe is empty' : 'Not enough for an outfit yet'}
        body={body}
        action={fromLaundry ? wardrobe : add}
        secondaryAction={fromLaundry ? add : help.canLoadSamples ? samples : undefined}
        testID="today-missing-state"
      />
    </Card>
  );
}
