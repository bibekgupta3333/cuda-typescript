import type { Dim3 } from '@cuda-typescript/core';
import { describe, expect, it } from 'vitest';

import { randomFloats } from '../../data/generators.js';
import { assertClose } from '../../numeric/compare.js';
import { UlpTolerance } from '../../numeric/ulp-tolerance.js';
import { vectorAdd } from '../../reference/vector-add.js';
import type { SuiteContext } from '../suite-context.js';
import { SUITE_PROGRAMS } from '../suite-programs.js';

const BLOCK = 256;

/** IEEE f32 addition is correctly rounded on every GPU, so results match exactly. */
const EXACT = new UlpTolerance(0);

/** Runs vectorAdd on `n` seeded elements with `grid` blocks and checks it against the CPU. */
const checkVectorAdd = async (ctx: SuiteContext, n: number, grid: Dim3): Promise<void> => {
  const a = randomFloats({ dtype: 'f32', length: n, seed: n });
  const b = randomFloats({ dtype: 'f32', length: n, seed: n + 1 });
  const [kernel, bufA, bufB] = await Promise.all([
    ctx.kernel(SUITE_PROGRAMS.vectorAdd),
    ctx.upload(a),
    ctx.upload(b),
  ]);
  const bufC = ctx.allocate(a.byteLength);
  const stream = ctx.stream();
  stream.launch(kernel, { grid, block: BLOCK }, bufA, bufB, bufC, { type: 'u32', value: n });
  await stream.synchronize();
  assertClose(await bufC.read(new Float32Array(n)), vectorAdd(a, b), EXACT);
};

/** vectorAdd correctness and scalar arguments reaching the kernel. */
export const describeKernelCases = (ctx: SuiteContext): void => {
  describe('vectorAdd correctness and kernel arguments', () => {
    it.each([1, 255, 256, 257, 100_003])(
      'vectorAdd of %i elements matches the CPU reference exactly',
      async (n) => {
        await checkVectorAdd(ctx, n, Math.ceil(n / BLOCK));
      },
    );

    it.each<readonly [string, Dim3]>([
      ['[x]', [4]],
      ['[x, 1]', [4, 1]],
      ['[x, 1, 1]', [4, 1, 1]],
    ])('accepts the grid as %s', async (_label, grid) => {
      await checkVectorAdd(ctx, 4 * BLOCK, grid);
    });

    it('passes i32, u32, f32 and u64 scalars to the kernel bit-exactly', async () => {
      const kernel = await ctx.kernel(SUITE_PROGRAMS.echoScalars);
      const out = ctx.allocate(20);
      const stream = ctx.stream();
      stream.launch(
        kernel,
        { grid: 1, block: 1 },
        out,
        { type: 'i32', value: -5 },
        { type: 'u32', value: 0xffff_ffff },
        // Not representable in f32: the kernel must see the nearest f32, 0x3dcccccd.
        { type: 'f32', value: 0.1 },
        { type: 'u64', value: 2n ** 63n + 5n },
      );
      await stream.synchronize();
      expect(await ctx.readU32(out, 5)).toEqual([
        0xffff_fffb, 0xffff_ffff, 0x3dcc_cccd, 5, 0x8000_0000,
      ]);
    });
  });
};
