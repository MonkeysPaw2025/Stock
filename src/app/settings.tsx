import { useRouteParams } from '@/features/common';
import { SettingsScreen } from '@/features/settings';

/** Settings. `?section=weather|reminder|ai|data` opens with that section at the top. */
export default function SettingsRoute() {
  const { section } = useRouteParams('settings');
  // A link to another section is a new visit: start it at that section.
  return <SettingsScreen key={section ?? 'top'} initialSection={section} />;
}
