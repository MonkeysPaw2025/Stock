/**
 * The profile screens against a build that has an AI server: the Profile tab and its editors,
 * insights, colour analysis (the quiz, and a photo in every AI state), and settings (appearance,
 * weather, reminder, the server and consent, backup, erase).
 *
 * Companions for the other builds: `profile.no-server.flow.ts`, `profile.open-ai.flow.ts` and
 * `profile.no-billing.flow.ts`. `npm run e2e -- profile` runs all four.
 */
import {
  IMAGE_DATABASE,
  LOOKS,
  PHOTO_COLORS,
  assert,
  captureDownload,
  check,
  chooseFiles,
  defineFlow,
  dismissWithEscape,
  eventually,
  expectCount,
  expectDisabled,
  expectEnabled,
  expectHidden,
  expectPath,
  expectScheme,
  expectText,
  expectVisible,
  garmentPhoto,
  personPhoto,
  seed,
} from '../lib';
import type { AppHandle, Locator, Page, PhotoFile, Seed } from '../lib';

/** A Tuesday morning. Tuesday is a work day in the default week. */
const MORNING = '2026-12-15T08:30:00';
const TODAY = '2026-12-15';

/** Answers that the quiz reads as True Autumn: warm, medium depth, soft. */
const AUTUMN_ANSWERS = ['warm_brown', 'hazel', 'medium', 'green', 'gold', 'tans'] as const;

/** Matches text whatever its case: labels set in capitals read back in capitals. */
const anyCase = (text: string): RegExp => new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');

