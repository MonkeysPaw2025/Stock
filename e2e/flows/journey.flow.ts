/**
 * The app as one product, in a build without an AI server: a new user's whole journey from the
 * welcome through every part of the app, and every route as a link. The other flows each look at
 * one group of screens in depth; this one walks across them, so a handover between two screens
 * that no longer fits (a param nobody reads, a back button that leads nowhere) fails here.
 */
import {
  PHOTO_COLORS,
  assert,
  captureDownload,
  check,
  chooseFiles,
  defineFlow,
  dismissWithEscape,
  expectHidden,
  expectPath,
  expectText,
  expectVisible,
  garmentPhoto,
  seed,
} from '../lib';
import type { AppHandle, CheckContext, Locator, Page } from '../lib';

const TODAY = '2026-12-15';
const MORNING = '2026-12-15T09:00:00';

/** What a link should show for a user who has finished onboarding. */
const LINKS: readonly (readonly [path: string, testID: string])[] = [
  ['/', 'today-screen'],
  ['/wardrobe', 'wardrobe-grid'],
  ['/wardrobe?tab=outfits', 'wardrobe-outfits'],
  ['/stylist', 'stylist-screen'],
  ['/planner', 'planner-week'],
  ['/planner?date=2026-12-18', 'planner-sheet'],
  ['/profile', 'profile-screen'],
  ['/garment/new', 'garment-new-source-manual'],
  ['/garment/new?source=manual', 'draft-0-form'],
  ['/garment/g-navy-blazer', 'garment-screen'],
  ['/garment/nope', 'garment-not-found'],
  ['/outfit/generate', 'generate-outfit-0'],
  ['/outfit/generate?mustInclude=g-navy-blazer&occasion=work', 'generate-required-g-navy-blazer'],
  ['/outfit/builder', 'builder-screen'],
  ['/outfit/builder?id=o-office-blue', 'builder-live-ring'],
  ['/outfit/builder?items=g-navy-blazer,g-white-crew-tee,g-dark-indigo-jeans', 'builder-live-ring'],
  ['/outfit/builder?id=nope', 'builder-not-found'],
  ['/outfit/o-office-blue', 'outfit-screen'],
  ['/outfit/nope', 'outfit-not-found'],
  ['/check', 'check-screen'],
  ['/check?outfitId=o-office-blue', 'check-engine-result'],
  ['/battle', 'battle-screen'],
  ['/battle?a=o-office-blue&b=o-dinner-out', 'battle-result'],
  ['/color-analysis', 'color-intro'],
  ['/color-analysis?mode=quiz', 'color-quiz'],
  ['/shop', 'shop-screen'],
  ['/insights', 'insights-glance'],
  ['/settings', 'settings-screen'],
  ['/settings?section=data', 'settings-data'],
  ['/paywall', 'paywall-screen'],
  ['/paywall?reason=item_limit', 'paywall-screen'],
  ['/nowhere', 'not-found-screen'],
];

/** The back (or close) button of each screen outside the tabs, and where it leads without history. */
const BACKS: readonly (readonly [path: string, button: string, lands: string])[] = [
  ['/garment/g-navy-blazer', 'garment-header-back', '/wardrobe?tab=pieces'],
  ['/garment/new', 'garment-new-header-back', '/wardrobe?tab=pieces'],
  ['/outfit/generate', 'generate-header-back', '/'],
  ['/outfit/builder', 'builder-header-back', '/wardrobe?tab=outfits'],
  ['/outfit/o-office-blue', 'outfit-header-back', '/wardrobe?tab=outfits'],
  ['/check', 'check-header-back', '/'],
  ['/battle', 'battle-header-back', '/'],
  ['/color-analysis', 'color-header-back', '/profile'],
  ['/shop', 'shop-header-back', '/'],
  ['/insights', 'insights-header-back', '/profile'],
  ['/settings', 'settings-header-back', '/profile'],
  ['/paywall', 'paywall-header-back', '/profile'],
];

/** The first element whose test id starts (and optionally ends) with the given text. */
const first = (page: Page, prefix: string, suffix = ''): Locator =>
  page.locator(`[data-testid^="${prefix}"]${suffix ? `[data-testid$="${suffix}"]` : ''}`).first();

