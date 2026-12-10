import { type Device, Program } from '@cuda-typescript/core';

import { MetalBackend } from '../../src/index.js';
import { FakeMetalNative } from './fake-metal-native.js';

/**
 * A Metal backend on a fake native module, as if on macOS, and its first device.
 * Declare it with `using` so the device is disposed at the end of the test.
 */
export interface FakeBackendContext extends Disposable {
  readonly native: FakeMetalNative;
  readonly backend: MetalBackend;
  readonly device: Device;
}

/** A Metal backend on `native` (default: a fresh fake), as if on macOS. */
export const backendOn = (native: FakeMetalNative): MetalBackend =>
  new MetalBackend({ loadNative: () => native, platform: 'darwin' });

/** A {@link FakeBackendContext} on a fresh fake native module. */
export const fakeBackend = (native = new FakeMetalNative()): FakeBackendContext => {
  const backend = backendOn(native);
  const device = backend.device(0);
  return {
    native,
    backend,
    device,
    [Symbol.dispose]: () => {
      device.dispose();
    },
  };
};

/** Lets the completion drain (`setImmediate`) and the promise jobs after it run. */
export const flush = async (): Promise<void> => {
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
};

export const VECTOR_ADD = new Program(
  {
    metal: `#include <metal_stdlib>
using namespace metal;
kernel void vectorAdd(device const float* a [[buffer(0)]],
                      device const float* b [[buffer(1)]],
                      device float* c [[buffer(2)]],
                      constant uint& n [[buffer(3)]],
                      uint i [[thread_position_in_grid]]) {
  if (i < n) c[i] = a[i] + b[i];
}`,
  },
  { entryPoint: 'vectorAdd' },
);