/** A price as the app writes it: digits grouped in threes, two decimals unless it is a whole amount. */
const money = (value: number): string => {
  const cents = Math.round(value * 100);
  const whole = String(Math.floor(cents / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return cents % 100 === 0 ? whole : `${whole}.${String(cents % 100).padStart(2, '0')}`;
};

/** Waits until a radio, checkbox or switch reads as checked (or not). */
async function expectChecked(locator: Locator, checked = true): Promise<void> {
  await eventually(
    () => locator.first().getAttribute('aria-checked'),
    (value) => value === String(checked),
    (last) =>
      `expected ${String(locator)} to have aria-checked=${String(checked)}, and it was ${String(last)}`,
  );
}

/** The screens visited so far logged no warning: a quiet console is part of the bar. */
function expectNoWarnings(app: AppHandle): void {
  assert.deepEqual(app.diagnostics.consoleWarnings, [], 'the console has warnings');
}

/**
 * Nothing with a test id runs off the side of the window, apart from what sits in a strip that
 * scrolls sideways by design.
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
      if (!inScroller) {
        found.push(
          `${element.getAttribute('data-testid') ?? '?'} (${Math.round(rect.left)} to ${Math.round(rect.right)})`,
        );
      }
    }
    return found;
  });
  assert.deepEqual(
    offenders,
    [],
    `these run off the side of a ${String(page.viewportSize()?.width)}px window`,
  );
}

/** Whether the element's top edge is inside the window. */
async function expectInView(page: Page, testId: string): Promise<void> {
  await eventually(
    () =>
      page
        .getByTestId(testId)
        .first()
        .evaluate((element) => {
          const rect = element.getBoundingClientRect();
          return { top: Math.round(rect.top), height: window.innerHeight };
        }),
    (box) => box.top >= 0 && box.top < box.height * 0.6,
    (last) => `expected ${testId} near the top of the window, and its top was at ${JSON.stringify(last)}`,
  );
}

/** How many photos the image store holds. */
async function storedImageCount(page: Page): Promise<number> {
  return page.evaluate(
    ({ name, store }) =>
      new Promise<number>((resolve) => {
        const request = indexedDB.open(name);
        request.onerror = () => resolve(-1);
        request.onsuccess = () => {
          const database = request.result;
          if (!database.objectStoreNames.contains(store)) {
            database.close();
            resolve(0);
            return;
          }
          const count = database.transaction(store, 'readonly').objectStore(store).count();
          count.onsuccess = () => {
            database.close();
            resolve(count.result);
          };
          count.onerror = () => {
            database.close();
            resolve(-1);
          };
        };
      }),
    { name: IMAGE_DATABASE.name, store: IMAGE_DATABASE.store },
  );
}

/** A backup file made from a seed, as the app would have exported it. */
function backupFile(from: Seed, name = 'stock-backup-2026-12-01.json'): PhotoFile {
  const document = {
    app: 'stock',
    schemaVersion: 1,
    exportedAt: '2026-12-01T10:00:00.000Z',
    garments: from.wardrobe.garments,
    outfits: from.wardrobe.outfits,
    wearLogs: from.wardrobe.wearLogs,
    plans: from.wardrobe.plans,
    profile: from.profile.profile,
    settings: from.profile.settings,
  };
  return { name, mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(document)) };
}

/** Answers the question on screen and moves on. */
async function answer(page: Page, option: string): Promise<void> {
  await page.getByTestId(`color-quiz-option-${option}`).click();
  await expectChecked(page.getByTestId(`color-quiz-option-${option}`));
  await page.getByTestId('color-quiz-next').click();
}

/** Puts a photo in the selfie slot through the "camera or library" sheet. */
async function addSelfie(app: AppHandle, file: PhotoFile): Promise<void> {
  const { page } = app;
  const add = page.getByTestId('color-photo-add');
  if (await add.isVisible()) await add.click();
  else await page.getByTestId('color-photo-change').click();
  await expectVisible(page.getByTestId('color-photo-source'));
  await chooseFiles(page, () => page.getByTestId('color-photo-source-library').click(), file);
  await expectVisible(page.getByTestId('color-photo-image'));
}

const aFace = (): Promise<PhotoFile> => personPhoto({ top: PHOTO_COLORS.navy, bottom: PHOTO_COLORS.camel });

export default defineFlow({
  name: 'profile-server',
  description: 'Profile, insights, colour analysis and settings in a build with an AI server',
  checks: [
    // -----------------------------------------------------------------------------------------
    // Profile
    // -----------------------------------------------------------------------------------------

    check('the profile shows who you are, your plan and your numbers, and leads on from each', async (t) => {
      const sample = await seed('sample', { today: TODAY });
      const app = await t.open({ seed: sample, path: '/profile', now: MORNING });
      const { page } = app;

      await t.step('the account card: name, free plan, and that nothing is charged', async () => {
        await expectText(page.getByTestId('profile-name'), 'Sam');
        await expectText(page.getByTestId('profile-tagline'), 'Minimal, classic');
        await expectText(page.getByTestId('profile-plan-name'), 'Free plan');
        // Sample pieces never count towards the free limit.
        await expectText(page.getByTestId('profile-plan-usage'), '0 of 10 pieces');
        await expectText(page.getByTestId('profile-plan-detail'), 'Sample pieces do not count');
        await expectText(page.getByTestId('profile-billing-note'), 'This build does not charge');
        await app.shot('profile');
      });

      await t.step('the numbers come from the wardrobe and open the insights', async () => {
        await expectText(page.getByTestId('profile-stat-pieces'), '32');
        await expectText(page.getByTestId('profile-stat-wears'), String(sample.wardrobe.wearLogs.length));
        const worn = new Set(sample.wardrobe.wearLogs.flatMap((log) => log.itemIds));
        await expectText(page.getByTestId('profile-stat-unworn'), String(32 - worn.size));
        await page.getByTestId('profile-stat-unworn').click();
        await expectPath(page, '/insights');
        await page.getByTestId('insights-header-back').click();
        await expectPath(page, '/profile');
      });

      await t.step('with no colour season yet, the card invites and leads to the analysis', async () => {
        await expectVisible(page.getByTestId('profile-color-invite'));
        await expectText(page.getByTestId('profile-row-color'), 'Not done');
        await page.getByTestId('profile-color-start').click();
        await expectPath(page, '/color-analysis');
        await expectVisible(page.getByTestId('color-intro'));
        await page.getByTestId('color-header-back').click();
        await expectPath(page, '/profile');
      });

      await t.step('the rows and the plan button lead where they say', async () => {
        await page.getByTestId('profile-row-insights').click();
        await expectPath(page, '/insights');
        await page.goBack();
        await page.getByTestId('profile-row-settings').click();
        await expectPath(page, '/settings');
        await page.goBack();
        await page.getByTestId('profile-settings').click();
        await expectPath(page, '/settings');
        await page.goBack();
        await page.getByTestId('profile-plan-upgrade').click();
        await expectPath(page, /\/paywall/);
        assert.match(page.url(), /reason=general/);
      });
      expectNoWarnings(app);
    }),

    check('the profile reads well in every look, for every kind of account', async (t) => {
      for (const look of LOOKS) {
        const app = await t.open({
          ...look,
          seed: await seed('sample', { today: TODAY }),
          path: '/profile',
          now: MORNING,
        });
        await expectVisible(app.page.getByTestId('profile-account'));
        await expectScheme(app.page, look.scheme);
        await expectNoSidewaysOverflow(app.page);
        await app.shot('profile-looks');
        await app.page.getByTestId('profile-row-settings').scrollIntoViewIfNeeded();
        await expectNoSidewaysOverflow(app.page);
        await app.shot('profile-looks-end');
        expectNoWarnings(app);
        await app.close();
      }

      await t.step('a full free wardrobe: the limit is the headline and Pro is the way out', async () => {
        const app = await t.open({
          seed: await seed('atLimit', { today: TODAY }),
          path: '/profile',
          now: MORNING,
        });
        await expectText(app.page.getByTestId('profile-plan-usage'), '10 of 10 pieces');
        await expectText(app.page.getByTestId('profile-plan-detail'), 'Your free wardrobe is full');
        await app.shot('profile-full');
        await app.page.getByTestId('profile-plan-upgrade').click();
        await expectPath(app.page, /\/paywall/);
        assert.match(app.page.url(), /reason=item_limit/);
        await app.close();
      });

      await t.step('Pro: what it gives here, and the saved colour season', async () => {
        const app = await t.open({
          seed: await seed('large', { today: TODAY }),
          path: '/profile',
          now: MORNING,
        });
        await expectText(app.page.getByTestId('profile-plan-name'), 'Pro');
        await expectText(app.page.getByTestId('profile-plan-detail'), 'the features that use the AI server');
        await expectCount(app.page.getByTestId('profile-plan-upgrade'), 0);
        await expectCount(app.page.getByTestId('profile-billing-note'), 0);
        await expectVisible(app.page.getByTestId('profile-color-card'));
        const season = await app.page.getByTestId('profile-color-season').innerText();
        await expectText(app.page.getByTestId('profile-row-color'), season);
        await app.shot('profile-pro');
        await app.page.getByTestId('profile-color-card').click();
        await expectPath(app.page, '/color-analysis');
        await expectText(app.page.getByTestId('color-result-season'), season);
        await app.close();
      });

      await t.step('an empty wardrobe: an invitation instead of zeros', async () => {
        const app = await t.open({
          seed: await seed('empty', { today: TODAY }),
          path: '/profile',
          now: MORNING,
        });
        await expectVisible(app.page.getByTestId('profile-stats-empty'));
        await expectCount(app.page.getByTestId('profile-stat-pieces'), 0);
        await expectCount(app.page.getByTestId('profile-insights-link'), 0);
        await app.shot('profile-empty');
        await app.page.getByTestId('profile-add-piece').click();
        await expectPath(app.page, '/garment/new');
      });
    }),

    check('the style profile is edited in place, one small sheet at a time, and stored', async (t) => {
      const app = await t.open({
        seed: await seed('sample', { today: TODAY, profile: { avoidedColors: ['#E8792B'] } }),
        path: '/profile',
        now: MORNING,
      });
      const { page } = app;

      await t.step('the name: saved on Save, not while typing', async () => {
        await page.getByTestId('profile-name-row').click();
        await expectVisible(page.getByTestId('profile-edit-name'));
        await expectDisabled(page.getByTestId('profile-name-save'));
        await page.getByTestId('profile-name-input').fill('  Alex   Morgan ');
        await expectEnabled(page.getByTestId('profile-name-save'));
        const before = await app.stored('profile');
        assert.equal(before?.profile.displayName ?? 'Sam', 'Sam', 'typing alone stores nothing');
        await app.shot('edit-name');
        await page.getByTestId('profile-name-save').click();
        await expectHidden(page.getByTestId('profile-edit-name'));
        await expectText(page.getByTestId('profile-name'), 'Alex Morgan');
        await app.waitForStored('profile', (stored) => stored.profile.displayName === 'Alex Morgan');
      });

      await t.step('style words stop at four', async () => {
        await page.getByTestId('profile-row-vibes').click();
        await expectVisible(page.getByTestId('profile-edit-vibes'));
        await expectChecked(page.getByTestId('profile-vibe-minimal'));
        await page.getByTestId('profile-vibe-preppy').click();
        await page.getByTestId('profile-vibe-workwear').click();
        await expectText(page.getByTestId('profile-vibes-count'), 'That is four');
        await expectDisabled(page.getByTestId('profile-vibe-edgy'));
        await app.shot('edit-vibes');
        await page.getByTestId('profile-vibe-minimal').click();
        await expectEnabled(page.getByTestId('profile-vibe-edgy'));
        await page.getByTestId('profile-edit-done').click();
        await expectHidden(page.getByTestId('profile-edit-vibes'));
        await expectText(page.getByTestId('profile-row-vibes'), 'Classic, preppy, workwear');
        await expectText(page.getByTestId('profile-tagline'), 'Classic, preppy, workwear');
        const stored = await app.waitForStored('profile', (value) => value.profile.vibes.length === 3);
        assert.deepEqual(stored.profile.vibes, ['classic', 'preppy', 'workwear']);
      });

      await t.step('fit and presentation are one tap each', async () => {
        await page.getByTestId('profile-row-fit').click();
        await page.getByTestId('profile-fit-relaxed').click();
        await expectChecked(page.getByTestId('profile-fit-relaxed'));
        await dismissWithEscape(page, page.getByTestId('profile-edit-fit'));
        await expectText(page.getByTestId('profile-row-fit'), 'Relaxed');
        await page.getByTestId('profile-row-presentation').click();
        await page.getByTestId('profile-presentation-womenswear').click();
        await page.getByTestId('profile-edit-done').click();
        await expectText(page.getByTestId('profile-row-presentation'), 'Womenswear');
        const stored = await app.waitForStored(
          'profile',
          (value) => value.profile.presentation === 'womenswear',
        );
        assert.equal(stored.profile.fitPreference, 'relaxed');
      });

      await t.step('a colour cannot be liked and avoided at once', async () => {
        await expectText(page.getByTestId('profile-row-avoided'), 'Orange');
        await page.getByTestId('profile-row-liked').click();
        await expectVisible(page.getByTestId('profile-edit-liked'));
        await page.getByTestId('profile-liked-e8792b').click();
        await expectChecked(page.getByTestId('profile-liked-e8792b'));
        await app.shot('edit-liked');
        await page.getByTestId('profile-edit-done').click();
        await expectText(page.getByTestId('profile-row-liked'), /orange/i);
        await expectText(page.getByTestId('profile-row-avoided'), 'Not set');
        const stored = await app.waitForStored(
          'profile',
          (value) => value.profile.avoidedColors.length === 0,
        );
        assert.ok(stored.profile.likedColors.includes('#E8792B'));
      });

      await t.step('the usual week: one day, then Monday to Friday in one tap', async () => {
        await expectText(page.getByTestId('profile-row-week'), 'Work Mon to Fri · Everyday Sat, Sun');
        await page.getByTestId('profile-row-week').click();
        await expectVisible(page.getByTestId('profile-edit-week'));
        await page.getByTestId('profile-week-day-6').click();
        await page.getByTestId('profile-week-occasion-party').click();
        await expectText(page.getByTestId('profile-week-value-6'), 'Party');
        // A weekend day does not offer to overwrite the working week.
        await expectCount(page.getByTestId('profile-week-copy-workdays'), 0);
        await page.getByTestId('profile-week-day-1').click();
        await page.getByTestId('profile-week-occasion-smart_casual').click();
        await app.shot('edit-week');
        await page.getByTestId('profile-week-copy-workdays').click();
        await expectText(page.getByTestId('profile-week-value-5'), 'Smart casual');
        await expectCount(page.getByTestId('profile-week-copy-workdays'), 0);
        await page.getByTestId('profile-edit-done').click();
        await expectText(
          page.getByTestId('profile-row-week'),
          'Smart casual Mon to Fri · Party Sat · Everyday Sun',
        );
        const stored = await app.waitForStored(
          'profile',
          (value) => value.profile.weekdayOccasions[6] === 'party',
        );
        assert.deepEqual(stored.profile.weekdayOccasions, [
          'everyday',
          'smart_casual',
          'smart_casual',
          'smart_casual',
          'smart_casual',
          'smart_casual',
          'party',
        ]);
      });

      await t.step('everything survives a reload', async () => {
        await app.reload();
        await expectText(page.getByTestId('profile-name'), 'Alex Morgan');
        await expectText(page.getByTestId('profile-row-fit'), 'Relaxed');
        await expectText(page.getByTestId('profile-row-week'), 'Smart casual Mon to Fri');
      });
      assert.equal(t.stub.callsTo('colorAnalysis').length, 0);
      expectNoWarnings(app);
    }),

    // -----------------------------------------------------------------------------------------
    // Insights
    // -----------------------------------------------------------------------------------------

    check('insights turn the wardrobe and the wear history into findings you can act on', async (t) => {
      // A piece the sample history never wears is given a price, so there is money sitting unworn.
      const plain = await seed('sample', { today: TODAY });
      const everWorn = new Set(plain.wardrobe.wearLogs.flatMap((log) => log.itemIds));
      const sitting = plain.wardrobe.garments.find(
        (garment) => !everWorn.has(garment.id) && garment.price === null,
      );
      assert.ok(sitting, 'the sample wardrobe has an unworn piece without a price');
      const sample = await seed('sample', { today: TODAY, patch: { [sitting.name]: { price: 300 } } });
      const app = await t.open({ seed: sample, path: '/insights', now: MORNING });
      const { page } = app;

      // What the screen should say, worked out from the seed itself.
      const wears = new Map<string, number>();
      for (const log of sample.wardrobe.wearLogs) {
        for (const id of log.itemIds) wears.set(id, (wears.get(id) ?? 0) + 1);
      }
      const priced = sample.wardrobe.garments.filter((garment) => garment.price !== null);
      const spent = priced.reduce((sum, garment) => sum + (garment.price ?? 0), 0);
      const ranked = priced
        .filter((garment) => wears.has(garment.id))
        .map((garment) => ({
          garment,
          wears: wears.get(garment.id) ?? 1,
          perWear: (garment.price ?? 0) / (wears.get(garment.id) ?? 1),
        }))
        .sort((a, b) => a.perWear - b.perWear);
      const best = ranked[0];
      const idle = priced.filter((garment) => !wears.has(garment.id));
      const target = idle[0];
      assert.ok(best, 'the sample wardrobe has a priced piece that has been worn');
      assert.ok(
        target && idle.length === 1,
        'the sample wardrobe has exactly one priced piece that was never worn',
      );
      const unworn = 32 - wears.size;

      await t.step('at a glance: how much of the wardrobe gets worn', async () => {
        await expectText(
          page.getByTestId('insights-headline'),
          `You have worn ${wears.size} of your 32 pieces.`,
        );
        await expectText(
          page.getByTestId('insights-fact-wears'),
          `${sample.wardrobe.wearLogs.length} outfits worn`,
        );
        await expectText(
          page.getByTestId('insights-fact-value'),
          `${money(spent)} spent on the ${priced.length} pieces with a price.`,
        );
        await app.shot('insights-top');
      });

      await t.step('most worn: the piece, its count, and the way to it', async () => {
        const top = [...wears.entries()].sort((a, b) => b[1] - a[1])[0];
        assert.ok(top);
        await expectCount(page.getByTestId(/^insights-worn-g-.*-open$/), Math.min(5, wears.size));
        await expectText(page.getByTestId('insights-most-worn-body'), new RegExp(`Worn ${top[1]} times`));
        await expectText(page.getByTestId(`insights-worn-${best.garment.id}`), `${best.wears}×`);
        await page.getByTestId(`insights-worn-${best.garment.id}-open`).click();
        await expectPath(page, `/garment/${best.garment.id}`);
        await page.goBack();
        await expectPath(page, '/insights');
      });

      await t.step('cost per wear: price over wears, and what has never earned anything', async () => {
        await expectText(page.getByTestId('insights-cost-title'), `${best.garment.name} is your best value`);
        await expectText(
          page.getByTestId(`insights-cost-best-${best.garment.id}`),
          `${money(best.perWear)} a wear`,
        );
        await expectText(
          page.getByTestId(`insights-cost-best-${best.garment.id}`),
          `${money(best.garment.price ?? 0)} over ${best.wears} wears`,
        );
        await expectText(
          page.getByTestId('insights-cost-unworn'),
          `One priced piece has never been worn: ${money(target.price ?? 0)}`,
        );
      });

      await t.step('never worn: the list opens up, and a piece can go into an outfit', async () => {
        await expectText(
          page.getByTestId('insights-never-worn-title'),
          `${unworn} pieces have never been worn`,
        );
        await expectCount(page.getByTestId(/^insights-unworn-archive-/), 4);
        await page.getByTestId('insights-unworn-toggle').click();
        await expectCount(page.getByTestId(/^insights-unworn-archive-/), unworn);
        await page.getByTestId(`insights-unworn-${target.id}`).scrollIntoViewIfNeeded();
        await app.shot('insights-unworn');
        await page.getByTestId(`insights-unworn-style-${target.id}`).click();
        await expectPath(page, '/outfit/generate');
        assert.match(page.url(), new RegExp(`mustInclude=${target.id}`));
        await page.goBack();
        await expectPath(page, '/insights');
      });

      await t.step('archiving takes the piece out of the findings, and Undo puts it back', async () => {
        await page.getByTestId('insights-unworn-toggle').scrollIntoViewIfNeeded();
        // The list may be back to its preview after coming back; the piece may not be in it.
        if ((await page.getByTestId(`insights-unworn-archive-${target.id}`).count()) === 0) {
          await page.getByTestId('insights-unworn-toggle').click();
        }
        await page.getByTestId(`insights-unworn-archive-${target.id}`).click();
        await expectText(page.getByTestId('toast'), `${target.name} archived`);
        await expectText(
          page.getByTestId('insights-never-worn-title'),
          `${unworn - 1} pieces have never been worn`,
        );
        await expectText(
          page.getByTestId('insights-headline'),
          `You have worn ${wears.size} of your 31 pieces.`,
        );
        await expectText(page.getByTestId('insights-fact-archived'), '1 archived piece is left out');
        // Its price no longer counts either.
        await expectHidden(page.getByTestId('insights-cost-unworn'));
        await expectText(
          page.getByTestId('insights-fact-value'),
          `${money(spent - (target.price ?? 0))} spent on the ${priced.length - 1} pieces with a price.`,
        );
        const stored = await app.waitForStored(
          'wardrobe',
          (value) => value.garments.find((garment) => garment.id === target.id)?.archived === true,
        );
        assert.equal(stored.garments.length, 32, 'archiving removes nothing');
        await page.getByTestId('toast-action').click();
        await expectText(
          page.getByTestId('insights-never-worn-title'),
          `${unworn} pieces have never been worn`,
        );
        await app.waitForStored(
          'wardrobe',
          (value) => value.garments.find((garment) => garment.id === target.id)?.archived === false,
        );
      });

      await t.step('what it is made of, and what is missing', async () => {
        await page.getByTestId('insights-categories').scrollIntoViewIfNeeded();
        await expectText(
          page.getByTestId('insights-categories-title'),
          /are the biggest group: \d+ of 32 pieces/,
        );
        await expectText(page.getByTestId('insights-category-onepiece'), 'None');
        await expectText(page.getByTestId('insights-colors-body'), /% neutrals/);
        await expectVisible(page.getByTestId('insights-color-black'));
        await page.getByTestId('insights-gaps').scrollIntoViewIfNeeded();
        await expectText(page.getByTestId('insights-gaps-title'), 'No gaps found');
        await app.shot('insights-end');
        await page.getByTestId('insights-gaps-shop').click();
        await expectPath(page, '/shop');
        await page.goBack();
        await page.getByTestId('insights-color-analysis').click();
        await expectPath(page, '/color-analysis');
      });
      assert.equal(
        t.stub.calls.filter((call) => call.route !== 'health').length,
        0,
        'insights never call the server',
      );
      expectNoWarnings(app);
    }),

    check('with little or no data each insight says what it needs', async (t) => {
      await t.step('no pieces: one way in, and sample pieces to look around with', async () => {
        const app = await t.open({
          seed: await seed('empty', { today: TODAY }),
          path: '/insights',
          now: MORNING,
        });
        const { page } = app;
        await expectVisible(page.getByTestId('insights-empty'));
        await expectCount(page.getByTestId('insights-glance'), 0);
        await app.shot('insights-empty');
        await page.getByTestId('insights-load-sample').click();
        await expectText(page.getByTestId('insights-headline'), '32 pieces, none logged as worn yet.');
        const stored = await app.waitForStored('wardrobe', (value) => value.garments.length === 32);
        assert.ok(stored.garments.every((garment) => garment.source === 'demo'));
        await app.close();
      });

      await t.step(
        'three pieces, nothing worn: needs instead of zeros, and the gaps that matter',
        async () => {
          const app = await t.open({
            seed: await seed('small', { today: TODAY }),
            path: '/insights',
            now: MORNING,
          });
          const { page } = app;
          await expectText(page.getByTestId('insights-headline'), '3 pieces, none logged as worn yet.');
          await expectCount(page.getByTestId('insights-worn-bar'), 0);
          await expectCount(page.getByTestId('insights-fact-wears'), 0);
          await expectVisible(page.getByTestId('insights-wear-needs-card'));
          await expectCount(page.getByTestId('insights-most-worn'), 0);
          await expectCount(page.getByTestId('insights-never-worn'), 0);
          await expectCount(page.getByTestId('insights-cost'), 0);
          await expectText(page.getByTestId('insights-categories-title'), 'Too few pieces to compare');
          await expectText(page.getByTestId('insights-colors-body'), 'With four or more pieces');
          await expectText(page.getByTestId('insights-gaps-title'), '3 gaps worth closing');
          await expectVisible(page.getByTestId('insights-gap-no_shoes'));
          await app.shot('insights-small');
          await page.getByTestId('insights-go-today').click();
          await expectPath(page, '/');
          expectNoWarnings(app);
          await app.close();
        },
      );

      await t.step('worn, but nothing priced: cost per wear asks for a price', async () => {
        const priced = (await seed('sample', { today: TODAY })).wardrobe.garments.filter(
          (garment) => garment.price !== null,
        );
        const patch = Object.fromEntries(priced.map((garment) => [garment.name, { price: null }]));
        const app = await t.open({
          seed: await seed('sample', { today: TODAY, patch }),
          path: '/insights',
          now: MORNING,
        });
        await expectCount(app.page.getByTestId('insights-fact-value'), 0);
        await expectVisible(app.page.getByTestId('insights-cost-needs'));
        await expectText(app.page.getByTestId('insights-cost-needs'), 'No prices yet');
        await app.page.getByTestId('insights-cost-open-wardrobe').click();
        await expectPath(app.page, '/wardrobe');
      });
    }),

    check('insights read well in every look', async (t) => {
      for (const look of LOOKS) {
        const app = await t.open({
          ...look,
          seed: await seed('large', { today: TODAY }),
          path: '/insights',
          now: MORNING,
        });
        const { page } = app;
        await expectVisible(page.getByTestId('insights-glance'));
        await expectScheme(page, look.scheme);
        await expectNoSidewaysOverflow(page);
        await app.shot('insights-looks');
        for (const section of ['insights-never-worn', 'insights-categories', 'insights-gaps']) {
          await page.getByTestId(section).scrollIntoViewIfNeeded();
          await expectNoSidewaysOverflow(page);
        }
        await app.shot('insights-looks-end');
        expectNoWarnings(app);
        await app.close();
      }
    }),

    // -----------------------------------------------------------------------------------------
    // Colour analysis
    // -----------------------------------------------------------------------------------------

    check('the colour quiz runs one question at a time and ends in a season that can be saved', async (t) => {
      const sample = await seed('sample', { today: TODAY });
      const app = await t.open({ seed: sample, path: '/color-analysis', now: MORNING });
      const { page } = app;

      await t.step('the overview offers both ways, and says why the photo is not ready', async () => {
        await expectVisible(page.getByTestId('color-intro'));
        await expectText(page.getByTestId('color-start-photo-status'), 'AI is part of Pro');
        await app.shot('color-intro');
        await page.getByTestId('color-start-quiz').click();
      });

      await t.step('a question must be answered to move on, and Back keeps the answer', async () => {
        await expectText(page.getByTestId('color-quiz-progress'), anyCase('Question 1 of 6'));
        await expectDisabled(page.getByTestId('color-quiz-next'));
        await expectCount(page.getByTestId('color-quiz-back'), 0);
        await answer(page, 'red');
        await expectText(page.getByTestId('color-quiz-progress'), anyCase('Question 2 of 6'));
        await expectDisabled(page.getByTestId('color-quiz-next'));
        await app.shot('color-quiz');
        await page.getByTestId('color-quiz-back').click();
        await expectText(page.getByTestId('color-quiz-progress'), anyCase('Question 1 of 6'));
        await expectChecked(page.getByTestId('color-quiz-option-red'));
        // Change the answer and carry on to the end.
        await answer(page, AUTUMN_ANSWERS[0]);
        for (const option of AUTUMN_ANSWERS.slice(1, 5)) await answer(page, option);
        await expectText(page.getByTestId('color-quiz-progress'), anyCase('Question 6 of 6'));
        await expectText(page.getByTestId('color-quiz-next'), 'See my colours');
        await answer(page, AUTUMN_ANSWERS[5]);
      });

      await t.step(
        'the result: the season, what it means, the palette by name, and the wardrobe against it',
        async () => {
          await expectText(page.getByTestId('color-result-season'), 'True Autumn');
          await expectText(page.getByTestId('color-result-status'), anyCase('not saved yet'));
          await expectText(page.getByTestId('color-result-traits'), 'Warm undertone');
          await expectText(page.getByTestId('color-result-meaning'), 'Earthy, golden colours are your best');
          await expectText(
            page.getByTestId('color-result-source'),
            'Worked out on this device from your answers',
          );
          await expectCount(page.getByTestId(/^color-palette-swatch-\d+$/), 12);
          await expectText(page.getByTestId('color-palette-swatch'), 'Mustard');
          await expectCount(page.getByTestId(/^color-avoid-swatch-\d+$/), 5);
          await expectText(page.getByTestId('color-avoid-swatch'), 'Icy blue');
          await expectText(
            page.getByTestId('color-wardrobe-summary'),
            /^\d+ of your 32 pieces sit in this palette\.$/,
          );
          // Brown leather is in an autumn palette; black is on its avoid list.
          await expectVisible(page.getByTestId(`color-match-${sample.garment('Brown penny loafers').id}`));
          await expectVisible(page.getByTestId('color-clashes'));
          await app.shot('color-result');
          const stored = await app.stored('profile');
          assert.equal(stored?.profile.colorProfile ?? null, null, 'nothing is stored before Save');
        },
      );

      await t.step('"Change my answers" goes back with the answers kept', async () => {
        await page.getByTestId('color-result-redo').click();
        await expectText(page.getByTestId('color-quiz-progress'), anyCase('Question 6 of 6'));
        await expectChecked(page.getByTestId(`color-quiz-option-${AUTUMN_ANSWERS[5]}`));
        await page.getByTestId('color-quiz-next').click();
        await expectText(page.getByTestId('color-result-season'), 'True Autumn');
      });

      await t.step('saving stores it with its source, and the profile shows it', async () => {
        await page.getByTestId('color-save').click();
        await expectText(page.getByTestId('toast'), 'True Autumn saved to your profile');
        await expectText(page.getByTestId('color-result-status'), /^your colour season$/i);
        await expectVisible(page.getByTestId('color-redo'));
        const stored = await app.waitForStored('profile', (value) => value.profile.colorProfile !== null);
        assert.equal(stored.profile.colorProfile?.season, 'true_autumn');
        assert.equal(stored.profile.colorProfile?.source, 'quiz');
        assert.equal(stored.profile.colorProfile?.palette.length, 12);
        await page.getByTestId('color-header-back').click();
        await expectPath(page, '/profile');
        await expectText(page.getByTestId('profile-color-season'), 'True Autumn');
        await expectText(page.getByTestId('profile-color-source'), 'From the colour quiz');
        await expectText(page.getByTestId('profile-row-color'), 'True Autumn');
      });

      assert.equal(t.stub.callsTo('colorAnalysis').length, 0, 'the quiz never calls the server');
      expectNoWarnings(app);
    }),

    check('a saved season can be opened, redone and removed', async (t) => {
      const app = await t.open({
        seed: await seed('sample', { today: TODAY, colorProfile: 'quiz' }),
        path: '/color-analysis',
        now: MORNING,
      });
      const { page } = app;
      const season = await page.getByTestId('color-result-season').innerText();
      await expectText(page.getByTestId('color-result-status'), /^your colour season$/i);
      await app.shot('color-saved');

      await t.step('doing it again keeps the saved season until a new one is saved', async () => {
        await page.getByTestId('color-redo').click();
        await expectVisible(page.getByTestId('color-redo-sheet'));
        await app.shot('color-redo-sheet');
        await page.getByTestId('color-redo-quiz').click();
        await expectText(page.getByTestId('color-quiz-progress'), anyCase('Question 1 of 6'));
        for (const option of AUTUMN_ANSWERS) await answer(page, option);
        await expectText(page.getByTestId('color-result-season'), 'True Autumn');
        if (season !== 'True Autumn') {
          await expectText(page.getByTestId('color-replace-note'), `Saving replaces ${season}`);
        }
        const stored = await app.stored('profile');
        assert.notEqual(stored?.profile.colorProfile ?? null, null, 'the saved season is still there');
        // Leaving without saving changes nothing.
        await page.getByTestId('color-header-back').click();
        await expectText(page.getByTestId('color-quiz-progress'), anyCase('Question 6 of 6'));
        await page.getByTestId('color-header-back').click();
        await expectText(page.getByTestId('color-result-season'), season);
      });

      await t.step('removing asks first, and can be undone', async () => {
        await page.getByTestId('color-remove').scrollIntoViewIfNeeded();
        await page.getByTestId('color-remove').click();
        await expectVisible(page.getByTestId('confirm-dialog'));
        await page.getByTestId('confirm-dialog-cancel').click();
        await expectText(page.getByTestId('color-result-season'), season);
        await page.getByTestId('color-remove').click();
        await page.getByTestId('confirm-dialog-confirm').click();
        await expectVisible(page.getByTestId('color-intro'));
        await app.waitForStored('profile', (value) => value.profile.colorProfile === null);
        await page.getByTestId('toast-action').click();
        await expectText(page.getByTestId('color-result-season'), season);
        await app.waitForStored('profile', (value) => value.profile.colorProfile !== null);
      });
      expectNoWarnings(app);
    }),

    check(
      'colours from a photo: said where it goes, read by the server, saved as the AI stylist’s',
      async (t) => {
        const app = await t.open({
          seed: await seed('pro', { today: TODAY }),
          path: '/color-analysis?mode=photo',
          now: MORNING,
        });
        const { page } = app;

        await t.step('before any picker opens, the screen says where the photo goes', async () => {
          await expectHidden(page.getByTestId('color-ai-notice'));
          await expectText(
            page.getByTestId('color-photo-privacy'),
            'sent to the AI server for this one reading',
          );
          await expectText(page.getByTestId('color-photo-privacy'), 'Stock does not store it');
          await expectCount(page.getByTestId('color-photo-send'), 0);
          await page.getByTestId('color-photo-add').click();
          await expectText(
            page.getByTestId('color-photo-source'),
            'Sent to the AI server for this reading only',
          );
          await app.shot('color-photo-source');
          await chooseFiles(
            page,
            () => page.getByTestId('color-photo-source-library').click(),
            await aFace(),
          );
          await expectVisible(page.getByTestId('color-photo-image'));
          assert.equal(t.stub.callsTo('colorAnalysis').length, 0, 'choosing a photo sends nothing');
        });

        await t.step('while the server reads it the photo stays, and the call can be cancelled', async () => {
          const hold = t.stub.stallNext('colorAnalysis');
          await page.getByTestId('color-photo-send').click();
          await hold.reached;
          await expectVisible(page.getByTestId('color-photo-working'));
          await expectCount(page.getByTestId('color-photo-change'), 0);
          await app.shot('color-photo-working');
          await page.getByTestId('color-photo-cancel').click();
          hold.release();
          await expectHidden(page.getByTestId('color-photo-working'));
          await expectVisible(page.getByTestId('color-photo-send'));
          await expectVisible(page.getByTestId('color-photo-image'));
          await expectHidden(page.getByTestId('color-failure'));
        });

        await t.step('the answer is shown as the AI stylist’s, and only the photo was sent', async () => {
          await page.getByTestId('color-photo-send').click();
          await expectText(page.getByTestId('color-result-season'), 'True Autumn');
          await expectText(page.getByTestId('color-result-source'), 'Read from your photo by the AI stylist');
          await expectText(page.getByTestId('color-result-status'), anyCase('not saved yet'));
          await app.shot('color-photo-result');
          const call = t.stub.callsTo('colorAnalysis').at(-1);
          assert.ok(call, 'the colour route was called');
          const body = call.body as Record<string, unknown> & {
            image: { mediaType: string; base64: string };
          };
          assert.deepEqual(Object.keys(body), ['image'], 'nothing but the photo is in the request');
          assert.equal(body.image.mediaType, 'image/jpeg');
          assert.ok(body.image.base64.length > 100);
        });

        await t.step('saving stores the source, and no photo is kept', async () => {
          await page.getByTestId('color-save').click();
          const stored = await app.waitForStored('profile', (value) => value.profile.colorProfile !== null);
          assert.equal(stored.profile.colorProfile?.source, 'ai');
          assert.equal(stored.profile.colorProfile?.season, 'true_autumn');
          await expectText(page.getByTestId('color-result-source'), 'Read from your photo by the AI stylist');
          assert.equal(await storedImageCount(page), 0, 'the selfie is not in the image store');
          // Going back to the photo path starts with an empty frame: the selfie was let go.
          await page.getByTestId('color-redo').click();
          await page.getByTestId('color-redo-photo').click();
          await expectVisible(page.getByTestId('color-photo-add'));
          await expectCount(page.getByTestId('color-photo-image'), 0);
        });
        expectNoWarnings(app);
      },
    ),

    check(
      'a photo that will not do asks for another; a failed reading keeps the photo and retries',
      async (t) => {
        const app = await t.open({
          seed: await seed('pro', { today: TODAY }),
          path: '/color-analysis?mode=photo',
          now: MORNING,
        });
        const { page } = app;

        await t.step(
          'not a face: the server’s own sentence, and another photo instead of a retry',
          async () => {
            await addSelfie(app, await garmentPhoto({ shape: 'tee', color: PHOTO_COLORS.navy }));
            await page.getByTestId('color-photo-send').click();
            await expectVisible(page.getByTestId('color-failure'));
            await expectText(page.getByTestId('color-failure'), 'That photo will not work');
            await expectVisible(page.getByTestId('color-photo-image'));
            await expectCount(page.getByTestId('color-failure-retry'), 0);
            await expectCount(page.getByTestId('color-photo-send'), 0);
            await app.shot('color-photo-unusable');
            await page.getByTestId('color-rephoto').click();
            await chooseFiles(
              page,
              () => page.getByTestId('color-photo-source-library').click(),
              await aFace(),
            );
            await expectHidden(page.getByTestId('color-failure'));
            await expectVisible(page.getByTestId('color-photo-send'));
          },
        );

        await t.step('server trouble: the error, the photo kept, and a retry that works', async () => {
          t.stub.failNext('colorAnalysis', 'internal');
          await page.getByTestId('color-photo-send').click();
          await expectVisible(page.getByTestId('color-failure'));
          await expectText(page.getByTestId('color-failure'), 'The AI stylist could not answer');
          await expectVisible(page.getByTestId('color-photo-image'));
          await expectCount(page.getByTestId('color-result'), 0);
          await app.shot('color-photo-failed');
          await page.getByTestId('color-failure-retry').click();
          await expectText(page.getByTestId('color-result-season'), 'True Autumn');
          const stored = await app.stored('profile');
          assert.equal(stored?.profile.colorProfile ?? null, null, 'a result is never saved by itself');
        });
        expectNoWarnings(app);
      },
    ),

    check(
      'when the photo path is not available the screen says why, offers the fix, and the quiz works',
      async (t) => {
        await t.step('free plan: part of Pro', async () => {
          const app = await t.open({
            seed: await seed('sample', { today: TODAY }),
            path: '/color-analysis?mode=photo',
            now: MORNING,
          });
          const { page } = app;
          await expectVisible(page.getByTestId('color-photo-lead'));
          await expectText(page.getByTestId('color-ai-notice-title'), 'AI is part of Pro');
          await expectText(page.getByTestId('color-ai-notice'), 'The quiz gives you a season on this device');
          await expectCount(page.getByTestId('color-photo'), 0);
          await expectCount(page.getByTestId('color-photo-privacy'), 0);
          await app.shot('color-photo-not-pro');
          await page.getByTestId('color-ai-notice-fix').click();
          await expectPath(page, /\/paywall/);
          assert.match(page.url(), /reason=ai/);
          await page.goBack();
          await page.getByTestId('color-use-quiz').click();
          await expectText(page.getByTestId('color-quiz-progress'), anyCase('Question 1 of 6'));
          await app.close();
        });

        await t.step('Pro, not agreed yet: asked once, and nothing is sent before', async () => {
          const app = await t.open({
            seed: await seed('pro', { today: TODAY, aiConsent: false }),
            path: '/color-analysis?mode=photo',
            now: MORNING,
          });
          const { page } = app;
          await expectText(page.getByTestId('color-ai-notice-title'), 'AI needs your go-ahead');
          await expectCount(page.getByTestId('color-photo'), 0);
          await app.shot('color-photo-no-consent');
          await page.getByTestId('color-ai-notice-fix').click();
          await expectVisible(page.getByTestId('ai-consent-sheet'));
          await page.getByTestId('ai-consent-decline').click();
          await expectHidden(page.getByTestId('ai-consent-sheet'));
          await expectText(page.getByTestId('color-ai-notice-title'), 'AI needs your go-ahead');
          await page.getByTestId('color-ai-notice-fix').click();
          await page.getByTestId('ai-consent-allow').click();
          await expectHidden(page.getByTestId('color-ai-notice'));
          await expectVisible(page.getByTestId('color-photo-add'));
          const stored = await app.waitForStored('profile', (value) => value.settings.aiConsent === true);
          assert.equal(stored.isPro, true);
          assert.equal(t.stub.callsTo('colorAnalysis').length, 0);
          await app.close();
        });

        await t.step('the server is down: try again, and it comes back', async () => {
          const app = await t.open({
            seed: await seed('pro', { today: TODAY }),
            path: '/color-analysis?mode=photo',
            now: MORNING,
            server: 'unreachable',
          });
          const { page } = app;
          await expectText(page.getByTestId('color-ai-notice-title'), 'The AI server is not answering');
          await expectCount(page.getByTestId('color-photo'), 0);
          await app.shot('color-photo-unreachable');
          await page.getByTestId('color-ai-notice-fix').click();
          await expectText(page.getByTestId('toast'), 'The AI server is not answering');
          app.setServerReachable(true);
          await page.getByTestId('color-ai-notice-fix').click();
          await expectHidden(page.getByTestId('color-ai-notice'));
          await expectVisible(page.getByTestId('color-photo-add'));
          await app.close();
        });

        await t.step('the server has no model: said plainly, checked again on request', async () => {
          t.stub.setAiConfigured(false);
          const app = await t.open({
            seed: await seed('pro', { today: TODAY }),
            path: '/color-analysis?mode=photo',
            now: MORNING,
          });
          const { page } = app;
          await expectText(page.getByTestId('color-ai-notice-title'), 'The AI server has no model');
          await expectCount(page.getByTestId('color-photo'), 0);
          await app.shot('color-photo-no-model');
          // From the quiz, back leads to the overview, which says the same in one line.
          await page.getByTestId('color-use-quiz').click();
          await page.getByTestId('color-header-back').click();
          await expectText(page.getByTestId('color-start-photo-status'), 'The AI server has no model');
          await page.getByTestId('color-header-back').click();
          await expectPath(page, '/profile');
          t.stub.setAiConfigured(true);
          assert.equal(t.stub.callsTo('colorAnalysis').length, 0);
        });
      },
    ),

    check('colour analysis reads well in every look', async (t) => {
      for (const look of LOOKS) {
        const app = await t.open({
          ...look,
          seed: await seed('sample', { today: TODAY, colorProfile: 'quiz' }),
          path: '/color-analysis',
          now: MORNING,
        });
        const { page } = app;
        await expectVisible(page.getByTestId('color-result'));
        await expectScheme(page, look.scheme);
        await expectNoSidewaysOverflow(page);
        await app.shot('color-looks');
        await page.getByTestId('color-wardrobe').scrollIntoViewIfNeeded();
        await expectNoSidewaysOverflow(page);
        await app.shot('color-looks-wardrobe');
        await app.goto('/color-analysis?mode=quiz');
        await expectVisible(page.getByTestId('color-quiz'));
        await expectNoSidewaysOverflow(page);
        await app.shot('color-looks-quiz');
        expectNoWarnings(app);
        await app.close();
      }
    }),

    // -----------------------------------------------------------------------------------------
    // Settings
    // -----------------------------------------------------------------------------------------

    check('settings: theme and units apply at once and are stored', async (t) => {
      const app = await t.open({
        seed: await seed('sample', { today: TODAY }),
        path: '/settings',
        now: MORNING,
      });
      const { page } = app;

      await t.step('the theme follows the choice, whatever the device says', async () => {
        await expectScheme(page, 'light');
        await expectText(page.getByTestId('settings-theme-note'), 'Follows this device');
        await page.getByTestId('settings-theme-dark').click();
        await expectScheme(page, 'dark');
        await expectText(page.getByTestId('settings-theme-note'), 'Always dark');
        await app.waitForStored('profile', (value) => value.settings.themeMode === 'dark');
        await app.shot('settings-dark');
        await page.getByTestId('settings-theme-light').click();
        await expectScheme(page, 'light');
        await page.getByTestId('settings-theme-system').click();
        await app.waitForStored('profile', (value) => value.settings.themeMode === 'system');
      });

      await t.step('the unit changes what the forecast reads', async () => {
        await expectText(page.getByTestId('settings-weather-now-temperature'), '18°');
        await page.getByTestId('settings-units-imperial').click();
        await expectText(page.getByTestId('settings-weather-now-temperature'), '64°');
        await app.waitForStored('profile', (value) => value.settings.units === 'imperial');
        await page.getByTestId('settings-units-metric').click();
        await expectText(page.getByTestId('settings-weather-now-temperature'), '18°');
      });

      await t.step('haptics and the reminder are honest about a browser', async () => {
        await expectDisabled(page.getByTestId('settings-haptics'));
        await expectText(page.getByTestId('settings-haptics'), 'Not available in a browser');
        await expectDisabled(page.getByTestId('settings-reminder-toggle'));
        await expectChecked(page.getByTestId('settings-reminder-toggle'), false);
        await expectText(page.getByTestId('settings-reminder-note'), 'Reminders need the phone app');
        await expectCount(page.getByTestId('settings-reminder-hour'), 0);
        const stored = await app.stored('profile');
        assert.equal(stored?.settings.dailyReminder.enabled ?? false, false);
      });

      await t.step('about: the version, the weather source, and that purchases are simulated', async () => {
        await page.getByTestId('settings-about').scrollIntoViewIfNeeded();
        await expectText(page.getByTestId('settings-version'), /\d+\.\d+\.\d+/);
        await expectText(page.getByTestId('settings-open-meteo'), 'Weather data by Open-Meteo');
        await expectText(page.getByTestId('settings-billing'), 'Purchases are simulated');
        await expectText(page.getByTestId('settings-billing'), 'This build does not charge');
        await app.shot('settings-about');
      });
      expectNoWarnings(app);
    }),

    check('settings: the weather follows a place found by name, the device, or nothing', async (t) => {
      await t.step('a place by name: searched, picked, shown', async () => {
        const app = await t.open({
          seed: await seed('sample', { today: TODAY }),
          path: '/settings?section=weather',
          now: MORNING,
        });
        const { page } = app;
        await expectInView(page, 'settings-weather');
        await expectChecked(page.getByTestId('settings-weather-manual'));
        await expectText(page.getByTestId('settings-place-name'), 'Lisbon');
        await expectText(page.getByTestId('settings-weather-now'), 'Lisbon');
        await page.getByTestId('settings-place-change').click();
        await page.getByTestId('settings-place-search').fill('zz');
        await expectVisible(page.getByTestId('settings-place-empty'));
        await page.getByTestId('settings-place-search').fill('Ber');
        await expectVisible(page.getByTestId('settings-place-results'));
        await app.shot('settings-place-search');
        await page.getByTestId('settings-place-result-0').click();
        await expectText(page.getByTestId('settings-place-name'), 'Berlin');
        const stored = await app.waitForStored('profile', (value) =>
          /^Berlin/.test(value.settings.location.name ?? ''),
        );
        assert.equal(stored.settings.location.mode, 'manual');
        assert.equal(typeof stored.settings.location.latitude, 'number');
        await expectText(page.getByTestId('settings-weather-now'), 'Berlin');
      });

      await t.step('off: nothing is fetched, and the screen says what outfits assume', async () => {
        const app = await t.open({
          seed: await seed('sample', { today: TODAY }),
          path: '/settings?section=weather',
          now: MORNING,
        });
        const { page } = app;
        await expectVisible(page.getByTestId('settings-weather-now'));
        const fetched = app.weather.requests.filter((request) => request.kind === 'forecast').length;
        await page.getByTestId('settings-weather-off').click();
        await expectChecked(page.getByTestId('settings-weather-off'));
        await expectText(page.getByTestId('settings-weather-status-off'), 'Weather is off');
        await expectCount(page.getByTestId('settings-weather-now'), 0);
        await app.waitForStored('profile', (value) => value.settings.location.mode === 'off');
        assert.equal(app.weather.requests.filter((request) => request.kind === 'forecast').length, fetched);
        // The place is remembered: choosing it again brings the forecast straight back.
        await page.getByTestId('settings-weather-manual').click();
        await expectText(page.getByTestId('settings-place-name'), 'Lisbon');
        await expectVisible(page.getByTestId('settings-weather-now'));
        await app.close();
      });

      await t.step('the device, allowed: the forecast for where it is', async () => {
        const app = await t.open({
          seed: await seed('sample', { today: TODAY, location: 'off' }),
          path: '/settings?section=weather',
          now: MORNING,
          geolocation: { latitude: 59.91, longitude: 10.75 },
        });
        const { page } = app;
        await expectChecked(page.getByTestId('settings-weather-off'));
        await page.getByTestId('settings-weather-device').click();
        await expectVisible(page.getByTestId('settings-weather-now-temperature'));
        await expectCount(page.getByTestId('settings-weather-problem'), 0);
        const stored = await app.waitForStored(
          'profile',
          (value) => value.settings.location.mode === 'device',
        );
        assert.equal(stored.settings.location.name, null);
        await app.close();
      });

      await t.step(
        'the device, refused: says so, offers to ask again, and a place by name instead',
        async () => {
          const app = await t.open({
            seed: await seed('sample', { today: TODAY, location: 'device' }),
            path: '/settings?section=weather',
            now: MORNING,
          });
          const { page } = app;
          await expectVisible(page.getByTestId('settings-weather-problem'));
          await expectText(
            page.getByTestId('settings-weather-problem'),
            /Location (has not been allowed|is blocked)/,
          );
          await expectVisible(page.getByTestId('settings-weather-retry'));
          await expectCount(page.getByTestId('settings-weather-now'), 0);
          await app.shot('settings-weather-refused');
          await page.getByTestId('settings-weather-use-place').click();
          await expectChecked(page.getByTestId('settings-weather-manual'));
          await expectVisible(page.getByTestId('settings-place-search'));
          await expectText(
            page.getByTestId('settings-place-hint'),
            'Weather stays off until a place is picked',
          );
          await page.getByTestId('settings-place-search').fill('Oslo');
          await page.getByTestId('settings-place-result-0').click();
          await expectText(page.getByTestId('settings-weather-now'), 'Oslo');
          await expectCount(page.getByTestId('settings-weather-problem'), 0);
        },
      );
    }),

    check(
      'settings: the AI server is reported as it is, and consent is a switch with the list of what is sent',
      async (t) => {
        const app = await t.open({
          seed: await seed('sample', { today: TODAY }),
          path: '/settings?section=ai',
          now: MORNING,
        });
        const { page } = app;

        await t.step('the section is where the link pointed', async () => {
          await expectInView(page, 'settings-ai');
          await expectText(page.getByTestId('settings-server-state'), anyCase('Connected'));
          await expectText(page.getByTestId('settings-server-host'), /127\.0\.0\.1:\d+/);
          await app.shot('settings-ai');
        });

        await t.step('consent: off until switched on, with exactly what would be sent', async () => {
          await expectChecked(page.getByTestId('settings-consent-toggle'), false);
          await expectText(page.getByTestId('settings-consent-toggle'), 'Off. Nothing leaves this device.');
          await expectText(page.getByTestId('settings-consent-details'), anyCase('What would be sent'));
          await expectText(page.getByTestId('settings-consent-details'), 'Photos you pick for a feature');
          await expectText(
            page.getByTestId('settings-consent-details'),
            'the forecast without the name of the place',
          );
          await expectText(
            page.getByTestId('settings-consent-details'),
            'Never sent: wardrobe photos you have not picked, prices, brands, notes, your name and your location',
          );
          await page.getByTestId('settings-consent-toggle').click();
          await expectChecked(page.getByTestId('settings-consent-toggle'));
          await expectText(page.getByTestId('settings-consent-details'), anyCase('What is sent'));
          await app.waitForStored('profile', (value) => value.settings.aiConsent === true);
          await page.getByTestId('settings-consent-toggle').click();
          await app.waitForStored('profile', (value) => value.settings.aiConsent === false);
        });

        await t.step('the plan row says AI is part of Pro and leads to it', async () => {
          await expectText(page.getByTestId('settings-ai-plan'), 'The AI features are part of Pro');
          await page.getByTestId('settings-ai-plan').click();
          await expectPath(page, /\/paywall/);
          assert.match(page.url(), /reason=ai/);
          await page.goBack();
          await expectPath(page, '/settings');
        });

        await t.step('a re-check finds the server gone, then back, then without a model', async () => {
          const health = t.stub.callsTo('health').length;
          app.setServerReachable(false);
          await page.getByTestId('settings-server-check').click();
          await expectText(page.getByTestId('settings-server-state'), anyCase('Not answering'));
          await expectText(page.getByTestId('settings-server-message'), 'did not answer the last check');
          await app.shot('settings-ai-unreachable');
          app.setServerReachable(true);
          await page.getByTestId('settings-server-check').click();
          await expectText(page.getByTestId('settings-server-state'), anyCase('Connected'));
          assert.ok(t.stub.callsTo('health').length > health, 'the health route was asked again');
          t.stub.setAiConfigured(false);
          await page.getByTestId('settings-server-check').click();
          await expectText(page.getByTestId('settings-server-state'), anyCase('No model'));
          await expectText(page.getByTestId('settings-server-message'), 'has not been given a model');
          await app.shot('settings-ai-no-model');
          t.stub.setAiConfigured(true);
          await page.getByTestId('settings-server-check').click();
          await expectText(page.getByTestId('settings-server-state'), anyCase('Connected'));
        });
        expectNoWarnings(app);
      },
    ),

    check(
      'settings: a backup goes out as a file and comes back only after it has been shown and confirmed',
      async (t) => {
        const sample = await seed('sample', { today: TODAY, photos: 2 });
        const app = await t.open({ seed: sample, path: '/settings?section=data', now: MORNING });
        const { page } = app;
        await expectInView(page, 'settings-data');
        assert.equal(await storedImageCount(page), 2);

        let exported = '';
        await t.step('export: one JSON file with everything but the photos', async () => {
          const saved = await captureDownload(page, () => page.getByTestId('settings-export').click());
          assert.match(saved.name, /^stock-backup-\d{4}-\d{2}-\d{2}\.json$/);
          await expectText(page.getByTestId('toast'), `Saved as ${saved.name}`);
          const document = JSON.parse(saved.text) as {
            app: string;
            garments: { name: string }[];
            outfits: unknown[];
            wearLogs: unknown[];
            plans: unknown[];
            profile: { displayName: string | null };
            settings: { units: string };
          };
          assert.equal(document.app, 'stock');
          assert.equal(document.garments.length, 32);
          assert.equal(document.outfits.length, sample.wardrobe.outfits.length);
          assert.equal(document.wearLogs.length, sample.wardrobe.wearLogs.length);
          assert.equal(document.plans.length, sample.wardrobe.plans.length);
          assert.equal(document.profile.displayName, 'Sam');
          assert.ok(!saved.text.includes('base64'), 'no photo data is in the file');
          exported = saved.text;
        });

        await t.step('a file that is not a backup is refused, and nothing changes', async () => {
          await chooseFiles(page, () => page.getByTestId('settings-import').click(), {
            name: 'holiday.json',
            mimeType: 'application/json',
            buffer: Buffer.from('{"photos":["beach.jpg"]}'),
          });
          await expectVisible(page.getByTestId('settings-import-error'));
          await expectText(page.getByTestId('settings-import-error'), 'That file is not a Stock backup');
          await expectText(page.getByTestId('settings-import-error'), 'Nothing on this device was changed');
          await expectCount(page.getByTestId('settings-restore-sheet'), 0);
          const stored = await app.stored('wardrobe');
          assert.equal(stored?.garments.length ?? 32, 32);
          await app.shot('settings-import-refused');
        });

        const other = await seed('small', {
          today: TODAY,
          aiConsent: true,
          units: 'imperial',
          profile: { displayName: 'Alex' },
        });

        await t.step(
          'a backup is shown before anything is replaced, and Cancel replaces nothing',
          async () => {
            await chooseFiles(
              page,
              () => page.getByTestId('settings-import-retry').click(),
              backupFile(other),
            );
            await expectVisible(page.getByTestId('settings-restore-sheet'));
            await expectHidden(page.getByTestId('settings-import-error'));
            await expectText(
              page.getByTestId('settings-restore-sheet'),
              'Exported on Tuesday 1 December 2026',
            );
            await expectText(page.getByTestId('settings-restore-contents'), '3 pieces');
            await expectText(page.getByTestId('settings-restore-contents'), 'Profile and settings for Alex');
            await expectText(
              page.getByTestId('settings-restore-warning'),
              `It replaces what is on this device now: 32 pieces, ${sample.wardrobe.outfits.length} saved outfits`,
            );
            await app.shot('settings-restore-sheet');
            await page.getByTestId('settings-restore-cancel').click();
            await expectHidden(page.getByTestId('settings-restore-sheet'));
            const stored = await app.stored('wardrobe');
            assert.equal(stored?.garments.length ?? 32, 32);
            assert.equal(await storedImageCount(page), 2);
          },
        );

        await t.step(
          'confirming replaces the data, deletes photos nothing uses, and keeps this device’s consent',
          async () => {
            await chooseFiles(page, () => page.getByTestId('settings-import').click(), backupFile(other));
            await page.getByTestId('settings-restore-confirm').click();
            await expectHidden(page.getByTestId('settings-restore-sheet'));
            await expectText(page.getByTestId('toast'), 'Backup restored: 3 pieces');
            const wardrobe = await app.waitForStored('wardrobe', (value) => value.garments.length === 3);
            assert.deepEqual(wardrobe.garments.map((garment) => garment.name).sort(), [
              'Dark indigo jeans',
              'Navy blazer',
              'White crew tee',
            ]);
            assert.equal(wardrobe.outfits.length, 0);
            const profile = await app.waitForStored(
              'profile',
              (value) => value.profile.displayName === 'Alex',
            );
            assert.equal(profile.settings.units, 'imperial');
            assert.equal(profile.settings.aiConsent, false, 'consent is not inherited from a file');
            await eventually(
              () => storedImageCount(page),
              (count) => count === 0,
              (last) => `expected the unused photos to be deleted, and ${String(last)} were left`,
            );
            // Nothing left of the samples to remove.
            await expectVisible(page.getByTestId('settings-sample-load'));
          },
        );

        await t.step('the exported file brings the first wardrobe back', async () => {
          await chooseFiles(page, () => page.getByTestId('settings-import').click(), {
            name: 'stock-backup.json',
            mimeType: 'application/json',
            buffer: Buffer.from(exported),
          });
          await expectText(page.getByTestId('settings-restore-contents'), '32 pieces');
          await expectText(page.getByTestId('settings-restore-photos'), '2 pieces in the file had a photo');
          await page.getByTestId('settings-restore-confirm').click();
          const wardrobe = await app.waitForStored('wardrobe', (value) => value.garments.length === 32);
          assert.equal(wardrobe.outfits.length, sample.wardrobe.outfits.length);
          assert.equal(wardrobe.wearLogs.length, sample.wardrobe.wearLogs.length);
          await app.waitForStored('profile', (value) => value.profile.displayName === 'Sam');
        });
        expectNoWarnings(app);
      },
    ),

    check(
      'settings: sample pieces, the conversation, and an erase that cannot be tapped through',
      async (t) => {
        await t.step(
          'the sample pieces are removed after a confirmation, with their photos, and can be loaded again',
          async () => {
            const app = await t.open({
              seed: await seed('sample', { today: TODAY, photos: 1 }),
              path: '/settings?section=data',
              now: MORNING,
            });
            const { page } = app;
            assert.equal(await storedImageCount(page), 1);
            await expectText(
              page.getByTestId('settings-sample-remove'),
              '32 sample pieces are in your wardrobe',
            );
            await page.getByTestId('settings-sample-remove').click();
            await expectVisible(page.getByTestId('confirm-dialog'));
            await page.getByTestId('confirm-dialog-cancel').click();
            await expectVisible(page.getByTestId('settings-sample-remove'));
            await page.getByTestId('settings-sample-remove').click();
            await page.getByTestId('confirm-dialog-confirm').click();
            await expectText(page.getByTestId('toast'), '32 sample pieces removed');
            await app.waitForStored('wardrobe', (value) => value.garments.length === 0);
            await eventually(
              () => storedImageCount(page),
              (count) => count === 0,
              (last) => `expected the sample piece's photo to be deleted, and ${String(last)} were left`,
            );
            await page.getByTestId('settings-sample-load').click();
            await expectText(page.getByTestId('toast'), '32 sample pieces added');
            await app.waitForStored('wardrobe', (value) => value.garments.length === 32);
            await expectVisible(page.getByTestId('settings-sample-remove'));
            expectNoWarnings(app);
            await app.close();
          },
        );

        const app = await t.open({
          seed: await seed('atLimit', { today: TODAY, chat: 'short', photos: 2, colorProfile: 'quiz' }),
          path: '/settings?section=data',
          now: MORNING,
        });
        const { page } = app;
        const before = await seed('atLimit', { today: TODAY });

        await t.step('with no sample pieces, loading them is what is offered', async () => {
          await expectVisible(page.getByTestId('settings-sample-load'));
          await expectCount(page.getByTestId('settings-sample-remove'), 0);
        });

        await t.step('the conversation is cleared after a confirmation', async () => {
          await expectEnabled(page.getByTestId('settings-clear-chat'));
          await expectText(page.getByTestId('settings-clear-chat'), /\d+ messages with the stylist/);
          await page.getByTestId('settings-clear-chat').click();
          await page.getByTestId('confirm-dialog-confirm').click();
          await expectText(page.getByTestId('toast'), 'Conversation cleared');
          await expectDisabled(page.getByTestId('settings-clear-chat'));
          await expectText(page.getByTestId('settings-clear-chat'), 'There are no messages');
          await app.waitForStored('chat', (value) => value.messages.length === 0);
        });

        await t.step('erase: says what goes, and stays locked until the word is typed', async () => {
          assert.equal(await storedImageCount(page), 2);
          await page.getByTestId('settings-erase').click();
          await expectVisible(page.getByTestId('settings-erase-sheet'));
          await expectText(
            page.getByTestId('settings-erase-summary'),
            `This removes ${before.wardrobe.garments.length} pieces`,
          );
          await expectText(page.getByTestId('settings-erase-summary'), 'There is no undo.');
          await expectDisabled(page.getByTestId('settings-erase-confirm'));
          await page.getByTestId('settings-erase-input').fill('eras');
          await expectDisabled(page.getByTestId('settings-erase-confirm'));
          await app.shot('settings-erase');
          // A press on the locked button does nothing.
          await page.getByTestId('settings-erase-confirm').click({ force: true });
          await expectVisible(page.getByTestId('settings-erase-sheet'));
          const untouched = await app.stored('wardrobe');
          assert.equal(
            untouched?.garments.length ?? before.wardrobe.garments.length,
            before.wardrobe.garments.length,
          );
          await page.getByTestId('settings-erase-cancel').click();
          await expectHidden(page.getByTestId('settings-erase-sheet'));
          // Opening it again starts locked: the half-typed word is gone.
          await page.getByTestId('settings-erase').click();
          await expectDisabled(page.getByTestId('settings-erase-confirm'));
        });

        await t.step('a backup can be taken from inside the sheet', async () => {
          const saved = await captureDownload(page, () => page.getByTestId('settings-erase-export').click());
          await expectText(page.getByTestId('settings-erase-exported'), `Saved as ${saved.name}`);
          assert.equal(
            (JSON.parse(saved.text) as { garments: unknown[] }).garments.length,
            before.wardrobe.garments.length,
          );
        });

        await t.step('with the word typed, everything goes and the app starts over', async () => {
          await page.getByTestId('settings-erase-input').fill('Erase');
          await expectEnabled(page.getByTestId('settings-erase-confirm'));
          await page.getByTestId('settings-erase-confirm').click();
          await expectPath(page, '/onboarding');
          const wardrobe = await app.waitForStored('wardrobe', (value) => value.garments.length === 0);
          assert.equal(wardrobe.outfits.length + wardrobe.wearLogs.length + wardrobe.plans.length, 0);
          const profile = await app.waitForStored('profile', (value) => value.onboardingCompleted === false);
          assert.equal(profile.profile.displayName, null);
          assert.equal(profile.profile.colorProfile, null);
          assert.equal(profile.settings.location.mode, 'off');
          await eventually(
            () => storedImageCount(page),
            (count) => count === 0,
            (last) => `expected every photo to be deleted, and ${String(last)} were left`,
          );
          // And it stays that way.
          await app.reload();
          await expectPath(page, '/onboarding');
        });
        expectNoWarnings(app);
      },
    ),

    check('settings read well in every look, and a link to a section opens at that section', async (t) => {
      for (const look of LOOKS) {
        const app = await t.open({
          ...look,
          seed: await seed('pro', { today: TODAY }),
          path: '/settings',
          now: MORNING,
        });
        const { page } = app;
        await expectVisible(page.getByTestId('settings-appearance'));
        await expectScheme(page, look.scheme);
        await expectNoSidewaysOverflow(page);
        await app.shot('settings-looks');
        for (const section of ['settings-reminder', 'settings-ai', 'settings-data', 'settings-about']) {
          await page.getByTestId(section).scrollIntoViewIfNeeded();
          await expectNoSidewaysOverflow(page);
        }
        await app.shot('settings-looks-end');
        expectNoWarnings(app);
        await app.close();
      }

      for (const section of ['weather', 'reminder', 'ai', 'data'] as const) {
        const app = await t.open({
          seed: await seed('sample', { today: TODAY }),
          path: `/settings?section=${section}`,
          now: MORNING,
        });
        await expectInView(app.page, `settings-${section}`);
        await app.close();
      }

      await t.step(
        'an unknown section is ignored, and back leads to the profile on a direct link',
        async () => {
          const app = await t.open({
            seed: await seed('sample', { today: TODAY }),
            path: '/settings?section=nonsense',
            now: MORNING,
          });
          await expectInView(app.page, 'settings-appearance');
          await app.page.getByTestId('settings-header-back').click();
          await expectPath(app.page, '/profile');
        },
      );
    }),
  ],
});
