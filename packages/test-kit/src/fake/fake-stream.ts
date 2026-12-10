import { setImmediate as nextTurn, setTimeout as sleep } from 'node:timers/promises';

import {
  type Kernel,
  type KernelArg,
  type LaunchConfig,
  LaunchError,
  normalizeLaunchConfig,
  type PackedBufferArg,
  type PackedKernelArg,
  packKernelArgs,
  Stream,
  type WaitOptions,
} from '@cuda-typescript/core';

import { type BuiltinArg, type BuiltinParam, decodeScalar } from './builtin-kernels.js';
import { FakeBuffer } from './fake-buffer.js';
import type { FakeHandle } from './fake-handle.js';
import { FakeKernel } from './fake-kernel.js';
import { FAKE_LAUNCH_LIMITS } from './fake-launch-limits.js';
import type { FakeRuntime } from './fake-runtime.js';

/**
 * An in-order queue of simulated GPU work. Each launch runs its built-in kernel on the
 * CPU after the previous launch, in a later turn of the event loop (after a simulated
 * duration for `spin`), so work is genuinely in flight when `launch` returns. Created
 * by `FakeDevice.createStream`.
 */
export class FakeStream extends Stream {
  readonly #runtime: FakeRuntime;
  readonly #handle: FakeHandle;
  /** Settles when every launch so far has completed. Never rejects. */
  #tail: Promise<void> = Promise.resolve();
  /** The first launch failure since the last `synchronize()`; that call reports it. */
  #failure: Error | undefined;

  constructor(runtime: FakeRuntime, handle: FakeHandle) {
    super();
    this.#runtime = runtime;
    this.#handle = handle;
    runtime.registerStream(this, () => this.#tail);
  }

  public launch(kernel: Kernel, config: LaunchConfig, ...args: KernelArg[]): void {
    this.assertNotDisposed();
    if (!(kernel instanceof FakeKernel)) {
      throw new TypeError('The kernel was not compiled by the fake backend');
    }
    const builtin = kernel.builtin();
    const { grid, block } = normalizeLaunchConfig(config, FAKE_LAUNCH_LIMITS);
    const packed = packKernelArgs(args);
    checkSignature(kernel.entryPoint, builtin.params, packed);
    const buffers = packed.flatMap((arg) => (arg.kind === 'buffer' ? [toFakeBuffer(arg)] : []));
    const values = packed.map((arg): BuiltinArg =>
      arg.kind === 'buffer' ? toFakeBuffer(arg).acquire() : decodeScalar(arg),
    );
    const durationMs = builtin.workOf(values) / this.#runtime.settings.spinIterationsPerMs;
    const launch = this.#tail
      .then(() => (durationMs > 0 ? sleep(durationMs) : nextTurn()))
      .then(() => {
        builtin.run(grid[0] * block[0], values);
      })
      .catch((error: unknown) => {
        // Built-in kernels throw only FakeGpuError.
        this.#failure ??= error as Error;
      });
    this.#tail = launch;
    buffers.forEach((buffer) => {
      buffer.releaseAfter(launch);
    });
  }

  public async synchronize(options?: WaitOptions): Promise<void> {
    this.assertNotDisposed();
    await this.#runtime.wait(this.#tail, options);
    const failure = this.#failure;
    this.#failure = undefined;
    if (failure !== undefined) throw failure;
  }

  /** Releases the stream's handle. Launches already queued keep running. */
  protected releaseNative(): void {
    this.#runtime.release(this.#handle, 'Stream');
  }
}

/**
 * The buffer of a buffer argument.
 *
 * @throws TypeError if the buffer was not allocated by the fake backend.
 */
const toFakeBuffer = (arg: PackedBufferArg): FakeBuffer => {
  if (!(arg.buffer instanceof FakeBuffer)) {
    throw new TypeError(`args[${String(arg.index)}] is a buffer not allocated by the fake backend`);
  }
  return arg.buffer;
};

const kindOf = (arg: PackedKernelArg): BuiltinParam =>
  arg.kind === 'buffer' ? 'buffer' : arg.type;

/**
 * Checks the arguments against the built-in's parameters. Real backends can't check
 * this (the GPU reads whatever it is given); the fake does, so a wrong launch in a
 * test fails loudly instead of computing garbage.
 *
 * @throws TypeError if a buffer argument is not from the fake backend.
 * @throws LaunchError if the number or kinds of the arguments don't match.
 */
const checkSignature = (
  entryPoint: string,
  params: readonly BuiltinParam[],
  args: readonly PackedKernelArg[],
): void => {
  args.forEach((arg) => {
    if (arg.kind === 'buffer') toFakeBuffer(arg);
  });
  const given = args.map(kindOf);
  if (given.length !== params.length || given.some((kind, i) => kind !== params[i])) {
    throw new LaunchError(`${entryPoint} takes (${params.join(', ')}), got (${given.join(', ')})`, {
      api: 'launch',
    });
  }
};
