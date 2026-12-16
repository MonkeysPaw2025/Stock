/**
 * Screenshots of one screen in a seeded state, without writing a flow:
 *
 *   npx tsx e2e/shot.ts --seed sample --path /wardrobe
 *
 * builds the app, opens the path with the seed in each look (phone and wide, light and dark) and
 * saves `<out>/shots/<name>.<look>.png`. Exits 1 when the screen could not be opened or the page
 * reported problems. See `e2e/README.md`.
 */
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import { BUILD_VARIANTS, resolveVariant, type BuildVariant, type BuildVariantName } from './lib/build';
import { COMMON_ARGS, COMMON_USAGE, commonOptions, type CommonOptions } from './lib/options';
import { LOOKS, describePage, openApp, type Look } from './lib/page';
import { SEED_PRESETS, seed, type SeedOptions, type SeedPresetName } from './lib/seed';
import { startSession, type Session } from './lib/session';
import { WEATHER_SCENARIOS, type WeatherScenario } from './lib/weather';

const USAGE = `Usage: npx tsx e2e/shot.ts [options]

  --seed <preset>     ${Object.keys(SEED_PRESETS).join(' | ')} (default sample)
  --path <path>       path to open, with its query string (default /)
  --look <look>       ${LOOKS.map((look) => `${look.viewport}-${look.scheme}`).join(' | ')}; may be repeated (default: all four)
  --weather <name>    ${WEATHER_SCENARIOS.join(' | ')} (default mild)
  --variant <name>    ${Object.keys(BUILD_VARIANTS).join(' | ')} (default default)
  --name <name>       file name to save under (default: from the path)
  --pro               seed override: Pro
  --consent           seed override: AI consent given
  --theme <mode>      seed override: system | light | dark
  --units <units>     seed override: metric | imperial
  --photos <n>        seed override: give the first n pieces a photo
  --click <test id>   click this before the screenshot; may be repeated, clicked in order
  --wait-for <id>     wait for this test id to be visible before the screenshot
  --scale <n>         device pixel ratio (default 1)
${COMMON_USAGE}
  -h, --help          this text`;

const oneOf = <T extends string>(
  value: string | undefined,
  allowed: readonly T[],
  option: string,
): T | undefined => {
  if (value === undefined) return undefined;
  if (!(allowed as readonly string[]).includes(value)) {
    throw new Error(`${option} must be one of: ${allowed.join(', ')}. Got "${value}".`);
  }
  return value as T;
};

interface Plan {
  common: CommonOptions;
  preset: SeedPresetName;
  variant: BuildVariant;
  weather: WeatherScenario;
  looks: Look[];
  path: string;
  name: string;
  overrides: SeedOptions;
  clicks: string[];
  waitFor: string | null;
  scale: number | null;
}

/** Reads the command line. Returns `null` when only the usage text was asked for. */
function readArguments(): Plan | null {
  const { values } = parseArgs({
    args: process.argv.slice(2),
    options: {
      ...COMMON_ARGS,
      seed: { type: 'string' },
      path: { type: 'string' },
      look: { type: 'string', multiple: true },
      weather: { type: 'string' },
      variant: { type: 'string' },
      name: { type: 'string' },
      pro: { type: 'boolean' },
      consent: { type: 'boolean' },
      theme: { type: 'string' },
      units: { type: 'string' },
      photos: { type: 'string' },
      click: { type: 'string', multiple: true },
      'wait-for': { type: 'string' },
      scale: { type: 'string' },
    },
  });
  if (values.help) return null;

  const common = commonOptions(values);
  const preset = oneOf(values.seed, Object.keys(SEED_PRESETS) as SeedPresetName[], '--seed') ?? 'sample';
  const variant = resolveVariant(
    oneOf(values.variant, Object.keys(BUILD_VARIANTS) as BuildVariantName[], '--variant'),
  );
  const weather: WeatherScenario = oneOf(values.weather, WEATHER_SCENARIOS, '--weather') ?? 'mild';
  const theme = oneOf(values.theme, ['system', 'light', 'dark'] as const, '--theme');
  const units = oneOf(values.units, ['metric', 'imperial'] as const, '--units');
  const lookNames = LOOKS.map((look) => `${look.viewport}-${look.scheme}`);
  const looks: Look[] = (values.look ?? lookNames).map((name) => {
    const found = LOOKS[lookNames.indexOf(name)];
    if (!found) throw new Error(`--look must be one of: ${lookNames.join(', ')}. Got "${name}".`);
    return found;
  });
  const path = values.path ?? '/';
  const name =
    values.name ??
    (path
      .replace(/[?#].*$/, '')
      .replace(/[^a-zA-Z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') ||
      'home');
  const overrides: SeedOptions = {
    ...(values.pro ? { pro: true } : {}),
    ...(values.consent ? { aiConsent: true } : {}),
    ...(theme ? { theme } : {}),
    ...(units ? { units } : {}),
    ...(values.photos ? { photos: Number(values.photos) } : {}),
  };
  return {
    common,
    preset,
    variant,
    weather,
    looks,
    path,
    name,
    overrides,
    clicks: values.click ?? [],
    waitFor: values['wait-for'] ?? null,
    scale: values.scale ? Number(values.scale) : null,
  };
}

async function main(): Promise<number> {
  let plan: Plan | null;
  try {
    plan = readArguments();
  } catch (error) {
    console.error(`${error instanceof Error ? error.message : String(error)}\n\n${USAGE}`);
    return 2;
  }
  if (plan === null) {
    console.log(USAGE);
    return 0;
  }
  const { common, preset, variant, weather, looks, path, name, overrides } = plan;

  let session: Session | null = null;
  const stop = (): void => {
    void (session?.close() ?? Promise.resolve()).finally(() => process.exit(130));
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);

  session = await startSession({
    port: common.port,
    apiPort: common.apiPort,
    distDir: common.distDir,
    reuse: common.reuse,
    variants: [variant],
    headed: common.headed,
    slowMo: common.slowMo,
    log: (line) => console.log(line),
  });
  let problems = 0;
  try {
    for (const look of looks) {
      const app = await openApp(
        {
          browser: session.browser,
          origin: session.origin(variant.name),
          apiUrl: session.apiUrl(variant.name),
          shotPath: (shotName, lookName) => join(common.outDir, 'shots', `${shotName}.${lookName}.png`),
        },
        {
          ...look,
          seed: await seed(preset, overrides),
          path,
          weather,
          ...(plan.scale === null ? {} : { deviceScaleFactor: plan.scale }),
        },
      );
      try {
        for (const testId of plan.clicks) await app.page.getByTestId(testId).click();
        if (plan.waitFor !== null) await app.page.getByTestId(plan.waitFor).waitFor({ state: 'visible' });
        console.log(await app.shot(name));
        const found = app.diagnostics.problems();
        problems += found.length;
        for (const problem of found) console.log(`  problem: ${problem.split('\n')[0]}`);
      } catch (error) {
        problems += 1;
        console.log(
          `  ${look.viewport}-${look.scheme}: ${error instanceof Error ? error.message.split('\n')[0] : String(error)}`,
        );
        console.log(`  ${(await describePage(app.page)).split('\n').join('\n  ')}`);
      } finally {
        await app.close();
      }
    }
  } finally {
    await session.close();
  }
  return problems === 0 ? 0 : 1;
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(
      `Could not take the screenshots: ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exit(1);
  },
);
