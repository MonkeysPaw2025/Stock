import { useRouteParams } from '@/features/common';
import { OutfitDetailScreen } from '@/features/outfits';

export default function OutfitDetailRoute() {
  const { id } = useRouteParams('outfit');
  // A different outfit is a different page: nothing typed for one may leak into another.
  return <OutfitDetailScreen key={id ?? 'none'} id={id} />;
}
