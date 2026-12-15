# Stock

Outfit planner: digitise a wardrobe, get outfits picked for the weather and the plan, check and compare
outfits, plan the week. Expo (React Native + TypeScript) app for iOS, Android and web, plus a small Node
server that holds the model credentials for the AI features. The app is local-first: everything works
with no server, using the on-device rule engine, and gets better when a server is configured.

## Versions are newer than your training data

Expo SDK 58, React Native 0.88, React 19.3 (React Compiler on), TypeScript 6, zod 4, hono 5, vitest 5,
zustand 5, `@anthropic-ai/sdk` 1.x. Do not write an API from memory. Before using any library API, read
its `.d.ts` in `node_modules/<pkg>` (and its README there). `docs.expo.dev` is not reachable from the
cloud container, so `node_modules` is the reference. Known differences already confirmed here:

- Router: `import { Stack } from 'expo-router/stack'`, `import { Tabs } from 'expo-router/js-tabs'`.
  `Tabs` from `'expo-router'` is deprecated. Hooks and `router` still come from `'expo-router'`.
- Typed routes are off. Navigate only through `src/routes.ts`.
- `expo install` cannot reach its API here. Use `EXPO_OFFLINE=1 npx expo install <pkg>`.

## Commands

```bash
npm run typecheck      # tsc --noEmit
npm run lint           # eslint .
npm test               # vitest run (pure TS only: shared, engine, state logic, server)
npm run build:web      # expo export -p web -> dist/   (use CI=1 EXPO_OFFLINE=1 in the container)
npm run serve:web      # static server for dist/ on :4173
npm run e2e            # Playwright walkthrough against the web build
npm run server         # AI server on :8787
```

Run typecheck, lint and tests before calling work done.

## Layout and import rules

```
src/shared/     Contracts: taxonomy, domain model (zod), API wire schemas, demo data, hex and contrast
                primitives. Pure TS + zod.
src/engine/     Outfit engine: colour maths, scoring, generation, insights, quiz, local stylist. Pure TS.
src/state/      zustand stores and selectors, persistence, migrations.
src/services/   Device and network edges: images, weather, API client, notifications, purchases, backup.
src/theme/      Design tokens and the theme hook.
src/ui/         Design-system components. Presentational, no store access.
src/features/   Feature components and hooks that combine state, engine, services and ui.
                `features/common/` is shared by several features; `features/<name>/` is one feature.
src/app/        expo-router routes only. Thin: a route file composes features.
src/routes.ts   Every navigation target. Never hand-write a path string elsewhere.
src/config.ts   Env-derived configuration.
server/         Hono server. Imports `../src/shared` for contracts. Never imported by the app.
e2e/            Playwright scripts for the web build.
public/         Web page template. Its first-paint background must match the theme tokens (tested).
```

Allowed imports (anything else is a bug):

- `shared` imports nothing but zod.
- `engine` imports `shared`. No React, no React Native, no Node APIs, no `Date.now()` defaults in
  exported functions: callers pass the date and seed, so results are reproducible.
- `state` imports `shared`, `engine`, `services`.
- `services` imports `shared`, `config`. Not `state`, not `ui`.
- `ui` imports `theme`, `shared`, and `services/images` for image resolution only.
- `features` and `app` may import anything except `server`.
- `server` imports `src/shared` only.

Use the `@/` alias for `src/` (for example `@/shared/domain`). Import `engine`, `state`, `services`,
`theme` and `ui` through their barrels (`@/engine`, `@/ui`, ...), not by file. A feature folder may be
imported by another feature only through its `index.ts`; shared pieces belong in `features/common`.
Unit tests live next to the code as `*.test.ts` and may only load pure TS (no React Native imports).

## Conventions

- The zod schemas in `src/shared/domain.ts` and `src/shared/api.ts` are the source of truth. Do not
  redefine their types. If a shape must change, change the schema and bump `SCHEMA_VERSION` with a
  migration.
- Absent values are `null`, not `undefined`. Timestamps are ISO strings. Days are `YYYY-MM-DD` local.
- Colours, spacing, radii and type sizes come from `src/theme/tokens.ts` through the theme hook. No raw
  hex values in screens or components, except garment colours which are data.
- Every screen works in light and dark, on a 390 pt wide phone and on wide web (content is capped at
  `MAX_CONTENT_WIDTH`).
- Every interactive element has an `accessibilityRole` and an `accessibilityLabel` when it has no text,
  and a touch target of at least 44 pt. Give key elements a stable `testID` (kebab-case); e2e depends
  on them.
- A garment photo is stored as an opaque `imageRef`. Resolve it through `services/images`; never put an
  `imageRef` straight into an `<Image>`.
- AI is optional everywhere. Each AI feature has three states: server configured and consented (call
  it), not configured or not consented (use the engine fallback or explain what is missing), and call
  failed (show the error, keep the user's input, offer retry). Never fabricate an AI result.
- Photos and wardrobe details leave the device only after `settings.aiConsent` is true.
- Pro unlocks unlimited pieces and, while `PRO_GATES_AI` is on, the features that call the server.
  Everything the on-device engine does is free. Sample (demo) pieces never count towards the limit.
- Purchases are a stub (`BILLING_MODE`). Do not present the mock provider as real billing.
- Developer routes (`/dev-gallery`) render only when `DEV_ROUTES_ENABLED`. The e2e build sets
  `EXPO_PUBLIC_DEV_ROUTES=1`; a release build does not.
- No new dependencies without a strong reason. If one is needed, install it with the offline command
  above and say so.
- User-facing copy: short, plain, sentence case. No exclamation marks.
- Product name and identity are original. Do not copy another product's name, logo, copy or visual
  identity.
