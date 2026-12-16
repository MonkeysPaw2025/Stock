/**
 * The Stylist tab and its three tools (outfit check, battle, purchase advice), against a build
 * with an AI server.
 *
 * What a regression here would break: who answers in the chat and how each reply is marked;
 * streaming, stopping and retrying; the conversation surviving a reload; and, for each tool, the
 * on-device answer that always works, the AI answer, every reason the AI answer is not on offer,
 * and a failed call that keeps what the user gave it. The on-device and the AI results must
 * never be passed off as each other.
 */
import {
  LOOKS,
  PHOTO_COLORS,
  assert,
  blankPhoto,
  check,
  chooseFiles,
  defineFlow,
  dismissWithEscape,
  eventually,
  expectCount,
  expectDisabled,
  expectHidden,
  expectPath,
  expectScheme,
  expectText,
  expectValue,
  expectVisible,
  garmentPhoto,
  personPhoto,
  seed,
  stubChatReply,
} from '../lib';
import type { AppHandle, Locator, Page, PhotoFile } from '../lib';

// -------------------------------------------------------------------------------------------------
// Helpers
// -------------------------------------------------------------------------------------------------

const replies = (page: Page): Locator => page.getByTestId('stylist-reply');
const questions = (page: Page): Locator => page.getByTestId('stylist-question');
const lastReply = (page: Page): Locator => replies(page).last();
const inLastReply = (page: Page, part: string): Locator =>
  lastReply(page).getByTestId(`stylist-reply-${part}`);

/** Types into the composer and sends with Enter. */
async function ask(page: Page, text: string): Promise<void> {
  await page.getByTestId('stylist-input').fill(text);
  await page.getByTestId('stylist-input').press('Enter');
}

/** Puts a photo into a slot through its "camera or library" sheet. */
async function addPhoto(app: AppHandle, slot: string, file: PhotoFile): Promise<void> {
  const { page } = app;
  const add = page.getByTestId(`${slot}-add`);
  if (await add.isVisible()) await add.click();
  else await page.getByTestId(`${slot}-change`).click();
  await expectVisible(page.getByTestId(`${slot}-source`));
  await chooseFiles(page, () => page.getByTestId(`${slot}-source-library`).click(), file);
  await expectVisible(page.getByTestId(`${slot}-image`));
}

/** The screens visited so far logged no warning: a quiet console is part of the bar. */
function expectNoWarnings(app: AppHandle): void {
  assert.deepEqual(app.diagnostics.consoleWarnings, [], 'the console has warnings');
}

interface StoredWardrobe {
  garments: {
    id: string;
    name: string;
    source: string;
    imageRef: string | null;
    purchasedOn: string | null;
  }[];
  outfits: { id: string; name: string; itemIds: string[] }[];
  wearLogs: { date: string; itemIds: string[]; outfitId: string | null; occasion: string | null }[];
  plans: { date: string; outfitId: string }[];
}

const wardrobeOf = async (app: AppHandle): Promise<StoredWardrobe> => {
  const stored = await app.stored('wardrobe');
  assert.ok(stored, 'the wardrobe is stored');
  return stored as unknown as StoredWardrobe;
};

/** Pieces of a seed that are sent to the server: not archived, not in the laundry. */
const wearableCount = (state: {
  wardrobe: { garments: { archived: boolean; inLaundry: boolean }[] };
}): number => state.wardrobe.garments.filter((garment) => !garment.archived && !garment.inLaundry).length;

const aStylishPerson = (): Promise<PhotoFile> =>
  personPhoto({ top: PHOTO_COLORS.navy, bottom: PHOTO_COLORS.camel });
const anotherPerson = (): Promise<PhotoFile> =>
  personPhoto({ top: PHOTO_COLORS.red, bottom: PHOTO_COLORS.green });
const camelTrousers = (): Promise<PhotoFile> =>
  garmentPhoto({ shape: 'trousers', color: PHOTO_COLORS.camel });

const CHECK_ANSWER = {
  score: 91,
  verdict: 'yes',
  headline: 'Sharp and easy',
  categories: [
    { key: 'occasion', score: 88, comment: 'Right for the plan.' },
    { key: 'color', score: 94, comment: 'Navy and camel sit well together.' },
    { key: 'fit', score: 90, comment: 'Clean through the shoulder.' },
  ],
  strengths: ['The colours are calm.'],
  suggestions: ['Roll the sleeves once.', 'Swap the belt for a darker one.'],
};

const BATTLE_ANSWER = {
  winner: 'b',
  scoreA: 71,
  scoreB: 86,
  headline: 'The second one, comfortably',
  commentA: 'Tidy, a little safe.',
  commentB: 'The colours do more work here.',
  deciding: 'The second outfit has the stronger contrast.',
};

