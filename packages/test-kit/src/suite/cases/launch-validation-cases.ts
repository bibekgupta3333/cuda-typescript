import type { KernelArg, LaunchConfig } from '@cuda-typescript/core';
import { describe, expect, it } from 'vitest';

import { type SuiteContext, thrownBy } from '../suite-context.js';
import { SUITE_PROGRAMS } from '../suite-programs.js';
import { ForeignBuffer, ForeignKernel } from './foreign-resources.js';

type ErrorClass = typeof TypeError | typeof RangeError;

/**
 * Invalid launch configurations. The last three exceed the limits of every GPU this
 * library targets (at most 1024 threads and 1024 per x-axis in a block, well under
 * 1 GiB of shared memory), and the message must name the limit.
 */
const INVALID_CONFIGS: readonly (readonly [string, LaunchConfig, ErrorClass, RegExp])[] = [
  ['a grid of 0', { grid: 0, block: 1 }, RangeError, /grid/],
  ['a block of 0', { grid: 1, block: 0 }, RangeError, /block/],
  ['a fractional grid', { grid: 1.5, block: 1 }, RangeError, /grid/],
  [
    'a block that is not a number',
    { grid: 1, block: '1' as unknown as number },
    TypeError,
    /block/,
  ],
  ['a grid above 2^32 - 1', { grid: 2 ** 32, block: 1 }, RangeError, /grid/],
  [
    'negative shared memory',
    { grid: 1, block: 1, sharedMemoryBytes: -1 },
    RangeError,
    /sharedMemoryBytes/,
  ],
  ['a block wider than the device allows', { grid: 1, block: [4096] }, RangeError, /maxBlockDim/],
  ['a block with too many threads', { grid: 1, block: [64, 64] }, RangeError, /maxThreadsPerBlock/],
  [
    'more shared memory than the device has',
    { grid: 1, block: 1, sharedMemoryBytes: 2 ** 30 },
    RangeError,
    /maxSharedMemoryBytes/,
  ],
];

/** Invalid scalar arguments, passed as `affine`'s second argument. */
const INVALID_ARGS: readonly (readonly [string, unknown, ErrorClass])[] = [
  ['a value that is not a kernel argument', 42, TypeError],
  ['an unknown scalar type', { type: 'i8', value: 1 }, TypeError],
  ['a u32 below 0', { type: 'u32', value: -1 }, RangeError],
  ['a u32 above 2^32 - 1', { type: 'u32', value: 2 ** 32 }, RangeError],
  ['a fractional i32', { type: 'i32', value: 1.5 }, RangeError],
  ['a u64 given as a number', { type: 'u64', value: 1 }, TypeError],
  ['an f32 that overflows', { type: 'f32', value: 1e39 }, RangeError],
];

const ONE: KernelArg = { type: 'u32', value: 1 };

/** Launch-config and kernel-argument validation, including device limits (WBS 2.4). */
export const describeLaunchValidationCases = (ctx: SuiteContext): void => {
  describe('launch validation', () => {
    it.each(INVALID_CONFIGS)(
      'rejects %s before enqueuing',
      async (_label, config, errorClass, message) => {
        const [kernel, x] = await Promise.all([
          ctx.kernel(SUITE_PROGRAMS.affine),
          ctx.upload(new Uint32Array([1])),
        ]);
        const error = thrownBy(() => {
          ctx.stream().launch(kernel, config, x, ONE, ONE);
        });
        expect(error).toBeInstanceOf(errorClass);
        expect((error as Error).message).toMatch(message);
      },
    );

    it.each(INVALID_ARGS)('rejects %s', async (_label, arg, errorClass) => {
      const [kernel, x] = await Promise.all([
        ctx.kernel(SUITE_PROGRAMS.affine),
        ctx.upload(new Uint32Array([1])),
      ]);
      expect(() => {
        ctx.stream().launch(kernel, { grid: 1, block: 1 }, x, arg as KernelArg, ONE);
      }).toThrow(errorClass);
    });

    it('rejects a buffer that another backend allocated with TypeError', async () => {
      const kernel = await ctx.kernel(SUITE_PROGRAMS.affine);
      const foreign = ctx.track(new ForeignBuffer());
      expect(() => {
        ctx.stream().launch(kernel, { grid: 1, block: 1 }, foreign, ONE, ONE);
      }).toThrow(TypeError);
    });

    it('rejects a kernel that another backend compiled with TypeError', async () => {
      const x = await ctx.upload(new Uint32Array([1]));
      const foreign = ctx.track(new ForeignKernel());
      expect(() => {
        ctx.stream().launch(foreign, { grid: 1, block: 1 }, x, ONE, ONE);
      }).toThrow(TypeError);
    });

    it('enqueues nothing for a rejected launch, and the stream stays usable', async () => {
      const [kernel, x] = await Promise.all([
        ctx.kernel(SUITE_PROGRAMS.affine),
        ctx.upload(new Uint32Array([5])),
      ]);
      const stream = ctx.stream();
      const double: KernelArg = { type: 'u32', value: 2 };
      expect(() => {
        stream.launch(kernel, { grid: 1, block: [4096] }, x, double, ONE);
      }).toThrow(RangeError);
      expect(() => {
        stream.launch(kernel, { grid: 1, block: 1 }, x, double, { type: 'u32', value: -1 });
      }).toThrow(RangeError);
      await stream.synchronize();
      expect(await ctx.readU32(x)).toEqual([5]);
      stream.launch(kernel, { grid: 1, block: 1 }, x, double, ONE);
      await stream.synchronize();
      expect(await ctx.readU32(x)).toEqual([11]);
    });
  });
};
