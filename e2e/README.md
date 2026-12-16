# End-to-end harness

Runs the exported web build in Chromium against a stub AI server, in any app state you name.
Everything is local and deterministic: the weather hosts are answered with fixtures, every other
outside host is refused, and the model is a fake that builds its answers from the request.

```bash
npm run e2e                                   # build, serve, run every flow in e2e/flows
npm run e2e -- wardrobe                       # the flow called "wardrobe" (or every flow containing the word)
npm run e2e -- --grep "empty" --reuse         # only matching checks; skip the build if nothing changed
npm run e2e -- --list                         # print flows and checks, run nothing
npx tsx e2e/shot.ts --seed sample --path /wardrobe   # screenshots of one screen, no flow needed
```

Exit code 0 means every check passed. Screenshots and failure reports go to `e2e/artifacts/`
(git-ignored), one folder per flow and check.

Run from the repository root. Playwright is loaded from `node_modules` or, where it is a global
install, through `NODE_PATH`; nothing in `e2e/` imports it directly (see `lib/pw.ts`).

## Options

| Option | Default | |
| --- | --- | --- |
| `--port <n>` / `E2E_PORT` | 4310 | Static server. |
| `--api-port <n>` / `E2E_API_PORT` | 8810 | Stub AI server. Builds are made to talk to this port. |
| `--out <dir>` / `E2E_OUT` | `e2e/artifacts` | Screenshots and reports. |
| `--dist <dir>` / `E2E_DIST` | `<out>/dist` | Builds, one subfolder per variant. |
| `--reuse` / `E2E_REUSE=1` | off | Keep a build that was made with the same configuration from the same sources. |
| `--flow <name>`, or a bare word | all | That flow, or failing an exact match every flow whose name contains the word. Repeatable. |
| `--grep <text>` | all | Checks whose name contains it. |
| `--flows-dir <dir>` | `e2e/flows` | Load flow files from elsewhere, for scratch flows. |
| `--bail` | off | Stop at the first failed check. |
| `--headed`, `--slow-mo <ms>` | off | Watch it run. |
| `--verbose` | off | Also print stub server requests and the notes of passing checks. |

Several runs can share a checkout at once if each has its own `--port`, `--api-port` and `--out`.

## Writing a flow

A flow file is `e2e/flows/<name>.flow.ts` and default-exports `defineFlow`. A flow is a list of
checks, and the runner prints one line per check.

```ts
import { check, defineFlow, expectText, expectVisible, seed } from '../lib';

export default defineFlow({
  name: 'wardrobe',                 // kebab-case; used by --flow and as the output folder
  build: 'default',                 // optional: which build variant (see below)
  checks: [
    check('the sample wardrobe is listed', async (t) => {
      const app = await t.open({ seed: await seed('sample'), path: '/wardrobe' });
      await expectVisible(app.page.getByTestId('wardrobe-grid'));
      await app.shot('wardrobe');
    }),
    check('a failed generation keeps the request and offers retry', async (t) => {
      t.stub.failNext('generateOutfits', 'ai_unavailable');
      const app = await t.open({ seed: await seed('pro'), path: '/outfit/generate' });
      await app.page.getByTestId('generate-submit').click();
      await expectText(app.page.getByTestId('generate-error'), 'not available');
    }),
  ],
});
```

Each check is independent. It opens the app itself in the state it needs and gets a stub server
that was reset just before. `t` is:

- `t.open(options?)`: opens the app and returns an `AppHandle`. Closed for you when the check ends.
- `t.stub`: the stub AI server (below).
- `t.step(title, fn)`: names part of a check; the title is in the failure report.
- `t.note(text)`: a line for the failure report (always printed with `--verbose`).
- `t.origin`, `t.apiUrl` (`null` in a build without a server), `t.env`, `t.artifact(fileName)`.
- `t.allowServerErrors()`: see below.

