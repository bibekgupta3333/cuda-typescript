import { describe, expect, it } from 'vitest';

import { affineU32 } from '../../reference/affine-u32.js';
import type { SuiteContext } from '../suite-context.js';
import { SUITE_PROGRAMS } from '../suite-programs.js';

/** More launches than Metal's 64 command buffers in flight, so back-pressure is exercised. */
const LAUNCHES = 200;

/** Stream ordering, copy ordering, and independent streams. Events come with WBS 2.1. */
export const describeOrderingCases = (ctx: SuiteContext): void => {
  describe('stream ordering', () => {
    it(`runs ${String(LAUNCHES)} launches on one stream in submission order`, async () => {
      const [kernel, x] = await Promise.all([
        ctx.kernel(SUITE_PROGRAMS.affine),
        ctx.upload(new Uint32Array([1])),
      ]);
      const stream = ctx.stream();
      let expected = 1;
      for (let i = 0; i < LAUNCHES; i += 1) {
        // Different odd multipliers: any reordering changes the result.
        const a = 2 * i + 3;
        const b = 7 * i + 1;
        stream.launch(
          kernel,
          { grid: 1, block: 1 },
          x,
          { type: 'u32', value: a },
          { type: 'u32', value: b },
        );
        expected = affineU32(expected, a, b);
      }
      await stream.synchronize();
      expect(await ctx.readU32(x)).toEqual([expected]);
    });

    it('orders a read with { stream } after the work enqueued on that stream', async () => {
      const spin = await ctx.spinSetup();
      const stream = ctx.stream();
      ctx.launchSpin(stream, spin);
      expect(await ctx.readU32(spin.buffer, 1, { stream })).toEqual([ctx.spinResult()]);
    });

    it('orders a write with { stream } after the work enqueued on that stream', async () => {
      const spin = await ctx.spinSetup();
      const stream = ctx.stream();
      ctx.launchSpin(stream, spin);
      await spin.buffer.write(new Uint32Array([42]), { stream });
      await stream.synchronize();
      expect(await ctx.readU32(spin.buffer)).toEqual([42]);
    });

    it('orders a copy without a stream after the launches that use the buffer', async () => {
      const spin = await ctx.spinSetup();
      ctx.launchSpin(ctx.stream(), spin);
      expect(await ctx.readU32(spin.buffer)).toEqual([ctx.spinResult()]);
    });

    it('runs work on two streams independently, each with correct results', async () => {
      const [spin, affine, y] = await Promise.all([
        ctx.spinSetup(),
        ctx.kernel(SUITE_PROGRAMS.affine),
        ctx.upload(new Uint32Array([3])),
      ]);
      const busy = ctx.stream();
      const other = ctx.stream();
      ctx.launchSpin(busy, spin);
      other.launch(
        affine,
        { grid: 1, block: 1 },
        y,
        { type: 'u32', value: 5 },
        { type: 'u32', value: 2 },
      );
      await Promise.all([busy.synchronize(), other.synchronize()]);
      expect(await ctx.readU32(spin.buffer)).toEqual([ctx.spinResult()]);
      expect(await ctx.readU32(y)).toEqual([17]);
    });

    it('resolves synchronize() on a stream without work', async () => {
      await expect(ctx.stream().synchronize()).resolves.toBeUndefined();
    });

    it.todo('events: record() on one stream orders work on another (GpuEvent, WBS 2.1)');
  });
};
