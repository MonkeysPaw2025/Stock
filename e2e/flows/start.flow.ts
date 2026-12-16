/**
 * The start of the product, against a build that has an AI server: onboarding from a fresh
 * install to the app, the Today screen in each state it leads with, the AI stylist's take in
 * each of its states, and the paywall with its stub billing.
 *
 * Companions for the other builds: `start.no-server.flow.ts`, `start.no-billing.flow.ts` and
 * `start.open-ai.flow.ts`. `npm run e2e -- start` runs all four.
 */
import {
  LOOKS,
  assert,
  check,
  defineFlow,
  dismissWithEscape,
  eventually,
  expectCount,
  expectDisabled,
  expectHidden,
  expectPath,
  expectScheme,
  expectText,
  expectVisible,
  seed,
} from '../lib';
import type { AppHandle, Locator, Page } from '../lib';

/** A Tuesday morning. Tuesday is a work day in the default week. */
const MORNING = '2026-12-15T08:30:00';
const TODAY = '2026-12-15';

/** Waits until a radio, checkbox or switch reads as checked (or not). */
async function expectChecked(locator: Locator, checked = true): Promise<void> {
  await eventually(
    () => locator.first().getAttribute('aria-checked'),
    (value) => value === String(checked),
    (last) =>
      `expected ${String(locator)} to have aria-checked=${String(checked)}, and it was ${String(last)}`,
  );
}

/** Waits until the element's text no longer matches the pattern (or has never matched it). */
async function expectLacks(locator: Locator, pattern: RegExp): Promise<void> {
  await eventually(
    async () => (await locator.first().innerText({ timeout: 1000 })).replace(/\s+/g, ' '),
    (text) => !pattern.test(text),
    (last) =>
      `expected ${String(locator)} not to match ${String(pattern)}, and its text was "${String(last).slice(0, 200)}"`,
  );
}

/**
 * Nothing with a test id runs off the side of the window, apart from what sits in a strip that
 * scrolls sideways by design (the occasion chips).
 */
async function expectNoSidewaysOverflow(page: Page): Promise<void> {
  const offenders = await page.evaluate(() => {
    const width = window.innerWidth;
    const found: string[] = [];
    for (const element of Array.from(document.querySelectorAll('[data-testid]'))) {
      const rect = element.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      if (rect.left >= -1 && rect.right <= width + 1) continue;
      let parent = element.parentElement;
      let inScroller = false;
      while (parent !== null) {
        const overflow = getComputedStyle(parent).overflowX;
        if (overflow === 'auto' || overflow === 'scroll') {
          inScroller = true;
          break;
        }
        parent = parent.parentElement;
      }
      if (!inScroller)
        found.push(
          `${element.getAttribute('data-testid') ?? '?'} (${Math.round(rect.left)} to ${Math.round(rect.right)})`,
        );
    }
    return found;
  });
  assert.deepEqual(
    offenders,
    [],
    `these run off the side of a ${String(page.viewportSize()?.width)}px window`,
  );
}

/** The text of the pick cards on screen, top to bottom. */
async function pickTexts(page: Page): Promise<string[]> {
  return page.getByTestId(/^today-pick-\d+$/).allInnerTexts();
}

/** From the welcome to the given step, taking the defaults on the way. */
async function walkTo(
  app: AppHandle,
  step: 'presentation' | 'style' | 'week' | 'weather' | 'wardrobe',
): Promise<void> {
  const order = ['presentation', 'style', 'week', 'weather', 'wardrobe'] as const;
  await app.page.getByTestId('onboarding-start').click();
  for (const current of order) {
    await expectVisible(app.page.getByTestId(`onboarding-step-${current}`));
    if (current === step) return;
    await app.page.getByTestId('onboarding-continue').click();
  }
}

