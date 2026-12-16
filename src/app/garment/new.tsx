import { useRouteParams } from '@/features/common';
import { AddGarmentScreen } from '@/features/garment';

/** The add flow. `?source=camera|library|manual` skips the choice of where the piece comes from. */
export default function GarmentNewRoute() {
  const { source } = useRouteParams('garmentNew');
  return <AddGarmentScreen source={source} />;
}