A check passes when its function returns and nothing went wrong behind its back. It fails on an
uncaught error or `console.error` on any page it opened, a failed request, a request to an outside
host, a missing build file, the app's crash screen, or an error answer from the stub server that
the check did not plan. Opt out where that is the point: `app.diagnostics.ignore(/pattern/)`
(`'crash screen'` for that one), `t.allowServerErrors()`.

On failure the report names the step, the page address, the test ids on screen and a screenshot
(`FAILED-1.<look>.png`), and `failure.txt` in the check's folder has the rest.

### Build variants

Configuration is compiled into the app, so each configuration is a build. A flow picks one with
`build`; only the variants in use are built, and each is served under its own host name on the one
static port (`http://<variant>.localhost:<port>`).

| Variant | What differs from the default |
| --- | --- |
| `default` | Server configured, developer routes on, free limit 10, mock billing, Pro gates AI. |
| `no-server` | No `EXPO_PUBLIC_API_URL`. |
| `open-ai` | `EXPO_PUBLIC_PRO_GATES_AI=0`: free users may call the server. |
| `no-billing` | `EXPO_PUBLIC_BILLING=none`. |

Anything else: `build: { name: 'limit-3', env: { EXPO_PUBLIC_FREE_ITEM_LIMIT: '3' } }`.

## Opening the app

`t.open(options)` (and `openApp(target, options)` outside the runner) takes:

| Option | Default | |
| --- | --- | --- |
| `seed` | nothing stored | A `Seed` from `seed()` or `buildSeed()`. |
| `path` | `/` | Path and query. |
| `viewport` | `phone` | `phone` (390 x 844), `wide` (1280 x 800), or `{ width, height }`. |
| `scheme` | `light` | The browser's colour scheme. The app follows it unless the seed sets a theme. |
| `weather` | `mild` | `mild`, `cold-wet`, `hot`, `snow`, `failure`. |
| `weatherDelayMs` | 0 | Answer weather requests late. |
| `server` | `reachable` | `unreachable` refuses connections to the AI server from the first request. |
| `geolocation` | not granted | `{ latitude, longitude }` grants location access. |
| `now` | real time | Freezes `Date`. Build the seed with the same `today`. |
| `reducedMotion` | `true` | The app's transitions are instant. |
| `deviceScaleFactor`, `locale`, `timezoneId`, `waitUntilReady` | | |

`LOOKS` is the four combinations of viewport and scheme, for `for (const look of LOOKS) t.open({ ...look })`.

The handle:

- `app.page`, `app.context`: Playwright objects. `app.origin`, `app.look` (`phone-dark`).
- `app.goto(path)`, `app.reload()`: load from scratch and wait until the app has rendered.
- `app.stored('wardrobe' | 'profile' | 'chat')`: what a store has persisted, or `null`.
- `app.waitForStored(name, predicate)`: wait for persisted state. Prefer this, or an `expect*` on
  what is on screen, to a sleep.
- `app.shot(name)`: settle, then screenshot to `<out>/<flow>/<check>/NN-<name>.<look>.png`.
- `app.settle()`: no request in flight (two seconds at most), fonts loaded, two frames painted.
- `app.weather.set(scenario)`, `app.weather.requests`.
- `app.setServerReachable(false)`: cut the AI server off (or let it back) mid-flow.
- `app.diagnostics`: `consoleErrors`, `pageErrors`, `failedRequests`, `badResponses`,
  `blockedRequests`, `consoleWarnings`, `problems()`, `ignore(pattern)`.

Assertions wait up to ten seconds and say what they found: `expectVisible`, `expectHidden`,
`expectText`, `expectValue` (text fields), `expectEnabled`, `expectDisabled`, `expectCount`,
`expectPath`, `expectScheme(page, 'dark')` (judged from a screenshot), `eventually(read, accept,
describe)` for anything else, and `assert` from `node:assert/strict`.

