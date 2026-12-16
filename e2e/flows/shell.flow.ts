/**
 * The shell: what has to hold before any single screen matters. The app boots in each basic
 * state, the five tabs are there and switch, both themes take effect, the developer gallery is
 * served, and the app finds its server.
 */
import {
  LOOKS,
  assert,
  check,
  defineFlow,
  dismissWithEscape,
  eventually,
  expectCount,
  expectHidden,
  expectPath,
  expectScheme,
  expectVisible,
  seed,
} from '../lib';

const TABS = [
  { testID: 'tab-today', path: '/' },
  { testID: 'tab-wardrobe', path: '/wardrobe' },
  { testID: 'tab-stylist', path: '/stylist' },
  { testID: 'tab-planner', path: '/planner' },
  { testID: 'tab-profile', path: '/profile' },
] as const;

export default defineFlow({
  name: 'shell',
  description: 'The app boots, routes and themes itself, and finds its server',
  checks: [
    check('a fresh profile lands on onboarding', async (t) => {
      const app = await t.open();
      await expectPath(app.page, '/onboarding');
      await expectCount(app.page.locator('[data-testid^="tab-"]'), 0);
      assert.equal(await app.stored('profile'), null, 'a first launch has stored nothing yet');
      await app.shot('onboarding');

      await t.step('a deep link into the app leads to onboarding too', async () => {
        await app.goto('/wardrobe');
        await expectPath(app.page, '/onboarding');
      });
    }),

    check('a seeded profile gets five tabs that switch', async (t) => {
      const sample = await seed('sample');
      const app = await t.open({ seed: sample });
      await expectPath(app.page, '/');
      await expectCount(app.page.locator('[data-testid^="tab-"]'), TABS.length);

      for (const tab of TABS) {
        await t.step(`open ${tab.testID}`, async () => {
          const button = app.page.getByTestId(tab.testID);
          await button.click();
          await expectPath(app.page, tab.path);
          await eventually(
            () => button.getAttribute('aria-selected'),
            (selected) => selected === 'true',
            (selected) =>
              `expected ${tab.testID} to be the selected tab, and aria-selected was ${String(selected)}`,
          );
        });
      }
      await app.shot('tabs');

      await t.step('the seed is what the app holds', async () => {
        const wardrobe = await app.stored('wardrobe');
        assert.equal(wardrobe?.garments.length, sample.wardrobe.garments.length);
        assert.equal(wardrobe?.outfits.length, sample.wardrobe.outfits.length);
        assert.equal(wardrobe?.plans.length, sample.wardrobe.plans.length);
      });

      await t.step('the seeded location is used for the forecast', async () => {
        const requests = await eventually(
          () => app.weather.requests.filter((request) => request.kind === 'forecast'),
          (found) => found.length > 0,
          () => 'expected the app to ask for a forecast, and it did not',
        );
        assert.match(requests[0]?.url ?? '', /latitude=38\.72&longitude=-9\.14/);
      });

      await t.step('the tabs are still there after a reload', async () => {
        await app.goto('/planner');
        await expectPath(app.page, '/planner');
        // The tab bar's own tabs: a screen may hold a segmented control, which is a tab list too.
        await expectCount(app.page.locator('[data-testid^="tab-"]'), TABS.length);
      });

      await t.step('onboarding is closed once it is done', async () => {
        await app.goto('/onboarding');
        await expectPath(app.page, '/');
      });
    }),

    check('dark mode is dark', async (t) => {
      await t.step('the light theme is light', async () => {
        const app = await t.open({ seed: await seed('sample'), scheme: 'light' });
        await expectScheme(app.page, 'light');
        await app.shot('light');
      });
      await t.step('the app follows a dark device', async () => {
        const app = await t.open({ seed: await seed('sample'), scheme: 'dark' });
        await expectScheme(app.page, 'dark');
        await app.shot('dark-device');
      });
      await t.step('the theme setting wins over the device', async () => {
        const dark = await t.open({ seed: await seed('sample', { theme: 'dark' }), scheme: 'light' });
        await expectScheme(dark.page, 'dark');
        await dark.shot('dark-setting');
        const light = await t.open({ seed: await seed('sample', { theme: 'light' }), scheme: 'dark' });
        await expectScheme(light.page, 'light');
      });
      await t.step('onboarding is dark on a dark device', async () => {
        const app = await t.open({ scheme: 'dark' });
        await expectPath(app.page, '/onboarding');
        await expectScheme(app.page, 'dark');
      });
    }),

    check('the developer gallery renders', async (t) => {
      for (const look of LOOKS) {
        await t.step(`${look.viewport}, ${look.scheme}`, async () => {
          const app = await t.open({ ...look, seed: await seed('sample'), path: '/dev-gallery' });
          await expectPath(app.page, '/dev-gallery');
          await expectVisible(app.page.getByTestId('dev-gallery'));
          await expectVisible(app.page.getByTestId('gallery-button-primary'));
          await expectScheme(app.page, look.scheme);
          await app.shot('gallery');
          await app.close();
        });
      }

      await t.step('a sheet opens and closes with Escape', async () => {
        const app = await t.open({ seed: await seed('sample'), path: '/dev-gallery' });
        await app.page.getByTestId('gallery-open-sheet').click();
        const sheet = app.page.getByTestId('gallery-sheet');
        await expectVisible(sheet);
        await app.shot('gallery-sheet');
        await dismissWithEscape(app.page, sheet);
        await expectHidden(sheet);
      });
    }),

    check('the stub server answers health and the app reaches it', async (t) => {
      await t.step('health over plain HTTP', async () => {
        const response = await fetch(`${t.stub.url}/health`);
        assert.equal(response.status, 200);
        assert.deepEqual(await response.json(), { ok: true, aiConfigured: true, version: 'stub' });
      });

      await t.step('the app checks health on launch', async () => {
        assert.equal(t.apiUrl, t.stub.url, 'the default build talks to the stub server');
        const app = await t.open({ seed: await seed('pro') });
        const calls = await eventually(
          () => t.stub.callsTo('health').filter((call) => call.status !== null),
          (found) => found.length > 0,
          () => 'expected the app to call /health on launch, and no call arrived',
        );
        assert.equal(calls[0]?.status, 200);
        assert.equal(calls[0]?.method, 'GET');
        // Reading the answer from the page proves the browser accepted it across origins.
        const seen = await app.page.evaluate(
          (url) =>
            fetch(`${url}/health`).then((response) => response.json() as Promise<{ aiConfigured: boolean }>),
          t.stub.url,
        );
        assert.equal(seen.aiConfigured, true);
      });
    }),
  ],
});
