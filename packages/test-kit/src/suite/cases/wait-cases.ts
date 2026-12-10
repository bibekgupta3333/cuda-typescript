import {
  type Buffer,
  type Kernel,
  type Stream,
  TimeoutError,
  type WaitOptions,
} from '@cuda-typescript/core';
import { describe, expect, it } from 'vitest';

import type { SuiteContext } from '../suite-context.js';
import { SUITE_PROGRAMS } from '../suite-programs.js';

type WaitKind = 'synchronize' | 'read' | 'write' | 'compile';

const WAITS: readonly WaitKind[] = ['synchronize', 'read', 'write', 'compile'];

/** Starts the wait `kind` on an idle resource, with `options`. */
const startWait = (ctx: SuiteContext, kind: WaitKind, options: WaitOptions): Promise<unknown> => {
  switch (kind) {
    case 'synchronize':
      return ctx.stream().synchronize(options);
    case 'read':
      return ctx.allocate(4).read(new Uint32Array(1), options);
    case 'write':
      return ctx.allocate(4).write(new Uint32Array(1), options);
    case 'compile':
      return ctx.device.compile(SUITE_PROGRAMS.affine, options);
  }
};

/** Asserts that `error` is the standard abort rejection. */
const expectAbortError = (error: unknown): void => {
  expect(error).toBeInstanceOf(DOMException);
  expect((error as DOMException).name).toBe('AbortError');
};

/** Asserts that `error` is a {@link TimeoutError} for `timeoutMs`. */
const expectTimeout = (error: unknown, timeoutMs: number): void => {
  expect(error).toBeInstanceOf(TimeoutError);
  expect((error as TimeoutError).timeoutMs).toBe(timeoutMs);
};

/** Waits for the spin on `stream` and checks its result: the abandoned work still completed. */
const expectSpinCompletes = async (
  ctx: SuiteContext,
  stream: Stream,
  spin: { readonly buffer: Buffer },
): Promise<void> => {
  await stream.synchronize();
  expect(await ctx.readU32(spin.buffer)).toEqual([ctx.spinResult()]);
};

/** Abort and timeout of every wait (WBS 2.9). */
export const describeWaitCases = (ctx: SuiteContext): void => {
  const { it: gapIt, titleSuffix } = ctx.casesOf('waitOptions');

  describe(`abort and timeout of waits${titleSuffix}`, () => {
    gapIt.each(WAITS)(
      '%s rejects with an AbortError DOMException when the signal is already aborted',
      async (kind) => {
        expectAbortError(
          await ctx.rejectionOf(() => startWait(ctx, kind, { signal: AbortSignal.abort() })),
        );
      },
    );

    gapIt(
      'synchronize rejects with AbortError when aborted during work; the work completes',
      async () => {
        const spin = await ctx.spinSetup();
        const stream = ctx.stream();
        ctx.launchSpin(stream, spin);
        const controller = new AbortController();
        const error = ctx.rejectionOf(() => stream.synchronize({ signal: controller.signal }));
        controller.abort();
        expectAbortError(await error);
        await expectSpinCompletes(ctx, stream, spin);
      },
    );

    gapIt('synchronize rejects with TimeoutError after timeoutMs; the work completes', async () => {
      const spin = await ctx.spinSetup();
      const stream = ctx.stream();
      ctx.launchSpin(stream, spin);
      expectTimeout(await ctx.rejectionOf(() => stream.synchronize({ timeoutMs: 1 })), 1);
      await expectSpinCompletes(ctx, stream, spin);
    });

    gapIt('read and write ordered on a busy stream reject with TimeoutError', async () => {
      const spin = await ctx.spinSetup();
      const other = ctx.allocate(4);
      const stream = ctx.stream();
      ctx.launchSpin(stream, spin);
      expectTimeout(
        await ctx.rejectionOf(() => other.read(new Uint32Array(1), { stream, timeoutMs: 1 })),
        1,
      );
      expectTimeout(
        await ctx.rejectionOf(() => other.write(new Uint32Array(1), { stream, timeoutMs: 1 })),
        1,
      );
      await expectSpinCompletes(ctx, stream, spin);
    });

    gapIt(
      'disposing the kernel after an aborted wait neither throws nor breaks the work',
      async () => {
        const spin = await ctx.spinSetup();
        const own: Kernel = await ctx.compile(SUITE_PROGRAMS.spin);
        const stream = ctx.stream();
        ctx.launchSpin(stream, { kernel: own, buffer: spin.buffer });
        const controller = new AbortController();
        const error = ctx.rejectionOf(() => stream.synchronize({ signal: controller.signal }));
        controller.abort();
        expectAbortError(await error);
        expect(() => {
          own.dispose();
        }).not.toThrow();
        await expectSpinCompletes(ctx, stream, spin);
      },
    );
  });

  describe('waits that finish in time', () => {
    it('resolve normally, and a later abort has no effect', async () => {
      const controller = new AbortController();
      const options = { signal: controller.signal, timeoutMs: 60_000 };
      const kernel = ctx.track(await ctx.device.compile(SUITE_PROGRAMS.affine, options));
      const x = ctx.allocate(4);
      await x.write(new Uint32Array([4]), options);
      const stream = ctx.stream();
      stream.launch(
        kernel,
        { grid: 1, block: 1 },
        x,
        { type: 'u32', value: 3 },
        { type: 'u32', value: 1 },
      );
      await stream.synchronize(options);
      expect([...(await x.read(new Uint32Array(1), options))]).toEqual([13]);
      controller.abort();
      await stream.synchronize();
    });
  });

  describe('device failure', () => {
    it.todo(
      'every pending wait rejects with DeviceLostError, new work is refused, ' +
        'state becomes lost, and reset() restores it (WBS 2.10)',
    );
  });
};
