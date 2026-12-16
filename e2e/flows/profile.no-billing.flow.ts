/**
 * The profile screens in a build where purchases are switched off. Wherever a plan is shown the
 * screens must say that nothing can be bought here, not that it is free of charge.
 */
import { assert, check, defineFlow, expectText, seed } from '../lib';

const MORNING = '2026-12-15T08:30:00';
const TODAY = '2026-12-15';

export default defineFlow({
  name: 'profile-no-billing',
  description: 'The plan on the profile and in settings when purchases are off',
  build: 'no-billing',
  checks: [
    check('the plan card and the about section say purchases are not available', async (t) => {
      const app = await t.open({
        seed: await seed('atLimit', { today: TODAY }),
        path: '/profile',
        now: MORNING,
      });
      await expectText(app.page.getByTestId('profile-plan-name'), 'Free plan');
      await expectText(
        app.page.getByTestId('profile-billing-note'),
        'Purchases are not available in this build.',
      );
      await app.shot('profile-no-billing');
      await app.goto('/settings');
      await app.page.getByTestId('settings-about').scrollIntoViewIfNeeded();
      await expectText(app.page.getByTestId('settings-billing'), 'Purchases are off');
      await expectText(
        app.page.getByTestId('settings-billing'),
        'Purchases are not available in this build.',
      );
      await app.shot('settings-no-billing');
      assert.deepEqual(app.diagnostics.consoleWarnings, []);
    }),
  ],
});
