/**
 * Device location for weather. Asks for foreground ("while using the app") access only, and only
 * needs city-level accuracy.
 */
import * as Location from 'expo-location';

/** Outcome of asking the device where it is. */
export type DeviceCoordinatesResult =
  | { status: 'granted'; latitude: number; longitude: number }
  /** The user said no. `canAskAgain` is false once only the system settings can change that. */
  | { status: 'denied'; canAskAgain: boolean }
  /** Permission is fine but no position could be read (location services off, no fix, no API). */
  | { status: 'unavailable' };

const LAST_KNOWN_MAX_AGE_MS = 30 * 60 * 1000;
const LAST_KNOWN_REQUIRED_ACCURACY_M = 5000;
const POSITION_TIMEOUT_MS = 15_000;
/**
 * How long the permission prompt may stay unanswered. Some browsers never report a prompt that
 * was dismissed without a choice, which would otherwise leave the caller waiting for ever.
 */
const PERMISSION_TIMEOUT_MS = 60_000;

/** Resolves with `null` when `promise` has not settled after `ms`. A rejection passes through. */
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve(null), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/** About 1 km. Enough for a forecast, and keeps the exact position off the network. */
const roundCoordinate = (value: number): number => Math.round(value * 100) / 100;

function toResult(coords: { latitude: number; longitude: number }): DeviceCoordinatesResult {
  const { latitude, longitude } = coords;
  const valid =
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    Math.abs(latitude) <= 90 &&
    Math.abs(longitude) <= 180;
  return valid
    ? { status: 'granted', latitude: roundCoordinate(latitude), longitude: roundCoordinate(longitude) }
    : { status: 'unavailable' };
}

async function currentPositionWithTimeout(): Promise<Location.LocationObject | null> {
  try {
    return await withTimeout(
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Low }),
      POSITION_TIMEOUT_MS,
    );
  } catch {
    return null;
  }
}

/**
 * Asks for foreground location permission (showing the system prompt if it has not been answered
 * yet) and reads an approximate position. Coordinates are rounded to two decimals.
 *
 * Never throws and always settles: every failure is reported as `denied` or `unavailable`, and a
 * prompt left unanswered for a minute counts as "not allowed yet".
 */
export async function getDeviceCoordinates(): Promise<DeviceCoordinatesResult> {
  try {
    const permission = await withTimeout(Location.requestForegroundPermissionsAsync(), PERMISSION_TIMEOUT_MS);
    if (permission === null) return { status: 'denied', canAskAgain: true };
    // On web a failed position read during the prompt comes back as status `granted` with
    // `granted: false`. Permission is not the problem then; the position read below reports it.
    const allowed = permission.granted || permission.status === Location.PermissionStatus.GRANTED;
    if (!allowed) return { status: 'denied', canAskAgain: permission.canAskAgain };
  } catch {
    return { status: 'unavailable' };
  }

  try {
    const lastKnown = await Location.getLastKnownPositionAsync({
      maxAge: LAST_KNOWN_MAX_AGE_MS,
      requiredAccuracy: LAST_KNOWN_REQUIRED_ACCURACY_M,
    });
    if (lastKnown) return toResult(lastKnown.coords);
  } catch {
    // Not every platform keeps a last known position; ask for a fresh one below.
  }

  const position = await currentPositionWithTimeout();
  return position ? toResult(position.coords) : { status: 'unavailable' };
}

/**
 * Where location permission stands.
 *
 * - `granted`: the app may read the position.
 * - `undetermined`: the user has not been asked, or dismissed the prompt without choosing.
 * - `denied`: refused, and the system will show the prompt again if asked.
 * - `blocked`: refused for good; only the system (or browser) settings can change it.
 * - `unknown`: this platform cannot say.
 */
export type LocationPermission = 'granted' | 'undetermined' | 'denied' | 'blocked' | 'unknown';

/**
 * The current permission, read without ever showing the system prompt, so a screen can say what
 * to do after a refusal. Never throws.
 */
export async function readLocationPermission(): Promise<LocationPermission> {
  try {
    const permission = await Location.getForegroundPermissionsAsync();
    if (permission.granted || permission.status === Location.PermissionStatus.GRANTED) return 'granted';
    if (permission.status === Location.PermissionStatus.UNDETERMINED) return 'undetermined';
    return permission.canAskAgain ? 'denied' : 'blocked';
  } catch {
    return 'unknown';
  }
}