`captureDownload(page, start)` returns the `{ name, text }` of a file the page saves (a backup
export is a download on the web).

`dismissWithEscape(page, overlay?)` closes a sheet or dialog with Escape. Escape is ignored for
about 200 ms after one opens, until focus has moved into it; the helper waits for that.

## Seeds

`await seed(preset, overrides?)` or `await buildSeed(options)`. Seeds are built from the app's own
schemas, sample data and storage keys, and run through the functions the stores load with: a seed
the stores would drop or change anything of throws `SeedError` in the harness. After boot,
`openApp` also fails if the app set any seeded data aside.

| Preset | State |
| --- | --- |
| `fresh` | Nothing stored. Lands on onboarding. |
| `empty` | Onboarded, empty wardrobe. |
| `single`, `small` | Onboarded with 1 or 3 user-added pieces (tee, jeans, blazer: no shoes). |
| `sample` | The 32 sample pieces (never counted towards the free limit; the black crew tee is in the laundry), 4 saved outfits, 14 days of wear history, plans for the next 3 days. Free, no AI consent. |
| `atLimit` | Free, exactly 10 user-added pieces, 2 outfits, a week of history. |
| `pro` | `sample` plus Pro and AI consent. |
| `large` | Pro, 152 pieces, 6 outfits, 60 days of history, 7 plans, a 60-message chat, a colour profile. |

Every preset except `fresh` has a saved weather location (Lisbon) and a named profile.

Options (all optional): `onboarded`, `pro`, `aiConsent`, `units`, `theme`, `location` (`off`,
`manual`, `device`, or a full setting), `haptics`, `dailyReminder`, `profile`, `colorProfile`
(`quiz`, `ai`), `wardrobe` (`empty`, `single`, `small`, `sample`, `owned`, `large`, or a list of
sample piece names and `{ like, attributes, source, favorite, inLaundry, archived, photo, ... }`),
`ownedCount`, `patch` (changes by piece name), `photos` (first N pieces get a photo), `outfits` (a
count of ready-made ones, or `{ name, pieces, ... }`), `wear` (days of history, or
`{ daysAgo, outfit | pieces, ... }`), `plans` (days ahead, or `{ inDays, outfit, ... }`), `chat`
(`none`, `short`, `failed`, `long`, or messages), `today`, `blank`.

The result has `storage`, `images`, `profile`, `wardrobe`, `chat`, `today`, and lookups by name:
`seed.garment('Navy blazer').id` is `g-navy-blazer`, `seed.outfit('Office blue').id` is
`o-office-blue`.

## The stub AI server

The real server application (`server/app.ts`) with a fake model. It answers every route of the
contract. Outfits and chat cards use only ids that were sent; a streamed chat reply arrives in
pieces. Photo routes read the synthetic photo they are sent:

| Photo | analyse garments | check, battle, colour | shop |
| --- | --- | --- | --- |
| `garmentPhoto()` on the plain backdrop | that garment, with its box | `unusable_input` | advice on it |
| `flatLayPhoto([...])` | each piece | `unusable_input` | advice on the first piece |
| `personPhoto()` | its top and its trousers | a real answer | advice on the top |
| `blankPhoto()` | no garments and a note | `unusable_input` | `unusable_input` |
| anything on the `busy` backdrop | one piece, no box, confidence 0.55 | a real answer | advice |

The cutout route is the server's real one: it removes the plain backdrop and declines the busy
one (and white, cream, blush and light grey pieces on the plain one, as it would in a real photo).

Steering it from a check:

```ts
t.stub.failNext('generateOutfits', 'ai_unavailable');        // any code of the contract; { times, afterDeltas }
t.stub.refuseNext('outfitCheck');                             // ai_refused
const hold = t.stub.stallNext('stylistChat');                 // { ms, thenFail, thenReply }
await hold.reached;  /* the loading state is on screen */  hold.release();
t.stub.replyNext('colorAnalysis', { season: 'true_winter', ... });  // still passes the server's guards
t.stub.setAiConfigured(false);                                // a server without a model
t.stub.setLatency(300); t.stub.setChatDeltaDelay(80);
t.stub.calls; t.stub.callsTo('analyzeGarments');              // what arrived: route, body, status, errorCode
```

