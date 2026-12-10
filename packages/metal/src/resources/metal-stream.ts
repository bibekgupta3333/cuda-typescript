import {
  type GpuError,
  type Kernel,
  type KernelArg,
  type LaunchConfig,
  LaunchError,
  normalizeLaunchConfig,
  type PackedKernelArg,
  packKernelArgs,
  Stream,
} from '@cuda-typescript/core';

import type { MetalRuntime } from '../runtime/metal-runtime.js';
import type { RetainedHandle } from '../runtime/retained-handle.js';
import { registerStream } from '../runtime/stream-registry.js';
import {
  type LaunchOutcome,
  type PreparedLaunch,
  SubmissionQueue,
} from '../runtime/submission-queue.js';
import { MetalBuffer } from './metal-buffer.js';
import { MetalKernel } from './metal-kernel.js';

/**
 * An `MTLCommandQueue`. Each launch is one command buffer; the queue runs them in
 * submission order. Created by `MetalDevice.createStream`.
 *
 * `synchronize()` and `WaitOptions` (`signal`, `timeoutMs`) are honored from WBS 2.9;
 * the walking skeleton ignores them.
 */
export class MetalStream extends Stream {
  readonly #runtime: MetalRuntime;
  readonly #queueHandle: RetainedHandle;
  readonly #submissions: SubmissionQueue;
  /** Outcomes of launches that haven't completed yet. */
  readonly #outstanding = new Set<Promise<LaunchOutcome>>();
  /** The first launch failure since the last `synchronize()`; that call reports it. */
  #failure: GpuError | undefined;

  constructor(runtime: MetalRuntime, queue: RetainedHandle, maxInFlight: number) {
    super();
    this.#runtime = runtime;
    this.#queueHandle = queue;
    this.#submissions = new SubmissionQueue(runtime, queue, maxInFlight);
    registerStream(this, () => this.#idle());
  }

  public launch(kernel: Kernel, config: LaunchConfig, ...args: KernelArg[]): void {
    this.assertNotDisposed();
    const outcome = this.#submissions.submit(prepareLaunch(kernel, config, args));
    this.#outstanding.add(outcome);
    void outcome.then((failure) => {
      this.#outstanding.delete(outcome);
      this.#failure ??= failure;
    });
    for (const arg of args) {
      if (arg instanceof MetalBuffer) arg.trackUse(outcome);
    }
  }

  // WaitOptions (signal, timeoutMs) are honored from WBS 2.9.
  public async synchronize(): Promise<void> {
    this.assertNotDisposed();
    if (this.#outstanding.size > 0) {
      await this.#runtime.dispatcher.keepAliveWhile(this.#idle());
    }
    const failure = this.#failure;
    this.#failure = undefined;
    if (failure !== undefined) throw failure;
  }

  /**
   * Releases the queue handle. Launches already committed keep running (their command
   * buffers retain the queue); launches still waiting for a slot hold the handle and
   * are encoded first.
   */
  protected releaseNative(): void {
    this.#queueHandle.release();
  }

  /** Resolves (never rejects) once every launch submitted so far has completed. */
  async #idle(): Promise<void> {
    await Promise.all(this.#outstanding);
  }
}

/**
 * Validates a launch with the core helpers (`normalizeLaunchConfig` against the
 * kernel's limits, `packKernelArgs`) and resolves its handles. Pure apart from reading
 * the resources' disposed state.
 *
 * @throws TypeError if the kernel or a buffer argument is not from the Metal backend,
 *   or the config or an argument is invalid; RangeError if a value exceeds its limit;
 *   DisposedError if the kernel or a buffer has been disposed; LaunchError for `f64`.
 */
const prepareLaunch = (
  kernel: Kernel,
  config: LaunchConfig,
  args: readonly KernelArg[],
): PreparedLaunch => {
  if (!(kernel instanceof MetalKernel)) {
    throw new TypeError('The kernel was not compiled by the Metal backend');
  }
  const pipeline = kernel.pipelineHandle();
  const { grid, block, sharedMemoryBytes } = normalizeLaunchConfig(config, kernel.launchLimits);
  return {
    pipeline,
    args: packKernelArgs(args).map(nativeArgOf),
    grid,
    block,
    sharedMemoryBytes,
  };
};

/** Maps a packed argument to what `dispatch` takes: a buffer handle or `setBytes` bytes. */
const nativeArgOf = (arg: PackedKernelArg): RetainedHandle | Uint8Array => {
  if (arg.kind === 'scalar') {
    if (arg.type === 'f64') {
      throw new LaunchError(
        `args[${String(arg.index)}]: Metal kernels have no f64 type (MSL has no double); pass f32`,
        { api: 'setBytes:length:atIndex:' },
      );
    }
    return arg.bytes;
  }
  if (!(arg.buffer instanceof MetalBuffer)) {
    throw new TypeError(
      `args[${String(arg.index)}] is a buffer not allocated by the Metal backend`,
    );
  }
  return arg.buffer.bufferHandle();
};
