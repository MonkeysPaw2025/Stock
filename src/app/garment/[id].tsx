import { useRouteParams } from '@/features/common';
import { GarmentDetailScreen } from '@/features/garment';

/** A piece's page. An id that is missing or unknown gets the screen's own "not here" state. */
export default function GarmentRoute() {
  const { id } = useRouteParams('garment');
  // Keyed by the id: opening another piece from here starts clean rather than in the last one's edit mode.
  return <GarmentDetailScreen key={id ?? 'none'} id={id} />;
}
