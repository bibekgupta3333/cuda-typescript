import { GpuError } from '@cuda-typescript/core';
import { describe, expect, it } from 'vitest';

import { SeededRandom } from '../../data/seeded-random.js';
import { firstDifference, type SuiteContext, thrownBy } from '../suite-context.js';

/** Bytes from a fixed seed, so a failure reproduces. */
const seededBytes = (length: number, seed: number): Uint8Array => {
  const random = new SeededRandom(seed);
  return Uint8Array.from({ length }, () => random.nextUint32() & 0xff);
};

/** Views of each kind a copy must accept, each with a fresh destination of the same shape. */
const ROUND_TRIPS: readonly (readonly [string, () => ArrayBufferView])[] = [
  ['a Float32Array', () => Float32Array.from({ length: 64 }, (_, i) => i * 0.5 - 3)],
  ['a view at an odd byte offset', () => seededBytes(16, 1).subarray(3, 10)],
  ['a DataView', () => new DataView(seededBytes(24, 2).buffer, 4, 12)],
  ['3 MiB + 3 bytes (more than one copy chunk)', () => seededBytes(3 * 2 ** 20 + 3, 3)],
];

/** A view over fresh zeroed memory with the same byte length as `view`. */
const emptyLike = (view: ArrayBufferView): Uint8Array => new Uint8Array(view.byteLength);

/** Allocation and host-device round-trip copies. */
export const describeAllocationCases = (ctx: SuiteContext): void => {
  describe('allocation and round-trip copies', () => {
    it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53])(
      'allocate(%s) throws RangeError',
      (bytes) => {
        expect(() => ctx.track(ctx.device.allocate(bytes))).toThrow(RangeError);
      },
    );

    it('reports an allocation the device cannot satisfy as a GpuError with the native code', () => {
      const error = thrownBy(() => ctx.allocate(2 ** 52));
      expect(error).toBeInstanceOf(GpuError);
      expect((error as GpuError).code).toBeDefined();
    });

    it('allocates exactly the requested number of bytes', () => {
      expect(ctx.allocate(13).byteLength).toBe(13);
    });

    it.each(ROUND_TRIPS)('round-trips %s', async (_label, make) => {
      const src = make();
      const buffer = ctx.allocate(src.byteLength);
      await buffer.write(src);
      const dst = await buffer.read(emptyLike(src));
      expect(firstDifference(dst, src)).toBe(-1);
    });

    it('read resolves with the destination it was given', async () => {
      const buffer = await ctx.upload(new Uint32Array([1, 2]));
      const dst = new Uint32Array(2);
      await expect(buffer.read(dst)).resolves.toBe(dst);
    });

    it('a shorter write changes only the bytes it covers', async () => {
      const buffer = await ctx.upload(new Uint8Array(8).fill(0xff));
      await buffer.write(new Uint8Array(3));
      const dst = await buffer.read(new Uint8Array(8));
      expect([...dst]).toEqual([0, 0, 0, 0xff, 0xff, 0xff, 0xff, 0xff]);
    });

    it('rejects copies larger than the buffer with RangeError, never synchronously', async () => {
      const buffer = ctx.allocate(4);
      expect(await ctx.rejectionOf(() => buffer.write(new Uint8Array(5)))).toBeInstanceOf(
        RangeError,
      );
      expect(await ctx.rejectionOf(() => buffer.read(new Uint8Array(5)))).toBeInstanceOf(
        RangeError,
      );
    });
  });
};