/** Brings a control into view and presses it. */
async function tap(page: Page, testID: string): Promise<void> {
  const target = page.getByTestId(testID).first();
  await target.scrollIntoViewIfNeeded();
  await target.click();
}

const see = (page: Page, testID: string): Promise<void> => expectVisible(page.getByTestId(testID).first());

/** Puts a toast away, so it is not over the header for the next step. */
async function clearToast(page: Page): Promise<void> {
  const dismiss = page.getByTestId('toast-dismiss');
  if ((await dismiss.count()) > 0) await dismiss.first().click();
  await expectHidden(page.getByTestId('toast'));
}

async function onboard(t: CheckContext, app: AppHandle): Promise<void> {
  const { page } = app;
  await t.step('onboarding: five steps, the sample wardrobe at the end', async () => {
    await see(page, 'onboarding-welcome');
    await tap(page, 'onboarding-start');
    await see(page, 'onboarding-step-presentation');
    await tap(page, 'onboarding-presentation-menswear');
    await tap(page, 'onboarding-continue');
    await see(page, 'onboarding-step-style');
    await first(page, 'onboarding-vibe-').click();
    await tap(page, 'onboarding-continue');
    await see(page, 'onboarding-step-week');
    await tap(page, 'onboarding-continue');
    await see(page, 'onboarding-step-weather');
    await tap(page, 'onboarding-weather-manual');
    await page.getByTestId('onboarding-place-search').fill('Lis');
    await tap(page, 'onboarding-place-result-0');
    await see(page, 'onboarding-weather-preview-temperature');
    await tap(page, 'onboarding-continue');
    await see(page, 'onboarding-step-wardrobe');
    await tap(page, 'onboarding-start-sample');
    await tap(page, 'onboarding-finish');
    await see(page, 'today-pick-0');
  });
}

