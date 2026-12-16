import { useRouteParams } from '@/features/common';
import { WardrobeScreen } from '@/features/wardrobe';

/** The wardrobe tab. `?tab=outfits` opens the saved outfits; anything else opens the pieces. */
export default function WardrobeRoute() {
  const { tab } = useRouteParams('wardrobe');
  return <WardrobeScreen tab={tab ?? 'pieces'} />;
}