export default defineFlow({
  name: 'start-server',
  description: 'Onboarding, Today and the paywall in a build with an AI server',
  checks: [
    // -----------------------------------------------------------------------------------------
    // Onboarding
    // -----------------------------------------------------------------------------------------

    check('onboarding stores each answer as it is given and opens the app', async (t) => {
      const app = await t.open({ locale: 'en-GB' });
      const page = app.page;

      await t.step('the welcome says what the app does and asks nothing', async () => {
        await expectPath(page, '/onboarding');
        await expectText(page.getByTestId('onboarding-welcome-title'), 'Take stock.');
        await expectVisible(page.getByTestId('onboarding-skip'));
        assert.equal(await app.stored('profile'), null, 'nothing is stored before the first answer');
        await app.shot('welcome');
      });

      await t.step('step 1: how you dress', async () => {
        await page.getByTestId('onboarding-start').click();
        await expectText(page.getByTestId('onboarding-progress-label'), 'Step 1 of 5');
        await expectChecked(page.getByTestId('onboarding-presentation-both'));
        await page.getByTestId('onboarding-presentation-womenswear').click();
        await expectChecked(page.getByTestId('onboarding-presentation-womenswear'));
        await app.waitForStored('profile', (stored) => stored.profile.presentation === 'womenswear');
        await app.shot('presentation');
      });

      await t.step('step 2: style words stop at four, goals are free', async () => {
        await page.getByTestId('onboarding-continue').click();
        await expectText(page.getByTestId('onboarding-progress-label'), 'Step 2 of 5');
        for (const vibe of ['minimal', 'classic', 'preppy', 'workwear']) {
          await page.getByTestId(`onboarding-vibe-${vibe}`).click();
        }
        await expectText(page.getByTestId('onboarding-vibes-count'), '4 of 4 picked');
        await expectDisabled(page.getByTestId('onboarding-vibe-edgy'));
        await page.getByTestId('onboarding-goal-save_time').click();
        const stored = await app.waitForStored('profile', (value) => value.profile.goals.length === 1);
        assert.deepEqual(stored.profile.vibes, ['minimal', 'classic', 'preppy', 'workwear']);
        assert.deepEqual(stored.profile.goals, ['save_time']);
        await app.shot('style');
      });

      await t.step('back keeps the earlier answer', async () => {
        await page.getByTestId('onboarding-back').click();
        await expectVisible(page.getByTestId('onboarding-step-presentation'));
        await expectChecked(page.getByTestId('onboarding-presentation-womenswear'));
        await page.getByTestId('onboarding-continue').click();
        await expectChecked(page.getByTestId('onboarding-vibe-preppy'));
      });

      await t.step('step 3: a ready-made week is selected, and one day can be changed', async () => {
        await page.getByTestId('onboarding-continue').click();
        await expectText(page.getByTestId('onboarding-progress-label'), 'Step 3 of 5');
        await expectChecked(page.getByTestId('onboarding-week-preset-office'));
        await expectText(page.getByTestId('onboarding-week-day-1'), 'Work');

        await page.getByTestId('onboarding-week-preset-hybrid').click();
        await expectText(page.getByTestId('onboarding-week-day-1'), 'Everyday');
        await expectText(page.getByTestId('onboarding-week-day-2'), 'Work');

        await page.getByTestId('onboarding-week-day-5').click();
        const sheet = page.getByTestId('onboarding-week-sheet');
        await expectVisible(sheet);
        await expectText(sheet, 'Fridays');
        await app.shot('week-sheet');
        await page.getByTestId('onboarding-week-occasion-smart_casual').click();
        await expectHidden(sheet);
        await expectText(page.getByTestId('onboarding-week-day-5'), 'Smart casual');
        await expectText(page.getByTestId('onboarding-week-summary'), 'Your own week');
        await expectChecked(page.getByTestId('onboarding-week-preset-hybrid'), false);

        const stored = await app.waitForStored(
          'profile',
          (value) => value.profile.weekdayOccasions[5] === 'smart_casual',
        );
        // Sunday first.
        assert.deepEqual(stored.profile.weekdayOccasions, [
          'everyday',
          'everyday',
          'work',
          'work',
          'work',
          'smart_casual',
          'everyday',
        ]);
        await app.shot('week');
      });

      await t.step('step 4: a place found by search turns the weather on', async () => {
        await page.getByTestId('onboarding-continue').click();
        await expectText(page.getByTestId('onboarding-progress-label'), 'Step 4 of 5');
        await expectChecked(page.getByTestId('onboarding-weather-off'));
        await expectCount(page.getByTestId('onboarding-weather-preview'), 0);

        await page.getByTestId('onboarding-weather-manual').click();
        await expectText(
          page.getByTestId('onboarding-place-hint'),
          'Weather stays off until a place is picked',
        );
        await page.getByTestId('onboarding-place-search').fill('Lis');
        await expectVisible(page.getByTestId('onboarding-place-results'));
        await app.shot('weather-search');
        await page.getByTestId('onboarding-place-result-0').click();
        await expectText(page.getByTestId('onboarding-place-chosen'), 'Lisbon');

        const stored = await app.waitForStored(
          'profile',
          (value) => value.settings.location.mode === 'manual',
        );
        assert.match(stored.settings.location.name ?? '', /^Lisbon/);
        assert.equal(typeof stored.settings.location.latitude, 'number');

        // The forecast for the place confirms the choice. A British device starts in Celsius.
        await expectText(page.getByTestId('onboarding-weather-preview-temperature'), '18°');
        await expectVisible(page.getByTestId('onboarding-units'));
        assert.equal(stored.settings.units, 'metric');
        await page.getByTestId('onboarding-units-imperial').click();
        await expectText(page.getByTestId('onboarding-weather-preview-temperature'), '64°');
        await app.waitForStored('profile', (value) => value.settings.units === 'imperial');
        await page.getByTestId('onboarding-units-metric').click();
        await app.waitForStored('profile', (value) => value.settings.units === 'metric');
        await app.shot('weather');
      });

      await t.step('leaving half-way loses nothing', async () => {
        await app.goto('/');
        await expectPath(page, '/onboarding');
        await expectVisible(page.getByTestId('onboarding-welcome'));
        await page.getByTestId('onboarding-start').click();
        await expectChecked(page.getByTestId('onboarding-presentation-womenswear'));
        await page.getByTestId('onboarding-continue').click();
        await expectChecked(page.getByTestId('onboarding-vibe-minimal'));
        await page.getByTestId('onboarding-continue').click();
        await expectText(page.getByTestId('onboarding-week-day-5'), 'Smart casual');
        await page.getByTestId('onboarding-continue').click();
        await expectChecked(page.getByTestId('onboarding-weather-manual'));
        await expectText(page.getByTestId('onboarding-place-chosen'), 'Lisbon');
      });

      await t.step('step 5: consent is offered, off, and finishing opens the app', async () => {
        await page.getByTestId('onboarding-continue').click();
        await expectText(page.getByTestId('onboarding-progress-label'), 'Step 5 of 5');
        await expectChecked(page.getByTestId('onboarding-start-add'));
        await expectChecked(page.getByTestId('onboarding-consent-toggle'), false);
        await expectText(page.getByTestId('onboarding-finish'), 'Add my first piece');
        await app.shot('wardrobe');

        await page.getByTestId('onboarding-start-later').click();
        await expectText(page.getByTestId('onboarding-finish'), 'Open Stock');
        await page.getByTestId('onboarding-finish').click();
        await expectPath(page, '/');
        await expectVisible(page.getByTestId('today-screen'));
        await expectCount(page.locator('[data-testid^="tab-"]'), 5);

        const stored = await app.waitForStored('profile', (value) => value.onboardingCompleted);
        assert.equal(stored.settings.aiConsent, false, 'consent stays off unless the user turns it on');
        assert.equal(stored.isPro, false);
        assert.equal(stored.profile.presentation, 'womenswear');
      });

      await t.step('the answers shape Today: the chosen place, and nothing to wear yet', async () => {
        await expectText(page.getByTestId('today-weather'), 'Lisbon');
        await expectText(page.getByTestId('today-missing'), 'Your wardrobe is empty');
        assert.equal(t.stub.callsTo('generateOutfits').length, 0);
        await app.shot('today-after-onboarding');
      });
    }),

    check('onboarding can be skipped from the welcome and from any step', async (t) => {
      await t.step('from the welcome', async () => {
        const app = await t.open({ locale: 'en-GB' });
        await app.page.getByTestId('onboarding-skip').click();
        await expectPath(app.page, '/');
        await expectVisible(app.page.getByTestId('today-missing'));
        const stored = await app.waitForStored('profile', (value) => value.onboardingCompleted);
        assert.equal(stored.settings.aiConsent, false);
        assert.equal(stored.settings.location.mode, 'off');
        assert.equal(stored.settings.units, 'metric');
        await expectVisible(app.page.getByTestId('today-weather-off'));
        await app.close();
      });

      await t.step('from a step, keeping what was answered', async () => {
        const app = await t.open();
        await walkTo(app, 'style');
        await app.page.getByTestId('onboarding-vibe-sporty').click();
        await app.page.getByTestId('onboarding-skip').click();
        await expectPath(app.page, '/');
        const stored = await app.waitForStored('profile', (value) => value.onboardingCompleted);
        assert.deepEqual(stored.profile.vibes, ['sporty']);
        // An American device starts in Fahrenheit without being asked.
        assert.equal(stored.settings.units, 'imperial');
      });
    }),

    check('"add my first piece" ends in the add flow', async (t) => {
      const app = await t.open();
      await walkTo(app, 'wardrobe');
      await expectText(app.page.getByTestId('onboarding-finish'), 'Add my first piece');
      await app.page.getByTestId('onboarding-finish').click();
      await expectPath(app.page, '/garment/new');
      const stored = await app.waitForStored('profile', (value) => value.onboardingCompleted);
      assert.equal(stored.onboardingCompleted, true);
    }),

    check('the sample wardrobe can be loaded at the end of onboarding', async (t) => {
      const app = await t.open();
      await walkTo(app, 'wardrobe');
      await app.page.getByTestId('onboarding-start-sample').click();
      await expectText(app.page.getByTestId('onboarding-finish'), 'Try the sample wardrobe');
      await app.page.getByTestId('onboarding-finish').click();
      await expectPath(app.page, '/');
      await expectVisible(app.page.getByTestId('today-pick-0'));
      const wardrobe = await app.waitForStored('wardrobe', (value) => value.garments.length > 0);
      assert.equal(wardrobe.garments.length, 32);
      assert.ok(wardrobe.garments.every((garment) => garment.source === 'demo'));
      await app.shot('today-with-samples');
    }),

    check('the consent choice in onboarding is plain, off by default and can be reviewed', async (t) => {
      const app = await t.open();
      const page = app.page;
      await walkTo(app, 'wardrobe');
      const toggle = page.getByTestId('onboarding-consent-toggle');
      await expectChecked(toggle, false);
      await expectText(page.getByTestId('onboarding-consent'), 'Off unless you turn it on');
      await expectText(page.getByTestId('onboarding-consent-pro'), 'AI features come with Pro');

      await t.step('what is sent can be read before deciding', async () => {
        await page.getByTestId('onboarding-consent-details').click();
        const sheet = page.getByTestId('ai-consent-sheet');
        await expectVisible(sheet);
        await expectText(sheet, 'What stays on this device');
        await app.shot('consent-sheet');
        await dismissWithEscape(page, sheet);
        await expectHidden(sheet);
        await expectChecked(toggle, false);
      });

      await t.step('turning it on stores it, and it can be turned off again', async () => {
        await toggle.click();
        await expectChecked(toggle);
        await app.waitForStored('profile', (value) => value.settings.aiConsent === true);
        await toggle.click();
        await app.waitForStored('profile', (value) => value.settings.aiConsent === false);
        await toggle.click();
        await app.waitForStored('profile', (value) => value.settings.aiConsent === true);
      });

      await page.getByTestId('onboarding-start-later').click();
      await page.getByTestId('onboarding-finish').click();
      await expectPath(page, '/');
      const stored = await app.waitForStored('profile', (value) => value.onboardingCompleted);
      assert.equal(stored.settings.aiConsent, true);
      assert.equal(
        t.stub.calls.filter((call) => call.route !== 'health').length,
        0,
        'agreeing sends nothing by itself',
      );
    }),

    check(
      'the weather step handles the device location, a refusal, an empty search and a failed one',
      async (t) => {
        await t.step('location allowed: the forecast appears', async () => {
          const app = await t.open({ geolocation: { latitude: 59.91, longitude: 10.75 } });
          await walkTo(app, 'weather');
          await app.page.getByTestId('onboarding-weather-device').click();
          await expectVisible(app.page.getByTestId('onboarding-weather-preview-temperature'));
          const stored = await app.waitForStored(
            'profile',
            (value) => value.settings.location.mode === 'device',
          );
          assert.equal(stored.settings.location.name, null);
          const forecast = app.weather.requests.find((request) => request.kind === 'forecast');
          assert.match(forecast?.url ?? '', /latitude=59\.91&longitude=10\.75/);
          await app.close();
        });

        await t.step('location refused: the reason and a way on', async () => {
          const app = await t.open();
          const page = app.page;
          await walkTo(app, 'weather');
          await page.getByTestId('onboarding-weather-device').click();
          await expectVisible(page.getByTestId('onboarding-weather-preview-error'));
          await app.shot('location-refused');

          // Choosing a place instead leaves the refusal behind: weather is off until one is picked.
          await page.getByTestId('onboarding-weather-manual').click();
          await expectCount(page.getByTestId('onboarding-weather-preview-error'), 0);
          await app.waitForStored('profile', (value) => value.settings.location.mode === 'off');

          await page.getByTestId('onboarding-place-search').fill('Zzzzq');
          await expectText(page.getByTestId('onboarding-place-empty'), 'Nothing found for "Zzzzq"');
          await page.getByTestId('onboarding-place-search').fill('B');
          await expectVisible(page.getByTestId('onboarding-place-hint'));
          await page.getByTestId('onboarding-place-search').fill('Berg');
          await expectText(page.getByTestId('onboarding-place-result-0'), 'Bergen');
          await page.getByTestId('onboarding-place-result-0').click();
          await expectText(page.getByTestId('onboarding-place-chosen'), 'Bergen');

          // "No weather" keeps the place for later; choosing a place again brings it back.
          await page.getByTestId('onboarding-weather-off').click();
          await app.waitForStored('profile', (value) => value.settings.location.mode === 'off');
          await expectCount(page.getByTestId('onboarding-weather-preview'), 0);
          await page.getByTestId('onboarding-weather-manual').click();
          await expectText(page.getByTestId('onboarding-place-chosen'), 'Bergen');
          await app.waitForStored('profile', (value) => value.settings.location.mode === 'manual');
          await app.close();
        });

        await t.step('search unavailable: the query is kept and can be tried again', async () => {
          const app = await t.open({ weather: 'failure' });
          app.diagnostics.ignore(/open-meteo/);
          app.diagnostics.ignore(/Failed to load resource/);
          const page = app.page;
          await walkTo(app, 'weather');
          await page.getByTestId('onboarding-weather-manual').click();
          await page.getByTestId('onboarding-place-search').fill('Oslo');
          await expectText(page.getByTestId('onboarding-place-error'), 'Place search is not available');
          await app.shot('search-failed');
          app.weather.set('mild');
          await page.getByTestId('onboarding-place-retry').click();
          await expectText(page.getByTestId('onboarding-place-result-0'), 'Oslo');
          assert.equal(await page.getByTestId('onboarding-place-search').inputValue(), 'Oslo');
        });
      },
    ),

    // -----------------------------------------------------------------------------------------
    // Today
    // -----------------------------------------------------------------------------------------

    check('Today answers what to wear: date, weather, plan and three scored picks', async (t) => {
      const app = await t.open({ seed: await seed('sample', { today: TODAY }), now: MORNING });
      const page = app.page;

      await expectText(page.getByTestId('today-date'), /tuesday 15 december/i);
      await expectText(page.getByTestId('today-greeting'), 'Good morning, Sam');
      await expectText(page.getByTestId('today-weather-temperature'), '18°');
      await expectText(page.getByTestId('today-weather'), 'Lisbon');

      await t.step('the day starts from the usual week: Tuesday is a work day', async () => {
        await expectChecked(page.getByTestId('today-occasion-work'));
        await expectText(page.getByTestId('today-picks'), "Today's picks");
        await expectText(page.getByTestId('today-picks'), 'For work, mild');
      });

      await t.step('three picks, each with a score, a reason and its actions', async () => {
        await expectCount(page.getByTestId(/^today-pick-\d+$/), 3);
        await expectText(page.getByTestId('today-pick-0'), /top pick/i);
        for (const index of [0, 1, 2]) {
          const card = page.getByTestId(`today-pick-${index}`);
          await expectText(card, /picked on this device/i);
          const spoken = await page.getByTestId(`today-pick-${index}-open`).getAttribute('aria-label');
          assert.match(spoken ?? '', /score \d+/, `pick ${index} announces its score`);
          const text = await card.innerText();
          assert.ok(
            text.split('\n').some((line) => line.trim().endsWith('.')),
            `pick ${index} gives a reason: ${text}`,
          );
          await expectVisible(page.getByTestId(`today-pick-${index}-actions-wear`));
          await expectVisible(page.getByTestId(`today-pick-${index}-actions-save`));
        }
        await app.shot('today');
      });

      await t.step('the occasion changes in one tap, and the picks follow', async () => {
        const before = await pickTexts(page);
        await page.getByTestId('today-occasion-date').click();
        await expectChecked(page.getByTestId('today-occasion-date'));
        await expectText(page.getByTestId('today-picks'), 'For date, mild');
        await eventually(
          () => pickTexts(page),
          (texts) => texts.length > 0 && texts.join('|') !== before.join('|'),
          () => 'expected different picks for a date than for work',
        );
        await page.getByTestId('today-occasion-work').click();
        await eventually(
          () => pickTexts(page),
          (texts) => texts.join('|') === before.join('|'),
          () => 'expected the same picks for work as before: they are stable for a day and occasion',
        );
      });

      await t.step('"show different ones" shows outfits that were not there', async () => {
        const before = await pickTexts(page);
        await page.getByTestId('today-show-different').click();
        const after = await eventually(
          () => pickTexts(page),
          (texts) => texts.length > 0 && texts.every((text) => !before.includes(text)),
          (last) => `expected three new picks, and got ${JSON.stringify(last)}`,
        );
        assert.equal(after.length, 3);
        await expectLacks(page.getByTestId('today-pick-0'), /top pick/i);
      });

      await expectNoSidewaysOverflow(page);
      assert.equal(t.stub.callsTo('generateOutfits').length, 0, 'the server is never asked without a tap');
    }),

    check('a pick can be opened in detail, saved and worn', async (t) => {
      const sample = await seed('sample', { today: TODAY });
      const app = await t.open({ seed: sample, now: MORNING });
      const page = app.page;
      await expectVisible(page.getByTestId('today-pick-0'));

      await t.step('detail: the reason, the score in parts, the pieces', async () => {
        await page.getByTestId('today-pick-0-open').click();
        const sheet = page.getByTestId('today-detail-sheet');
        await expectVisible(sheet);
        await expectVisible(page.getByTestId('today-detail-rationale'));
        await expectText(page.getByTestId('today-detail-score'), 'Formality');
        await eventually(
          () => page.getByTestId(/^today-detail-piece-/).count(),
          (count) => count >= 2,
          (last) => `expected the outfit's pieces in the sheet, and there were ${String(last)}`,
        );
        await app.shot('pick-detail');
        await dismissWithEscape(page, sheet);
        await expectHidden(sheet);
      });

      await t.step('save: it lands in the saved outfits and can be undone', async () => {
        const save = page.getByTestId('today-pick-0-actions-save');
        await save.click();
        await expectText(page.getByTestId('toast'), 'Outfit saved');
        const saved = await app.waitForStored(
          'wardrobe',
          (value) => value.outfits.length === sample.wardrobe.outfits.length + 1,
        );
        const added = saved.outfits.find(
          (outfit) => !sample.wardrobe.outfits.some((known) => known.id === outfit.id),
        );
        assert.equal(added?.source, 'engine');
        assert.equal(added?.occasion, 'work');
        await page.getByTestId('toast-action').click();
        await app.waitForStored(
          'wardrobe',
          (value) => value.outfits.length === sample.wardrobe.outfits.length,
        );
      });

      await t.step(
        'wear from the detail sheet: logged for today, and the screen stops suggesting',
        async () => {
          await page.getByTestId('today-pick-1-open').click();
          await expectVisible(page.getByTestId('today-detail-sheet'));
          await page.getByTestId('today-detail-wear').click();
          await expectHidden(page.getByTestId('today-detail-sheet'));
          await expectText(page.getByTestId('toast'), 'Logged as worn today');
          await expectVisible(page.getByTestId('today-worn-card'));
          await expectCount(page.getByTestId('today-picks'), 0);
          const stored = await app.waitForStored('wardrobe', (value) =>
            value.wearLogs.some((log) => log.date === TODAY),
          );
          const log = stored.wearLogs.find((entry) => entry.date === TODAY);
          assert.equal(log?.occasion, 'work');
          assert.ok((log?.itemIds.length ?? 0) >= 2);
          await app.shot('worn');
        },
      );

      await t.step('other ideas stay one tap away', async () => {
        await page.getByTestId('today-more-ideas').click();
        await expectText(page.getByTestId('today-picks'), 'Other ideas');
        await expectVisible(page.getByTestId('today-pick-0'));
        await page.getByTestId('today-more-ideas').click();
        await expectCount(page.getByTestId('today-picks'), 0);
      });

      await t.step('taking the log back brings the picks back', async () => {
        await page.getByTestId('today-worn-card-actions-wear').click();
        await expectVisible(page.getByTestId('today-pick-0'));
        await expectCount(page.getByTestId('today-worn'), 0);
        await app.waitForStored('wardrobe', (value) => !value.wearLogs.some((log) => log.date === TODAY));
      });
    }),

    check('Today leads with the planned outfit, and with what was worn once it is logged', async (t) => {
      await t.step('planned for today', async () => {
        const planned = await seed('sample', { today: TODAY, plans: [{ inDays: 0, outfit: 'Office blue' }] });
        const app = await t.open({ seed: planned, now: MORNING });
        const page = app.page;
        await expectText(page.getByTestId('today-planned'), 'Planned for today');
        await expectText(page.getByTestId('today-planned-card'), 'Office blue');
        await expectText(page.getByTestId('today-picks'), 'Other ideas');
        await expectLacks(page.getByTestId('today-pick-0'), /top pick/i);
        const planBox = await page.getByTestId('today-planned-card').boundingBox();
        const picksBox = await page.getByTestId('today-picks').boundingBox();
        assert.ok(
          planBox && picksBox && planBox.y < picksBox.y,
          'the planned outfit comes before the other ideas',
        );
        await app.shot('planned');

        await page.getByTestId('today-planned-card-actions-wear').click();
        await expectVisible(page.getByTestId('today-worn-card'));
        await expectText(page.getByTestId('today-worn-card'), 'Office blue');
        await expectCount(page.getByTestId('today-planned'), 0);
        const stored = await app.waitForStored('wardrobe', (value) =>
          value.wearLogs.some((log) => log.date === TODAY),
        );
        assert.equal(
          stored.wearLogs.find((log) => log.date === TODAY)?.outfitId,
          planned.outfit('Office blue').id,
        );
        await app.close();
      });

      await t.step('a planned piece in the laundry is pointed out', async () => {
        const planned = await seed('sample', {
          today: TODAY,
          plans: [{ inDays: 0, outfit: 'Office blue' }],
          patch: { 'Navy blazer': { inLaundry: true } },
        });
        const app = await t.open({ seed: planned, now: MORNING });
        await expectText(app.page.getByTestId('today-planned-unavailable'), 'In the laundry: Navy blazer.');
        await app.close();
      });

      await t.step('already logged: that outfit, and no picks pushed', async () => {
        const worn = await seed('sample', { today: TODAY, wear: [{ daysAgo: 0, outfit: 'Weekend denim' }] });
        const app = await t.open({ seed: worn, now: MORNING, scheme: 'dark' });
        const page = app.page;
        await expectText(page.getByTestId('today-worn'), "Today's outfit");
        await expectText(page.getByTestId('today-worn-card'), 'Weekend denim');
        await expectText(page.getByTestId('today-worn-card'), /worn today/i);
        await expectCount(page.getByTestId('today-picks'), 0);
        await expectCount(page.getByTestId('today-occasion'), 0);
        await expectVisible(page.getByTestId('today-more-ideas'));
        await app.shot('already-worn');
      });
    }),

    check('Today says exactly what is missing when the wardrobe cannot make an outfit', async (t) => {
      await t.step('one piece: the engine names the gap', async () => {
        const app = await t.open({ seed: await seed('single') });
        const missing = app.page.getByTestId('today-missing');
        await expectText(missing, 'Not enough for an outfit yet');
        await expectText(missing, 'Add at least one bottom or a one-piece.');
        await expectCount(app.page.getByTestId('today-picks'), 0);
        await expectVisible(app.page.getByTestId('today-add-piece'));
        await expectVisible(app.page.getByTestId('today-load-samples'));
        await app.shot('missing-a-bottom');
        await app.page.getByTestId('today-add-piece').click();
        await expectPath(app.page, '/garment/new');
        await app.close();
      });

      await t.step('everything in the laundry: the wardrobe is the first stop', async () => {
        const laundry = await seed('small', {
          patch: { 'White crew tee': { inLaundry: true }, 'Navy blazer': { inLaundry: true } },
        });
        const app = await t.open({ seed: laundry });
        await expectText(app.page.getByTestId('today-missing'), 'Every top is in the laundry');
        await app.page.getByTestId('today-open-wardrobe').click();
        await expectPath(app.page, '/wardrobe');
        await app.close();
      });

      await t.step('empty wardrobe: the samples are one tap away, and can be undone', async () => {
        const app = await t.open({ seed: await seed('empty'), scheme: 'dark' });
        const page = app.page;
        await expectText(page.getByTestId('today-missing'), 'Your wardrobe is empty');
        await expectCount(page.getByTestId('today-shortcuts'), 0);
        await app.shot('empty');
        await page.getByTestId('today-load-samples').click();
        await expectVisible(page.getByTestId('today-pick-0'));
        await expectText(page.getByTestId('toast'), '32 sample pieces added');
        await app.waitForStored('wardrobe', (value) => value.garments.length === 32);
        await page.getByTestId('toast-action').click();
        await expectVisible(page.getByTestId('today-missing'));
        await app.waitForStored('wardrobe', (value) => value.garments.length === 0);
      });
    }),

    check('Today shows every state of the weather', async (t) => {
      await t.step('turned off', async () => {
        const app = await t.open({ seed: await seed('sample', { location: 'off' }) });
        await expectText(app.page.getByTestId('today-weather-off'), 'Weather is off');
        await expectText(app.page.getByTestId('today-picks'), 'For ');
        await expectVisible(app.page.getByTestId('today-pick-0'));
        assert.equal(app.weather.requests.length, 0);
        await app.shot('weather-off');
        await app.close();
      });

      await t.step('loading, then known', async () => {
        const app = await t.open({ seed: await seed('sample'), weatherDelayMs: 1500, waitUntilReady: false });
        await expectVisible(app.page.getByTestId('today-weather-loading'));
        // Picks do not wait for the forecast.
        await expectVisible(app.page.getByTestId('today-pick-0'));
        await expectVisible(app.page.getByTestId('today-weather-temperature'));
        await app.close();
      });

      await t.step('cold and wet: the picks are for that', async () => {
        const app = await t.open({ seed: await seed('sample'), weather: 'cold-wet' });
        await expectText(app.page.getByTestId('today-weather-temperature'), '6°');
        await expectText(app.page.getByTestId('today-picks'), /, cold and rainy/);
        await app.shot('weather-cold');
        await app.close();
      });

      await t.step('failed, then retried', async () => {
        const app = await t.open({ seed: await seed('sample'), weather: 'failure' });
        app.diagnostics.ignore(/open-meteo/);
        app.diagnostics.ignore(/Failed to load resource/);
        await expectText(app.page.getByTestId('today-weather-error'), 'Weather unavailable');
        await expectVisible(app.page.getByTestId('today-pick-0'));
        await app.shot('weather-failed');
        app.weather.set('hot');
        await app.page.getByTestId('today-weather-action').click();
        await expectText(app.page.getByTestId('today-weather-temperature'), '31°');
      });
    }),

    check('one quiet nudge appears when the data supports it, and can be closed', async (t) => {
      await t.step('no shoes: today’s outfits cannot be finished', async () => {
        const app = await t.open({ seed: await seed('small') });
        const nudge = app.page.getByTestId('today-nudge');
        await expectText(nudge, 'Add a pair of shoes');
        await expectCount(app.page.getByTestId('today-nudge'), 1);
        await app.page.getByTestId('today-nudge-dismiss').click();
        await expectCount(app.page.getByTestId('today-nudge'), 0);
        await app.close();
      });

      await t.step('several pieces in the laundry', async () => {
        const laundry = await seed('sample', {
          today: TODAY,
          patch: {
            'Olive polo': { inLaundry: true },
            'Charcoal hoodie': { inLaundry: true },
            'Khaki shorts': { inLaundry: true },
            'Navy cap': { inLaundry: true },
          },
        });
        // The sample wardrobe may already have a piece or two in the laundry.
        const count = laundry.wardrobe.garments.filter(
          (garment) => garment.inLaundry && !garment.archived,
        ).length;
        assert.ok(count >= 4);
        const app = await t.open({ seed: laundry, now: MORNING });
        await expectText(app.page.getByTestId('today-nudge'), `${count} pieces are in the laundry`);
        await app.page.getByTestId('today-nudge').scrollIntoViewIfNeeded();
        await app.shot('nudge-laundry');
        await app.page.getByTestId('today-nudge-action').click();
        await expectPath(app.page, '/wardrobe');
      });
    }),

    check('the shortcuts lead into the rest of the app', async (t) => {
      const sample = await seed('sample');
      const app = await t.open({ seed: sample });
      const page = app.page;
      await expectVisible(page.getByTestId('today-shortcuts'));

      await t.step('style one piece: pick it, then the generator opens with it', async () => {
        await page.getByTestId('today-shortcut-style').click();
        const picker = page.getByTestId('today-style-picker');
        await expectVisible(picker);
        await app.shot('style-picker');
        await picker.getByText('Navy blazer', { exact: true }).first().click();
        const blazer = sample.garment('Navy blazer').id;
        await expectPath(page, `/outfit/generate?mustInclude=${blazer}`);
      });

      for (const [shortcut, path] of [
        ['check', '/check'],
        ['stylist', '/stylist'],
        ['shop', '/shop'],
      ] as const) {
        await t.step(`${shortcut} opens ${path}`, async () => {
          await app.goto('/');
          await page.getByTestId(`today-shortcut-${shortcut}`).click();
          await expectPath(page, path);
        });
      }

      await t.step('the add button in the header opens the add flow', async () => {
        await app.goto('/');
        await page.getByTestId('today-add').click();
        await expectPath(page, '/garment/new');
      });
    }),

    check('a full free wardrobe is sent to the paywall instead of the add flow', async (t) => {
      const app = await t.open({ seed: await seed('atLimit') });
      await app.page.getByTestId('today-add').click();
      await expectPath(app.page, '/paywall?reason=item_limit');
      await expectText(app.page.getByTestId('paywall-header-title'), 'Your free wardrobe is full');
      await expectText(app.page.getByTestId('paywall-header'), '10 of 10 free pieces');
      await app.shot('paywall-item-limit');
    }),

    // -----------------------------------------------------------------------------------------
    // The AI stylist's take on Today
    // -----------------------------------------------------------------------------------------

    check('the AI stylist is asked only on a tap, and its outfits are labelled as its own', async (t) => {
      const pro = await seed('pro', { today: TODAY });
      const hold = t.stub.stallNext('generateOutfits');
      const app = await t.open({ seed: pro, now: MORNING });
      const page = app.page;
      await expectVisible(page.getByTestId('today-pick-0'));
      await expectText(
        page.getByTestId('today-ai-caption'),
        'Sends the details of your pieces and the forecast',
      );
      assert.equal(t.stub.callsTo('generateOutfits').length, 0);
      const devicePicks = await pickTexts(page);

      await t.step('asking: a spinner, the device picks stay, and it can be cancelled', async () => {
        await page.getByTestId('today-ai-ask').click();
        await hold.reached;
        await expectVisible(page.getByTestId('today-ai-running'));
        assert.deepEqual(await pickTexts(page), devicePicks);
        await page.getByTestId('today-ai-running').scrollIntoViewIfNeeded();
        await app.shot('ai-running');
        await page.getByTestId('today-ai-cancel').click();
        await expectVisible(page.getByTestId('today-ai-ask'));
        hold.release();
        assert.deepEqual(await pickTexts(page), devicePicks);
      });

      await t.step('answered: the server’s outfits, marked, scored on the device', async () => {
        await page.getByTestId('today-ai-ask').click();
        await expectVisible(page.getByTestId('today-ai-done'));
        await expectText(page.getByTestId('today-pick-0'), /from the ai stylist/i);
        await expectText(page.getByTestId('today-pick-0'), 'Harbour walk');
        const spoken = await page.getByTestId('today-pick-0-open').getAttribute('aria-label');
        assert.match(spoken ?? '', /score \d+/);
        await expectText(page.getByTestId('today-ai-done-note'), 'Scores are worked out on this device');
        await app.shot('ai-done');
      });

      await t.step('what was sent: the wardrobe and the forecast, without the place', async () => {
        const calls = t.stub.callsTo('generateOutfits');
        const sent = calls[calls.length - 1]?.body as {
          garments: { id: string }[];
          context: { date: string; occasion: string; weather: { locationName: string | null } | null };
        };
        assert.equal(sent.context.date, TODAY);
        assert.equal(sent.context.occasion, 'work');
        assert.ok(sent.context.weather, 'the forecast is part of the request');
        assert.equal(sent.context.weather?.locationName, null, 'the name of the place stays on the device');
        assert.ok(sent.garments.length > 2);
        const known = new Set(pro.wardrobe.garments.map((garment) => garment.id));
        assert.ok(sent.garments.every((garment) => known.has(garment.id)));
        const wire = JSON.stringify(sent);
        assert.ok(!wire.includes('"Sam"'), 'the name is not sent');
        assert.ok(!wire.includes('Lisbon'), 'the place is not sent');
      });

      await t.step('and back to the device’s picks', async () => {
        await page.getByTestId('today-ai-dismiss').click();
        await expectVisible(page.getByTestId('today-ai-ask'));
        assert.deepEqual(await pickTexts(page), devicePicks);
      });
    }),

    check('a failed AI answer keeps the picks and the occasion, and can be retried', async (t) => {
      t.stub.failNext('generateOutfits', 'ai_unavailable');
      const app = await t.open({ seed: await seed('pro', { today: TODAY }), now: MORNING });
      const page = app.page;
      await page.getByTestId('today-occasion-smart_casual').click();
      await expectText(page.getByTestId('today-picks'), 'For smart casual');
      const devicePicks = await pickTexts(page);

      await page.getByTestId('today-ai-ask').click();
      const error = page.getByTestId('today-ai-error');
      await expectText(error, 'The AI stylist could not answer');
      await expectText(error, 'The outfits picked on this device are still here');
      assert.deepEqual(await pickTexts(page), devicePicks, 'nothing invented replaces the picks');
      await expectChecked(page.getByTestId('today-occasion-smart_casual'));
      await error.scrollIntoViewIfNeeded();
      await app.shot('ai-failed');

      await page.getByTestId('today-ai-retry').click();
      await expectVisible(page.getByTestId('today-ai-done'));
      await expectText(page.getByTestId('today-pick-0'), /from the ai stylist/i);
      const calls = t.stub.callsTo('generateOutfits');
      assert.equal(calls.length, 2);
      assert.equal((calls[1]?.body as { context: { occasion: string } }).context.occasion, 'smart_casual');
    }),

    check(
      'an AI answer that matches nothing in the wardrobe is shown as a failure, not as outfits',
      async (t) => {
        t.stub.replyNext('generateOutfits', {
          outfits: [
            { name: 'Ghost fit', itemIds: ['no-such-piece', 'nor-this-one'], rationale: 'Invented.' },
          ],
        });
        const app = await t.open({ seed: await seed('pro') });
        const page = app.page;
        await expectVisible(page.getByTestId('today-pick-0'));
        const devicePicks = await pickTexts(page);
        await page.getByTestId('today-ai-ask').click();
        await expectVisible(page.getByTestId('today-ai-error'));
        await expectCount(page.getByText('Ghost fit'), 0);
        assert.deepEqual(await pickTexts(page), devicePicks);
      },
    ),

    check('without consent the AI stylist asks first, and sends nothing on "not now"', async (t) => {
      const app = await t.open({ seed: await seed('sample', { pro: true }) });
      const page = app.page;
      await expectText(page.getByTestId('today-ai-caption'), 'You are asked before anything is sent');

      await t.step('not now: nothing is sent', async () => {
        await page.getByTestId('today-ai-ask').click();
        const sheet = page.getByTestId('ai-consent-sheet');
        await expectVisible(sheet);
        await page.getByTestId('ai-consent-decline').click();
        await expectHidden(sheet);
        await expectVisible(page.getByTestId('today-ai-ask'));
        assert.equal(t.stub.callsTo('generateOutfits').length, 0);
        assert.equal((await app.stored('profile'))?.settings.aiConsent, false);
      });

      await t.step('allow: the answer follows without a second tap', async () => {
        await page.getByTestId('today-ai-ask').click();
        await expectVisible(page.getByTestId('ai-consent-sheet'));
        await page.getByTestId('ai-consent-allow').click();
        await expectVisible(page.getByTestId('today-ai-done'));
        assert.equal(t.stub.callsTo('generateOutfits').length, 1);
        await app.waitForStored('profile', (value) => value.settings.aiConsent === true);
      });
    }),

    check(
      'on the free plan the AI stylist leads to the paywall, and unlocking returns to Today',
      async (t) => {
        const app = await t.open({ seed: await seed('sample') });
        const page = app.page;
        await expectText(page.getByTestId('today-ai-caption'), 'Part of Pro');
        await expectText(page.getByTestId('today-ai-ask'), 'See Pro');
        await page.getByTestId('today-ai-ask').scrollIntoViewIfNeeded();
        await app.shot('ai-not-pro');

        await page.getByTestId('today-ai-ask').click();
        await expectPath(page, '/paywall?reason=ai');
        await expectText(page.getByTestId('paywall-header-title'), 'The AI features are part of Pro');
        assert.equal(t.stub.callsTo('generateOutfits').length, 0);

        await t.step('unlocking says it does not charge, sets Pro and goes back', async () => {
          await expectText(page.getByTestId('paywall-billing-note'), 'This build does not charge');
          await expectVisible(page.getByTestId('paywall-plan-pro_yearly'));
          await page.getByTestId('paywall-purchase').click();
          await expectPath(page, '/');
          await expectText(page.getByTestId('toast'), 'Pro is on for this device');
          await app.waitForStored('profile', (value) => value.isPro === true);
          // Pro alone is not consent: the stylist still asks before sending anything.
          await expectText(page.getByTestId('today-ai-caption'), 'You are asked before anything is sent');
          assert.equal(t.stub.callsTo('generateOutfits').length, 0);
        });
      },
    ),

    check('when the AI server is down or has no model, Today says so and keeps its own picks', async (t) => {
      await t.step('unreachable, then back', async () => {
        const app = await t.open({ seed: await seed('pro'), server: 'unreachable' });
        app.diagnostics.ignore(/Failed to load resource/);
        const page = app.page;
        await expectVisible(page.getByTestId('today-pick-0'));
        await expectText(page.getByTestId('today-ai-notice-title'), 'The AI server is not answering');
        await expectCount(page.getByTestId('today-ai-ask'), 0);
        await page.getByTestId('today-ai-notice').scrollIntoViewIfNeeded();
        await app.shot('ai-unreachable');

        await page.getByTestId('today-ai-notice-fix').click();
        await expectText(page.getByTestId('toast'), 'The AI server is not answering');

        app.setServerReachable(true);
        await page.getByTestId('today-ai-notice-fix').click();
        await expectVisible(page.getByTestId('today-ai-ask'));
        await app.close();
      });

      await t.step('reachable, without a model', async () => {
        t.stub.setAiConfigured(false);
        const app = await t.open({ seed: await seed('pro') });
        await expectText(app.page.getByTestId('today-ai-notice-title'), 'The AI server has no model');
        await expectVisible(app.page.getByTestId('today-pick-0'));
        await expectCount(app.page.getByTestId('today-ai-ask'), 0);
        assert.equal(t.stub.callsTo('generateOutfits').length, 0);
      });
    }),

    // -----------------------------------------------------------------------------------------
    // Paywall
    // -----------------------------------------------------------------------------------------

    check('the paywall says what Pro adds, why the user is here, and that nothing is charged', async (t) => {
      const app = await t.open({ seed: await seed('sample'), path: '/paywall' });
      const page = app.page;
      await expectText(page.getByTestId('paywall-header-title'), 'Stock Pro');

      await t.step('what Pro adds, concretely', async () => {
        await expectText(
          page.getByTestId('paywall-benefit-unlimited'),
          'The free plan holds 10 of your own pieces',
        );
        await expectVisible(page.getByTestId('paywall-benefit-photo'));
        await expectVisible(page.getByTestId('paywall-benefit-stylist'));
        await expectVisible(page.getByTestId('paywall-benefit-opinion'));
        await expectText(
          page.getByTestId('paywall-free'),
          'Free keeps everything this device does on its own',
        );
      });

      await t.step('plans come from the provider, with placeholder prices marked', async () => {
        const yearly = page.getByTestId('paywall-plan-pro_yearly');
        const monthly = page.getByTestId('paywall-plan-pro_monthly');
        await expectChecked(yearly);
        assert.match((await yearly.getAttribute('aria-label')) ?? '', /Yearly, Placeholder, Price not set/);
        await expectText(page.getByTestId('paywall-plans'), /placeholder/i);
        await monthly.click();
        await expectChecked(monthly);
        await expectChecked(yearly, false);
      });

      await t.step('the purchase button never reads as a charge', async () => {
        await expectText(
          page.getByTestId('paywall-billing-note'),
          'This build does not charge. Pro is switched on for this device only.',
        );
        await expectText(page.getByTestId('paywall-purchase'), 'Unlock Pro on this device');
        await app.shot('paywall');
      });

      await t.step('restore: nothing was bought yet, and it says so', async () => {
        await page.getByTestId('paywall-restore').click();
        await expectText(page.getByTestId('paywall-nothing-to-restore'), 'No earlier purchase found');
        assert.equal((await app.stored('profile'))?.isPro, false);
        await page.getByTestId('paywall-nothing-to-restore-dismiss').click();
        await expectCount(page.getByTestId('paywall-nothing-to-restore'), 0);
      });

      await t.step('close goes back to where the user was, or to the profile on a direct link', async () => {
        await page.getByTestId('paywall-header-back').click();
        await expectPath(page, '/profile');
      });
    }),

    check('a failed purchase or restore shows the error, keeps the plan and can be retried', async (t) => {
      const app = await t.open({ seed: await seed('sample'), path: '/paywall?reason=ai&simulate=failure' });
      const page = app.page;

      await t.step('plans fail to load, then load', async () => {
        await expectText(page.getByTestId('paywall-plans-error'), 'Plans did not load');
        await expectDisabled(page.getByTestId('paywall-purchase'));
        await app.shot('plans-failed');
        await page.getByTestId('paywall-plans-retry').click();
        await expectVisible(page.getByTestId('paywall-plan-pro_monthly'));
      });

      await t.step('the purchase fails: nothing is unlocked, the chosen plan stays', async () => {
        await page.getByTestId('paywall-plan-pro_monthly').click();
        await page.getByTestId('paywall-purchase').click();
        await expectText(page.getByTestId('paywall-error'), 'Pro was not unlocked');
        await expectText(page.getByTestId('paywall-error'), 'nothing was charged');
        await expectChecked(page.getByTestId('paywall-plan-pro_monthly'));
        assert.equal((await app.stored('profile'))?.isPro, false);
        await expectPath(page, '/paywall');
        await app.shot('purchase-failed');
      });

      await t.step('a failed restore is told apart from a failed purchase', async () => {
        await page.getByTestId('paywall-error-dismiss').click();
        await page.getByTestId('paywall-restore').click();
        await expectText(page.getByTestId('paywall-error'), 'Nothing was restored');
        assert.equal((await app.stored('profile'))?.isPro, false);
        await page.getByTestId('paywall-error-dismiss').click();
      });

      await t.step('trying the purchase again goes through', async () => {
        await page.getByTestId('paywall-purchase').click();
        await expectText(page.getByTestId('toast'), 'Pro is on for this device');
        await app.waitForStored('profile', (value) => value.isPro === true);
        await expectPath(page, '/profile');
      });
    }),

    check(
      'a Pro user sees that instead of the offer, and can switch back to free in this build',
      async (t) => {
        const app = await t.open({ seed: await seed('pro'), path: '/paywall?reason=item_limit' });
        const page = app.page;
        await expectText(page.getByTestId('paywall-header-title'), 'You have Pro');
        await expectCount(page.getByTestId('paywall-purchase'), 0);
        await expectCount(page.getByTestId('paywall-plans'), 0);
        await expectVisible(page.getByTestId('paywall-benefit-unlimited'));
        await app.shot('pro');

        await page.getByTestId('paywall-switch-free').click();
        await expectText(page.getByTestId('toast'), 'Back on the free plan');
        await app.waitForStored('profile', (value) => value.isPro === false);
        await expectVisible(page.getByTestId('paywall-purchase'));
        await expectText(page.getByTestId('paywall-header-title'), 'Room for every piece');

        await t.step('and Pro can be unlocked again from there', async () => {
          await page.getByTestId('paywall-purchase').click();
          await expectText(page.getByTestId('toast'), 'Pro is on for this device');
          await app.waitForStored('profile', (value) => value.isPro === true);
        });
      },
    ),

    // -----------------------------------------------------------------------------------------
    // Every look
    // -----------------------------------------------------------------------------------------

    check('the start screens hold up on a phone and on a wide window, light and dark', async (t) => {
      for (const look of LOOKS) {
        await t.step(`${look.viewport}, ${look.scheme}`, async () => {
          const fresh = await t.open({ ...look });
          await expectVisible(fresh.page.getByTestId('onboarding-welcome'));
          await expectScheme(fresh.page, look.scheme);
          await expectNoSidewaysOverflow(fresh.page);
          await fresh.shot('look-welcome');
          await walkTo(fresh, 'wardrobe');
          await expectNoSidewaysOverflow(fresh.page);
          await fresh.shot('look-onboarding-last-step');
          await fresh.close();

          const today = await t.open({ ...look, seed: await seed('sample', { today: TODAY }), now: MORNING });
          await expectVisible(today.page.getByTestId('today-pick-0'));
          await expectScheme(today.page, look.scheme);
          await expectNoSidewaysOverflow(today.page);
          await today.shot('look-today');
          await today.close();

          const paywall = await t.open({ ...look, seed: await seed('sample'), path: '/paywall?reason=ai' });
          await expectVisible(paywall.page.getByTestId('paywall-plan-pro_yearly'));
          await expectScheme(paywall.page, look.scheme);
          await expectNoSidewaysOverflow(paywall.page);
          await paywall.shot('look-paywall');
          await paywall.close();
        });
      }
    }),
  ],
});