Routes are named by their key in `API_ROUTES`: `health`, `analyzeGarments`, `cutout`,
`generateOutfits`, `outfitCheck`, `outfitBattle`, `colorAnalysis`, `shopAdvice`, `stylistChat`.
For "the server cannot be reached at all", use `t.open({ server: 'unreachable' })`.

The fake's answers are plain functions (`stubGenerateOutfits`, `stubChatReply`, `stubOutfitCheck`,
...), so a check can work out what the stub will say. Outfit names come from `STUB_OUTFIT_NAMES`.

## Photos and the file chooser

On the web the photo picker and the camera are a file input. Answer it with a generated photo:

```ts
import { PHOTO_COLORS, chooseFiles, cancelFileChooser, garmentPhoto } from '../lib';

await chooseFiles(app.page, () => app.page.getByTestId('add-from-library').click(),
  await garmentPhoto({ shape: 'trousers', color: PHOTO_COLORS.camel }));
await cancelFileChooser(app.page, () => app.page.getByTestId('add-from-library').click());
```

`garmentPhoto({ shape, color, backdrop })` (shapes `tee`, `trousers`, `dress`, `shoes`; backdrops
`plain`, `busy`), `flatLayPhoto(pieces)`, `personPhoto({ top, bottom, skin, backdrop })`,
`blankPhoto()`, `brokenPhoto()` (not an image), `cutoutPhoto()` (transparent PNG).

## Screenshots without a flow

```bash
npx tsx e2e/shot.ts --seed pro --path /outfit/generate --weather cold-wet --look phone-dark
```

Saves `<out>/shots/<name>.<look>.png` for each look (all four by default). Seed overrides:
`--pro`, `--consent`, `--theme`, `--units`, `--photos`. Also `--variant`, `--click <test id>`
(repeatable), `--wait-for <test id>`, `--scale`, and the common options above.

## Scratch scripts

Anything in `lib/` can be used from a script of your own: `startSession` starts the stub server,
the builds, the static server and the browser, and `openApp` opens the app. Import the harness by
absolute path and run the script with `npx tsx` from the repository root, so the `@/` alias
resolves:

```ts
import { BUILD_VARIANTS, openApp, seed, startSession } from '/abs/path/to/e2e/lib';

async function main() {
  const session = await startSession({
    port: 4321,
    apiPort: 8821,
    distDir: '/tmp/x/dist',
    variants: [BUILD_VARIANTS.default],
  });
  try {
    const app = await openApp(
      {
        browser: session.browser,
        origin: session.origin('default'),
        apiUrl: session.apiUrl('default'),
        shotPath: (name, look) => `/tmp/x/${name}.${look}.png`,
      },
      { seed: await seed('sample'), path: '/wardrobe' },
    );
    console.log(await app.shot('wardrobe'), app.diagnostics.problems());
  } finally {
    await session.close();
  }
}
void main();
```

A script outside the repository cannot import packages by name (`sharp`, `zod`): take what you need
from the harness. Top-level `await` is not available; wrap the script in a function as above.

## Maintaining the harness

- `lib/*.test.ts` run with `npm test`. They hold the harness to the app: seeds against the stores,
  weather fixtures against the weather parser, the fake model against the server's guards, the
  photos against the real cutout.
- `flows/harness.flow.ts` checks the browser-only parts (image store, file chooser, streaming,
  refused hosts, fixed clock). If a product flow fails for no visible reason, run it first.
- `lib/pw.ts` declares the part of Playwright's API the flows use. Add a missing method there, as
  it is in Playwright's own types.
