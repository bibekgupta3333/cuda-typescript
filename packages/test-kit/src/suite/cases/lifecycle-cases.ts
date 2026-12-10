import {
  type Backend,
  DisposedError,
  GpuResourceWarning,
  type NativeResource,
} from '@cuda-typescript/core';
import { describe, expect, it, vi } from 'vitest';

import { type SuiteContext, thrownBy } from '../suite-context.js';
import { SUITE_PROGRAMS } from '../suite-programs.js';

type ResourceKind = 'Buffer' | 'Stream' | 'Kernel' | 'Device';

const KINDS: readonly ResourceKind[] = ['Buffer', 'Stream', 'Kernel', 'Device'];

/** The two `u32` arguments `affine` takes after its buffer. */
const ONE_ONE = [
  { type: 'u32', value: 1 },
  { type: 'u32', value: 1 },
] as const;

/** Creates an untracked resource of `kind` and the backend it belongs to. */
const create = async (
  ctx: SuiteContext,
  kind: ResourceKind,
): Promise<{ readonly resource: NativeResource; readonly backend: Backend }> => {
  switch (kind) {
    case 'Buffer':
      return { resource: ctx.device.allocate(4), backend: ctx.backend };
    case 'Stream':
      return { resource: ctx.device.createStream(), backend: ctx.backend };
    case 'Kernel':
      return { resource: await ctx.device.compile(SUITE_PROGRAMS.affine), backend: ctx.backend };
    case 'Device': {
      // A device of its own backend, so the suite's device 0 stays usable.
      const backend = ctx.freshBackend();
      return { resource: backend.device(0), backend };
    }
  }
};

/** Asserts that `error` is a `DisposedError` naming `kind`. */
const expectDisposed = (error: unknown, kind: ResourceKind): void => {
  expect(error).toBeInstanceOf(DisposedError);
  expect((error as DisposedError).resource).toBe(kind);
};

/** Dispose idempotence, use-after-dispose, and failed native releases. */
export const describeLifecycleCases = (ctx: SuiteContext): void => {
  describe('dispose and use-after-dispose', () => {
    it.each(KINDS)('%s: dispose() is idempotent, never throws, and sets disposed', async (kind) => {
      const { resource } = await create(ctx, kind);
      ctx.track(resource);
      expect(resource.disposed).toBe(false);
      resource.dispose();
      resource.dispose();
      resource[Symbol.dispose]();
      expect(resource.disposed).toBe(true);
    });

    it.each(KINDS)('%s: `using` disposes it at the end of the scope', async (kind) => {
      const { resource } = await create(ctx, kind);
      ctx.track(resource);
      {
        using scoped = resource;
        expect(scoped.disposed).toBe(false);
      }
      expect(resource.disposed).toBe(true);
    });

    it('Buffer: write and read reject with DisposedError', async () => {
      const buffer = ctx.allocate(4);
      buffer.dispose();
      expectDisposed(await ctx.rejectionOf(() => buffer.write(new Uint32Array(1))), 'Buffer');
      expectDisposed(await ctx.rejectionOf(() => buffer.read(new Uint32Array(1))), 'Buffer');
    });

    it('Buffer: launching with a disposed buffer argument throws DisposedError', async () => {
      const kernel = await ctx.kernel(SUITE_PROGRAMS.affine);
      const x = ctx.allocate(4);
      x.dispose();
      const error = thrownBy(() => {
        ctx.stream().launch(kernel, { grid: 1, block: 1 }, x, ...ONE_ONE);
      });
      expectDisposed(error, 'Buffer');
    });

    it('Stream: launch throws and synchronize rejects with DisposedError', async () => {
      const [kernel, x] = await Promise.all([
        ctx.kernel(SUITE_PROGRAMS.affine),
        ctx.upload(new Uint32Array(1)),
      ]);
      const stream = ctx.stream();
      stream.dispose();
      expectDisposed(
        thrownBy(() => {
          stream.launch(kernel, { grid: 1, block: 1 }, x, ...ONE_ONE);
        }),
        'Stream',
      );
      expectDisposed(await ctx.rejectionOf(() => stream.synchronize()), 'Stream');
    });

    it('Kernel: launching a disposed kernel throws DisposedError', async () => {
      const kernel = await ctx.compile(SUITE_PROGRAMS.affine);
      const x = await ctx.upload(new Uint32Array(1));
      kernel.dispose();
      expectDisposed(
        thrownBy(() => {
          ctx.stream().launch(kernel, { grid: 1, block: 1 }, x, ...ONE_ONE);
        }),
        'Kernel',
      );
    });

    it('Device: createStream and allocate throw, and compile rejects, with DisposedError', async () => {
      const device = ctx.freshBackend().device(0);
      device.dispose();
      expectDisposed(
        thrownBy(() => device.createStream()),
        'Device',
      );
      expectDisposed(
        thrownBy(() => device.allocate(4)),
        'Device',
      );
      expectDisposed(await ctx.rejectionOf(() => device.compile(SUITE_PROGRAMS.affine)), 'Device');
    });
  });

  const { faults } = ctx.harness;
  const skipReason = faults === undefined ? ' (skipped: the harness injects no faults)' : '';
  describe.skipIf(faults === undefined)(`failed native release${skipReason}`, () => {
    it.each(KINDS)(
      '%s: becomes a GpuResourceWarning whose cause keeps the native code, and is not retried',
      async (kind) => {
        const { resource, backend } = await create(ctx, kind);
        ctx.track(resource);
        const emitWarning = vi.spyOn(process, 'emitWarning').mockImplementation(() => undefined);
        try {
          const code = faults?.failNextRelease(backend);
          expect(() => {
            resource.dispose();
          }).not.toThrow();
          resource.dispose();
          const warnings = emitWarning.mock.calls.map(([warning]) => warning);
          expect(warnings).toHaveLength(1);
          const [warning] = warnings;
          expect(warning).toBeInstanceOf(GpuResourceWarning);
          expect(warning).toMatchObject({ code: 'GPU_RESOURCE_RELEASE_FAILED', resource: kind });
          expect((warning as GpuResourceWarning).cause).toMatchObject({ code });
          expect(resource.disposed).toBe(true);
        } finally {
          emitWarning.mockRestore();
        }
      },
    );
  });
};
