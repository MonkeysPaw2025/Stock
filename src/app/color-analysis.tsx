import { ColorAnalysisScreen } from '@/features/color';
import { useRouteParams } from '@/features/common';

/** Colour analysis. `?mode=quiz` or `?mode=photo` opens that path directly. */
export default function ColorAnalysisRoute() {
  const { mode } = useRouteParams('colorAnalysis');
  // A different mode is a different visit: start it afresh rather than carry the last one's state.
  return <ColorAnalysisScreen key={mode ?? 'home'} initialMode={mode} />;
}
