import { describe, expect, it, vi } from 'vitest';

import { Backend, BackendUnavailableError, Device } from '@cuda-typescript/core';

import { MetalBackend, MetalError, NATIVE_ERROR_CODES, PACKAGE_NAME } from '../src/index.js';
import { FakeMetalNative, nativeError } from './support/fake-metal-native.js';

const onMac = (native: FakeMetalNative): MetalBackend =>
  new MetalBackend({ loadNative: () => native, platform: 'darwin' });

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

  it('is unavailable when the addon fails to start or finds no device', async () => {
    const failing = new FakeMetalNative();
    failing.failNext('init', new Error('pin failed'));
    await expect(onMac(failing).isAvailable()).resolves.toEqual({
      available: false,
      reason: 'the Metal addon failed to start (pin failed)',
    });
    await expect(onMac(new FakeMetalNative([])).isAvailable()).resolves.toEqual({
      available: false,
      reason: 'no Metal device found',
    });
  });

  it('is available with a device, and probes once', async () => {
    const native = new FakeMetalNative();
    const backend = onMac(native);
    await expect(backend.isAvailable()).resolves.toEqual({ available: true });
    await backend.isAvailable();
    expect(native.calls.filter((call) => call === 'init')).toHaveLength(1);
  });

  it('throws BackendUnavailableError with the reason and cause from devices()', () => {
    const cause = new Error('not built');
    const backend = new MetalBackend({
      platform: 'darwin',
      loadNative: () => {
        throw cause;
      },
    });
    const error = (() => {
      try {
        backend.devices();
      } catch (thrown) {
        return thrown;
      }
      return undefined;
    })();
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
    const native = new FakeMetalNative(['GPU A', 'GPU B']);
    const backend = onMac(native);
    const devices = backend.devices();
    expect(devices).toHaveLength(2);
    expect(devices[0]).toBeInstanceOf(Device);
    expect(devices[0]).toMatchObject({ name: 'GPU A' });
    expect(Object.isFrozen(devices)).toBe(true);
    expect(backend.devices()).toBe(devices);
    expect(backend.device(1)).toBe(devices[1]);
    expect(() => backend.device(2)).toThrow(RangeError);
  });

  it('shares one runtime between backends on the same addon', () => {
    const native = new FakeMetalNative();
    onMac(native).devices();
    onMac(native).devices();
    expect(native.calls.filter((call) => call === 'init')).toHaveLength(1);
  });

  it('rolls back opened devices when one fails to open', () => {
    const native = new FakeMetalNative(['A', 'B']);
    const backend = onMac(native);
    void backend.isAvailable();
    // The second openDevice fails: the first device's handle must be released.
    const openDevice = native.openDevice.bind(native);
    let opened = 0;
    vi.spyOn(native, 'openDevice').mockImplementation((ordinal) => {
      opened += 1;
      if (opened === 2) {
        throw nativeError({
          api: 'MTLCopyAllDevices',
          code: NATIVE_ERROR_CODES.outOfRange,
          message: 'gone',
        });
      }
      return openDevice(ordinal);
    });
    expect(() => backend.devices()).toThrow(MetalError);
    expect(native.liveHandleCount()).toBe(0);
  });

  it('releases the handle when the device name cannot be read', () => {
    const native = new FakeMetalNative();
    native.failNext(
      'deviceName',
      nativeError({ api: 'MTLDevice.name', code: NATIVE_ERROR_CODES.objcException, message: 'x' }),
    );
    expect(() => onMac(native).devices()).toThrow(MetalError);
    expect(native.liveHandleCount()).toBe(0);
  });
});
