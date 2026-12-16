/**
 * Everything a flow file or a scratch script needs from the harness. Import from here:
 * `import { check, defineFlow, seed, expectVisible } from '../lib';`
 */
export {
  BUILD_VARIANTS,
  REPO_ROOT,
  baseBuildEnv,
  buildStampPath,
  exportWeb,
  sourceFingerprint,
  resolveVariant,
  variantEnv,
} from './build';
export type {
  BuildEnv,
  BuildEnvKey,
  BuildVariant,
  BuildVariantName,
  ExportWebOptions,
  ExportWebResult,
} from './build';

export {
  assert,
  eventually,
  expectCount,
  expectDisabled,
  expectEnabled,
  expectHidden,
  expectPath,
  expectScheme,
  expectText,
  expectValue,
  expectVisible,
  meanLightness,
} from './expect';
export type { WaitOptions } from './expect';

export {
  STUB_OUTFIT_NAMES,
  replyDeltas,
  stubAnalysis,
  stubChatReply,
  stubColorAnalysis,
  stubGenerateOutfits,
  stubOutfitBattle,
  stubOutfitCheck,
  stubOutfits,
  stubShopAdvice,
} from './fakeModel';

export { check, defineFlow, isFlow } from './flow';
export type { Check, CheckContext, CheckOptions, Flow } from './flow';

export {
  CRASH_SCREEN_TEST_ID,
  LOOKS,
  VIEWPORTS,
  captureDownload,
  describePage,
  dismissWithEscape,
  isShowingCrashScreen,
  openApp,
  settle,
  waitForAppReady,
} from './page';
export type {
  AppHandle,
  AppTarget,
  CapturedDownload,
  Diagnostics,
  Look,
  OpenAppOptions,
  Scheme,
  ViewportName,
} from './page';

export { kindForAspect, nearestNamedColor, readPhoto } from './photoReader';
export type { NamedColor, PhotoReading, PhotoSubject } from './photoReader';

export {
  GARMENT_SHAPES,
  PHOTO_COLORS,
  PLAIN_BACKDROP,
  blankPhoto,
  brokenPhoto,
  cancelFileChooser,
  cutoutPhoto,
  chooseFiles,
  flatLayPhoto,
  garmentPhoto,
  personPhoto,
} from './photos';
export type { Backdrop, GarmentShape, PhotoFile, PhotoOptions } from './photos';

export { loadPlaywright } from './pw';
export type {
  Browser,
  BrowserContext,
  ConsoleMessage,
  Dialog,
  Download,
  FileChooser,
  FilePayload,
  Geolocation,
  Locator,
  Page,
  Request,
  Response,
  Route,
  ViewportSize,
} from './pw';

export { FLOWS_DIR, discoverFlows, runFlows } from './runner';
export type { RunOptions, RunResult } from './runner';

export {
  IMAGE_DATABASE,
  MANUAL_LOCATION,
  SAMPLE_OUTFITS,
  SEED_PRESETS,
  SeedError,
  buildSeed,
  localDayKey,
  seed,
  shiftDay,
} from './seed';
export type {
  ChatPreset,
  ChatSeed,
  GarmentSeed,
  OutfitSeed,
  PlanSeed,
  Seed,
  SeedImage,
  SeedOptions,
  SeedPresetName,
  WardrobePreset,
  WearSeed,
} from './seed';

export { closeServer, listen, serveStatic } from './serve';
export type { ServeStaticOptions, StaticServer } from './serve';

export { startSession } from './session';
export type { Session, SessionOptions } from './session';

export { startStubServer } from './stubServer';
export type {
  FailOptions,
  Stall,
  StallOptions,
  StubCall,
  StubRoute,
  StubServer,
  StubServerOptions,
} from './stubServer';

export {
  FORECAST_HOST,
  GEOCODING_HOST,
  PLACES,
  WEATHER_SCENARIOS,
  forecastFixture,
  geocodingFixture,
  stubWeather,
} from './weather';
export type { StubWeatherOptions, WeatherRequest, WeatherScenario, WeatherStub } from './weather';
