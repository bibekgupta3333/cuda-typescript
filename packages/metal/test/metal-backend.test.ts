import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  Backend,
  BackendUnavailableError,
  Device,
  GpuResourceWarning,
} from '@cuda-typescript/core';
import { causeChain } from '@cuda-typescript/test-kit';

import { MetalBackend, MetalError, NATIVE_ERROR_CODES, PACKAGE_NAME } from '../src/index.js';
import { FAULT_CODES, FakeMetalNative, nativeError } from './support/fake-metal-native.js';
import { backendOn } from './support/setup.js';

const thrownBy = (run: () => unknown): unknown => {
  try {
    run();
  } catch (error) {
    return error;
  }
  return undefined;
};

const disposeAll = (devices: readonly Device[]): void => {
  for (const device of devices) device.dispose();
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe('MetalBackend', () => {
  it('exports the package name', () => {
    expect(PACKAGE_NAME).toBe('@cuda-typescript/metal');
  });

  it('is a Backend named metal that compiles MSL', () => {
    const backend = new MetalBackend({ platform: 'linux' });
    expect(backend).toBeInstanceOf(Backend);
    expect(backend.name).toBe('metal');
    expect(backend.kernelLanguage).toBe('msl');
  });

  it('is unavailable off macOS without loading the addon', async () => {
    const loadNative = vi.fn();
    const backend = new MetalBackend({ loadNative, platform: 'linux' });
    await expect(backend.isAvailable()).resolves.toEqual({
      available: false,
      reason: 'Metal needs macOS; this host is linux',
    });
    expect(loadNative).not.toHaveBeenCalled();
  });

  it('defaults to the host platform and the real loader', async () => {
    const availability = await new MetalBackend().isAvailable();
    if (process.platform !== 'darwin') {
      expect(availability).toEqual({
        available: false,
        reason: expect.stringContaining('macOS') as string,
      });
    } else {
      // On macOS this is whatever the built addon (or its absence) reports; it must not throw.
      expect(typeof availability.available).toBe('boolean');
    }
  });

  it('is unavailable, with a hint to build, when the addon does not load', async () => {
    const backend = new MetalBackend({
      platform: 'darwin',
      loadNative: () => {
        throw new Error('Cannot find module metal_addon.node');
      },
    });
    const availability = await backend.isAvailable();
    expect(availability.available).toBe(false);
    expect(availability).toMatchObject({
      reason: expect.stringMatching(/Cannot find module.*pnpm build:native/) as string,
    });
  });

  it('is unavailable when no device is found', async () => {
    await expect(
      backendOn(new FakeMetalNative({ deviceNames: [] })).isAvailable(),
    ).resolves.toEqual({ available: false, reason: 'no Metal device found' });
  });

  it('is available with a device, and probes once', async () => {
    const native = new FakeMetalNative();
    const backend = backendOn(native);
    await expect(backend.isAvailable()).resolves.toEqual({ available: true });
    await backend.isAvailable();
    expect(native.faults.callCount('init')).toBe(1);
    expect(native.faults.callCount('deviceCount')).toBe(1);
  });

  it('throws BackendUnavailableError with the reason and cause from devices()', () => {
    const cause = new Error('not built');
    const backend = new MetalBackend({
      platform: 'darwin',
      loadNative: () => {
        throw cause;
      },
    });
    const error = thrownBy(() => backend.devices());
    expect(error).toBeInstanceOf(BackendUnavailableError);
    expect(error).toMatchObject({
      reasons: { metal: expect.stringContaining('not built') as string },
      cause,
    });
    expect(() => new MetalBackend({ platform: 'win32' }).device(0)).toThrow(
      BackendUnavailableError,
    );
  });

  it('opens every device once, frozen and in ordinal order', () => {
    const native = new FakeMetalNative({ deviceNames: ['GPU A', 'GPU B'] });
    const backend = backendOn(native);
    const devices = backend.devices();
    expect(devices).toHaveLength(2);
    expect(devices[0]).toBeInstanceOf(Device);
    expect(devices.map((device) => (device as Device & { name: string }).name)).toEqual([
      'GPU A',
      'GPU B',
    ]);
    expect(Object.isFrozen(devices)).toBe(true);
    expect(backend.devices()).toBe(devices);
    expect(backend.device(1)).toBe(devices[1]);
    expect(() => backend.device(2)).toThrow(RangeError);
    disposeAll(devices);
    expect(native.liveHandleCount()).toBe(0);
  });

  it('shares one runtime between backends on the same addon', () => {
    const native = new FakeMetalNative();
    disposeAll(backendOn(native).devices());
    disposeAll(backendOn(native).devices());
    expect(native.faults.callCount('init')).toBe(1);
  });
});

// WBS 10.5a: every native failure the probe and devices() handle.
describe('MetalBackend native failures', () => {
  it.each(FAULT_CODES)(
    'reports a failed init (%s) as unavailable, keeping the native error as cause',
    async (code) => {
      const native = new FakeMetalNative();
      const injected = nativeError({ api: 'dlopen', code, message: 'could not pin' });
      native.failNext('init', injected);
      const backend = backendOn(native);
      await expect(backend.isAvailable()).resolves.toEqual({
        available: false,
        reason: 'the Metal addon failed to start (dlopen: could not pin)',
      });
      const error = thrownBy(() => backend.devices());
      expect(error).toBeInstanceOf(BackendUnavailableError);
      expect(causeChain(error)).toContain(injected);
      expect(native.liveHandleCount()).toBe(0);
      native.faults.assertAllFired();
    },
  );

  it('reports a failed device count as unavailable, keeping the native error as cause', () => {
    const native = new FakeMetalNative();
    const injected = nativeError({
      api: 'MTLCopyAllDevices',
      code: NATIVE_ERROR_CODES.objcException,
      domain: 'NSInternalInconsistencyException',
      message: 'boom',
    });
    native.failNext('deviceCount', injected);
    const error = thrownBy(() => backendOn(native).devices());
    expect(error).toBeInstanceOf(BackendUnavailableError);
    expect(error).toMatchObject({ cause: injected });
    native.faults.assertAllFired();
  });

  it.each(FAULT_CODES)('turns a failed openDevice (%s) into MetalError, then retries', (code) => {
    const native = new FakeMetalNative();
    const injected = nativeError({ api: 'MTLCopyAllDevices', code, message: 'gone' });
    native.failNext('openDevice', injected);
    const backend = backendOn(native);
    const error = thrownBy(() => backend.devices());
    expect(error).toBeInstanceOf(MetalError);
    expect(error).toMatchObject({ api: 'MTLCopyAllDevices', code, cause: injected });
    expect(native.liveHandleCount()).toBe(0);
    // Nothing was cached: the next call opens the devices.
    const devices = backend.devices();
    expect(devices).toHaveLength(1);
    disposeAll(devices);
    expect(native.liveHandleCount()).toBe(0);
  });

  it('rolls back the devices already opened when a later one fails to open', () => {
    const native = new FakeMetalNative({ deviceNames: ['A', 'B', 'C'] });
    const injected = nativeError({
      api: 'MTLCopyAllDevices',
      code: NATIVE_ERROR_CODES.outOfRange,
      message: 'gone',
    });
    native.faults.fail('openDevice', { error: injected }, { skip: 2 });
    expect(thrownBy(() => backendOn(native).devices())).toMatchObject({ cause: injected });
    expect(native.liveHandleCount()).toBe(0);
    expect(native.released).toHaveLength(2);
    native.faults.assertAllFired();
  });

  it.each(FAULT_CODES)('releases the handle when the device name cannot be read (%s)', (code) => {
    const native = new FakeMetalNative({ deviceNames: ['A', 'B'] });
    const injected = nativeError({ api: 'MTLDevice.name', code, message: 'x' });
    native.faults.fail('deviceName', { error: injected }, { skip: 1 });
    const error = thrownBy(() => backendOn(native).devices());
    expect(error).toBeInstanceOf(MetalError);
    expect(error).toMatchObject({ api: 'MTLDevice.name', code, cause: injected });
    // Both the first device and the half-opened second one are released.
    expect(native.liveHandleCount()).toBe(0);
    native.faults.assertAllFired();
  });

  it('keeps the name error when releasing the unnamed handle fails too', () => {
    const warn = vi.spyOn(process, 'emitWarning').mockImplementation(() => undefined);
    const native = new FakeMetalNative();
    const nameError = nativeError({ api: 'MTLDevice.name', code: 1, message: 'name' });
    const releaseError = nativeError({
      api: 'release',
      code: NATIVE_ERROR_CODES.invalidHandle,
      message: 'release',
    });
    native.failNext('deviceName', nameError);
    native.failNext('release', releaseError);
    const error = thrownBy(() => backendOn(native).devices());
    expect(error).toMatchObject({ cause: nameError });
    const [warning] = warn.mock.calls[0] ?? [];
    expect(warning).toBeInstanceOf(GpuResourceWarning);
    expect(warning).toMatchObject({ code: 'GPU_RESOURCE_RELEASE_FAILED', cause: releaseError });
    // A leak is preferred to a double free: the handle is never released again.
    expect(native.liveHandleCount()).toBe(1);
    native.faults.assertAllFired();
  });
});