export default defineFlow({
  name: 'journey',
  description: 'A new user through the whole app, and every route as a link, without an AI server',
  build: 'no-server',
  checks: [
    check(
      'a new user gets from the welcome to every part of the app and back',
      async (t) => {
        const app = await t.open({ locale: 'en-GB' });
        const { page } = app;
        await onboard(t, app);

        await t.step('today: open a pick, wear it, plan and save another', async () => {
          await tap(page, 'today-pick-0-open');
          await see(page, 'today-detail-sheet');
          await dismissWithEscape(page, page.getByTestId('today-detail-sheet'));
          await tap(page, 'today-pick-0-actions-wear');
          await expectText(page.getByTestId('toast'), 'Logged as worn today');
          await clearToast(page);
          await see(page, 'today-worn');
          await tap(page, 'today-more-ideas');
          await tap(page, 'today-pick-1-actions-plan');
          await see(page, 'today-pick-1-actions-plan-sheet');
          await page.locator('[data-testid^="today-pick-1-actions-plan-sheet-days-"]').nth(2).click();
          await tap(page, 'today-pick-1-actions-plan-sheet-confirm');
          await expectText(page.getByTestId('toast'), 'Planned for');
          await clearToast(page);
          await app.shot('today');
        });

        await t.step('wardrobe: a piece, and from it the generator built around it', async () => {
          await tap(page, 'tab-wardrobe');
          await see(page, 'wardrobe-grid');
          await first(page, 'wardrobe-piece-').click();
          await see(page, 'garment-screen');
          await tap(page, 'garment-style');
          await see(page, 'generate-required');
          await see(page, 'generate-outfit-0');
          await tap(page, 'generate-header-back');
          await see(page, 'garment-screen');
          await tap(page, 'garment-header-back');
          await see(page, 'wardrobe-grid');
        });

        await t.step('a piece is added by hand, and one from a photo', async () => {
          await tap(page, 'wardrobe-add');
          await tap(page, 'garment-new-source-manual');
          await tap(page, 'draft-0-form-category-outerwear');
          await tap(page, 'draft-0-form-type-coat');
          await tap(page, 'draft-0-form-color-picker-c19a6b');
          await tap(page, 'garment-new-save');
          await expectText(page.getByTestId('garment-header-title'), 'Camel coat');
          await clearToast(page);
          await tap(page, 'garment-header-back');
          await see(page, 'wardrobe-grid');

          await tap(page, 'wardrobe-add');
          await see(page, 'garment-new-source-library');
          await chooseFiles(
            page,
            () => page.getByTestId('garment-new-source-library').click(),
            await garmentPhoto({ shape: 'trousers', color: PHOTO_COLORS.camel }),
          );
          await see(page, 'draft-0-form');
          await tap(page, 'draft-0-form-category-bottom');
          await tap(page, 'draft-0-form-type-chinos');
          await tap(page, 'draft-0-form-color-picker-c19a6b');
          await tap(page, 'garment-new-save');
          await expectText(page.getByTestId('garment-header-title'), 'Camel chinos');
          await clearToast(page);
          await app.shot('piece-with-photo');
          await tap(page, 'garment-header-back');
          await see(page, 'wardrobe-grid');
          const stored = await app.stored('wardrobe');
          assert.equal(stored?.garments.filter((garment) => garment.source !== 'demo').length, 2);
        });

        await t.step(
          'an idea is swapped, saved, and edited in the builder, which survives a reload',
          async () => {
            await tap(page, 'wardrobe-tab-outfits');
            await tap(page, 'wardrobe-outfit-generate');
            await see(page, 'generate-outfit-0');
            // One of the ideas may be the outfit planned from Today, which is saved already.
            await page
              .locator(
                '[data-testid^="generate-outfit-"][data-testid$="-actions-save"][aria-label="Save outfit"]',
              )
              .first()
              .click();
            await expectText(page.getByTestId('toast'), 'Outfit saved');
            await clearToast(page);
            await tap(page, 'generate-outfit-1-edit');
            await see(page, 'builder-live-ring');
            const name = await page.getByTestId('builder-name').inputValue();
            // The pieces travel in the link: a reload brings back the same outfit.
            await app.reload();
            await see(page, 'builder-live-ring');
            assert.match(page.url(), /items=/);
            assert.equal(await page.getByTestId('builder-name').inputValue(), name);
            await tap(page, 'builder-save');
            await see(page, 'outfit-screen');
            await clearToast(page);
            await app.shot('outfit');
          },
        );

        await t.step('the outfit page leads to the check and the battle, and back', async () => {
          await tap(page, 'outfit-check');
          await see(page, 'check-engine-result');
          await tap(page, 'check-header-back');
          await see(page, 'outfit-screen');
          await tap(page, 'outfit-compare');
          await see(page, 'battle-slot-a-name');
          await tap(page, 'battle-header-back');
          await see(page, 'outfit-screen');
        });

        await t.step('planner: the week is planned in one go', async () => {
          await app.goto('/planner');
          await see(page, 'planner-week');
          await tap(page, 'planner-plan-week');
          await see(page, 'planner-week-plan-sheet');
          await tap(page, 'planner-week-plan-accept');
          await expectText(page.getByTestId('toast'), 'planned');
          await clearToast(page);
          await app.shot('planner');
        });

        await t.step('stylist: an answer on this device, then each tool', async () => {
          await tap(page, 'tab-stylist');
          await tap(page, 'stylist-prompt-0');
          await see(page, 'stylist-reply');
          await expectText(page.getByTestId('stylist-reply-source').last(), /on this device/i);

          await tap(page, 'stylist-tool-check');
          await see(page, 'check-screen');
          await tap(page, 'check-header-back');
          await see(page, 'stylist-screen');

          await tap(page, 'stylist-tool-battle');
          await see(page, 'battle-screen');
          await tap(page, 'battle-header-back');
          await see(page, 'stylist-screen');

          await tap(page, 'stylist-tool-shop');
          await see(page, 'shop-screen');
          await tap(page, 'shop-piece-category-outerwear');
          await tap(page, 'shop-piece-type-coat');
          await tap(page, 'shop-piece-color-picker-b4532a');
          await tap(page, 'shop-judge');
          await see(page, 'shop-advice');
          await app.shot('advice');
          await tap(page, 'shop-header-back');
          await see(page, 'stylist-screen');
        });

        await t.step(
          'profile: the colour quiz, insights, and settings with a backup out and in',
          async () => {
            await tap(page, 'tab-profile');
            await tap(page, 'profile-color-start');
            await tap(page, 'color-start-quiz');
            for (let question = 0; question < 6; question += 1) {
              await see(page, 'color-quiz');
              await first(page, 'color-quiz-option-').click();
              await tap(page, 'color-quiz-next');
            }
            await see(page, 'color-result');
            await tap(page, 'color-save');
            await clearToast(page);
            await tap(page, 'color-header-back');
            await see(page, 'profile-color-card');

            await tap(page, 'profile-row-insights');
            await see(page, 'insights-glance');
            await tap(page, 'insights-header-back');

            await tap(page, 'profile-settings');
            await see(page, 'settings-screen');
            const backup = await captureDownload(page, () => tap(page, 'settings-export'));
            await clearToast(page);
            await chooseFiles(page, () => tap(page, 'settings-import'), {
              name: backup.name,
              mimeType: 'application/json',
              buffer: Buffer.from(backup.text),
            });
            await see(page, 'settings-restore-sheet');
            await tap(page, 'settings-restore-confirm');
            await expectText(page.getByTestId('toast'), 'Backup restored');
            await clearToast(page);
            await tap(page, 'settings-header-back');
            await see(page, 'profile-screen');
          },
        );

        await t.step('the paywall says it does not charge, and the stub purchase turns Pro on', async () => {
          await tap(page, 'profile-plan-upgrade');
          await see(page, 'paywall-screen');
          await expectText(page.getByTestId('paywall-billing-note'), 'does not charge');
          await tap(page, 'paywall-purchase');
          await see(page, 'profile-screen');
          await expectText(page.getByTestId('profile-plan-name'), 'Pro');
          await app.shot('profile-pro');
        });

        assert.deepEqual(app.diagnostics.consoleWarnings, [], 'the console has warnings');
        assert.equal(t.stub.calls.length, 0, 'a build without a server calls no server');
      },
      { timeoutMs: 180_000 },
    ),

    check(
      'a full free wardrobe leads to the paywall from every way in, and Pro opens the add flow',
      async (t) => {
        const app = await t.open({ seed: await seed('atLimit'), path: '/wardrobe' });
        const { page } = app;
        await see(page, 'wardrobe-limit');
        await tap(page, 'wardrobe-add');
        await expectPath(page, '/paywall?reason=item_limit');
        await tap(page, 'paywall-header-back');
        await see(page, 'wardrobe-grid');

        await tap(page, 'tab-today');
        await tap(page, 'today-add');
        await expectPath(page, '/paywall?reason=item_limit');
        await tap(page, 'paywall-purchase');
        await see(page, 'today-screen');
        await clearToast(page);
        await tap(page, 'today-add');
        await see(page, 'garment-new-source-manual');
      },
    ),

    check(
      'every route opens from a link, and unknown ids and paths have their own state',
      async (t) => {
        const app = await t.open({ seed: await seed('sample', { today: TODAY }), now: MORNING });
        for (const [path, testID] of LINKS) {
          await t.step(`open ${path}`, async () => {
            await app.goto(path);
            await see(app.page, testID);
          });
        }
        assert.deepEqual(app.diagnostics.consoleWarnings, [], 'the console has warnings');
      },
      { timeoutMs: 120_000 },
    ),

    check(
      'a new user is led to onboarding from every link',
      async (t) => {
        const app = await t.open({});
        for (const [path] of LINKS) {
          // An address that is no route at all has nothing to protect: it says so.
          if (path === '/nowhere') continue;
          await t.step(`open ${path}`, async () => {
            await app.goto(path);
            await see(app.page, 'onboarding-screen');
            await expectPath(app.page, '/onboarding');
          });
        }
      },
      { timeoutMs: 120_000 },
    ),

    check(
      'back from a linked screen leads to the tab it belongs under',
      async (t) => {
        const app = await t.open({ seed: await seed('sample') });
        for (const [path, button, lands] of BACKS) {
          await t.step(`back from ${path}`, async () => {
            await app.goto(path);
            await tap(app.page, button);
            await expectPath(app.page, lands);
          });
        }
      },
      { timeoutMs: 120_000 },
    ),
  ],
});
