/**
 * The shell in a build that was made without a server: the app is local-first, so it has to boot
 * and route exactly the same, and must not try to reach one.
 */
import { assert, check, defineFlow, eventually, expectCount, expectPath, seed } from '../lib';

export default defineFlow({
  name: 'shell-no-server',
  description: 'A build with no server configured boots and stays on the device',
  build: 'no-server',
  checks: [
    check('a build without a server boots and calls no server', async (t) => {
      assert.equal(t.env.EXPO_PUBLIC_API_URL, '');
      assert.equal(t.apiUrl, null);

      const app = await t.open({ seed: await seed('pro') });
      await expectPath(app.page, '/');
      await expectCount(app.page.locator('[data-testid^="tab-"]'), 5);
      // The forecast request is made by the same launch code that would check the server.
      await eventually(
        () => app.weather.requests.length,
        (count) => count > 0,
        () => 'expected the app to ask for a forecast',
      );
      await app.page.getByTestId('tab-wardrobe').click();
      await expectPath(app.page, '/wardrobe');
      assert.equal(t.stub.calls.length, 0, 'the app must not call a server it was not built with');
      await app.shot('no-server');
    }),

    check('a fresh profile lands on onboarding without a server too', async (t) => {
      const app = await t.open();
      await expectPath(app.page, '/onboarding');
      assert.equal(t.stub.calls.length, 0);
    }),
  ],
});
