import { describe, expect, it } from 'vitest';

import { randomFloats } from '../../data/generators.js';
import { assertClose } from '../../numeric/compare.js';
import { UlpTolerance } from '../../numeric/ulp-tolerance.js';
import { affineU32 } from '../../reference/affine-u32.js';
import { vectorAdd } from '../../reference/vector-add.js';
import type { SuiteContext } from '../suite-context.js';
import { SUITE_PROGRAMS } from '../suite-programs.js';

/** Milliseconds `action` takes. */
const timed = (action: () => void): number => {
  const start = performance.now();
  action();
  return performance.now() - start;
};

/**
 * Asserts that disposing took under half the time until the work completed: a dispose
 * that blocked until the GPU finished would take nearly all of it.
 */
const expectDidNotBlock = (disposeMs: number, untilDoneMs: number): void => {
  expect(disposeMs).toBeLessThan(untilDoneMs / 2);
};

/** Dispose during in-flight work (WBS 2.11). After an abort: wait cases. Lost device: WBS 2.10. */
export const describeInFlightDisposeCases = (ctx: SuiteContext): void => {
  describe('dispose during in-flight work', () => {
    it('disposing the kernel and inputs of a queued launch neither blocks nor throws; the result is correct', async () => {
      const n = 4096;
      const a = randomFloats({ dtype: 'f32', length: n, seed: 11 });
      const b = randomFloats({ dtype: 'f32', length: n, seed: 12 });
      const [spin, kernel, bufA, bufB] = await Promise.all([
        ctx.spinSetup(),
        ctx.compile(SUITE_PROGRAMS.vectorAdd),
        ctx.upload(a),
        ctx.upload(b),
      ]);
      const bufC = ctx.allocate(a.byteLength);
      const stream = ctx.stream();
      // The spin keeps the stream busy, so vectorAdd is still queued when disposed.
      ctx.launchSpin(stream, spin);
      stream.launch(kernel, { grid: n / 256, block: 256 }, bufA, bufB, bufC, {
        type: 'u32',
        value: n,
      });
      const start = performance.now();
      const disposeMs = timed(() => {
        kernel.dispose();
        bufA.dispose();
        bufB.dispose();
      });
      await stream.synchronize();
      expectDidNotBlock(disposeMs, performance.now() - start);
      assertClose(await bufC.read(new Float32Array(n)), vectorAdd(a, b), new UlpTolerance(0));
    });

    it('disposing a stream with launches in flight neither blocks nor throws; they complete', async () => {
      const [spin, affine] = await Promise.all([
        ctx.spinSetup(),
        ctx.kernel(SUITE_PROGRAMS.affine),
      ]);
      const stream = ctx.stream();
      ctx.launchSpin(stream, spin);
      stream.launch(
        affine,
        { grid: 1, block: 1 },
        spin.buffer,
        { type: 'u32', value: 3 },
        { type: 'u32', value: 7 },
      );
      const start = performance.now();
      const disposeMs = timed(() => {
        stream.dispose();
      });
      // The read waits for the launches that use the buffer (see the ordering cases).
      const [value] = await ctx.readU32(spin.buffer);
      expectDidNotBlock(disposeMs, performance.now() - start);
      expect(value).toBe(affineU32(ctx.spinResult(), 3, 7));
    });

    it.todo('dispose on a lost device neither blocks nor throws (WBS 2.10, 2.11)');
  });
};
