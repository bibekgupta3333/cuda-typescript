import { afterEach, describe, expect, it, vi } from 'vitest';

import { GpuError, GpuResourceWarning } from '@cuda-typescript/core';
import { causeChain } from '@cuda-typescript/test-kit';

import { NATIVE_ERROR_CODES } from '../src/index.js';
import { FakeMetalNative, injectedError } from './support/fake-metal-native.js';
import { backendOn, VECTOR_ADD } from './support/setup.js';

// WBS 10.5a: fail every native call a whole vectorAdd round trip makes, one at a time,
// and check the invariants that must hold whichever call fails:
// - the failure surfaces as a typed GpuError (or, for a release or keep-alive unref,
//   as a warning), and the injected native error is in its cause chain, unchanged;
// - nothing is half-created and nothing leaks: once the scenario's `using` scopes
//   end, no handle is live except one whose release failed (a leak beats a double free);
// - no command buffer is left in flight, and the keep-alive refs are balanced.

const N = 4;

/** The W2 round trip: open, allocate, write, compile, launch, synchronize, read. */
const vectorAddRoundTrip = async (native: FakeMetalNative): Promise<Float32Array> => {
  using device = backendOn(native).device(0);
  using a = device.allocate(N * 4);
  using b = device.allocate(N * 4);
  using c = device.allocate(N * 4);
  await a.write(new Float32Array([1, 2, 3, 4]));
  await b.write(new Float32Array([10, 20, 30, 40]));
  using kernel = await device.compile(VECTOR_ADD);
  using stream = device.createStream();
  stream.launch(kernel, { grid: 1, block: N }, a, b, c, { type: 'u32', value: N });
  await stream.synchronize();
  // Awaited here: `using` disposes c when the function returns.
  return await c.read(new Float32Array(N));
};

/** A fake that completes every command buffer by itself, as Metal does. */
const freshNative = (): FakeMetalNative => new FakeMetalNative({ autoComplete: true });

// The dry run: every call the round trip makes is a fault point.
const dryRun = freshNative();
await vectorAddRoundTrip(dryRun);
const POINTS = dryRun.faults.points();

const CODES = [NATIVE_ERROR_CODES.nilResult, 9] as const;
const CASES = POINTS.flatMap((point) => CODES.map((code) => ({ ...point, code })));

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Metal fault sweep over a vectorAdd round trip', () => {
  it('makes every call the backend uses, and leaves nothing behind without faults', () => {
    expect(new Set(POINTS.map(({ method }) => method))).toEqual(
      new Set([
        'init',
        'deviceCount',
        'openDevice',
        'deviceName',
        'newBuffer',
        'bufferWrite',
        'deviceLimits',
        'compilePipeline',
        'newCommandQueue',
        'dispatch',
        'setKeepAlive',
        'bufferRead',
        'release',
      ]),
    );
    expect(dryRun.liveHandleCount()).toBe(0);
    expect(dryRun.inFlight).toHaveLength(0);
  });

  it.each(CASES)(
    'fails $method #$occurrence with $code: typed error, cause kept, no leak',
    async ({ method, occurrence, code }) => {
      const warnings: unknown[] = [];
      vi.spyOn(process, 'emitWarning').mockImplementation((warning) => {
        warnings.push(warning);
      });
      const native = freshNative();
      const injected = injectedError(method, code);
      native.faults.failAt({ method, occurrence }, { error: injected });

      const outcome = await vectorAddRoundTrip(native).then(
        (result) => ({ result }),
        (error: unknown) => ({ error }),
      );
      // Let any completion still queued drain.
      await new Promise((resolve) => setImmediate(resolve));

      native.faults.assertAllFired();
      if ('error' in outcome) {
        expect(outcome.error).toBeInstanceOf(GpuError);
        expect(causeChain(outcome.error)).toContain(injected);
      } else {
        // Only failures nobody can act on succeed: reported as warnings, never dropped.
        expect(method === 'release' || method === 'setKeepAlive').toBe(true);
        // The fake runs no kernel: the read returns the zeroed output buffer.
        expect(outcome.result).toEqual(new Float32Array(N));
        expect(warnings.some((warning) => causeChain(warning).includes(injected))).toBe(true);
      }
      if (method === 'release') {
        expect(warnings).toContainEqual(expect.any(GpuResourceWarning));
      }
      expect(native.liveHandleCount()).toBe(method === 'release' ? 1 : 0);
      expect(native.inFlight).toHaveLength(0);
      const refs = native.keepAliveCalls.filter(Boolean).length;
      const unrefs = native.keepAliveCalls.length - refs;
      expect(refs - unrefs).toBe(method === 'setKeepAlive' && occurrence === 1 ? 1 : 0);
    },
  );
});