export default defineFlow({
  name: 'stylist',
  description: 'The stylist chat, outfit check, battle and purchase advice, with an AI server',
  checks: [
    // ---------------------------------------------------------------------------------------------
    // The Stylist tab
    // ---------------------------------------------------------------------------------------------

    check('on the free plan the device answers, says so, and one note explains the AI stylist', async (t) => {
      const app = await t.open({ seed: await seed('sample'), path: '/stylist' });
      const { page } = app;
      await expectVisible(page.getByTestId('stylist-intro'));
      await expectText(page.getByTestId('stylist-intro-line'), '32 pieces');
      await expectCount(page.getByTestId('stylist-notice'), 1);
      await expectText(page.getByTestId('stylist-notice-text'), 'part of Pro');
      await expectHidden(page.getByTestId('stylist-clear'));
      await app.shot('empty');

      await t.step('a suggested prompt starts the conversation', async () => {
        await expectText(page.getByTestId('stylist-prompt-0'), 'What should I wear today?');
        await page.getByTestId('stylist-prompt-0').click();
        await expectCount(questions(page), 1);
        await expectText(questions(page).first(), 'What should I wear today?');
        await expectText(inLastReply(page, 'source'), /on this device/i);
        await expectVisible(inLastReply(page, 'outfit-0'));
        await expectHidden(page.getByTestId('stylist-intro'));
        await app.shot('device-reply');
      });

      await t.step('nothing was sent to the server', async () => {
        assert.equal(t.stub.callsTo('stylistChat').length, 0, 'the AI stylist was called for a free user');
      });

      await t.step('a follow-up asks the next question', async () => {
        await expectVisible(page.getByTestId('stylist-followups'));
        const followUp = await page.getByTestId('stylist-followup-0').innerText();
        await page.getByTestId('stylist-followup-0').click();
        await expectCount(questions(page), 2);
        await expectText(questions(page).last(), followUp);
        await expectCount(replies(page), 2);
        await expectText(inLastReply(page, 'source'), /on this device/i);
      });

      await t.step('the conversation is stored', async () => {
        const chat = await app.waitForStored('chat', (state) => state.messages.length === 4);
        assert.deepEqual(
          chat.messages.map((message) => `${message.role}:${message.source}:${message.status}`),
          ['user:local:done', 'assistant:local:done', 'user:local:done', 'assistant:local:done'],
        );
      });

      await t.step('the note leads to Pro, and can be put away', async () => {
        await expectCount(page.getByTestId('stylist-notice'), 1);
        await page.getByTestId('stylist-notice-fix').click();
        await expectPath(page, /\/paywall/);
        await page.goBack();
        await expectPath(page, '/stylist');
        await page.getByTestId('stylist-notice-dismiss').click();
        await expectHidden(page.getByTestId('stylist-notice'));
        // Each reply still says who wrote it.
        await expectText(inLastReply(page, 'source'), /on this device/i);
      });
      expectNoWarnings(app);
    }),

    check('an outfit in a reply can be worn, saved, planned and opened', async (t) => {
      const sample = await seed('sample');
      const app = await t.open({ seed: sample, path: '/stylist' });
      const { page } = app;
      await ask(page, 'Pack for 3 days');
      const card = lastReply(page)
        .locator('[data-testid^="stylist-reply-outfit-"][data-testid$="-open"]')
        .first();
      await expectVisible(card);
      const before = { outfits: sample.wardrobe.outfits.length, wearLogs: sample.wardrobe.wearLogs.length };

      // Work on the first outfit that is not saved yet, so saving it is observable.
      const unsaved = lastReply(page)
        .locator(
          '[data-testid^="stylist-reply-outfit-"][data-testid$="-actions-save"][aria-label="Save outfit"]',
        )
        .first();
      await expectVisible(unsaved);
      const base = (await unsaved.getAttribute('data-testid'))?.replace(/-actions-save$/, '');
      assert.ok(base, 'the card has a test id');
      const name = await page.getByTestId(`${base}-name`).innerText();

      await t.step('save adds it to the outfits', async () => {
        await unsaved.click();
        await expectVisible(page.getByTestId('toast'));
        const wardrobe = await wardrobeOf(app);
        assert.equal(wardrobe.outfits.length, before.outfits + 1);
        assert.ok(
          wardrobe.outfits.some((outfit) => outfit.name === name),
          `"${name}" was saved`,
        );
        assert.equal(
          await page.getByTestId(`${base}-actions-save`).getAttribute('aria-label'),
          'Saved to your outfits',
        );
      });

      await t.step('wear today logs it', async () => {
        await page.getByTestId(`${base}-actions-wear`).click();
        await expectText(page.getByTestId(`${base}-actions-wear`), 'Worn today');
        const wardrobe = await wardrobeOf(app);
        assert.equal(wardrobe.wearLogs.length, before.wearLogs + 1);
        assert.ok(
          wardrobe.wearLogs.some((log) => log.date === sample.today),
          'a wear log for today exists',
        );
      });

      await t.step('plan opens the day sheet', async () => {
        await page.getByTestId(`${base}-actions-plan`).click();
        await expectVisible(page.getByTestId(`${base}-actions-plan-sheet`));
        await dismissWithEscape(page, page.getByTestId(`${base}-actions-plan-sheet`));
      });

      await t.step('the card opens the outfit, and a piece opens its page', async () => {
        await page.getByTestId(`${base}-open`).click();
        const sheet = page.getByTestId('stylist-outfit-sheet');
        await expectVisible(sheet);
        await expectText(page.getByTestId('stylist-outfit-sheet-title'), name);
        await expectVisible(page.getByTestId('stylist-outfit-sheet-rationale'));
        await app.shot('outfit-sheet');
        await sheet.locator('[data-testid^="stylist-outfit-sheet-piece-"]').first().click();
        await expectPath(page, /\/garment\//);
      });
      expectNoWarnings(app);
    }),

    check('the AI stylist streams its reply, with outfit cards, and says who wrote it', async (t) => {
      const pro = await seed('pro');
      const app = await t.open({ seed: pro, path: '/stylist' });
      const { page } = app;
      await expectHidden(page.getByTestId('stylist-notice'));
      await expectVisible(page.getByTestId('stylist-intro'));

      const hold = t.stub.stallNext('stylistChat');
      await ask(page, 'What should I wear today?');
      await hold.reached;

      await t.step(
        'while waiting: the question is shown, the reply is marked as arriving, stop is offered',
        async () => {
          await expectText(questions(page).last(), 'What should I wear today?');
          await expectVisible(inLastReply(page, 'thinking'));
          await expectText(inLastReply(page, 'source'), /AI stylist/i);
          await expectVisible(page.getByTestId('stylist-stop'));
          await expectHidden(page.getByTestId('stylist-send'));
          await expectValue(page.getByTestId('stylist-input'), '');
          await app.shot('thinking');
        },
      );

      hold.release();
      const [call] = t.stub.callsTo('stylistChat');
      assert.ok(call, 'the chat route was called');
      const request = call.body as Parameters<typeof stubChatReply>[0];
      const expected = stubChatReply(request);

      await t.step('the finished reply is the server answer, with its outfits', async () => {
        await expectVisible(page.getByTestId('stylist-send'));
        await expectText(inLastReply(page, 'text'), expected.reply);
        await expectText(inLastReply(page, 'source'), /AI stylist/i);
        assert.equal(expected.outfits.length, 2, 'the stub proposes two outfits for this question');
        await expectText(inLastReply(page, 'outfit-0-name'), expected.outfits[0]?.name ?? '');
        await expectText(inLastReply(page, 'outfit-1-name'), expected.outfits[1]?.name ?? '');
        await expectVisible(page.getByTestId('stylist-followups'));
        await app.shot('ai-reply');
      });

      await t.step('the request carried the conversation, wardrobe summaries and no place name', async () => {
        assert.equal(request.stream, true);
        assert.deepEqual(request.messages, [{ role: 'user', text: 'What should I wear today?' }]);
        // Only what can be worn right now is sent: not the piece in the laundry.
        assert.equal(request.garments.length, wearableCount(pro));
        assert.ok(!('imageRef' in (request.garments[0] ?? {})), 'no photo reference is sent');
        assert.ok(request.weather, 'the forecast is sent');
        assert.equal(request.weather.locationName, null, 'the place name stays on the device');
        assert.ok(request.profile, 'the style profile is sent');
      });

      await t.step('the next question carries the history', async () => {
        await ask(page, 'And for a wedding?');
        await expectCount(replies(page), 2);
        await expectVisible(page.getByTestId('stylist-send'));
        const second = t.stub.callsTo('stylistChat')[1];
        assert.ok(second, 'a second call was made');
        const turns = (second.body as Parameters<typeof stubChatReply>[0]).messages;
        assert.deepEqual(
          turns.map((turn) => turn.role),
          ['user', 'assistant', 'user'],
        );
        assert.equal(turns[1]?.text, expected.reply);
        assert.equal(turns[2]?.text, 'And for a wedding?');
      });

      await t.step('the stored replies are marked as the AI stylist’s', async () => {
        const chat = await app.waitForStored('chat', (state) =>
          state.messages.every((message) => message.status === 'done'),
        );
        assert.deepEqual(
          chat.messages.map((message) => `${message.role}:${message.source}`),
          ['user:local', 'assistant:ai', 'user:local', 'assistant:ai'],
        );
      });
      expectNoWarnings(app);
    }),

    check('a reply can be stopped, and what was written stays with a way to ask again', async (t) => {
      t.stub.setChatDeltaDelay(400);
      const app = await t.open({ seed: await seed('pro'), path: '/stylist' });
      const { page } = app;
      await ask(page, 'What should I wear today?');
      // Wait for the first words, then stop mid-reply.
      await expectVisible(inLastReply(page, 'text'));
      await page.getByTestId('stylist-stop').click();

      await expectText(inLastReply(page, 'ending-text'), 'Stopped before it finished.');
      await expectVisible(page.getByTestId('stylist-send'));
      const partial = await inLastReply(page, 'text').innerText();
      assert.ok(partial.length > 0, 'the words that arrived are kept');
      await expectCount(questions(page), 1);
      await app.shot('stopped');

      await t.step('a stopped reply is stored as unfinished, not as an answer', async () => {
        const chat = await app.waitForStored('chat', (state) => state.messages.length === 2);
        assert.equal(chat.messages[1]?.status, 'error');
      });

      await t.step('try again answers the same question in full', async () => {
        t.stub.setChatDeltaDelay(0);
        await inLastReply(page, 'retry').click();
        await expectVisible(inLastReply(page, 'outfit-0'));
        await expectHidden(inLastReply(page, 'ending'));
        await expectCount(questions(page), 1);
        await expectCount(replies(page), 1);
      });
    }),

    check('a failed reply keeps the question and can be retried or answered on the device', async (t) => {
      const app = await t.open({ seed: await seed('pro'), path: '/stylist' });
      const { page } = app;

      await t.step('the server fails before writing anything', async () => {
        t.stub.failNext('stylistChat', 'rate_limited');
        await ask(page, 'What should I wear today?');
        await expectVisible(inLastReply(page, 'ending'));
        await expectText(questions(page).last(), 'What should I wear today?');
        await expectVisible(inLastReply(page, 'retry'));
        await expectVisible(inLastReply(page, 'on-device'));
        // No invented answer: no text, no outfits.
        await expectHidden(inLastReply(page, 'text'));
        await expectHidden(inLastReply(page, 'outfit-0'));
        await expectHidden(page.getByTestId('stylist-followups'));
        await app.shot('failed');
      });

      await t.step('try again gets the AI answer', async () => {
        await inLastReply(page, 'retry').click();
        await expectVisible(inLastReply(page, 'outfit-0'));
        await expectText(inLastReply(page, 'source'), /AI stylist/i);
        await expectCount(replies(page), 1);
        assert.equal(t.stub.callsTo('stylistChat').length, 2);
      });

      await t.step(
        'a reply that breaks off mid-way keeps what arrived, and the device can answer instead',
        async () => {
          t.stub.failNext('stylistChat', 'ai_unavailable', { afterDeltas: 2 });
          await ask(page, 'Pack for 4 days');
          await expectVisible(inLastReply(page, 'ending'));
          await expectVisible(inLastReply(page, 'text'));
          await inLastReply(page, 'on-device').click();
          await expectText(inLastReply(page, 'source'), /on this device/i);
          await expectText(inLastReply(page, 'text'), 'Packing list for 4 days');
          await expectHidden(inLastReply(page, 'ending'));
          await expectCount(questions(page), 2);
          await expectCount(replies(page), 2);
        },
      );
      expectNoWarnings(app);
    }),

    check('Enter sends, Shift+Enter adds a line, and an empty message cannot be sent', async (t) => {
      const app = await t.open({ seed: await seed('sample'), path: '/stylist' });
      const { page } = app;
      const input = page.getByTestId('stylist-input');
      await expectDisabled(page.getByTestId('stylist-send'));
      await input.press('Enter');
      await expectCount(questions(page), 0);

      await input.pressSequentially('What should I wear');
      await input.press('Shift+Enter');
      await input.pressSequentially('to work tomorrow?');
      await expectValue(input, 'What should I wear\nto work tomorrow?');
      await expectCount(questions(page), 0);
      const tall = await input.boundingBox();
      await app.shot('two-lines');

      await input.press('Enter');
      await expectCount(questions(page), 1);
      await expectText(questions(page).first(), /What should I wear\s+to work tomorrow\?/);
      await expectValue(input, '');
      await expectVisible(inLastReply(page, 'text'));

      await t.step('the field grows with its text and shrinks back', async () => {
        const short = await input.boundingBox();
        assert.ok(tall && short, 'the field is on screen');
        assert.ok(
          tall.height > short.height + 10,
          `two lines (${tall.height}) are taller than one (${short.height})`,
        );
      });

      await t.step('the send button sends too', async () => {
        await input.fill('What is my wardrobe missing?');
        await page.getByTestId('stylist-send').click();
        await expectCount(questions(page), 2);
        await expectValue(input, '');
      });
    }),

    check('the conversation survives a reload and is cleared only after a confirmation', async (t) => {
      const app = await t.open({ seed: await seed('sample', { chat: 'short' }), path: '/stylist' });
      const { page } = app;
      await expectCount(questions(page), 2);
      await expectCount(replies(page), 2);
      await expectText(replies(page).first().getByTestId('stylist-reply-source'), /on this device/i);
      await expectText(inLastReply(page, 'source'), /AI stylist/i);
      await expectText(replies(page).first().getByTestId('stylist-reply-outfit-0-name'), 'Weekend denim');
      // An opened conversation shows its latest message.
      await expectVisible(inLastReply(page, 'text'));

      await app.reload();
      await expectCount(replies(page), 2);

      await t.step('cancel keeps everything', async () => {
        await page.getByTestId('stylist-clear').click();
        await expectVisible(page.getByTestId('confirm-dialog'));
        await page.getByTestId('confirm-dialog-cancel').click();
        await expectHidden(page.getByTestId('confirm-dialog'));
        await expectCount(replies(page), 2);
      });

      await t.step('confirm clears the screen and the stored copy', async () => {
        await page.getByTestId('stylist-clear').click();
        await page.getByTestId('confirm-dialog-confirm').click();
        await expectVisible(page.getByTestId('stylist-intro'));
        await expectCount(replies(page), 0);
        await app.waitForStored('chat', (state) => state.messages.length === 0);
        await app.reload();
        await expectVisible(page.getByTestId('stylist-intro'));
      });
    }),

    check('a link with a prompt asks it once', async (t) => {
      const app = await t.open({
        seed: await seed('sample'),
        path: `/stylist?prompt=${encodeURIComponent('What is my wardrobe missing?')}`,
      });
      const { page } = app;
      await expectCount(questions(page), 1);
      await expectText(questions(page).first(), 'What is my wardrobe missing?');
      await expectVisible(inLastReply(page, 'text'));
      await eventually(
        async () => page.url(),
        (url) => !url.includes('prompt='),
        (url) => `the prompt is still in the address: ${url}`,
      );
      await app.waitForStored('chat', (state) => state.messages.length === 2);
      await app.reload();
      await expectCount(questions(page), 1);
      await expectCount(replies(page), 1);
    }),

    check('a reply that was cut off when the app closed offers to ask again', async (t) => {
      const app = await t.open({ seed: await seed('pro', { chat: 'failed' }), path: '/stylist' });
      const { page } = app;
      await expectCount(replies(page), 3);
      await expectText(inLastReply(page, 'ending-text'), 'This reply never arrived.');
      await expectHidden(inLastReply(page, 'thinking'));
      await expectVisible(page.getByTestId('stylist-send'));
      await app.shot('cut-off');
      await inLastReply(page, 'retry').click();
      await expectVisible(inLastReply(page, 'text'));
      await expectHidden(inLastReply(page, 'ending'));
      await expectCount(replies(page), 3);
      const [call] = t.stub.callsTo('stylistChat');
      assert.ok(call, 'the retry asked the server');
      const turns = (call.body as Parameters<typeof stubChatReply>[0]).messages;
      assert.equal(turns[turns.length - 1]?.text, 'What goes with the olive field jacket?');
    }),

    check(
      'each reason the AI stylist is not in use is explained, and the device answers meanwhile',
      async (t) => {
        await t.step('consent: the note asks, and the AI stylist answers once allowed', async () => {
          const app = await t.open({ seed: await seed('pro', { aiConsent: false }), path: '/stylist' });
          const { page } = app;
          await expectText(page.getByTestId('stylist-notice-text'), 'once you allow');
          await ask(page, 'What should I wear today?');
          await expectText(inLastReply(page, 'source'), /on this device/i);
          assert.equal(t.stub.callsTo('stylistChat').length, 0, 'nothing is sent before the user agrees');

          await page.getByTestId('stylist-notice-fix').click();
          await expectVisible(page.getByTestId('ai-consent-sheet'));
          await app.shot('consent');
          await page.getByTestId('ai-consent-allow').click();
          await expectHidden(page.getByTestId('ai-consent-sheet'));
          await expectHidden(page.getByTestId('stylist-notice'));
          await ask(page, 'What should I wear tomorrow?');
          await expectText(inLastReply(page, 'source'), /AI stylist/i);
          await expectVisible(inLastReply(page, 'outfit-0'));
          assert.equal(t.stub.callsTo('stylistChat').length, 1);
          await app.close();
        });

        await t.step('server down: the note says so and offers to try again', async () => {
          const app = await t.open({ seed: await seed('pro'), path: '/stylist', server: 'unreachable' });
          const { page } = app;
          await expectText(page.getByTestId('stylist-notice-text'), 'not answering');
          await ask(page, 'What should I wear today?');
          await expectText(inLastReply(page, 'source'), /on this device/i);
          await expectVisible(inLastReply(page, 'outfit-0'));
          app.setServerReachable(true);
          await page.getByTestId('stylist-notice-fix').click();
          await expectHidden(page.getByTestId('stylist-notice'));
          await app.close();
        });

        await t.step('server without a model: the note says so', async () => {
          t.stub.setAiConfigured(false);
          const app = await t.open({ seed: await seed('pro'), path: '/stylist' });
          const { page } = app;
          await expectText(page.getByTestId('stylist-notice-text'), 'no model yet');
          await ask(page, 'What should I wear today?');
          await expectText(inLastReply(page, 'source'), /on this device/i);
          assert.equal(
            t.stub.callsTo('stylistChat').length,
            1,
            'only the earlier call reached the chat route',
          );
          await app.close();
        });
      },
    ),

    check('the tools are one tap from the tab, and come back to it', async (t) => {
      const app = await t.open({ seed: await seed('sample'), path: '/stylist' });
      const { page } = app;
      for (const [tool, path, screen] of [
        ['check', '/check', 'check-screen'],
        ['battle', '/battle', 'battle-screen'],
        ['shop', '/shop', 'shop-screen'],
      ] as const) {
        await page.getByTestId(`stylist-tool-${tool}`).click();
        await expectPath(page, path);
        await expectVisible(page.getByTestId(screen));
        await page.getByTestId(`${tool}-header-back`).click();
        await expectPath(page, '/stylist');
        await expectVisible(page.getByTestId('stylist-intro'));
      }
      expectNoWarnings(app);
    }),

    check('an empty wardrobe is offered a way to fill it', async (t) => {
      const app = await t.open({ seed: await seed('empty'), path: '/stylist' });
      const { page } = app;
      await expectText(page.getByTestId('stylist-intro-line'), 'Add a few pieces');
      await expectHidden(page.getByTestId('stylist-prompt-0'));
      await ask(page, 'What should I wear today?');
      await expectText(inLastReply(page, 'text'), "can't build an outfit yet");
      await expectHidden(inLastReply(page, 'outfit-0'));
      await page.getByTestId('stylist-clear').click();
      await page.getByTestId('confirm-dialog-confirm').click();
      await page.getByTestId('stylist-add-piece').click();
      await expectPath(page, '/garment/new');
    }),

    check('the stylist tab holds up in light and dark, on a phone and wide', async (t) => {
      for (const look of LOOKS) {
        const app = await t.open({ ...look, seed: await seed('pro', { chat: 'short' }), path: '/stylist' });
        const { page } = app;
        await expectScheme(page, look.scheme);
        await ask(page, 'What should I wear today?');
        await expectVisible(inLastReply(page, 'outfit-0'));
        await expectVisible(page.getByTestId('stylist-send'));
        await app.settle();
        await app.shot('conversation');
        // Nothing runs off the side of the screen.
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        assert.ok(overflow <= 0, `the page is ${overflow}px wider than the window`);
        expectNoWarnings(app);
        await app.close();
      }
    }),

    // ---------------------------------------------------------------------------------------------
    // Outfit check
    // ---------------------------------------------------------------------------------------------

    check('a saved outfit is scored on the device for the chosen occasion and day', async (t) => {
      const sample = await seed('sample');
      const outfit = sample.outfit('Office blue');
      const app = await t.open({ seed: sample, path: `/check?outfitId=${outfit.id}` });
      const { page } = app;
      await expectVisible(page.getByTestId('check-wardrobe-section'));
      await expectText(page.getByTestId('check-selection'), 'Office blue');
      await expectText(page.getByTestId('check-engine-source'), /scored on this device/i);
      await expectVisible(page.getByTestId('check-score-ring'));
      await app.shot('saved-outfit');

      const ring = page.getByTestId('check-score-ring');
      const scoreFor = async (): Promise<string> => (await ring.getAttribute('aria-label')) ?? '';

      await t.step('the occasion changes the score and the label', async () => {
        await page.getByTestId('check-occasion-work').click();
        const work = await scoreFor();
        await expectText(page.getByTestId('check-engine-source'), /work, today/i);
        await page.getByTestId('check-occasion-active').click();
        await expectText(page.getByTestId('check-engine-source'), /active, today/i);
        await eventually(
          scoreFor,
          (label) => label !== work,
          () => 'the score did not change with the occasion',
        );
        await page.getByTestId('check-occasion-work').click();
        await eventually(
          scoreFor,
          (label) => label === work,
          () => 'the score did not come back',
        );
      });

      await t.step('the day changes the label, and a future day offers to plan', async () => {
        const days = page.locator('[data-testid^="check-day-2"]');
        await days.nth(2).click();
        await expectHidden(page.getByTestId('check-actions-wear'));
        await expectVisible(page.getByTestId('check-actions-plan-day'));
        await days.nth(0).click();
        await expectVisible(page.getByTestId('check-actions-wear'));
      });

      await t.step('wearing it logs the saved outfit for the occasion', async () => {
        await page.getByTestId('check-actions-wear').click();
        await expectText(page.getByTestId('check-actions-wear'), 'Worn today');
        const wardrobe = await wardrobeOf(app);
        const log = wardrobe.wearLogs.find(
          (entry) => entry.date === sample.today && entry.outfitId === outfit.id,
        );
        assert.ok(log, 'a wear log for the outfit exists');
        assert.equal(log.occasion, 'work');
      });

      await t.step('no server was involved', async () => {
        assert.equal(t.stub.callsTo('outfitCheck').length, 0);
        await expectHidden(page.getByTestId('check-ai-result'));
      });
      expectNoWarnings(app);
    }),

    check('pieces picked by hand are scored, and a link to a deleted outfit says so', async (t) => {
      const sample = await seed('sample');
      const app = await t.open({ seed: sample, path: '/check?outfitId=o-not-there' });
      const { page } = app;
      await expectVisible(page.getByTestId('check-missing-outfit'));
      await expectVisible(page.getByTestId('check-choose'));
      await expectVisible(page.getByTestId('check-hint'));
      await expectHidden(page.getByTestId('check-engine-result'));

      await t.step('choose two pieces', async () => {
        await page.getByTestId('check-choose-pieces').click();
        await expectVisible(page.getByTestId('check-pieces'));
        await page.getByTestId(`check-pieces-item-${sample.garment('White crew tee').id}`).click();
        await page.getByTestId(`check-pieces-item-${sample.garment('Dark indigo jeans').id}`).click();
        await page.getByTestId('check-pieces-confirm').click();
        await expectHidden(page.getByTestId('check-pieces'));
        await expectText(page.getByTestId('check-selection'), /2 pieces/i);
        await expectVisible(page.getByTestId('check-engine-result'));
        await expectVisible(page.getByTestId('check-score-notes'));
        await app.shot('picked-pieces');
      });

      await t.step('a saved outfit can replace the pieces', async () => {
        await page.getByTestId('check-change-outfit').click();
        await expectVisible(page.getByTestId('check-outfits'));
        await page.getByTestId(`check-outfits-${sample.outfit('Dinner out').id}-open`).click();
        await expectHidden(page.getByTestId('check-outfits'));
        await expectText(page.getByTestId('check-selection'), 'Dinner out');
        await expectText(page.getByTestId('check-selection'), /saved outfit/i);
      });
    }),

    check('a photo is checked by the AI stylist: score, verdict, what to change, what works', async (t) => {
      const app = await t.open({ seed: await seed('pro'), path: '/check' });
      const { page } = app;
      await expectVisible(page.getByTestId('check-photo-section'));
      await expectHidden(page.getByTestId('check-ai-notice'));
      await expectHidden(page.getByTestId('check-run'));
      await app.shot('photo-empty');

      await addPhoto(app, 'check-photo', await aStylishPerson());
      await page.getByTestId('check-photo-occasion-date').click();

      await t.step('while the server works the photo stays, and the call can be cancelled', async () => {
        const hold = t.stub.stallNext('outfitCheck');
        await page.getByTestId('check-run').click();
        await hold.reached;
        await expectVisible(page.getByTestId('check-photo-working'));
        await expectVisible(page.getByTestId('check-photo-image'));
        await app.shot('photo-working');
        await page.getByTestId('check-cancel').click();
        hold.release();
        await expectHidden(page.getByTestId('check-photo-working'));
        await expectVisible(page.getByTestId('check-run'));
        await expectVisible(page.getByTestId('check-photo-image'));
        await expectHidden(page.getByTestId('check-ai-result'));
        await expectHidden(page.getByTestId('check-failure'));
      });

      t.stub.replyNext('outfitCheck', CHECK_ANSWER);
      await page.getByTestId('check-run').click();

      await t.step('the result is the server answer, marked as the AI stylist’s', async () => {
        await expectVisible(page.getByTestId('check-ai-result'));
        await expectText(page.getByTestId('check-ai-result-source'), /from the AI stylist · for date/i);
        assert.equal(
          await page.getByTestId('check-ai-result-score').getAttribute('aria-label'),
          'The AI stylist’s score: 91 out of 100'.replace('’', "'"),
        );
        await expectText(page.getByTestId('check-ai-result-verdict'), 'Yes, wear it');
        await expectText(page.getByTestId('check-ai-result-headline'), 'Sharp and easy');
        const changes = await page.getByTestId('check-ai-result-changes').innerText();
        assert.ok(
          changes.indexOf('Roll the sleeves once.') < changes.indexOf('Swap the belt for a darker one.'),
          'the most useful change comes first',
        );
        await expectText(page.getByTestId('check-ai-result-strengths'), 'The colours are calm.');
        // Categories come in the app's order, whatever order the server used.
        const categories = await page.getByTestId('check-ai-result-categories').innerText();
        assert.ok(categories.indexOf('Colour') < categories.indexOf('Fit'));
        assert.ok(categories.indexOf('Fit') < categories.indexOf('Occasion'));
        await expectText(page.getByTestId('check-ai-result-category-fit'), 'Clean through the shoulder.');
        // The engine's result is nowhere on this side.
        await expectHidden(page.getByTestId('check-engine-result'));
        await app.shot('photo-result');
      });

      await t.step('the request held the photo, the occasion and no place name', async () => {
        const call = t.stub.callsTo('outfitCheck').at(-1);
        assert.ok(call, 'the check route was called');
        const body = call.body as {
          image: { mediaType: string; base64: string };
          context: { occasion: string; weather: { locationName: string | null } | null } | null;
          profile: unknown;
        };
        assert.equal(body.image.mediaType, 'image/jpeg');
        assert.ok(body.image.base64.length > 100);
        assert.equal(body.context?.occasion, 'date');
        assert.equal(body.context?.weather?.locationName ?? null, null);
        assert.ok(body.profile, 'the style profile is sent');
      });

      await t.step('another photo starts over', async () => {
        await page.getByTestId('check-another').click();
        await expectVisible(page.getByTestId('check-photo-source'));
        await chooseFiles(
          page,
          () => page.getByTestId('check-photo-source-library').click(),
          await anotherPerson(),
        );
        await expectHidden(page.getByTestId('check-ai-result'));
        await expectVisible(page.getByTestId('check-run'));
      });
      expectNoWarnings(app);
    }),

    check(
      'a photo that shows no outfit asks for another; a failed check keeps the photo and retries',
      async (t) => {
        const app = await t.open({ seed: await seed('pro'), path: '/check' });
        const { page } = app;

        await t.step('not an outfit: the server message, and a retake', async () => {
          await addPhoto(app, 'check-photo', await garmentPhoto({ shape: 'tee', color: PHOTO_COLORS.navy }));
          await page.getByTestId('check-run').click();
          await expectVisible(page.getByTestId('check-failure'));
          await expectText(page.getByTestId('check-failure'), 'No outfit is visible in the photo');
          await expectVisible(page.getByTestId('check-photo-image'));
          await expectHidden(page.getByTestId('check-ai-result'));
          // Sending the same photo again is not offered.
          await expectHidden(page.getByTestId('check-run'));
          await expectHidden(page.getByTestId('check-failure-retry'));
          await app.shot('not-an-outfit');
          await page.getByTestId('check-retake').click();
          await chooseFiles(
            page,
            () => page.getByTestId('check-photo-source-library').click(),
            await aStylishPerson(),
          );
          await expectHidden(page.getByTestId('check-failure'));
          await expectVisible(page.getByTestId('check-run'));
        });

        await t.step('server trouble: the error, the photo kept, and a retry that works', async () => {
          t.stub.failNext('outfitCheck', 'ai_unavailable');
          await page.getByTestId('check-run').click();
          await expectVisible(page.getByTestId('check-failure'));
          await expectVisible(page.getByTestId('check-photo-image'));
          await expectHidden(page.getByTestId('check-ai-result'));
          await app.shot('failed');
          await page.getByTestId('check-failure-retry').click();
          await expectVisible(page.getByTestId('check-ai-result'));
          await expectHidden(page.getByTestId('check-failure'));
        });

        await t.step('a damaged file is refused before anything is sent', async () => {
          const sent = t.stub.callsTo('outfitCheck').length;
          await page.getByTestId('check-another').click();
          await chooseFiles(
            page,
            () => page.getByTestId('check-photo-source-library').click(),
            await blankPhoto(),
          );
          await expectVisible(page.getByTestId('check-run'));
          assert.equal(t.stub.callsTo('outfitCheck').length, sent);
        });
      },
    ),

    check(
      'when the photo check is not on offer the screen says why and the wardrobe way works',
      async (t) => {
        await t.step('free plan: opens on the wardrobe, the photo side leads to Pro', async () => {
          const app = await t.open({ seed: await seed('sample'), path: '/check' });
          const { page } = app;
          await expectVisible(page.getByTestId('check-wardrobe-section'));
          await page.getByTestId('check-mode-photo').click();
          await expectVisible(page.getByTestId('check-photo-lead'));
          await expectText(page.getByTestId('check-ai-notice-title'), 'AI is part of Pro');
          await expectHidden(page.getByTestId('check-photo'));
          await app.shot('not-pro');
          await page.getByTestId('check-ai-notice-fix').click();
          await expectPath(page, /\/paywall/);
          await page.goBack();
          await page.getByTestId('check-mode-photo').click();
          await page.getByTestId('check-use-wardrobe').click();
          await expectVisible(page.getByTestId('check-wardrobe-section'));
          await app.close();
        });

        await t.step('no consent yet: review and allow, then the photo slot is there', async () => {
          const app = await t.open({ seed: await seed('pro', { aiConsent: false }), path: '/check' });
          const { page } = app;
          await page.getByTestId('check-mode-photo').click();
          await expectText(page.getByTestId('check-ai-notice-title'), 'AI needs your go-ahead');
          await page.getByTestId('check-ai-notice-fix').click();
          await page.getByTestId('ai-consent-allow').click();
          await expectHidden(page.getByTestId('check-ai-notice'));
          await expectVisible(page.getByTestId('check-photo-add'));
          await app.close();
        });

        await t.step('server down, and a server without a model', async () => {
          const down = await t.open({ seed: await seed('pro'), path: '/check', server: 'unreachable' });
          await down.page.getByTestId('check-mode-photo').click();
          await expectText(down.page.getByTestId('check-ai-notice-title'), 'not answering');
          await down.close();

          t.stub.setAiConfigured(false);
          const noModel = await t.open({ seed: await seed('pro'), path: '/check' });
          await noModel.page.getByTestId('check-mode-photo').click();
          await expectText(noModel.page.getByTestId('check-ai-notice-title'), 'no model');
          await noModel.close();
        });
      },
    ),

    // ---------------------------------------------------------------------------------------------
    // Battle
    // ---------------------------------------------------------------------------------------------

    check(
      'two saved outfits are compared on the device, and the winner can be worn or planned',
      async (t) => {
        const sample = await seed('sample');
        const office = sample.outfit('Office blue');
        const weekend = sample.outfit('Weekend denim');
        const app = await t.open({ seed: sample, path: `/battle?a=${office.id}&b=${weekend.id}` });
        const { page } = app;
        await expectText(page.getByTestId('battle-slot-a-name'), 'Office blue');
        await expectText(page.getByTestId('battle-slot-b-name'), 'Weekend denim');

        await t.step('for work, the office outfit wins and the reason is given', async () => {
          await page.getByTestId('battle-occasion-work').click();
          await expectVisible(page.getByTestId('battle-result'));
          await expectText(
            page.getByTestId('battle-result-source'),
            /compared on this device · work, today/i,
          );
          await expectText(page.getByTestId('battle-headline'), 'Office blue takes it');
          await expectVisible(page.getByTestId('battle-slot-a-winner'));
          await expectHidden(page.getByTestId('battle-slot-b-winner'));
          await expectVisible(page.getByTestId('battle-score-a'));
          await expectVisible(page.getByTestId('battle-score-b'));
          await expectText(page.getByTestId('battle-deciding'), /\S/);
          await expectText(page.getByTestId('battle-runner-up'), 'Weekend denim');
          await app.shot('saved-result');
        });

        await t.step('the occasion can change the outcome', async () => {
          const before = await page.getByTestId('battle-margin').innerText();
          await page.getByTestId('battle-occasion-lounge').click();
          await expectText(page.getByTestId('battle-result-source'), /lounge, today/i);
          await eventually(
            () => page.getByTestId('battle-margin').innerText(),
            (line) => line !== before,
            () => 'the scores did not change with the occasion',
          );
          await page.getByTestId('battle-occasion-work').click();
          await expectText(page.getByTestId('battle-headline'), 'Office blue takes it');
        });

        await t.step('wear the winner', async () => {
          await page.getByTestId('battle-winner-actions-wear').click();
          const wardrobe = await wardrobeOf(app);
          assert.ok(
            wardrobe.wearLogs.some((log) => log.date === sample.today && log.outfitId === office.id),
            'the winner was logged as worn today',
          );
        });

        await t.step('plan the winner', async () => {
          await page.getByTestId('battle-winner-actions-plan').click();
          await expectVisible(page.getByTestId('battle-winner-actions-plan-sheet'));
          await page.getByTestId('battle-winner-actions-plan-sheet-confirm').click();
          await expectHidden(page.getByTestId('battle-winner-actions-plan-sheet'));
          await eventually(
            async () => (await wardrobeOf(app)).plans.filter((plan) => plan.outfitId === office.id).length,
            (count) => count >= 1,
            () => 'the winner was not planned',
          );
        });

        await t.step('a corner can be changed, and an outfit cannot face itself', async () => {
          await page.getByTestId('battle-slot-b').click();
          await expectVisible(page.getByTestId('battle-outfits'));
          await expectHidden(page.getByTestId(`battle-outfits-${office.id}`));
          await page.getByTestId(`battle-outfits-${sample.outfit('Dinner out').id}-open`).click();
          await expectText(page.getByTestId('battle-slot-b-name'), 'Dinner out');
          await expectVisible(page.getByTestId('battle-result'));
        });

        assert.equal(t.stub.callsTo('outfitBattle').length, 0, 'the saved battle never calls the server');
        expectNoWarnings(app);
      },
    ),

    check('a battle needs two saved outfits, and a link to a deleted one says so', async (t) => {
      await t.step('none saved: the way to make some', async () => {
        const app = await t.open({ seed: await seed('small'), path: '/battle' });
        await expectVisible(app.page.getByTestId('battle-empty'));
        await app.shot('no-outfits');
        await app.page.getByTestId('battle-get-ideas').click();
        await expectPath(app.page, '/outfit/generate');
        await app.close();
      });

      await t.step('a broken link leaves that corner empty', async () => {
        const sample = await seed('sample');
        const app = await t.open({
          seed: sample,
          path: `/battle?a=${sample.outfit('Office blue').id}&b=o-gone`,
        });
        const { page } = app;
        await expectVisible(page.getByTestId('battle-missing-outfit'));
        await expectText(page.getByTestId('battle-slot-a-name'), 'Office blue');
        await expectText(page.getByTestId('battle-slot-b'), 'Choose outfit B');
        await expectHidden(page.getByTestId('battle-result'));
        await expectVisible(page.getByTestId('battle-hint'));
        await app.close();
      });
    }),

    check('two photos are compared by the AI stylist', async (t) => {
      const app = await t.open({ seed: await seed('pro'), path: '/battle' });
      const { page } = app;
      await page.getByTestId('battle-mode-photos').click();
      await expectVisible(page.getByTestId('battle-photo-a-add'));
      await addPhoto(app, 'battle-photo-a', await aStylishPerson());
      await expectDisabled(page.getByTestId('battle-run'));
      await addPhoto(app, 'battle-photo-b', await anotherPerson());
      await app.shot('photos-chosen');

      await t.step('while the server works both photos stay, and the call can be cancelled', async () => {
        const hold = t.stub.stallNext('outfitBattle');
        await page.getByTestId('battle-run').click();
        await hold.reached;
        await expectVisible(page.getByTestId('battle-photo-a-working'));
        await expectVisible(page.getByTestId('battle-photo-b-working'));
        await page.getByTestId('battle-cancel').click();
        hold.release();
        await expectHidden(page.getByTestId('battle-photo-a-working'));
        await expectVisible(page.getByTestId('battle-run'));
        await expectHidden(page.getByTestId('battle-ai-result'));
      });

      t.stub.replyNext('outfitBattle', BATTLE_ANSWER);
      await page.getByTestId('battle-run').click();

      await expectVisible(page.getByTestId('battle-ai-result'));
      await expectText(page.getByTestId('battle-ai-source'), /from the AI stylist/i);
      await expectText(page.getByTestId('battle-ai-headline'), 'The second one, comfortably');
      await expectVisible(page.getByTestId('battle-photo-b-winner'));
      await expectHidden(page.getByTestId('battle-photo-a-winner'));
      assert.match(
        (await page.getByTestId('battle-ai-score-a').getAttribute('aria-label')) ?? '',
        /71 out of 100/,
      );
      assert.match(
        (await page.getByTestId('battle-ai-score-b').getAttribute('aria-label')) ?? '',
        /86 out of 100/,
      );
      await expectText(page.getByTestId('battle-ai-deciding'), 'stronger contrast');
      await expectText(page.getByTestId('battle-ai-comment-a'), 'Tidy, a little safe.');
      await expectText(page.getByTestId('battle-ai-comment-b'), 'The colours do more work here.');
      await expectHidden(page.getByTestId('battle-result'));
      await app.shot('photos-result');

      const call = t.stub.callsTo('outfitBattle').at(-1);
      assert.ok(call, 'the battle route was called');
      const body = call.body as {
        imageA: { base64: string };
        imageB: { base64: string };
        context: { weather: { locationName: string | null } | null } | null;
      };
      assert.notEqual(body.imageA.base64, body.imageB.base64, 'two different photos were sent');
      assert.equal(body.context?.weather?.locationName ?? null, null);

      await page.getByTestId('battle-another').click();
      await expectVisible(page.getByTestId('battle-photo-a-add'));
      await expectVisible(page.getByTestId('battle-photo-b-add'));
      await expectHidden(page.getByTestId('battle-ai-result'));
      expectNoWarnings(app);
    }),

    check('a failed photo battle keeps both photos; photos without outfits ask for others', async (t) => {
      const app = await t.open({ seed: await seed('pro'), path: '/battle' });
      const { page } = app;
      await page.getByTestId('battle-mode-photos').click();
      await addPhoto(app, 'battle-photo-a', await aStylishPerson());
      await addPhoto(app, 'battle-photo-b', await anotherPerson());

      await t.step('server trouble: both photos stay and the retry works', async () => {
        t.stub.failNext('outfitBattle', 'internal');
        await page.getByTestId('battle-run').click();
        await expectVisible(page.getByTestId('battle-failure'));
        await expectVisible(page.getByTestId('battle-photo-a-image'));
        await expectVisible(page.getByTestId('battle-photo-b-image'));
        await app.shot('failed');
        await page.getByTestId('battle-failure-retry').click();
        await expectVisible(page.getByTestId('battle-ai-result'));
      });

      await t.step('a photo with no outfit: the server message and a fresh start', async () => {
        await page.getByTestId('battle-another').click();
        await addPhoto(app, 'battle-photo-a', await garmentPhoto({ shape: 'shoes' }));
        await addPhoto(app, 'battle-photo-b', await anotherPerson());
        await page.getByTestId('battle-run').click();
        await expectVisible(page.getByTestId('battle-failure'));
        await expectHidden(page.getByTestId('battle-failure-retry'));
        await expectHidden(page.getByTestId('battle-run'));
        await page.getByTestId('battle-restart').click();
        await expectVisible(page.getByTestId('battle-photo-a-add'));
        await expectHidden(page.getByTestId('battle-failure'));
      });
    }),

    check(
      'when the photo battle is not on offer the screen says why and saved outfits still compare',
      async (t) => {
        const sample = await seed('sample');
        const app = await t.open({ seed: sample, path: '/battle' });
        const { page } = app;
        await expectVisible(page.getByTestId('battle-saved-section'));
        await page.getByTestId('battle-mode-photos').click();
        await expectVisible(page.getByTestId('battle-photo-lead'));
        await expectText(page.getByTestId('battle-ai-notice-title'), 'AI is part of Pro');
        await expectHidden(page.getByTestId('battle-photo-a'));
        await app.shot('not-pro');
        await page.getByTestId('battle-use-saved').click();
        await expectVisible(page.getByTestId('battle-saved-section'));

        await t.step('both corners are filled from the chooser', async () => {
          await page.getByTestId('battle-slot-a').click();
          await page.getByTestId(`battle-outfits-${sample.outfit('Cold morning').id}-open`).click();
          await page.getByTestId('battle-slot-b').click();
          await page.getByTestId(`battle-outfits-${sample.outfit('Dinner out').id}-open`).click();
          await expectVisible(page.getByTestId('battle-result'));
          await expectText(page.getByTestId('battle-headline'), /takes it|Too close to call/);
        });
      },
    ),

    // ---------------------------------------------------------------------------------------------
    // Should I buy this
    // ---------------------------------------------------------------------------------------------

    check('a described piece is judged on the device, with what it pairs with', async (t) => {
      const app = await t.open({ seed: await seed('sample'), path: '/shop' });
      const { page } = app;
      // Not on Pro, so the form leads.
      await expectVisible(page.getByTestId('shop-form'));
      await expectText(page.getByTestId('shop-intro'), '32 pieces');

      await t.step('a piece without a colour is not judged, and the form says what is missing', async () => {
        await page.getByTestId('shop-judge').click();
        await expectVisible(page.getByTestId('shop-piece-colors-error'));
        await expectHidden(page.getByTestId('shop-advice'));
      });

      await t.step('describe a camel coat and ask', async () => {
        await page.getByTestId('shop-piece-category-outerwear').click();
        await page.getByTestId('shop-piece-type-coat').click();
        await page.getByTestId('shop-piece-color-picker-b4532a').click();
        await expectValue(page.getByTestId('shop-piece-name'), 'Rust coat');
        await page.getByTestId('shop-judge').click();
        await expectVisible(page.getByTestId('shop-advice'));
        await expectText(page.getByTestId('shop-advice-source'), /judged on this device/i);
        await expectText(page.getByTestId('shop-advice-candidate'), 'Rust coat');
        await expectText(page.getByTestId('shop-advice-verdict'), /^(Buy it|Think it over|Skip it)$/);
        await expectText(page.getByTestId('shop-advice-headline'), /\S/);
        await expectText(page.getByTestId('shop-advice-outfits'), /new outfits?$/);
        await expectVisible(page.getByTestId('shop-advice-reasons'));
        await app.shot('device-advice');
      });

      await t.step('edit goes back to the form with everything kept', async () => {
        await page.getByTestId('shop-advice-correct').click();
        await expectValue(page.getByTestId('shop-piece-name'), 'Rust coat');
        await page.getByTestId('shop-judge').click();
        await expectVisible(page.getByTestId('shop-advice'));
      });

      await t.step('a piece the wardrobe already has is called a duplicate, and shown', async () => {
        await page.getByTestId('shop-another').click();
        await expectValue(page.getByTestId('shop-piece-name'), '');
        await page.getByTestId('shop-piece-category-outerwear').click();
        await page.getByTestId('shop-piece-type-blazer').click();
        await page.getByTestId('shop-piece-color-picker-1b2a49').click();
        await page.getByTestId('shop-judge').click();
        await expectVisible(page.getByTestId('shop-advice-duplicates'));
        await expectVisible(page.getByTestId('shop-advice-duplicate-g-navy-blazer'));
        await app.shot('duplicate');
        await page.getByTestId('shop-advice-duplicate-g-navy-blazer').click();
        await expectPath(page, '/garment/g-navy-blazer');
      });

      assert.equal(t.stub.callsTo('shopAdvice').length, 0, 'describing a piece never calls the server');
      expectNoWarnings(app);
    }),

    check('buying it adds the piece in one step, and the free plan limit holds', async (t) => {
      await t.step('with room: one tap adds it, and undo takes it back', async () => {
        const sample = await seed('sample');
        const app = await t.open({ seed: sample, path: '/shop' });
        const { page } = app;
        await page.getByTestId('shop-piece-category-shoes').click();
        await page.getByTestId('shop-piece-type-boots').click();
        await page.getByTestId('shop-piece-color-picker-111111').click();
        await page.getByTestId('shop-judge').click();
        await expectText(page.getByTestId('shop-add-note'), 'One tap adds it');
        await page.getByTestId('shop-add').click();
        await expectText(page.getByTestId('toast'), 'Black boots added to your wardrobe');
        await expectText(page.getByTestId('shop-add-note'), 'Black boots is in your wardrobe');
        await expectHidden(page.getByTestId('shop-add'));
        let wardrobe = await wardrobeOf(app);
        assert.equal(wardrobe.garments.length, sample.wardrobe.garments.length + 1);
        const added = wardrobe.garments.find((garment) => garment.name === 'Black boots');
        assert.ok(added, 'the piece is in the wardrobe');
        assert.equal(added.source, 'manual');
        assert.equal(added.purchasedOn, sample.today);
        await app.shot('added');

        await page.getByTestId('toast-action').click();
        await expectVisible(page.getByTestId('shop-add'));
        wardrobe = await wardrobeOf(app);
        assert.equal(wardrobe.garments.length, sample.wardrobe.garments.length);

        await page.getByTestId('shop-add').click();
        await page.getByTestId('shop-open-added').click();
        await expectPath(page, /\/garment\//);
        await app.close();
      });

      await t.step('at the limit: the note says so and the button leads to Pro, adding nothing', async () => {
        const full = await seed('atLimit');
        const app = await t.open({ seed: full, path: '/shop' });
        const { page } = app;
        await page.getByTestId('shop-piece-color-picker-111111').click();
        await page.getByTestId('shop-judge').click();
        await expectText(page.getByTestId('shop-add-note'), 'Your free plan is full');
        await expectText(page.getByTestId('shop-add-note'), '10 of 10');
        await app.shot('plan-full');
        await page.getByTestId('shop-add').click();
        await expectPath(page, /\/paywall\?reason=item_limit/);
        const wardrobe = await app.stored('wardrobe');
        assert.equal(
          wardrobe?.garments.length ?? full.wardrobe.garments.length,
          full.wardrobe.garments.length,
        );
        await app.close();
      });
    }),

    check(
      'a photographed piece is identified and judged by the AI stylist, then corrected on the device',
      async (t) => {
        const sample = await seed('pro');
        const app = await t.open({ seed: sample, path: '/shop' });
        const { page } = app;
        // On Pro with consent, the photo leads.
        await expectVisible(page.getByTestId('shop-photo-add'));
        await expectHidden(page.getByTestId('shop-ai-notice'));
        await addPhoto(app, 'shop-photo', await camelTrousers());

        const hold = t.stub.stallNext('shopAdvice');
        await page.getByTestId('shop-ask').click();
        await hold.reached;
        await expectVisible(page.getByTestId('shop-photo-working'));
        await expectVisible(page.getByTestId('shop-cancel'));
        hold.release();

        await t.step(
          'the advice is the AI stylist’s: what it saw, the verdict, the pieces it goes with',
          async () => {
            await expectVisible(page.getByTestId('shop-advice'));
            await expectText(page.getByTestId('shop-advice-source'), /from the AI stylist/i);
            await expectText(page.getByTestId('shop-advice-candidate'), 'Camel trousers');
            await expectText(page.getByTestId('shop-advice-verdict'), 'Buy it');
            await expectText(page.getByTestId('shop-advice-headline'), 'It fills a gap');
            await expectVisible(page.getByTestId('shop-advice-pairs'));
            // The outfit count is the device's to give, and is not shown under the AI stylist's name.
            await expectHidden(page.getByTestId('shop-advice-outfits'));
            await app.shot('ai-advice');
          },
        );

        await t.step('the request held the photo and wardrobe summaries, nothing else', async () => {
          const [call] = t.stub.callsTo('shopAdvice');
          assert.ok(call, 'the advice route was called');
          const body = call.body as { image: { mediaType: string }; garments: Record<string, unknown>[] };
          assert.equal(body.image.mediaType, 'image/jpeg');
          assert.equal(body.garments.length, wearableCount(sample));
          for (const key of ['imageRef', 'brand', 'price', 'notes']) {
            assert.ok(!(key in (body.garments[0] ?? {})), `${key} is not sent`);
          }
        });

        await t.step(
          'correcting what it saw moves to the form, and the device judges the corrected piece',
          async () => {
            await page.getByTestId('shop-advice-correct').click();
            await expectVisible(page.getByTestId('shop-from-photo'));
            await expectValue(page.getByTestId('shop-piece-name'), 'Camel trousers');
            await page.getByTestId('shop-piece-type-chinos').click();
            await page.getByTestId('shop-piece-name').fill('Camel chinos');
            await page.getByTestId('shop-judge').click();
            await expectText(page.getByTestId('shop-advice-source'), /judged on this device/i);
            await expectText(page.getByTestId('shop-advice-candidate'), 'Camel chinos');
            await expectVisible(page.getByTestId('shop-advice-outfits'));
            assert.equal(
              t.stub.callsTo('shopAdvice').length,
              1,
              'the correction is judged without another call',
            );
          },
        );

        await t.step('buying it keeps the photo with the piece', async () => {
          await page.getByTestId('shop-add').click();
          await expectText(page.getByTestId('toast'), 'Camel chinos added to your wardrobe');
          const wardrobe = await wardrobeOf(app);
          const added = wardrobe.garments.find((garment) => garment.name === 'Camel chinos');
          assert.ok(added, 'the piece is in the wardrobe');
          assert.equal(added.source, 'photo');
          assert.ok(added.imageRef, 'its photo was saved');
        });
        expectNoWarnings(app);
      },
    ),

    check('failed purchase advice keeps the photo; a photo of no piece asks for another', async (t) => {
      const app = await t.open({ seed: await seed('pro'), path: '/shop' });
      const { page } = app;
      await addPhoto(app, 'shop-photo', await camelTrousers());

      await t.step('server trouble: the photo stays and the retry works', async () => {
        t.stub.failNext('shopAdvice', 'ai_bad_output');
        await page.getByTestId('shop-ask').click();
        await expectVisible(page.getByTestId('shop-failure'));
        await expectVisible(page.getByTestId('shop-photo-image'));
        await expectHidden(page.getByTestId('shop-advice'));
        await app.shot('failed');
        await page.getByTestId('shop-failure-retry').click();
        await expectVisible(page.getByTestId('shop-advice'));
      });

      await t.step('another photo, of nothing: the server message and a way to choose again', async () => {
        await page.getByTestId('shop-another').click();
        await expectVisible(page.getByTestId('shop-photo-source'));
        await chooseFiles(
          page,
          () => page.getByTestId('shop-photo-source-library').click(),
          await blankPhoto(),
        );
        await expectHidden(page.getByTestId('shop-advice'));
        await page.getByTestId('shop-ask').click();
        await expectVisible(page.getByTestId('shop-failure'));
        await expectHidden(page.getByTestId('shop-failure-retry'));
        await expectHidden(page.getByTestId('shop-ask'));
        await expectVisible(page.getByTestId('shop-rephoto'));
        await app.shot('no-piece');
      });
    }),

    check('when photo advice is not on offer the screen says why and describing still works', async (t) => {
      const app = await t.open({ seed: await seed('pro', { aiConsent: false }), path: '/shop' });
      const { page } = app;
      // No consent yet, so the form leads.
      await expectVisible(page.getByTestId('shop-form'));
      await page.getByTestId('shop-mode-photo').click();
      await expectVisible(page.getByTestId('shop-photo-lead'));
      await expectText(page.getByTestId('shop-ai-notice-title'), 'AI needs your go-ahead');
      await expectHidden(page.getByTestId('shop-photo'));
      await app.shot('no-consent');

      await t.step('declining keeps it off and sends nothing', async () => {
        await page.getByTestId('shop-ai-notice-fix').click();
        await page.getByTestId('ai-consent-decline').click();
        await expectVisible(page.getByTestId('shop-ai-notice'));
        await page.getByTestId('shop-use-form').click();
        await expectVisible(page.getByTestId('shop-form'));
      });

      await t.step('allowing brings the photo slot', async () => {
        await page.getByTestId('shop-mode-photo').click();
        await page.getByTestId('shop-ai-notice-fix').click();
        await page.getByTestId('ai-consent-allow').click();
        await expectHidden(page.getByTestId('shop-ai-notice'));
        await expectVisible(page.getByTestId('shop-photo-add'));
      });
      assert.equal(t.stub.callsTo('shopAdvice').length, 0);
    }),

    // ---------------------------------------------------------------------------------------------
    // Looks
    // ---------------------------------------------------------------------------------------------

    check(
      'the three tools hold up in light and dark, on a phone and wide',
      async (t) => {
        for (const look of LOOKS) {
          const sample = await seed('pro');
          const app = await t.open({
            ...look,
            seed: sample,
            path: `/check?outfitId=${sample.outfit('Office blue').id}`,
          });
          const { page } = app;
          const fits = async (name: string): Promise<void> => {
            await app.settle();
            await app.shot(name);
            const overflow = await page.evaluate(
              () => document.documentElement.scrollWidth - window.innerWidth,
            );
            assert.ok(overflow <= 0, `${name}: the page is ${overflow}px wider than the window`);
          };

          await expectScheme(page, look.scheme);
          await expectVisible(page.getByTestId('check-engine-result'));
          await fits('check-wardrobe');
          await page.getByTestId('check-mode-photo').click();
          await addPhoto(app, 'check-photo', await aStylishPerson());
          await page.getByTestId('check-run').click();
          await expectVisible(page.getByTestId('check-ai-result'));
          await fits('check-photo');

          await app.goto(
            `/battle?a=${sample.outfit('Office blue').id}&b=${sample.outfit('Weekend denim').id}`,
          );
          await expectVisible(page.getByTestId('battle-result'));
          await fits('battle-saved');
          await page.getByTestId('battle-mode-photos').click();
          await addPhoto(app, 'battle-photo-a', await aStylishPerson());
          await addPhoto(app, 'battle-photo-b', await anotherPerson());
          await page.getByTestId('battle-run').click();
          await expectVisible(page.getByTestId('battle-ai-result'));
          await fits('battle-photos');

          await app.goto('/shop');
          await addPhoto(app, 'shop-photo', await camelTrousers());
          await page.getByTestId('shop-ask').click();
          await expectVisible(page.getByTestId('shop-advice'));
          await fits('shop-photo');
          await page.getByTestId('shop-mode-describe').click();
          await expectVisible(page.getByTestId('shop-form'));
          await fits('shop-form');

          expectNoWarnings(app);
          await app.close();
        }
      },
      { timeoutMs: 180_000 },
    ),
  ],
});
