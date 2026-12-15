import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getDeviceCoordinates } from './location';

const native = vi.hoisted(() => ({
  requestForegroundPermissionsAsync: vi.fn<() => Promise<unknown>>(),
  getLastKnownPositionAsync: vi.fn<() => Promise<unknown>>(),
  getCurrentPositionAsync: vi.fn<() => Promise<unknown>>(),
}));

vi.mock('expo-location', () => ({
  PermissionStatus: { GRANTED: 'granted', DENIED: 'denied', UNDETERMINED: 'undetermined' },
  Accuracy: { Low: 2 },
  ...native,
}));

const granted = { status: 'granted', granted: true, canAskAgain: true, expires: 'never' };
const position = (latitude: number, longitude: number) => ({
  coords: { latitude, longitude, accuracy: 1200 },
  timestamp: 0,
});

beforeEach(() => {
  native.requestForegroundPermissionsAsync.mockReset().mockResolvedValue(granted);
  native.getLastKnownPositionAsync.mockReset().mockResolvedValue(null);
  native.getCurrentPositionAsync.mockReset().mockResolvedValue(position(38.72231, -9.13934));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('getDeviceCoordinates', () => {
  it('returns coordinates rounded to about a kilometre', async () => {
    await expect(getDeviceCoordinates()).resolves.toEqual({
      status: 'granted',
      latitude: 38.72,
      longitude: -9.14,
    });
  });

  it('prefers a recent last known position over waiting for a new fix', async () => {
    native.getLastKnownPositionAsync.mockResolvedValue(position(41.15, -8.61));
    await expect(getDeviceCoordinates()).resolves.toMatchObject({ latitude: 41.15, longitude: -8.61 });
    expect(native.getCurrentPositionAsync).not.toHaveBeenCalled();
  });

  it('reports a refusal as denied, with whether asking again can help', async () => {
    native.requestForegroundPermissionsAsync.mockResolvedValue({
      status: 'denied',
      granted: false,
      canAskAgain: false,
    });
    await expect(getDeviceCoordinates()).resolves.toEqual({ status: 'denied', canAskAgain: false });
    expect(native.getCurrentPositionAsync).not.toHaveBeenCalled();
  });

  it('does not blame permission when the browser allowed access but could not find a position', async () => {
    // What expo-location reports on web when the read behind the prompt fails for another reason.
    native.requestForegroundPermissionsAsync.mockResolvedValue({
      status: 'granted',
      granted: false,
      canAskAgain: true,
    });
    native.getCurrentPositionAsync.mockRejectedValue(new Error('POSITION_UNAVAILABLE'));
    await expect(getDeviceCoordinates()).resolves.toEqual({ status: 'unavailable' });
  });

  it('reports unavailable, without throwing, when the module or the position read fails', async () => {
    native.getLastKnownPositionAsync.mockRejectedValue(new Error('not supported'));
    native.getCurrentPositionAsync.mockRejectedValue(new Error('no fix'));
    await expect(getDeviceCoordinates()).resolves.toEqual({ status: 'unavailable' });

    native.requestForegroundPermissionsAsync.mockRejectedValue(new Error('no permissions API'));
    await expect(getDeviceCoordinates()).resolves.toEqual({ status: 'unavailable' });

    native.requestForegroundPermissionsAsync.mockResolvedValue(granted);
    native.getCurrentPositionAsync.mockResolvedValue(position(Number.NaN, 400));
    await expect(getDeviceCoordinates()).resolves.toEqual({ status: 'unavailable' });
  });

  it('gives up on a prompt nobody answers instead of waiting for ever', async () => {
    vi.useFakeTimers();
    native.requestForegroundPermissionsAsync.mockReturnValue(new Promise(() => undefined));
    let settled: unknown = null;
    void getDeviceCoordinates().then((result) => {
      settled = result;
    });
    await vi.advanceTimersByTimeAsync(59_000);
    expect(settled).toBeNull();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(settled).toEqual({ status: 'denied', canAskAgain: true });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('gives up on a position fix that never arrives', async () => {
    vi.useFakeTimers();
    native.getCurrentPositionAsync.mockReturnValue(new Promise(() => undefined));
    const pending = getDeviceCoordinates();
    await vi.advanceTimersByTimeAsync(16_000);
    await expect(pending).resolves.toEqual({ status: 'unavailable' });
  });
});
