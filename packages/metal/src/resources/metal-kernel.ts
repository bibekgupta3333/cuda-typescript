import { Kernel, type LaunchLimits } from '@cuda-typescript/core';

import type { RetainedHandle } from '../runtime/retained-handle.js';

/**
 * A Metal compute pipeline state for one entry point. Created by `MetalDevice.compile`.
 */
export class MetalKernel extends Kernel {
  public readonly entryPoint: string;
  /** The limits a launch of this kernel is checked against (`normalizeLaunchConfig`). */
  public readonly launchLimits: LaunchLimits;
  readonly #pipeline: RetainedHandle;

  constructor(pipeline: RetainedHandle, entryPoint: string, launchLimits: LaunchLimits) {
    super();
    this.#pipeline = pipeline;
    this.entryPoint = entryPoint;
    this.launchLimits = launchLimits;
  }

  /**
   * The pipeline handle, for the stream that encodes this kernel.
   *
   * @throws {@link DisposedError} if the kernel has been disposed.
   */
  public pipelineHandle(): RetainedHandle {
    this.assertNotDisposed();
    return this.#pipeline;
  }

  protected releaseNative(): void {
    this.#pipeline.release();
  }
}
