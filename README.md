# Stock

An outfit planner. Photograph your clothes, get outfits from your own wardrobe for the weather and
the day's plan, check and compare outfits, plan the week.

One Expo codebase (React Native, TypeScript) for iOS, Android and web, plus a small Node server that
holds the model credentials for the AI features. The app is local-first: everything works with no
server and no account, using a rule engine on the device, and gets better when a server is configured.

## What it does

- **Wardrobe.** Add pieces from the camera, the library (several photos at once) or by hand. With a
  server, photos are read into tagged pieces (one photo can hold several) and the background can be
  cut out. Search, filter, sort, laundry, archive, favourites.
- **Today.** Outfits picked for today's weather and plan, each with a score and a reason. Wear, save,
  plan, swap a piece, or ask for different ones.
- **Outfits.** A generator (including "style this piece"), a builder with a live score, saved outfits.
- **Planner.** Week and month views, a plan and a wear log per day, and "plan my week".
- **Stylist.** A chat that knows the wardrobe, the weather and the profile. Streams from the server
  when there is one, and answers on the device when there is not.
- **Tools.** Outfit check (a photo, or a saved outfit), outfit battle, "should I buy this", colour
  analysis (a quiz, or a photo), wardrobe insights (cost per wear, dormant pieces, gaps).
- **Free and Pro.** Free holds 10 pieces and everything the on-device engine does. Pro is unlimited
  pieces plus the features that call the server. Purchases are a stub in this build (see below).

## Run it

Built and tested with Node 22.

```bash
npm install
npm run web          # or: npm run ios / npm run android (needs Xcode or Android Studio)
```

Open the app, go through the short onboarding and choose "Try the sample wardrobe" to see it with
32 pieces. Nothing else is needed: with no server configured the app runs entirely on the device.

### With the AI server

```bash
ant auth login                          # or set ANTHROPIC_API_KEY
AI_ENABLED=1 npm run server             # listens on :8787
EXPO_PUBLIC_API_URL=http://localhost:8787 npm run web
```

Then give consent in Settings, under the stylist server (nothing leaves the device before that), and
switch to Pro on the paywall, which costs nothing in this build. `server/README.md` covers credentials, every environment
variable, limits and deployment. `.env.example` lists every variable for the app and the server.

## Commands

```bash
npm run typecheck    # tsc --noEmit
npm run lint         # eslint .
npm test             # unit tests (vitest): engine, state, services, server, feature logic
npm run e2e          # browser walkthrough of the web build against a stub AI server
npm run build:web    # static web export into dist/
npm run serve:web    # serve dist/ on :4173
npm run server       # the AI server
```

`npm run e2e` needs Playwright, which is not a dependency of this repo:
`npm i -D playwright && npx playwright install chromium`. `e2e/README.md` documents the harness.

## How it is put together

```
src/shared/     Contracts: taxonomy, domain model and API wire schemas (zod), sample data
src/engine/     The outfit engine: colour maths, scoring, generation, insights, offline stylist
src/state/      Persisted stores, selectors, migrations
src/services/   Images, weather, API client, notifications, purchases, backup
src/theme/      Design tokens and the theme hook
src/ui/         Design-system components
src/features/   Screens and the logic behind them
src/app/        Routes (expo-router)
server/         The AI server (Hono). Shares the contracts in src/shared
e2e/            Browser harness and flows
```

The engine is pure and deterministic: the caller passes the date and the seed, so the same wardrobe
on the same day gives the same picks. Every AI feature has an engine answer or says plainly what is
missing; an engine answer is never labelled as the AI stylist's. `CLAUDE.md` has the import rules and
conventions.

## Privacy

- Wardrobe, photos, history and settings are stored on the device. There are no accounts and no sync.
- Photos and wardrobe details are sent to the AI server only after the user agrees in the app, and
  only for the feature being used. The consent sheet lists what is sent.
- The server re-encodes every photo without its metadata before it reaches the model provider, stores
  nothing, and never logs photos, wardrobe contents or chat text. Brands, prices, purchase dates and
  notes are never sent.
- Weather requests go from the device to Open-Meteo with the coordinates of the chosen location.

## What is verified, and what is not

- Verified here: typecheck, lint, the unit tests and the browser flows on the web build in Chromium,
  including the server-backed paths against a stub model.
- Not verified: nothing has run on an iOS or Android device or simulator (an Android bundle exports,
  which only shows that the code resolves). Nothing has called a real model, so prompt quality on
  real photos and the provider accepting the request shapes are untested. Weather was tested against
  fixtures in the documented response shape, not against the live service.

## Before a release

- **Billing is a stub.** The `mock` provider unlocks Pro locally with no payment and says so on the
  paywall. A real release needs a store billing integration behind `src/services/purchases.ts`.
- **The server's shared token is not a secret** once it ships inside an app. Put real authentication
  in front of the server before exposing it with a model key behind it.
- **Weather data is by [Open-Meteo](https://open-meteo.com/).** Its free API is for non-commercial
  use and is rate-limited; a commercial release needs one of their paid plans. The data is CC BY 4.0
  and the app credits it in Settings.
- **No licence file yet.** Choose one before inviting contributions.
- Not built: home-screen widgets, a share extension, cloud sync and accounts.
