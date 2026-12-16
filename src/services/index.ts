/**
 * Services: the app's device and network edges. Import from here in features and screens.
 *
 * (The state layer and unit tests import the individual files instead, so that pure modules can
 * be loaded without pulling in native ones.)
 *
 * Every service fails with its own typed error (`ApiError`, `ImageError`, `WeatherError`,
 * `BackupError`, `PurchaseError`), each with a stable `code` and a short `message` that is safe
 * to show. Images, notifications, backup files and fetch have a web implementation next to the
 * native one (`*.web.ts`); the bundler picks the right file, and the exports here are the same on
 * every platform.
 */

// Ids
export { newId } from './ids';

// Images
export {
  cropToBox,
  deleteImage,
  ImageError,
  isImageError,
  pickFromLibrary,
  prepareUpload,
  releaseTemporaryImage,
  resolveImage,
  saveImage,
  takePhoto,
  useImageUri,
} from './images';
export type {
  ImageErrorCode,
  ImageSource,
  PickedImage,
  PickFromLibraryOptions,
  PreparedUpload,
  PrepareUploadOptions,
} from './images';

// Weather and location
export {
  conditionForWmoCode,
  DEFAULT_FORECAST_DAYS,
  fetchForecast,
  fetchWeather,
  fetchWeatherBundle,
  isWeatherError,
  MAX_FORECAST_DAYS,
  searchPlaces,
  WeatherError,
} from './weather';
export type { Place, WeatherBundle, WeatherErrorCode, WeatherRequestOptions } from './weather';
export { getDeviceCoordinates, readLocationPermission } from './location';
export type { DeviceCoordinatesResult, LocationPermission } from './location';

// API
export { api, ApiError, HEALTH_TIMEOUT_MS, isApiError } from './api';
export type { ApiCallOptions, ApiClient, ApiClientErrorCode, StylistChatOptions } from './api';

// Notifications
export { syncDailyReminder } from './notifications';
export type { DailyReminderSetting, ReminderSyncOptions, ReminderSyncResult } from './notifications';

// Purchases
export { getPurchaseProvider, isPurchaseError, PurchaseError } from './purchases';
export type { Offering, OfferingPeriod, PurchaseErrorCode, PurchaseProvider } from './purchases';

// Haptics
export { haptic } from './haptics';
export type { HapticKind } from './haptics';

// Backup
export {
  BackupError,
  backupFileName,
  buildBackup,
  isBackupError,
  parseBackup,
  serializeBackup,
} from './backup';
export type { BackupData, BackupErrorCode, ParseBackupOptions, ParseBackupResult } from './backup';
export { pickBackupFile, shareBackupFile } from './backupFiles';
