import { CompileError, GpuError, UnsupportedKernelLanguageError } from '@cuda-typescript/core';
import { describe, expect, it } from 'vitest';

import type { SuiteContext } from '../suite-context.js';
import { affineWithout, SUITE_PROGRAMS } from '../suite-programs.js';

/** Compiling programs, and compile errors that surface the compiler log. */
export const describeCompileCases = (ctx: SuiteContext): void => {
  describe('compilation', () => {
    it('compiles a program into a kernel with its entry point', async () => {
      const kernel = await ctx.compile(SUITE_PROGRAMS.affine);
      expect(kernel.entryPoint).toBe('affine');
    });

    it('rejects invalid source with CompileError carrying the compiler log', async () => {
      const error = await ctx.rejectionOf(() => ctx.device.compile(SUITE_PROGRAMS.broken));
      expect(error).toBeInstanceOf(CompileError);
      expect(error).toBeInstanceOf(GpuError);
      expect((error as CompileError).log).toMatch(/error/i);
    });

    it('rejects an entry point that is not in the source with CompileError', async () => {
      const error = await ctx.rejectionOf(() =>
        ctx.device.compile(SUITE_PROGRAMS.missingEntryPoint),
      );
      expect(error).toBeInstanceOf(CompileError);
    });

    it('rejects a program without source in its kernel language with UnsupportedKernelLanguageError', async () => {
      const program = affineWithout(ctx.backend.kernelLanguage);
      const error = await ctx.rejectionOf(() => ctx.device.compile(program));
      expect(error).toBeInstanceOf(UnsupportedKernelLanguageError);
    });

    it('compiles independent kernels from one program', async () => {
      const first = await ctx.compile(SUITE_PROGRAMS.affine);
      const second = await ctx.compile(SUITE_PROGRAMS.affine);
      first.dispose();
      const x = await ctx.upload(new Uint32Array([2]));
      const stream = ctx.stream();
      stream.launch(
        second,
        { grid: 1, block: 1 },
        x,
        { type: 'u32', value: 3 },
        { type: 'u32', value: 1 },
      );
      await stream.synchronize();
      expect(await ctx.readU32(x)).toEqual([7]);
    });
  });
};
