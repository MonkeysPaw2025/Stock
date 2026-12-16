/**
 * The profile screens in a build made without an AI server. Nothing may be offered that the
 * build cannot do: Pro does not promise AI, the photo path explains instead of asking for a
 * photo, there is no consent to give, and no server is ever called. Everything the device does
 * (the profile, insights, the colour quiz, backups) works as in any other build.
 */
import {
  assert,
  check,
  defineFlow,
  expectCount,
  expectDisabled,
  expectHidden,
  expectPath,
  expectText,
  expectVisible,
  eventually,
  seed,
} from '../lib';
import type { Locator, Page } from '../lib';

const MORNING = '2026-12-15T08:30:00';
const TODAY = '2026-12-15';

/** Matches text whatever its case: labels set in capitals read back in capitals. */
const anyCase = (text: string): RegExp => new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');

async function expectChecked(locator: Locator, checked = true): Promise<void> {
  await eventually(
    () => locator.first().getAttribute('aria-checked'),
    (value) => value === String(checked),
    (last) =>
      `expected ${String(locator)} to have aria-checked=${String(checked)}, and it was ${String(last)}`,
  );
}

async function answer(page: Page, option: string): Promise<void> {
  await page.getByTestId(`color-quiz-option-${option}`).click();
  await page.getByTestId('color-quiz-next').click();
}

export default defineFlow({
  name: 'profile-no-server',
  description: 'Profile, colour analysis and settings in a build without an AI server',
  build: 'no-server',
  checks: [
    check('Pro on the profile promises pieces, not AI', async (t) => {
      assert.equal(t.apiUrl, null);
      const app = await t.open({ seed: await seed('pro', { today: TODAY }), path: '/profile', now: MORNING });
      await expectText(app.page.getByTestId('profile-plan-name'), 'Pro');
      await expectText(app.page.getByTestId('profile-plan-detail'), 'No limit on the pieces you add.');
      const detail = await app.page.getByTestId('profile-plan-detail').innerText();
      assert.ok(!/AI/.test(detail), `the plan must not mention AI here, and it said "${detail}"`);
      await app.shot('profile-pro-no-server');
      assert.deepEqual(app.diagnostics.consoleWarnings, []);
      assert.equal(t.stub.calls.length, 0);
    }),

    check(
      'the photo path explains that this build has no AI, and the quiz gives a season all the same',
      async (t) => {
        const app = await t.open({
          seed: await seed('pro', { today: TODAY }),
          path: '/color-analysis',
          now: MORNING,
        });
        const { page } = app;

        await t.step('the overview says so on the selfie card', async () => {
          await expectText(page.getByTestId('color-start-photo-status'), 'AI is not part of this build');
          await app.shot('color-intro-no-server');
          await page.getByTestId('color-start-photo').click();
        });

        await t.step('no photo is asked for, even from a Pro user who agreed', async () => {
          await expectText(page.getByTestId('color-ai-notice-title'), 'AI is not part of this build');
          await expectCount(page.getByTestId('color-photo'), 0);
          await expectCount(page.getByTestId('color-photo-add'), 0);
          await expectCount(page.getByTestId('color-photo-privacy'), 0);
          await app.shot('color-photo-no-server');
        });

        await t.step('the fix leads to the settings, which explain the build', async () => {
          await page.getByTestId('color-ai-notice-fix').click();
          await expectPath(page, '/settings');
          assert.match(page.url(), /section=ai/);
          await expectText(page.getByTestId('settings-server-state'), anyCase('Not part of this build'));
          await page.goBack();
          await expectPath(page, '/color-analysis');
        });

        await t.step('the quiz works and its result is saved', async () => {
          await page.getByTestId('color-use-quiz').click();
          for (const option of ['black', 'black_brown', 'deep', 'blue_purple', 'silver', 'deepens']) {
            await answer(page, option);
          }
          await expectText(page.getByTestId('color-result-season'), 'Deep Winter');
          await expectText(
            page.getByTestId('color-result-source'),
            'Worked out on this device from your answers',
          );
          await page.getByTestId('color-save').click();
          const stored = await app.waitForStored('profile', (value) => value.profile.colorProfile !== null);
          assert.equal(stored.profile.colorProfile?.season, 'deep_winter');
          assert.equal(stored.profile.colorProfile?.source, 'quiz');
        });
        assert.deepEqual(app.diagnostics.consoleWarnings, []);
        assert.equal(t.stub.calls.length, 0, 'a build without a server calls no server');
      },
    ),

    check('settings say there is no server, offer no check and no consent, and the rest works', async (t) => {
      const app = await t.open({
        seed: await seed('sample', { today: TODAY }),
        path: '/settings?section=ai',
        now: MORNING,
      });
      const { page } = app;

      await t.step('the server section explains the build instead of offering switches', async () => {
        await expectText(page.getByTestId('settings-server-state'), anyCase('Not part of this build'));
        await expectText(page.getByTestId('settings-server-message'), 'built without an AI server');
        await expectText(page.getByTestId('settings-server-message'), 'Everything else works on this device');
        await expectCount(page.getByTestId('settings-server-check'), 0);
        await expectCount(page.getByTestId('settings-server-host'), 0);
        await expectCount(page.getByTestId('settings-ai-plan'), 0);
        await expectDisabled(page.getByTestId('settings-consent-toggle'));
        await expectChecked(page.getByTestId('settings-consent-toggle'), false);
        await expectText(page.getByTestId('settings-consent-toggle'), 'Nothing can be sent from this build');
        await expectCount(page.getByTestId('settings-consent-details'), 0);
        await app.shot('settings-ai-no-server');
      });

      await t.step('a consent given elsewhere does not turn the switch on here', async () => {
        const agreed = await t.open({
          seed: await seed('pro', { today: TODAY }),
          path: '/settings?section=ai',
          now: MORNING,
        });
        await expectChecked(agreed.page.getByTestId('settings-consent-toggle'), false);
        await expectDisabled(agreed.page.getByTestId('settings-consent-toggle'));
        await agreed.close();
      });

      await t.step('the device-side settings work as ever', async () => {
        await page.getByTestId('settings-data').scrollIntoViewIfNeeded();
        await page.getByTestId('settings-sample-remove').click();
        await page.getByTestId('confirm-dialog-confirm').click();
        await app.waitForStored('wardrobe', (value) => value.garments.length === 0);
        await expectVisible(page.getByTestId('settings-sample-load'));
        await expectHidden(page.getByTestId('settings-import-error'));
      });
      assert.deepEqual(app.diagnostics.consoleWarnings, []);
      assert.equal(t.stub.calls.length, 0);
    }),
  ],
});
